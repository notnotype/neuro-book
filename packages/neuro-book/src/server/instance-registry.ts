/**
 * 本机同用户跨状态根的活跃实例发现表（docs/specs/runtime/server-host.md 的“本机实例发现”）。
 *
 * 每个状态根由自己的 `server.sock` 互斥认领，但同一操作系统用户可能同时跑着多个状态根下的实例（例如缺省状态根的桌面版、
 * 自定义 `--state-root` 的 CLI 服务、便携版或开发服务）。每个就绪的服务端在用户级固定的发现目录（缺省为平台缺省状态根下的
 * `instances/<runId>.json`，权限 `0o600`）写一条登记，放下认领时删除。
 *
 * 登记文件只是“去哪些状态根问 `hello`”的线索，从不当作存活真相：读取方逐一对每个状态根调 `queryNeuroBook` 经 `server.sock`
 * 实时验活；套接字已无人监听（`state === "none"`，如进程被 `SIGKILL` 留下的残留）或状态根上已换成别的 `runId` 的登记文件，
 * 由读取方当场静默清理。
 */

import {chmod, mkdir, readdir, readFile, realpath, rename, rm, unlink, writeFile} from "node:fs/promises";
import {isAbsolute, join, resolve} from "node:path";

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {InstanceKind} from "@notnotype/nb-host/server";

import {defaultStateRoot} from "nbook/cli/state-root";
import {InstanceRunFormSchema, instanceRunFormOf} from "nbook/shared/run-form";
import type {InstanceRunForm} from "nbook/shared/run-form";

import {queryNeuroBook} from "./instance";
import type {InstanceInfo, InstanceQuery} from "./instance";

/** 显式覆盖实例发现目录的环境变量（供隔离测试与验收使用，不触碰真实用户目录）。 */
export const INSTANCES_DIR_ENV = "NBOOK_INSTANCES_DIR";

export const InstanceRegistrationSchema = Type.Object({
    schema: Type.Literal(1),
    runId: Type.String({minLength: 1}),
    stateRoot: Type.String({minLength: 1}),
    pid: Type.Integer(),
    supervisorPid: Type.Union([Type.Integer(), Type.Null()]),
    version: Type.String(),
    kind: Type.Union([Type.Literal("product"), Type.Literal("development"), Type.Literal("fixture")]),
    runForm: InstanceRunFormSchema,
    startedAt: Type.Number(),
    url: Type.Union([Type.String(), Type.Null()]),
    rpcUrl: Type.Union([Type.String(), Type.Null()]),
});
export type InstanceRegistration = Static<typeof InstanceRegistrationSchema>;

/** 经 `server.sock` `hello` 实时验活后的本机活跃实例。 */
export interface DiscoveredInstance {
    readonly runId: string | null;
    readonly stateRoot: string;
    readonly pid: number;
    readonly supervisorPid: number | null;
    readonly version: string;
    readonly kind: InstanceKind;
    readonly status: "starting" | "ready" | "stopping";
    readonly runForm: InstanceRunForm;
    readonly startedAt: number | null;
    readonly url: string | null;
    readonly rpcUrl: string | null;
}

export interface InstancesDirectoryInput {
    readonly platform: NodeJS.Platform;
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly home: string;
    readonly cwd: string;
}

/** 解析本机同用户的实例发现目录。 */
export function resolveInstancesDirectory(input: InstancesDirectoryInput): string {
    const override = input.env[INSTANCES_DIR_ENV]?.trim();
    if (override) return isAbsolute(override) ? override : resolve(input.cwd, override);
    return join(defaultStateRoot(input.platform, input.env, input.home), "instances");
}

function registrationFilePath(instancesDir: string, runId: string): string {
    const safeId = runId.replace(/[^a-zA-Z0-9_-]/gu, "_");
    return join(instancesDir, `${safeId}.json`);
}

/**
 * 服务端就绪时写入自己的发现登记（原子替换，文件权限 `0o600`）。返回幂等的清理函数，在服务端停止时调用。
 * 发现目录不可写时记 `report` 并返回空清理函数，不阻断服务端运行。
 */
export async function registerActiveInstance(
    instancesDir: string,
    registration: Omit<InstanceRegistration, "schema">,
    report?: (event: string, error: unknown) => void,
): Promise<() => Promise<void>> {
    const target = registrationFilePath(instancesDir, registration.runId);
    const temporary = `${target}.tmp-${String(process.pid)}-${String(Date.now())}`;
    const record: InstanceRegistration = {schema: 1, ...registration};
    try {
        await mkdir(instancesDir, {recursive: true, mode: 0o700});
        await writeFile(temporary, `${JSON.stringify(record)}\n`, {mode: 0o600});
        if (process.platform !== "win32") {
            await chmod(temporary, 0o600).catch(() => undefined);
        }
        await rename(temporary, target);
    } catch (error) {
        await rm(temporary, {force: true}).catch(() => undefined);
        report?.("instance.registry.write-failed", error);
        return () => Promise.resolve();
    }
    let removed: Promise<void> | null = null;
    return () => {
        if (removed === null) {
            removed = unlink(target).catch((error: NodeJS.ErrnoException) => {
                if (error.code !== "ENOENT") report?.("instance.registry.unlink-failed", error);
            });
        }
        return removed;
    };
}

interface StoredFile {
    readonly filePath: string;
    readonly entry: InstanceRegistration;
}

async function normalizeRootKey(stateRoot: string): Promise<string> {
    const canonical = await realpath(stateRoot).catch(() => resolve(stateRoot));
    return process.platform === "win32" ? canonical.toLowerCase() : canonical;
}

export interface DiscoverInstancesOptions {
    /** 实例发现目录；null 时只探测 `includeStateRoots`。 */
    readonly instancesDir: string | null;
    /** 额外必定探测的状态根（例如当前服务端自己的状态根，确保即使发现目录未写也能包含自身）。 */
    readonly includeStateRoots?: ReadonlyArray<string>;
    readonly timeoutMs?: number;
    /** 测试按需注入查询函数；默认 `queryNeuroBook`。 */
    readonly query?: (stateRoot: string, timeoutMs?: number) => Promise<InstanceQuery>;
}

/**
 * 扫描本机发现目录并逐个通过 `server.sock` `hello` 验活，当场清理已退出或已换代的残留登记文件，返回全部真实在线的实例。
 */
export async function discoverLocalInstances(options: DiscoverInstancesOptions): Promise<DiscoveredInstance[]> {
    const query = options.query ?? queryNeuroBook;
    const storedByRoot = new Map<string, {stateRoot: string; files: StoredFile[]}>();

    if (options.instancesDir !== null) {
        const names = await readdir(options.instancesDir).catch((error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return [] as string[];
            return [] as string[];
        });
        for (const name of names) {
            if (!name.endsWith(".json") || name.includes(".tmp-")) continue;
            const filePath = join(options.instancesDir, name);
            const raw = await readFile(filePath, "utf8").catch(() => null);
            if (raw === null) continue;
            let parsed: unknown = null;
            try {
                parsed = JSON.parse(raw);
            } catch {
                parsed = null;
            }
            if (!Value.Check(InstanceRegistrationSchema, parsed)) {
                await unlink(filePath).catch(() => undefined);
                continue;
            }
            const key = await normalizeRootKey(parsed.stateRoot);
            const bucket = storedByRoot.get(key);
            if (bucket === undefined) {
                storedByRoot.set(key, {stateRoot: parsed.stateRoot, files: [{filePath, entry: parsed}]});
            } else {
                bucket.files.push({filePath, entry: parsed});
            }
        }
    }

    for (const extraRoot of options.includeStateRoots ?? []) {
        const key = await normalizeRootKey(extraRoot);
        if (!storedByRoot.has(key)) {
            storedByRoot.set(key, {stateRoot: extraRoot, files: []});
        }
    }

    const discovered: DiscoveredInstance[] = [];
    await Promise.all(
        [...storedByRoot.values()].map(async ({stateRoot, files}) => {
            // queryInstance 已把 ENOENT 转为 {state: "none"}；其余异常（如临时权限或文件描述符耗尽）按未知无响应保留登记文件，绝不误删活实例。
            const found = await query(stateRoot, options.timeoutMs).catch((error: unknown) => ({
                state: "unresponsive" as const,
                detail: error instanceof Error ? error.message : String(error),
            }));
            if (found.state === "none") {
                await Promise.all(files.map((item) => unlink(item.filePath).catch(() => undefined)));
                return;
            }
            if (found.state === "unresponsive") {
                // 实例可能被暂停（SIGSTOP）：不误删登记文件，但也不列为可交互的健康实例。
                return;
            }
            const live: InstanceInfo = found.instance;
            const liveRunId = typeof live.runId === "string" && live.runId.length > 0 ? live.runId : null;
            let matchedEntry: InstanceRegistration | null = null;
            for (const item of files) {
                if (liveRunId !== null && item.entry.runId !== liveRunId) {
                    await unlink(item.filePath).catch(() => undefined);
                } else if (liveRunId === null && item.entry.pid !== live.pid) {
                    await unlink(item.filePath).catch(() => undefined);
                } else {
                    matchedEntry = item.entry;
                }
            }
            discovered.push({
                runId: liveRunId ?? matchedEntry?.runId ?? null,
                stateRoot,
                pid: live.pid,
                supervisorPid: live.supervisorPid !== undefined ? live.supervisorPid : (matchedEntry?.supervisorPid ?? null),
                version: live.version,
                kind: live.kind,
                status: live.status,
                runForm: live.runForm ?? matchedEntry?.runForm ?? instanceRunFormOf(undefined, live.kind),
                startedAt: typeof live.startedAt === "number" ? live.startedAt : (matchedEntry?.startedAt ?? null),
                url: live.url,
                rpcUrl: live.rpcUrl,
            });
        }),
    );

    discovered.sort((left, right) => {
        const leftTime = left.startedAt ?? Number.MAX_SAFE_INTEGER;
        const rightTime = right.startedAt ?? Number.MAX_SAFE_INTEGER;
        if (leftTime !== rightTime) return leftTime - rightTime;
        return left.pid - right.pid;
    });
    return discovered;
}
