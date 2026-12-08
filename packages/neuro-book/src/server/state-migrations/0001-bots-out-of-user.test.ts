/**
 * 迁移 0001（docs/specs/runtime/state-migrations.md 输出 10、11、验收 5、7）：真实临时状态根上手造旧布局，
 * 经迁移的 `run` 或运行器跑，断言目录树（存在性、类型、权限、字节）。Windows 上的重试用注入的 `rename`、`sleep`、
 * 平台与时钟模拟；其余都走真实文件系统。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {chmod, lstat, mkdir, readdir, readFile, readlink, rename as realRename, rm, symlink, writeFile} from "node:fs/promises";
import {join, relative} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {botsOutOfUser, createBotsOutOfUser} from "./0001-bots-out-of-user";
import type {BotsOutOfUserDeps} from "./0001-bots-out-of-user";
import {migrateStateRoot, MigrationError} from "./runner";
import {STATE_MIGRATIONS} from "./migrations";

const ID = "0001-bots-out-of-user";
let tmp = "";
let sequence = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-state-migrations", "0001");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 一个新的状态根，旁边另有一个“外面”的目录（链接指向它）。 */
async function nextRoot(): Promise<{readonly root: string; readonly outside: string}> {
    sequence += 1;
    const base = join(tmp, `case-${String(sequence)}`);
    const root = join(base, "state");
    const outside = join(base, "outside");
    await mkdir(root, {recursive: true});
    await mkdir(outside, {recursive: true});
    return {root, outside};
}

/** 按 `路径: 内容` 写文件，路径以 `/` 结尾的建目录。 */
async function lay(root: string, files: Readonly<Record<string, string>>): Promise<void> {
    for (const [path, text] of Object.entries(files)) {
        if (path.endsWith("/")) await mkdir(join(root, path), {recursive: true});
        else {
            await mkdir(join(root, path, ".."), {recursive: true});
            await writeFile(join(root, path), text);
        }
    }
}

/** 目录树的快照：相对路径、类型、权限位、文件字节、链接目标。 */
async function snapshot(root: string): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    async function visit(path: string): Promise<void> {
        const stat = await lstat(path);
        const key = relative(root, path) || ".";
        const mode = (stat.mode & 0o777).toString(8);
        if (stat.isSymbolicLink()) result[key] = `link ${mode} -> ${await readlink(path)}`;
        else if (stat.isDirectory()) {
            result[key] = `dir ${mode}`;
            for (const name of (await readdir(path)).sort()) await visit(join(path, name));
        } else result[key] = `file ${mode} ${(await readFile(path)).toString("base64")}`;
    }
    await visit(root);
    return result;
}

async function kindOf(path: string): Promise<"dir" | "file" | "link" | null> {
    try {
        const stat = await lstat(path);
        return stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "dir" : "file";
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
    }
}

interface Notes {
    readonly event: string;
    readonly fields: Readonly<Record<string, unknown>>;
}

/** 直接跑一条迁移，交回成功时记下的 note，或失败时的 `MigrationError`。 */
async function run(root: string, deps?: Partial<BotsOutOfUserDeps>): Promise<{readonly notes: Notes[]; readonly error: MigrationError | null}> {
    const notes: Notes[] = [];
    const migration = deps === undefined ? botsOutOfUser : createBotsOutOfUser(deps);
    try {
        await migration.run({stateRoot: root, note: (event, fields) => notes.push({event, fields})});
    } catch (error) {
        if (error instanceof MigrationError) return {notes, error};
        throw error;
    }
    return {notes, error: null};
}

const errorWith = (code: string): Error => Object.assign(new Error(`${code} 模拟`), {code});

/** 旧布局：一个缺省 bot、各种随目录走的内部文件。 */
const OLD_LAYOUT: Readonly<Record<string, string>> = {
    "user/bots/lyra/.created.json": "{\"format\":1}",
    "user/bots/lyra/persona.md": "旧版人设",
    "user/bots/lyra/memory/a.md": "记忆 a",
    "user/bots/lyra/avatar.webp": "RIFF-webp",
    "user/bots/.staging-x/.created.json": "{}",
    "user/bots/.upload-y": "半个头像",
    "user/bots/.removed-nova/.removed.json": "{\"removed\":1}",
    "user/bots/.removed-nova/persona.md": "墓碑里的人设",
    "user/skills/keep.md": "别的目录",
};

describe("0001 的判定顺序（Spec 输出 10）", () => {
    it("1：L 与 N 都不在（全新状态根）：什么都不做", async () => {
        const {root} = await nextRoot();
        const before = await snapshot(root);
        expect(await run(root)).toEqual({notes: [], error: null});
        expect(await snapshot(root)).toEqual(before);
        await lay(root, {"user/skills/keep.md": "x"});
        const withUser = await snapshot(root);
        expect((await run(root)).error).toBeNull();
        expect(await snapshot(root)).toEqual(withUser);
    });

    it("1：L 不在、N 是普通文件、链接或悬空链接：target-not-directory，现场不变", async () => {
        for (const make of [
            async (root: string, outside: string) => writeFile(join(root, "bots"), "我是文件"),
            async (root: string, outside: string) => symlink(outside, join(root, "bots"), "dir"),
            async (root: string) => symlink(join(root, "nowhere"), join(root, "bots")),
        ]) {
            const {root, outside} = await nextRoot();
            await lay(root, {"user/skills/keep.md": "x"});
            await writeFile(join(outside, "bot.txt"), "外面的");
            await make(root, outside);
            const before = [await snapshot(root), await snapshot(outside)];
            const {error} = await run(root);
            expect(error?.code).toBe("target-not-directory");
            expect([await snapshot(root), await snapshot(outside)]).toEqual(before);
        }
    });

    it("1：L 不在、N 是真实目录：不搬，只做头像残留一步", async () => {
        const {root} = await nextRoot();
        await lay(root, {"bots/lyra/persona.md": "新位置的人设", "bots/lyra/avatar-user.png/inside.txt": "残留"});
        const {error, notes} = await run(root);
        expect(error).toBeNull();
        expect(await kindOf(join(root, "bots", "lyra", "avatar-user.png"))).toBeNull();
        expect(await readFile(join(root, "bots", "lyra", "avatar-user-png.moved", "inside.txt"), "utf8")).toBe("残留");
        expect(notes.map((note) => note.event)).toEqual(["avatar-dir-moved"]);
    });

    it("2：user 是同盘符号链接（里面有 bots）：legacy-is-link，两处原样，外面的 bots 没被搬走", async () => {
        const {root, outside} = await nextRoot();
        await lay(outside, {"bots/lyra/persona.md": "同步盘里的人设"});
        await symlink(outside, join(root, "user"), "dir");
        const before = [await snapshot(root), await snapshot(outside)];
        const {error} = await run(root);
        expect(error?.code).toBe("legacy-is-link");
        expect([await snapshot(root), await snapshot(outside)]).toEqual(before);
        expect(await kindOf(join(root, "bots"))).toBeNull();
    });

    it("3：user/bots 是符号链接（有效或悬空）：legacy-is-link，现场不变", async () => {
        for (const target of ["valid", "dangling"] as const) {
            const {root, outside} = await nextRoot();
            await lay(root, {"user/skills/keep.md": "x"});
            await lay(outside, {"lyra/persona.md": "外面的"});
            await symlink(target === "valid" ? outside : join(root, "nowhere"), join(root, "user", "bots"), "dir");
            const before = [await snapshot(root), await snapshot(outside)];
            expect((await run(root)).error?.code).toBe("legacy-is-link");
            expect([await snapshot(root), await snapshot(outside)]).toEqual(before);
        }
    });

    it("4：user/bots 是普通文件：不动，记一条留下的数据，迁移算完成", async () => {
        const {root} = await nextRoot();
        await lay(root, {"user/bots": "我不是目录"});
        const before = await snapshot(root);
        const {error, notes} = await run(root);
        expect(error).toBeNull();
        expect(notes).toEqual([{event: "legacy-not-directory", fields: {path: join(root, "user", "bots")}}]);
        expect(await snapshot(root)).toEqual(before);
    });

    it("5：N 不在：整个目录一次搬过去，各 bot、暂存、墓碑、删除标记与头像的名字和字节都不变，别的目录不动", async () => {
        const {root} = await nextRoot();
        await lay(root, OLD_LAYOUT);
        const before = await snapshot(root);
        const {error, notes} = await run(root);
        expect(error).toBeNull();
        expect(notes).toEqual([]);
        expect(await kindOf(join(root, "user", "bots"))).toBeNull();
        // 只有路径前缀从 user/bots 变成 bots，类型、权限位与字节都与搬之前相同。
        const moved = Object.fromEntries(Object.entries(before).map(([path, value]) => [path.replace(/^user\/bots/u, "bots"), value]));
        expect(await snapshot(root)).toEqual(moved);
    });

    it.skipIf(process.platform === "win32")("5：N 是空目录：POSIX 上直接改名替换，N 的内容是原来 L 的", async () => {
        const {root} = await nextRoot();
        await lay(root, {...OLD_LAYOUT, "bots/": ""});
        const {error} = await run(root);
        expect(error).toBeNull();
        expect(await kindOf(join(root, "user", "bots"))).toBeNull();
        expect(await readFile(join(root, "bots", "lyra", "persona.md"), "utf8")).toBe("旧版人设");
    });

    it("5：N 是非空目录、普通文件或链接：both-present，两处现场不变", async () => {
        for (const make of [
            async (root: string) => lay(root, {"bots/other/persona.md": "新位置也有数据"}),
            async (root: string) => writeFile(join(root, "bots"), "文件"),
            async (root: string) => symlink(join(root, "user"), join(root, "bots"), "dir"),
        ]) {
            const {root} = await nextRoot();
            await lay(root, OLD_LAYOUT);
            await make(root);
            const before = await snapshot(root);
            const {error} = await run(root);
            expect(error?.code).toBe("both-present");
            expect(await snapshot(root)).toEqual(before);
        }
    });
});

describe("0001 的 L 是空目录（装回旧版本再升级：旧版 bots 插件激活时必建 user/bots）", () => {
    it("5：L 是空目录、N 有数据：删掉空的 L 当作来源不在，N 原样、迁移算完成；头像残留照样处理", async () => {
        const {root} = await nextRoot();
        await lay(root, {"user/bots/": "", "user/skills/keep.md": "别的目录", "bots/lyra/persona.md": "新位置的人设", "bots/lyra/avatar-user.png/inside.txt": "残留"});
        const {error, notes} = await run(root);
        expect(error).toBeNull();
        expect(await kindOf(join(root, "user", "bots"))).toBeNull();
        expect(await readFile(join(root, "user", "skills", "keep.md"), "utf8")).toBe("别的目录");
        expect(await readFile(join(root, "bots", "lyra", "persona.md"), "utf8")).toBe("新位置的人设");
        expect(await readFile(join(root, "bots", "lyra", "avatar-user-png.moved", "inside.txt"), "utf8")).toBe("残留");
        expect(notes.map((note) => note.event)).toEqual(["avatar-dir-moved"]);
    });

    it("5：L 是空目录、N 不在：删掉空的 L，什么别的都不做", async () => {
        const {root} = await nextRoot();
        await lay(root, {"user/bots/": "", "user/skills/keep.md": "别的目录"});
        expect(await run(root)).toEqual({notes: [], error: null});
        expect(await kindOf(join(root, "user", "bots"))).toBeNull();
        expect(await kindOf(join(root, "user", "skills", "keep.md"))).toBe("file");
    });

    it("5：L 是空目录、N 是文件：删掉空的 L 之后按“L 不在”判，target-not-directory", async () => {
        const {root} = await nextRoot();
        await lay(root, {"user/bots/": ""});
        await writeFile(join(root, "bots"), "我是文件");
        expect((await run(root)).error?.code).toBe("target-not-directory");
        expect(await readFile(join(root, "bots"), "utf8")).toBe("我是文件");
    });

    it("2：user 是链接、链接那头有空的 bots：legacy-is-link，不去删外面的目录", async () => {
        const {root, outside} = await nextRoot();
        await lay(outside, {"bots/": ""});
        await symlink(outside, join(root, "user"), "dir");
        await lay(root, {"bots/other/persona.md": "新位置的人设"});
        const before = [await snapshot(root), await snapshot(outside)];
        expect((await run(root)).error?.code).toBe("legacy-is-link");
        expect([await snapshot(root), await snapshot(outside)]).toEqual(before);
    });

    it("L 与 N 都有数据仍是 both-present，说明写的是两处都有数据；L 里只有一个空的 bot 目录也算有数据", async () => {
        const {root} = await nextRoot();
        await lay(root, {"user/bots/lyra/": "", "bots/other/persona.md": "新位置的人设"});
        const before = await snapshot(root);
        const {error} = await run(root);
        expect(error?.code).toBe("both-present");
        expect(error?.detail).toContain("都有数据");
        expect(await snapshot(root)).toEqual(before);
    });
});

describe("0001 改名失败（Spec 输出 10“改名失败”、验收 7）", () => {
    /** 注入的改名：前 `failures` 次抛 `code`，之后调真实的 rename。 */
    function flaky(code: string, failures: number) {
        const calls: Array<[string, string]> = [];
        return {
            calls,
            rename: async (from: string, to: string): Promise<void> => {
                calls.push([from, to]);
                if (calls.length <= failures) throw errorWith(code);
                await realRename(from, to);
            },
        };
    }
    /** 注入的睡眠与时钟：睡多久时钟就走多久，不真等。 */
    function virtualTime() {
        let now = 0;
        const slept: number[] = [];
        return {slept, sleep: async (ms: number): Promise<void> => {
            slept.push(ms);
            now += ms;
        }, clock: () => now};
    }

    for (const code of ["EBUSY", "EPERM", "EACCES"]) {
        it(`win32 上 ${code} 前几次抛、之后成功：退避重试后搬成功`, async () => {
            const {root} = await nextRoot();
            await lay(root, OLD_LAYOUT);
            const rename = flaky(code, 3);
            const time = virtualTime();
            const {error} = await run(root, {platform: "win32", rename: rename.rename, sleep: time.sleep, clock: time.clock});
            expect(error).toBeNull();
            expect(rename.calls).toHaveLength(4);
            expect(time.slept).toHaveLength(3);
            expect(await readFile(join(root, "bots", "lyra", "persona.md"), "utf8")).toBe("旧版人设");
            expect(await kindOf(join(root, "user", "bots"))).toBeNull();
        });
    }

    it("win32 上 EBUSY 一直抛：总计等满 10 秒才报 rename-failed，说明写关掉占用的程序，现场不变", async () => {
        const {root} = await nextRoot();
        await lay(root, OLD_LAYOUT);
        const before = await snapshot(root);
        const rename = flaky("EBUSY", Number.POSITIVE_INFINITY);
        const time = virtualTime();
        const {error} = await run(root, {platform: "win32", rename: rename.rename, sleep: time.sleep, clock: time.clock});
        expect(error?.code).toBe("rename-failed");
        expect(error?.detail).toContain("关掉");
        expect(time.slept.reduce((sum, ms) => sum + ms, 0)).toBe(10_000);
        expect(rename.calls.length).toBeGreaterThan(3);
        expect(await snapshot(root)).toEqual(before);
    });

    it("win32 上别的错误码不重试；非 win32 上 EBUSY、EPERM 也不重试", async () => {
        for (const [platform, code] of [["win32", "EIO"], ["linux", "EBUSY"], ["darwin", "EPERM"]] as const) {
            const {root} = await nextRoot();
            await lay(root, OLD_LAYOUT);
            const before = await snapshot(root);
            const rename = flaky(code, Number.POSITIVE_INFINITY);
            const time = virtualTime();
            const {error} = await run(root, {platform, rename: rename.rename, sleep: time.sleep, clock: time.clock});
            expect(error?.code).toBe("rename-failed");
            expect(rename.calls).toHaveLength(1);
            expect(time.slept).toEqual([]);
            expect(await snapshot(root)).toEqual(before);
        }
    });

    it("EXDEV：rename-cross-device，任何平台都不重试、不退回逐个复制，现场不变", async () => {
        for (const platform of ["win32", "linux"] as const) {
            const {root} = await nextRoot();
            await lay(root, OLD_LAYOUT);
            const before = await snapshot(root);
            const rename = flaky("EXDEV", Number.POSITIVE_INFINITY);
            const time = virtualTime();
            const {error} = await run(root, {platform, rename: rename.rename, sleep: time.sleep, clock: time.clock});
            expect(error?.code).toBe("rename-cross-device");
            expect(rename.calls).toHaveLength(1);
            expect(time.slept).toEqual([]);
            expect(await snapshot(root)).toEqual(before);
        }
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("真实的权限失败（user 目录不可写）：rename-failed，两处的存在性、内容与权限都不变", async () => {
        const {root} = await nextRoot();
        await lay(root, OLD_LAYOUT);
        await chmod(join(root, "user"), 0o555);
        try {
            const before = await snapshot(root);
            const {error} = await run(root);
            expect(error?.code).toBe("rename-failed");
            expect(await snapshot(root)).toEqual(before);
        } finally {
            await chmod(join(root, "user"), 0o755);
        }
    });
});

describe("0001 的头像位置残留目录（Spec 输出 10 第 6 步）", () => {
    it("三种扩展名的目录各自改名成 avatar-user-<扩展名>.moved，里面的文件原样；真正的头像文件、预设头像与点开头的目录不动，每改一个记一条", async () => {
        const {root} = await nextRoot();
        await lay(root, {
            "user/bots/a/avatar-user.png/p.txt": "p",
            "user/bots/a/avatar-user.webp/w.txt": "w",
            "user/bots/a/avatar-user.jpg/j.txt": "j",
            "user/bots/a/avatar.webp": "预设头像",
            "user/bots/b/avatar-user.png": "真的头像文件",
            "user/bots/.removed-c/avatar-user.png/墓碑里.txt": "墓碑",
        });
        const {error, notes} = await run(root);
        expect(error).toBeNull();
        const a = join(root, "bots", "a");
        expect((await readdir(a)).sort()).toEqual(["avatar-user-jpg.moved", "avatar-user-png.moved", "avatar-user-webp.moved", "avatar.webp"]);
        expect(await readFile(join(a, "avatar-user-png.moved", "p.txt"), "utf8")).toBe("p");
        expect(await readFile(join(a, "avatar-user-webp.moved", "w.txt"), "utf8")).toBe("w");
        expect(await readFile(join(a, "avatar-user-jpg.moved", "j.txt"), "utf8")).toBe("j");
        expect(await readFile(join(root, "bots", "b", "avatar-user.png"), "utf8")).toBe("真的头像文件");
        expect(await kindOf(join(root, "bots", ".removed-c", "avatar-user.png"))).toBe("dir");
        expect(notes).toHaveLength(3);
        expect(notes.every((note) => note.event === "avatar-dir-moved")).toBe(true);
        expect(notes.map((note) => note.fields)).toContainEqual({from: join(a, "avatar-user.png"), to: join(a, "avatar-user-png.moved")});
    });

    it("目标名被占用时依次试 -2 到 -9：已有的不被覆盖（空目录也不被替换）", async () => {
        const {root} = await nextRoot();
        await lay(root, {
            "user/bots/a/avatar-user.png/mine.txt": "残留",
            "user/bots/a/avatar-user-png.moved/": "",
            "user/bots/a/avatar-user-png.moved-2/old.txt": "更早的",
        });
        const {error, notes} = await run(root);
        expect(error).toBeNull();
        const a = join(root, "bots", "a");
        expect(await readFile(join(a, "avatar-user-png.moved-3", "mine.txt"), "utf8")).toBe("残留");
        expect(await readdir(join(a, "avatar-user-png.moved"))).toEqual([]);
        expect(await readFile(join(a, "avatar-user-png.moved-2", "old.txt"), "utf8")).toBe("更早的");
        expect(notes).toEqual([{event: "avatar-dir-moved", fields: {from: join(a, "avatar-user.png"), to: join(a, "avatar-user-png.moved-3")}}]);
    });

    it("名字 -9 之前全被占用：不动残留目录，记一条留下的数据，迁移照样完成", async () => {
        const {root} = await nextRoot();
        const taken: Record<string, string> = {"user/bots/a/avatar-user.png/mine.txt": "残留", "user/bots/a/avatar-user-png.moved/": ""};
        for (let n = 2; n <= 9; n += 1) taken[`user/bots/a/avatar-user-png.moved-${String(n)}/`] = "";
        await lay(root, taken);
        const {error, notes} = await run(root);
        expect(error).toBeNull();
        const a = join(root, "bots", "a");
        expect(await readFile(join(a, "avatar-user.png", "mine.txt"), "utf8")).toBe("残留");
        expect(notes).toEqual([{event: "avatar-dir-occupied", fields: {path: join(a, "avatar-user.png")}}]);
    });

    it("bot 目录本身是符号链接：不跟，链接那头的残留目录不动", async () => {
        const {root, outside} = await nextRoot();
        await lay(outside, {"avatar-user.png/x.txt": "外面"});
        await lay(root, {"user/bots/keep/persona.md": "x"});
        await symlink(outside, join(root, "user", "bots", "linked"), "dir");
        const before = await snapshot(outside);
        expect((await run(root)).error).toBeNull();
        expect(await snapshot(outside)).toEqual(before);
    });
});

describe("0001 被杀之后重跑、跑两遍", () => {
    it("改名之后、处理头像目录之前被杀（先手工改名）：重跑时 L 不在、N 是目录，残留目录照样改名", async () => {
        const {root} = await nextRoot();
        await lay(root, {...OLD_LAYOUT, "user/bots/lyra/avatar-user.png/inside.txt": "残留"});
        await realRename(join(root, "user", "bots"), join(root, "bots"));
        const {error} = await run(root);
        expect(error).toBeNull();
        expect(await readFile(join(root, "bots", "lyra", "avatar-user-png.moved", "inside.txt"), "utf8")).toBe("残留");
        expect(await readFile(join(root, "bots", "lyra", "persona.md"), "utf8")).toBe("旧版人设");
    });

    it("跑两遍：第二遍不改一个字节、也不再记留下的数据", async () => {
        const {root} = await nextRoot();
        await lay(root, {...OLD_LAYOUT, "user/bots/lyra/avatar-user.png/inside.txt": "残留"});
        expect((await run(root)).error).toBeNull();
        const once = await snapshot(root);
        expect(await run(root)).toEqual({notes: [], error: null});
        expect(await snapshot(root)).toEqual(once);
    });
});

describe("0001 在清单里经运行器跑", () => {
    const VERSION = "9.9.9";
    const run1 = (root: string) => migrateStateRoot({stateRoot: root, version: VERSION, report: () => undefined});

    it("产品清单的第一条就是它", () => {
        expect(STATE_MIGRATIONS[0]?.id).toBe(ID);
    });

    it("旧布局：账本 applied、数据搬过去；再启动一次账本、日志与数据一个字节都不变", async () => {
        const {root} = await nextRoot();
        await lay(root, {...OLD_LAYOUT, "user/bots/lyra/avatar-user.png/inside.txt": "残留"});
        const first = await run1(root);
        expect(first).toMatchObject({ok: true, applied: expect.arrayContaining([ID])});
        const ledger = JSON.parse(await readFile(join(root, "state-migrations.json"), "utf8")) as {migrations: Array<{id: string; state: string}>};
        expect(ledger.migrations.map(({id, state}) => ({id, state}))).toEqual([{id: ID, state: "applied"}, {id: "0002-plugin-registry-origin", state: "applied"}]);
        expect(await kindOf(join(root, "user", "bots"))).toBeNull();
        const once = await snapshot(root);
        expect(await run1(root)).toMatchObject({ok: true, applied: []});
        expect(await snapshot(root)).toEqual(once);
    });

    it("全新状态根：账本里是 applied，没有 bots 也没有 user/bots", async () => {
        const {root} = await nextRoot();
        expect(await run1(root)).toMatchObject({ok: true, applied: expect.arrayContaining([ID])});
        expect(await kindOf(join(root, "bots"))).toBeNull();
        expect(await kindOf(join(root, "user"))).toBeNull();
    });

    it("两处都有数据：失败 both-present，账本里是 running，两处现场不变；挪走一边后再跑成功", async () => {
        const {root} = await nextRoot();
        await lay(root, {...OLD_LAYOUT, "bots/other/persona.md": "新位置的"});
        const before = await snapshot(join(root, "user"));
        const beforeBots = await snapshot(join(root, "bots"));
        const failed = await run1(root);
        expect(failed).toMatchObject({ok: false, reason: "failed", migration: ID, code: "both-present"});
        const ledger = JSON.parse(await readFile(join(root, "state-migrations.json"), "utf8")) as {migrations: Array<{id: string; state: string}>};
        expect(ledger.migrations.map(({id, state}) => ({id, state}))).toEqual([{id: ID, state: "running"}]);
        expect(await snapshot(join(root, "user"))).toEqual(before);
        expect(await snapshot(join(root, "bots"))).toEqual(beforeBots);
        await rm(join(root, "bots"), {recursive: true});
        expect(await run1(root)).toMatchObject({ok: true, applied: expect.arrayContaining([ID])});
        expect(await readFile(join(root, "bots", "lyra", "persona.md"), "utf8")).toBe("旧版人设");
    });

    it("账本里是 running、目录已改过名而残留目录没处理（被杀的现场）：再跑收敛", async () => {
        const {root} = await nextRoot();
        await lay(root, {"user/bots/lyra/avatar-user.png/inside.txt": "残留"});
        await realRename(join(root, "user", "bots"), join(root, "bots"));
        await writeFile(join(root, "state-migrations.json"), `${JSON.stringify({schema: 1, writtenBy: VERSION, migrations: [{id: ID, state: "running", version: VERSION, at: "2026-12-07T00:00:00.000Z"}]})}\n`);
        expect(await run1(root)).toMatchObject({ok: true, applied: expect.arrayContaining([ID])});
        expect(await readFile(join(root, "bots", "lyra", "avatar-user-png.moved", "inside.txt"), "utf8")).toBe("残留");
        expect(await kindOf(join(root, "bots", "lyra", "avatar-user.png"))).toBeNull();
    });
});
