/**
 * 几个会话共用的根下，`write` 覆盖已有文件前的核对（docs/specs/agent/builtin-tools.md 输出 9 的例外，docs/specs/harness/host-kit.md
 * 输出 10 的 `sharedWrites`）：两个会话各有自己见过的内容。文件访问用本机参考实现。
 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {mkdir, readFile, rm, symlink, unlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {LogEvent, ToolContext, ToolResult, ToolSessionContext} from "../../kernel/contracts.js";
import {CompactionRestore} from "../compaction/index.js";
import type {ArtifactStore, SessionFiles} from "../files/index.js";
import {localFiles} from "../files/local.js";
import {builtinTools, SessionEditStores} from "./index.js";
import type {KitToolImplementation} from "./types.js";

type Args = Readonly<Record<string, unknown>>;

let root = "";
let home = "";
let files: SessionFiles;
let artifacts: ArtifactStore;
let stores: SessionEditStores;

beforeEach(async () => {
    root = await createTestTmpRoot("nb-harness-kit", "shared-writes");
    home = join(root, "work", "home");
    await mkdir(home, {recursive: true});
    await mkdir(join(root, "work", "other"));
    stores = new SessionEditStores();
    ({files, artifacts} = localFiles({
        roots: {work: join(root, "work")},
        aliases: {home: "work://home"},
        layout: {working: "home://", own: {roots: [], except: []}, autoWrites: [], confirmWrites: [], sharedWrites: ["home://"], shellEnv: {}, searchExcludes: () => []},
        writeAccess: (address) => (address.endsWith("/locked.md") ? "denied" : "allowed"),
        artifacts: "work://artifacts",
    }));
});
afterEach(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

interface Session {
    read(path: string): Promise<ToolResult>;
    write(path: string, content: string, using?: SessionFiles): Promise<ToolResult>;
    replace(path: string, from: string, to: string): Promise<ToolResult>;
    /** 会话关闭：它的工具都释放。 */
    close(): void;
}

/** 一个开着的会话：同内核，每个工具按会话建一次，直到关闭才释放。 */
function session(sessionId: string): Session {
    const tools = builtinTools({stores});
    const built = new Map<SessionFiles, Map<string, ReturnType<KitToolImplementation["create"]>>>();
    const run = async (tool: KitToolImplementation, name: string, args: Args, using: SessionFiles): Promise<ToolResult> => {
        const made = built.get(using) ?? new Map<string, ReturnType<KitToolImplementation["create"]>>();
        built.set(using, made);
        if (!made.has(name)) made.set(name, tool.create({sessionId, profile: "p"} as ToolSessionContext, {files: using, artifacts}));
        const result = await made.get(name)!.execute(args, {callId: "c-1", invocation: "c-1", signal: new AbortController().signal} as unknown as ToolContext);
        return typeof result === "string" ? {text: result} : result;
    };
    return {
        read: (path) => run(tools.read, "read", {path}, files),
        write: (path, content, using = files) => run(tools.write, "write", {path, content}, using),
        replace: (path, from, to) => run(tools.editReplace, "replace", {path, old_string: from, new_string: to}, files),
        close: () => {
            for (const made of built.values()) for (const tool of made.values()) tool.dispose?.();
            built.clear();
        },
    };
}

const onDisk = (name: string): Promise<string> => readFile(join(home, name), "utf8");
const ok = (result: ToolResult): void => expect(result.status).toBeUndefined();
const stale = (result: ToolResult): void => expect(result).toMatchObject({status: "error", code: "stale-write"});

describe("共用的根", () => {
    test("新建照常；接着覆盖自己写下的也照常", async () => {
        const a = session("a");
        ok(await a.write("home://新/x.md", "一"));
        ok(await a.write("work://home/新/x.md", "二"));
        expect(await onDisk("新/x.md")).toBe("二");
    });

    test("读过之后别的会话改了：不写，文件是那个会话写的样子；重读之后写成功", async () => {
        const a = session("a");
        const b = session("b");
        ok(await a.write("home://x.md", "一"));
        ok(await b.read("home://x.md"));
        ok(await a.write("home://x.md", "二"));
        const refused = await b.write("home://x.md", "三");
        stale(refused);
        expect(refused.text).toContain("在别处改过了");
        expect(await onDisk("x.md")).toBe("二");
        ok(await b.read("home://x.md"));
        ok(await b.write("home://x.md", "三"));
        expect(await onDisk("x.md")).toBe("三");
        // 轮到先写的那个会话过时了。
        stale(await a.write("home://x.md", "四"));
    });

    test("没有经工具的改动（编辑器、shell）同样算改过；没读过的不让盖", async () => {
        await writeFile(join(home, "x.md"), "原来");
        const a = session("a");
        const refused = await a.write("home://x.md", "新");
        stale(refused);
        expect(refused.text).toContain("还没读过");
        ok(await a.read("home://x.md"));
        await writeFile(join(home, "x.md"), "用户改的");
        stale(await a.write("home://x.md", "新"));
        expect(await onDisk("x.md")).toBe("用户改的");
    });

    test("按真实位置判：从外面的链接写进来的核对，链接到外面的不核对", async () => {
        await writeFile(join(home, "x.md"), "原来");
        await writeFile(join(root, "work/other/y.md"), "外面");
        await symlink(join(home, "x.md"), join(root, "work/other/in.md"));
        await symlink(join(root, "work/other/y.md"), join(home, "out.md"));
        const a = session("a");
        stale(await a.write("work://other/in.md", "新"));
        expect(await onDisk("x.md")).toBe("原来");
        ok(await a.write("home://out.md", "新"));
        ok(await a.write("work://other/y.md", "再新"));
        // 经链接读到的就是那个文件。
        ok(await a.read("work://other/in.md"));
        ok(await a.write("home://x.md", "新"));
    });

    test("edit 改的是见过的那一版，改完的算见过；改的不是，改完也不算", async () => {
        const a = session("a");
        const b = session("b");
        ok(await a.write("home://x.md", "甲\n乙\n"));
        ok(await a.replace("home://x.md", "甲", "子"));
        ok(await a.write("home://x.md", "子\n丑\n"));
        ok(await b.read("home://x.md"));
        ok(await a.write("home://x.md", "子\n丑\n寅\n"));
        ok(await b.replace("home://x.md", "子", "卯"));
        stale(await b.write("home://x.md", "只剩这一行"));
        expect(await onDisk("x.md")).toBe("卯\n丑\n寅\n");
    });

    test("读过之后文件没了：照常新建", async () => {
        await writeFile(join(home, "x.md"), "原来");
        const a = session("a");
        ok(await a.read("home://x.md"));
        await unlink(join(home, "x.md"));
        ok(await a.write("home://x.md", "新"));
        expect(await onDisk("x.md")).toBe("新");
    });

    test("核对之后、写入之前又被改了，或被别人先建出来：都不写", async () => {
        const a = session("a");
        /** 写入开始的那一刻别处先写了一次。 */
        const racing = (name: string): SessionFiles => ({...files, call: (call, info) => {
            const inner = files.call(call, info);
            return {read: inner.read, write: async (...args) => {
                await writeFile(join(home, name), "抢先");
                return inner.write(...args);
            }};
        }});
        ok(await a.write("home://x.md", "一"));
        stale(await a.write("home://x.md", "二", racing("x.md")));
        expect(await onDisk("x.md")).toBe("抢先");
        stale(await a.write("home://new.md", "一", racing("new.md")));
        expect(await onDisk("new.md")).toBe("抢先");
    });

    test("会话关闭之后之前读过的不算", async () => {
        await writeFile(join(home, "x.md"), "原来");
        const a = session("a");
        ok(await a.read("home://x.md"));
        a.close();
        stale(await session("a").write("home://x.md", "新"));
    });

    test("压缩之后放回来的算见过", async () => {
        await writeFile(join(home, "x.md"), "原来");
        const context = {sessionId: "a", profile: "p"} as ToolSessionContext;
        const restore = new CompactionRestore({files: () => files, editStores: stores, tools: {read: "kit.read", write: "kit.write", edits: [], search: [], shell: "kit.shell"}, planOf: () => null, logOf: () => null, report: () => undefined});
        const events = [
            {type: "toolStarted", data: {callId: "c", tool: "kit.read", args: {path: "home://x.md"}}},
            {type: "toolResult", data: {callId: "c", status: "ok"}},
        ] as unknown as LogEvent[];
        const {notices} = await restore.run(context, {signal: new AbortController().signal, method: "summary", replacement: "摘要", path: events, contextWindow: 200_000, kept: () => false});
        expect(notices.join("\n")).toContain("原来");
        ok(await session("a").write("home://x.md", "新"));
    });

    test("不让写的位置得它自己的码，不叫模型先去读", async () => {
        await writeFile(join(home, "locked.md"), "原来");
        expect(await session("a").write("home://locked.md", "新")).toMatchObject({status: "error", code: "permission-denied"});
    });
});

test("不在共用的根下的照旧整份覆盖、不核对", async () => {
    await writeFile(join(root, "work/other/y.md"), "原来");
    ok(await session("a").write("work://other/y.md", "新"));
    expect(await readFile(join(root, "work/other/y.md"), "utf8")).toBe("新");
});
