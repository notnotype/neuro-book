/**
 * 文件工具收本机绝对路径（docs/specs/agent/builtin-tools.md 输出 1、10）：宿主的文件访问收它时，五个工具与资源地址一样用；
 * 模型写的、结果里的都是同一个绝对路径。
 */

import {afterEach, beforeEach, expect, test} from "bun:test";
import {mkdir, readFile, realpath, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {ToolContext, ToolResult, ToolSessionContext} from "../../kernel/contracts.js";
import {localPaths} from "../files/absolute.js";
import {localFiles} from "../files/local.js";
import type {LocalFiles} from "../files/local.js";
import {builtinTools, previewChanges, SessionEditStores} from "./index.js";
import type {BuiltinToolName} from "./index.js";

let root = "";
let code = "";
let host: LocalFiles;
let stores: SessionEditStores;
const context = {sessionId: "s-1", profile: "p"} as ToolSessionContext;

beforeEach(async () => {
    root = await realpath(await createTestTmpRoot("nb-harness-kit", "tools-local-paths"));
    code = join(root, "code");
    await mkdir(code);
    await mkdir(join(root, "work"));
    stores = new SessionEditStores();
    host = localFiles({
        roots: {work: join(root, "work")},
        layout: {working: "work://", own: {roots: [], except: []}, autoWrites: [], confirmWrites: [], shellEnv: {}, searchExcludes: () => []},
        writeAccess: () => "allowed",
        artifacts: "work://artifacts",
        localPaths: localPaths(),
    });
});
afterEach(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

async function call(tool: BuiltinToolName, args: Readonly<Record<string, unknown>>): Promise<ToolResult> {
    const result = await builtinTools({stores})[tool].create(context, host).execute(args, {callId: "c-1", signal: new AbortController().signal} as unknown as ToolContext);
    return typeof result === "string" ? {text: result} : result;
}
const tagOf = (text: string): string => /#([0-9A-F]{4})\]/u.exec(text)?.[1] ?? "";

test("write、read、edit 两种写法、grep、glob 都收绝对路径，结果写同一个路径", async () => {
    const file = join(code, "src", "a.ts");
    const written = await call("write", {path: file, content: "const a = 1;\nconst b = 2;\n"});
    expect(written.text).toContain(`[${file}#`);
    expect(written.details).toEqual({files: [{address: file, status: "written"}]});
    const read = await call("read", {path: file});
    expect(read.text).toContain("const a = 1;");
    const edited = await call("edit", {input: `[${file}#${tagOf(read.text)}]\nPUT 2.=2:\n+const b = 3;\n`});
    expect([edited.status, edited.details]).toEqual([undefined, {mode: "hashline", files: [{address: file, status: "written"}]}]);
    expect(edited.text).toContain(`[${file}#`);
    // 接着用结果里的行锚再改一次：写法对得上。
    expect((await call("edit", {input: `[${file}#${tagOf(edited.text)}]\nPUT 1.=1:\n+const a = 0;\n`})).status).toBeUndefined();
    expect((await call("editReplace", {path: file, old_string: "const b = 3;", new_string: "const b = 4;"})).status).toBeUndefined();
    expect(await readFile(file, "utf8")).toBe("const a = 0;\nconst b = 4;\n");
    expect((await call("grep", {pattern: "const b", path: code})).text).toBe(`${file}\n2:const b = 4;`);
    expect((await call("glob", {pattern: "**/*.ts", path: code})).text).toBe(file);
    expect((await call("read", {path: code})).text).toBe(`${join(code, "src")}/`);
});

test("经目录链接写的绝对路径：read 给的行锚 edit 认得，结果仍是模型写的那个路径", async () => {
    await writeFile(join(code, "a.ts"), "一\n");
    await symlink(code, join(root, "link"));
    const file = join(root, "link", "a.ts");
    const edited = await call("edit", {input: `[${file}#${tagOf((await call("read", {path: file})).text)}]\nPUT 1.=1:\n+二\n`});
    expect([edited.status, edited.details]).toEqual([undefined, {mode: "hashline", files: [{address: file, status: "written"}]}]);
    expect(await readFile(join(code, "a.ts"), "utf8")).toBe("二\n");
});

test("edit 仍不新建、不删除；相对路径与 ~ 照旧拒绝", async () => {
    const file = join(code, "a.ts");
    expect(await call("editReplace", {path: file, old_string: "a", new_string: "b"})).toMatchObject({status: "error", code: "not-found"});
    await writeFile(file, "a\n");
    expect(await call("edit", {input: `[${file}#${tagOf((await call("read", {path: file})).text)}]\nREM\n`})).toMatchObject({code: "unsupported-capability"});
    for (const path of ["a.ts", "../code/a.ts", "~/a.ts"]) expect(await call("editReplace", {path, old_string: "a", new_string: "b"})).toMatchObject({status: "error", code: "invalid-address"});
    expect(await readFile(file, "utf8")).toBe("a\n");
});

test("审批预览算得出绝对路径上的改动", async () => {
    const file = join(code, "a.ts");
    await writeFile(file, "旧\n");
    const preview = await previewChanges("replace", {path: file, old_string: "旧", new_string: "新"}, host.files, stores, "s-1", new AbortController().signal);
    expect(JSON.stringify(preview)).toContain(file);
    expect(JSON.stringify(preview)).toContain("新");
    expect(await readFile(file, "utf8")).toBe("旧\n");
});
