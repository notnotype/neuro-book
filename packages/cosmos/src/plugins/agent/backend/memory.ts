/**
 * Cosmos 极简文件夹记忆服务（`<COSMOS_STATE_ROOT>/memory/`）：
 * 直接建立在 `@notnotype/nb-harness/kit/files/local` 的 `localFiles` 之上，
 * 严格限定所有读写在 `memory://` 方案下，自动阻断 `../` 路径穿越与指向目录外的符号链接（`outside-root`）。
 *
 * 已知边界（2026-12-17 审查记录，按“单用户本机、Agent 没有 shell 与建链接能力”接受）：
 * - `sessionFiles` 同时映射了 `artifacts` 根：那是 harness 把工具长输出落成日志后供 Agent 回读的宿主专用目录
 *   （`localFiles` 禁止 Agent 写它），里面只有本次运行的工具输出，不含凭据；`memory/` 的读写仍只走 `memory://`。
 * - 路径隔离依赖 `localFiles` 的 `realpath` 校验：memory 树内由人手放入的指向树外的符号链接会被拒，
 *   但硬链接、根目录被换成链接、校验与打开之间的竞态（TOCTOU）不防。要防这些得让 nb-harness 的 `localFiles`
 *   改用目录描述符，不在 Cosmos 里补丁。
 */

import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import {localFiles} from "@notnotype/nb-harness/kit/files/local";

import type {CosmosMemoryService, MemoryFileEntry, MemoryOpResult} from "../shared/contracts";

function toMemoryAddress(relativePath: string): MemoryOpResult<string> {
    const trimmed = relativePath.trim().replace(/^\/+/u, "");
    if (trimmed === "") {
        return {ok: true, value: "memory://"};
    }
    if (trimmed.includes("\\") || trimmed.includes("\0")) {
        return {ok: false, code: "invalid-address", detail: `非法记忆路径：${relativePath}`};
    }
    const segments = trimmed.split("/");
    if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
        return {ok: false, code: "invalid-address", detail: `路径包含非法段（不允许 . / .. / 空段）：${relativePath}`};
    }
    return {ok: true, value: `memory://${segments.join("/")}`};
}

export async function createCosmosMemoryService(stateRoot: string): Promise<CosmosMemoryService> {
    const memoryRoot = join(stateRoot, "memory");
    const artifactsRoot = join(stateRoot, "agent", "artifacts");
    await mkdir(memoryRoot, {recursive: true, mode: 0o700});
    await mkdir(artifactsRoot, {recursive: true, mode: 0o700});

    const local = localFiles({
        roots: {
            memory: memoryRoot,
            artifacts: artifactsRoot,
        },
        layout: {
            working: "memory://",
            own: {roots: ["memory://"], except: []},
            autoWrites: ["memory://"],
            confirmWrites: [],
            shellEnv: {},
            searchExcludes: () => [],
        },
        writeAccess: (address) => (address.startsWith("memory://") ? "allowed" : "denied"),
        artifacts: "artifacts://runs",
    });

    const decoder = new TextDecoder("utf-8", {fatal: false});

    // `localFiles` 的写入是“核对基线、写临时文件、改名”三步，中间插进另一次写入时两边都会核对通过。
    // 同一文件的写入在这里排队，条件写（基线哈希、仅当不存在）才对本进程里的写者成立；
    // 进程外直接改磁盘的编辑器不受它约束。
    const writeTails = new Map<string, Promise<unknown>>();
    const inTurn = <T>(address: string, task: () => Promise<T>): Promise<T> => {
        const run = (writeTails.get(address) ?? Promise.resolve()).then(task);
        const settled = run.catch(() => undefined).then(() => {
            if (writeTails.get(address) === settled) writeTails.delete(address);
        });
        writeTails.set(address, settled);
        return run;
    };

    return {
        rootDir: memoryRoot,
        sessionFiles: local.files,
        async list(relativeDir = ""): Promise<MemoryOpResult<readonly MemoryFileEntry[]>> {
            const addr = toMemoryAddress(relativeDir);
            if (!addr.ok) return addr;
            const listed = await local.files.list(addr.value);
            if (!listed.ok) return listed;
            if (listed.value.kind === "virtual") {
                return {ok: true, value: []};
            }
            const prefix = relativeDir.trim().replace(/^\/+|\/+$/gu, "");
            const entries: MemoryFileEntry[] = [];
            for (const entry of listed.value.entries) {
                if (entry.kind !== "file" && entry.kind !== "directory") continue;
                entries.push({
                    path: prefix ? `${prefix}/${entry.name}` : entry.name,
                    kind: entry.kind,
                });
            }
            return {ok: true, value: entries};
        },
        async read(relativePath: string): Promise<MemoryOpResult<{readonly path: string; readonly content: string; readonly hash: string}>> {
            const addr = toMemoryAddress(relativePath);
            if (!addr.ok) return addr;
            if (addr.value === "memory://") {
                return {ok: false, code: "not-a-file", detail: "不能把 memory 根目录当作文件读取"};
            }
            const result = await local.files.read(addr.value);
            if (!result.ok) return result;
            return {
                ok: true,
                value: {
                    path: relativePath.trim().replace(/^\/+/u, ""),
                    content: decoder.decode(result.value.bytes),
                    hash: result.value.baseline.hash,
                },
            };
        },
        async write(
            relativePath: string,
            content: string,
            options?: {readonly expectedHash?: string | null; readonly createParents?: boolean},
        ): Promise<MemoryOpResult<{readonly path: string; readonly hash: string}>> {
            const addr = toMemoryAddress(relativePath);
            if (!addr.ok) return addr;
            if (addr.value === "memory://") {
                return {ok: false, code: "permission-denied", detail: "不能覆写 memory 根目录"};
            }
            const expected = options?.expectedHash;
            const result = await inTurn(addr.value, () => local.files.write(addr.value, content, {
                expect: expected === undefined ? "any" : expected === null ? "absent" : {hash: expected},
                createParents: options?.createParents ?? true,
            }));
            if (!result.ok) return result;
            return {
                ok: true,
                value: {
                    path: relativePath.trim().replace(/^\/+/u, ""),
                    hash: result.value.baseline.hash,
                },
            };
        },
    };
}
