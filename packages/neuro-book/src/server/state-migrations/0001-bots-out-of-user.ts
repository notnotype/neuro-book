/**
 * 迁移 0001：bot 目录从 `<状态根>/user/bots/` 搬到 `<状态根>/bots/`（docs/specs/runtime/state-migrations.md 输出 10、11）。
 * 记 `U = <状态根>/user`、`L = U/bots`、`N = <状态根>/bots`。
 *
 * 钉住旧格式（Spec 输出 7 第 5 条）：旧路径、新路径与头像文件名的旧写法都写死在这里，不引用 bots 插件的常量；插件以后改了
 * 这些名字，这条迁移照旧处理 v0.19.2 及更早留下的布局。不执行插件代码。
 *
 * 次序是这条迁移最要紧的约束：
 * - 整个 `L` 一次 `rename` 到 `N`，容器里的一切（各 bot、`.staging-*`、`.upload-*`、墓碑与删除标记）随它过去，没有逐个复制的半路状态；
 *   跨磁盘与链接都失败而不退回复制（Spec 失败表）。
 * - 头像残留目录一步只看 `N`、不看 `L`：`rename` 之后被杀，重跑时 `L` 已不在、`N` 是目录，这一步照样做完。
 * - 判定里的“是目录”都按 `lstat`：符号链接与 junction 不算目录。`U` 是不是链接按 `realpath` 判，因为只看 `lstat(L)` 会漏掉
 *   同盘的 `U` 链接：那时 `rename` 会成功，把用户特意放到别处的 bot 目录悄悄搬走。
 */

import {lstat, readdir, realpath, rename, rmdir} from "node:fs/promises";
import {join} from "node:path";

import {describe, errno} from "@notnotype/nb-file-lock";

import {MigrationError} from "./migration-error";
import type {MigrationContext, StateMigration} from "./runner";

const ID = "0001-bots-out-of-user";
/** Windows 上改名遇到短暂占用（杀毒、搜索索引、资源管理器）时，重试的总时长。 */
const RENAME_RETRY_BUDGET_MS = 10_000;
const RENAME_RETRY_FIRST_MS = 50;
const RENAME_RETRY_MAX_MS = 1_000;
/** 只在 win32 上重试的错误码；别的平台上这几个码不是瞬时的，白等没有意义。 */
const TRANSIENT_ON_WINDOWS: ReadonlySet<string> = new Set(["EPERM", "EACCES", "EBUSY"]);
/** v0.19.2 及更早的头像位置：bot 目录里 `avatar-user.<扩展名>` 应当是文件，被误建成目录的是残留。 */
const AVATAR_EXTENSIONS: ReadonlyArray<string> = ["webp", "png", "jpg"];
/** 残留目录改名后的名字被占用时，在名字后依次加 `-2` 到 `-9`。 */
const LAST_SUFFIX = 9;

const FIX_LINK = "把 user 目录里的 bots 挪成状态根下的真实目录 bots 后再启动";

/** 可注入的外部依赖：测试用它们模拟 Windows 上的占用与不会真等的睡眠。 */
export interface BotsOutOfUserDeps {
    readonly rename: (from: string, to: string) => Promise<void>;
    readonly sleep: (ms: number) => Promise<void>;
    /** 单调的毫秒数，只用来量重试用掉的时间。 */
    readonly clock: () => number;
    readonly platform: NodeJS.Platform;
}

const REAL_DEPS: BotsOutOfUserDeps = {
    rename,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    clock: () => performance.now(),
    platform: process.platform,
};

type Kind = "missing" | "directory" | "link" | "file";

/** 路径是什么；不存在（或上一级不是目录）是 `missing`，别的错误照常抛出，由运行器记成失败。 */
async function kindOf(path: string): Promise<Kind> {
    try {
        const stat = await lstat(path);
        return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "directory" : "file";
    } catch (error) {
        const code = errno(error);
        if (code === "ENOENT" || code === "ENOTDIR") return "missing";
        throw error;
    }
}

export function createBotsOutOfUser(overrides: Partial<BotsOutOfUserDeps> = {}): StateMigration {
    const deps: BotsOutOfUserDeps = {...REAL_DEPS, ...overrides};

    /** 改名一次；win32 上遇到短暂占用就退避重试，总计不超过 10 秒。其余错误原样抛出。 */
    async function renameWithRetry(from: string, to: string): Promise<void> {
        const started = deps.clock();
        let delay = RENAME_RETRY_FIRST_MS;
        for (;;) {
            try {
                await deps.rename(from, to);
                return;
            } catch (error) {
                const code = errno(error);
                if (deps.platform !== "win32" || code === null || !TRANSIENT_ON_WINDOWS.has(code)) throw error;
                const left = RENAME_RETRY_BUDGET_MS - (deps.clock() - started);
                if (left <= 0) throw error;
                const wait = Math.min(delay, left);
                await deps.sleep(wait);
                delay = Math.min(delay * 2, RENAME_RETRY_MAX_MS);
            }
        }
    }

    /** 搬 `L` 到 `N`：错误码映射成 Spec 失败表里的码；失败时两处原样（`rename` 要么整个成功，要么什么都没动）。 */
    async function moveContainer(legacy: string, target: string, targetWasEmptyDirectory: boolean): Promise<void> {
        try {
            await renameWithRetry(legacy, target);
        } catch (error) {
            if (errno(error) === "EXDEV") throw new MigrationError("rename-cross-device", `${legacy} 与 ${target} 不在同一块磁盘，不会逐个复制。${FIX_LINK}`, {cause: error});
            const hint = targetWasEmptyDirectory ? "状态根下有一个空的 bots 目录，删掉它再启动；或关掉正在打开 bot 文件的程序后重试" : "请关掉正在打开 bot 文件的程序后重试";
            throw new MigrationError("rename-failed", `${legacy} 改名成 ${target} 失败：${describe(error)}。${hint}`, {cause: error});
        }
    }

    /** 第 6 步：`N` 下每个 bot 目录里被误建成目录的 `avatar-user.<扩展名>`，改名成不是头像位置的名字。 */
    async function moveAvatarResidue(container: string, context: MigrationContext): Promise<void> {
        for (const bot of await readdir(container, {withFileTypes: true})) {
            // 点开头的是墓碑、暂存与上传的暂存文件；链接不跟，免得动到容器之外的东西。
            if (!bot.isDirectory() || bot.name.startsWith(".")) continue;
            const botDirectory = join(container, bot.name);
            for (const extension of AVATAR_EXTENSIONS) {
                const residue = join(botDirectory, `avatar-user.${extension}`);
                if ((await kindOf(residue)) !== "directory") continue;
                const moved = await freeName(botDirectory, `avatar-user-${extension}.moved`);
                if (moved === null) {
                    context.note("avatar-dir-occupied", {path: residue});
                    continue;
                }
                try {
                    await renameWithRetry(residue, moved);
                } catch (error) {
                    throw new MigrationError("rename-failed", `${residue} 改名成 ${moved} 失败：${describe(error)}。请关掉正在打开 bot 文件的程序后重试`, {cause: error});
                }
                context.note("avatar-dir-moved", {from: residue, to: moved});
            }
        }
    }

    /** L 不在（本来就没有，或是空目录已删）时的收尾：N 不在什么都不做；N 是真实目录只做头像残留一步；别的形状报错。 */
    async function finishWithoutLegacy(target: string, targetKind: Kind, context: MigrationContext): Promise<void> {
        if (targetKind === "missing") return;
        // 不能把“N 不是真实目录”当成已搬完记账：bot 被登记而文件打不开。
        if (targetKind !== "directory") throw new MigrationError("target-not-directory", `${target} 不是真实目录（是${targetKind === "link" ? "链接" : "文件"}）。把状态根下的 bots 改成真实目录或挪走后重试`);
        await moveAvatarResidue(target, context);
    }

    return {
        id: ID,
        async run(context) {
            const {stateRoot} = context;
            const userDirectory = join(stateRoot, "user");
            const legacy = join(userDirectory, "bots");
            const target = join(stateRoot, "bots");

            const legacyKind = await kindOf(legacy);
            const targetKind = await kindOf(target);
            // 1. L 不在。
            if (legacyKind === "missing") {
                await finishWithoutLegacy(target, targetKind, context);
                return;
            }
            // 2. U 是链接或 junction：realpath 与“真实状态根 + user”不同。
            if ((await realpath(userDirectory)) !== join(await realpath(stateRoot), "user")) {
                throw new MigrationError("legacy-is-link", `${userDirectory} 是链接。${FIX_LINK}`);
            }
            // 3. L 是链接。
            if (legacyKind === "link") throw new MigrationError("legacy-is-link", `${legacy} 是链接。${FIX_LINK}`);
            // 4. L 是普通文件：不是 bot 数据，不动。
            if (legacyKind === "file") {
                context.note("legacy-not-directory", {path: legacy});
                return;
            }
            // 5. L 是目录。空的 L 不是 bot 数据（升级后又启动过一次旧版，旧版 bots 插件激活时一定会建 user/bots），删掉它、按“L 不在”判；
            // `rmdir` 只在目录为空时成功，不会误删数据。上面的链接判定在前，免得删到链接那头的目录。
            if ((await readdir(legacy)).length === 0) {
                await rmdir(legacy);
                await finishWithoutLegacy(target, targetKind, context);
                return;
            }
            // L 有数据。N 是空目录时直接改名：POSIX 上目录改名对空目录是原子替换，不先删 N（删了再失败会留下第三种状态）。
            let targetIsEmpty = false;
            if (targetKind === "directory") targetIsEmpty = (await readdir(target)).length === 0;
            if (targetKind !== "missing" && !targetIsEmpty) throw new MigrationError("both-present", `${legacy} 与 ${target} 都有数据，两处都没动。自己判断留哪一份、合并或挪走另一份后重试`);
            await moveContainer(legacy, target, targetIsEmpty);
            // 6. 头像残留。
            await moveAvatarResidue(target, context);
        },
    };
}

/** `directory` 下第一个没被占用的名字：`base`，再依次 `base-2` 到 `base-9`；都被占用时 null。 */
async function freeName(directory: string, base: string): Promise<string | null> {
    for (let suffix = 1; suffix <= LAST_SUFFIX; suffix += 1) {
        const candidate = join(directory, suffix === 1 ? base : `${base}-${String(suffix)}`);
        // 目录改名会静默替换空目录，所以要先看有没有这个名字，不能靠 rename 失败来发现。
        if ((await kindOf(candidate)) === "missing") return candidate;
    }
    return null;
}

export const botsOutOfUser: StateMigration = createBotsOutOfUser();
