/**
 * 迁移 0002：插件登记表 `<状态根>/plugins/plugins.json` 从 `nbook.plugins/v1` 升到 `nbook.plugins/v2`
 * （docs/specs/runtime/state-migrations.md 输出 7；v2 每一项多出的字段见 `plugin-platform/backend/record.ts`）。
 *
 * 钉住旧格式（Spec 输出 7 第 5 条）：登记表路径、锁路径、两个 `schema` 标记、v1 的四个字段、补进去的字段名与旧值都写死在这里，
 * 不引用插件平台的常量，也不 import 任何插件平台代码（实现合同：迁移只依赖 Node 文件系统与 `nb-file-lock`）。`record.ts`
 * 以后改了这些，这条迁移照旧处理 v1 登记表；锁路径与 `record.ts` 的 `LOCK_NAME` 必须一致，否则与 `nbook plugin` 不互斥，
 * 由 `0002-plugin-registry-origin.test.ts` 核对。
 *
 * 命令行会在服务端运行时离线写登记表（`nbook plugin install`），所以读改写都在登记表的写入锁里做（Spec 输出 7 第 7 条）。
 * 命令行正在写时多等一会儿，至多 `LOCK_BUDGET_MS`，仍拿不到就 `io-failed`：失败比在没有锁的情况下改写好，重试即可。
 *
 * 次序：先备份原件、再原子替换登记表。被杀之后重跑：备份已在且内容相同就跳过；登记表还是 v1 就接着做，已是 v2 什么都不改。
 */

import {randomUUID} from "node:crypto";
import {mkdir, open, readFile, rename, unlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {describe, errno, holdLock} from "@notnotype/nb-file-lock";
import type {HeldLock} from "@notnotype/nb-file-lock";

import {MigrationError} from "./migration-error";
import type {MigrationContext, StateMigration} from "./runner";

const ID = "0002-plugin-registry-origin";
const OLD_SCHEMA = "nbook.plugins/v1";
const NEW_SCHEMA = "nbook.plugins/v2";
const REGISTRY_FILE = "plugins.json";
const LOCK_FILE = ".plugins.json.lock";
/** 拿不到写入锁时至多等这么久。 */
const LOCK_BUDGET_MS = 30_000;
const LOCK_RETRY_FIRST_MS = 50;
const LOCK_RETRY_MAX_MS = 500;

/**
 * 这条迁移算完成之后不会再跑，所以留下的登记表要让用户直接改成 v2 的形状，不是改回 v1 再等迁移。不想自己改时，删掉登记表后
 * 重新安装插件（安装目录与插件的私有数据不受影响，只是没有登记）。
 */
const FIX = `改成 v2 的形状后重启：顶层只有 schema（${NEW_SCHEMA}）与 plugins；plugins 里每项恰好 version、pendingVersion（字符串或 null）、state（enabled、disabled 或 uninstalling）、deleteData（布尔）、origin（{"kind":"local","path":null,"file":false}）、pinned（false）、contentHash（null）、pendingContentHash（null）、extra（null）九个字段；或删掉登记表后重新安装插件`;

const OLD_STATES: ReadonlySet<unknown> = new Set(["enabled", "disabled", "uninstalling"]);
const OLD_KEYS = ["version", "pendingVersion", "state", "deleteData"] as const;

/** 可注入的外部依赖：测试用它们缩短等锁的总时长。 */
export interface PluginRegistryV2Deps {
    readonly lockBudgetMs: number;
    readonly sleep: (ms: number) => Promise<void>;
    /** 单调的毫秒数，只用来量等锁用掉的时间。 */
    readonly clock: () => number;
}

const REAL_DEPS: PluginRegistryV2Deps = {
    lockBudgetMs: LOCK_BUDGET_MS,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    clock: () => performance.now(),
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 读文件；不存在为 null。 */
async function readOrNull(path: string): Promise<string | null> {
    try {
        return await readFile(path, "utf8");
    } catch (error) {
        if (errno(error) === "ENOENT") return null;
        throw error;
    }
}

/** v1 的一项是否正是 v1 读取器认得的形状：恰好四个字段、类型对。 */
function isOldEntry(value: unknown): value is Record<(typeof OLD_KEYS)[number], unknown> {
    if (!isRecord(value)) return false;
    const keys = Object.keys(value);
    if (keys.length !== OLD_KEYS.length || !OLD_KEYS.every((key) => key in value)) return false;
    return typeof value.version === "string" && value.version !== ""
        && (value.pendingVersion === null || (typeof value.pendingVersion === "string" && value.pendingVersion !== ""))
        && OLD_STATES.has(value.state)
        && typeof value.deleteData === "boolean";
}

/**
 * 把 v1 的内容转成 v2 的文本；形状认不出时返回 null 与原因。每一项补的值：来源不明按本地处理（`path: null`、`file: false`，
 * 与 `Origin` 的本地种类写全，读回不会整表作废）、不固定、两个指纹没有记过（null）、预留位置 null。
 */
function upgraded(parsed: unknown): {readonly text: string} | {readonly reason: string} {
    if (!isRecord(parsed) || Object.keys(parsed).some((key) => key !== "schema" && key !== "plugins") || !isRecord(parsed.plugins)) {
        return {reason: "顶层不是只有 schema 与 plugins 两个字段的对象"};
    }
    const plugins: Record<string, unknown> = {};
    for (const [id, entry] of Object.entries(parsed.plugins)) {
        if (!isOldEntry(entry)) return {reason: `${id} 这一项不是 v1 的形状（恰好 version、pendingVersion、state、deleteData 四个字段）`};
        plugins[id] = {
            version: entry.version,
            pendingVersion: entry.pendingVersion,
            state: entry.state,
            deleteData: entry.deleteData,
            origin: {kind: "local", path: null, file: false},
            pinned: false,
            contentHash: null,
            pendingContentHash: null,
            extra: null,
        };
    }
    return {text: `${JSON.stringify({schema: NEW_SCHEMA, plugins}, null, 4)}\n`};
}

export function createPluginRegistryV2(overrides: Partial<PluginRegistryV2Deps> = {}): StateMigration {
    const deps: PluginRegistryV2Deps = {...REAL_DEPS, ...overrides};

    /** 取登记表的写入锁，至多等 `lockBudgetMs`；拿不到按 `io-failed` 失败。 */
    async function acquire(lockPath: string): Promise<HeldLock> {
        const started = deps.clock();
        let delay = LOCK_RETRY_FIRST_MS;
        for (;;) {
            // `wait: false`：等待由这里按总时限控制，不叠加 holdLock 自己约 3 秒的退避。
            const held = await holdLock(lockPath, () => undefined, {wait: false});
            if (held.ok) return held.lock;
            if (held.reason === "failed") throw new MigrationError("io-failed", `无法取得插件登记表的写入锁 ${lockPath}：${held.detail}`);
            const left = deps.lockBudgetMs - (deps.clock() - started);
            if (left <= 0) throw new MigrationError("io-failed", `插件登记表的写入锁一直被别的进程占着（等了 ${String(Math.round(deps.lockBudgetMs / 1000))} 秒）：关掉正在运行的 nbook plugin 命令后重试`);
            await deps.sleep(Math.min(delay, left));
            delay = Math.min(delay * 2, LOCK_RETRY_MAX_MS);
        }
    }

    /**
     * 备份原件到 `<状态根>/migration-backups/<id>/plugins.json`，`wx` 写、不覆盖。已存在且内容相同就跳过；是原件的一段前缀
     * （上次写到一半被杀）就重写；别的内容失败：那是别人放的文件，覆盖会丢数据。
     */
    async function backup(stateRoot: string, original: string): Promise<void> {
        const directory = join(stateRoot, "migration-backups", ID);
        const path = join(directory, REGISTRY_FILE);
        await mkdir(directory, {recursive: true});
        try {
            const handle = await open(path, "wx", 0o644);
            try {
                await handle.writeFile(original, "utf8");
                await handle.sync();
            } finally {
                await handle.close();
            }
            return;
        } catch (error) {
            if (errno(error) !== "EEXIST") throw error;
        }
        const existing = await readFile(path, "utf8");
        if (existing === original) return;
        if (original.startsWith(existing)) {
            await writeFile(path, original, "utf8");
            return;
        }
        throw new MigrationError("backup-conflict", `${path} 已存在且内容与现在的登记表不同，没有覆盖它。自己判断留哪一份，挪走它后重试`);
    }

    /** 同目录临时文件、落盘、核对仍持锁、改名。临时文件名与 `record.ts` 的一致，崩溃残留由启动回收。 */
    async function replace(directory: string, text: string, lock: HeldLock): Promise<void> {
        const temporary = join(directory, `.${REGISTRY_FILE}.${randomUUID()}.tmp`);
        try {
            const handle = await open(temporary, "wx", 0o644);
            try {
                await handle.writeFile(text, "utf8");
                await handle.sync();
            } finally {
                await handle.close();
            }
            const lost = await lock.stillHeld();
            if (lost !== null) throw new MigrationError("io-failed", `写插件登记表前失去了写入锁：${lost}`);
            await rename(temporary, join(directory, REGISTRY_FILE));
        } catch (error) {
            await unlink(temporary).catch(() => undefined);
            throw error;
        }
    }

    return {
        id: ID,
        async run(context: MigrationContext) {
            const directory = join(context.stateRoot, "plugins");
            const file = join(directory, REGISTRY_FILE);
            // 没有登记表（从没装过第三方插件）：什么都不改，也不建目录。命令行以后直接写 v2。
            if ((await readOrNull(file)) === null) return;

            const lock = await acquire(join(directory, LOCK_FILE));
            try {
                // 等锁期间命令行可能写过：持锁后再读一次，以这一次为准。
                const original = await readOrNull(file);
                if (original === null) return;
                let parsed: unknown;
                try {
                    parsed = JSON.parse(original);
                } catch {
                    context.note("registry-unreadable", {path: file, fix: `登记表不是合法 JSON，没有改它。${FIX}`});
                    return;
                }
                const schema = isRecord(parsed) ? parsed.schema : undefined;
                if (schema === NEW_SCHEMA) return;
                if (schema !== OLD_SCHEMA) {
                    context.note("registry-schema-unknown", {path: file, schema: typeof schema === "string" ? schema : null, fix: `登记表的 schema 不是 ${OLD_SCHEMA}，没有改它。${FIX}`});
                    return;
                }
                const result = upgraded(parsed);
                if ("reason" in result) {
                    context.note("registry-shape-unknown", {path: file, reason: result.reason, fix: `登记表不是 v1 的形状，没有改它。${FIX}`});
                    return;
                }
                await backup(context.stateRoot, original);
                await replace(directory, result.text, lock);
            } catch (error) {
                if (error instanceof MigrationError) throw error;
                throw new MigrationError(errno(error) === null ? "unexpected" : "io-failed", describe(error), {cause: error});
            } finally {
                await lock.release();
            }
        },
    };
}

export const pluginRegistryV2: StateMigration = createPluginRegistryV2();
