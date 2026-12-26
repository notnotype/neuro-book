/**
 * 本机绝对路径的读写（docs/specs/harness/host-kit.md 输出 15），以及本机参考实现收与不收绝对路径。工具经它读写见 `tools/local-paths.test.ts`。
 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {chmod, lstat, mkdir, readdir, readFile, rm, stat, symlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {expandLocalPath, localPaths} from "./absolute.js";
import {isLocalPath} from "./index.js";
import {localFiles} from "./local.js";

const LAYOUT = {working: "work://", own: {roots: [], except: []}, autoWrites: [], confirmWrites: [], shellEnv: {}, searchExcludes: () => []};
const posix = process.platform !== "win32";

let root = "";
beforeEach(async () => {
    // 临时根里有清理用的标记文件，列目录的断言在它下面的空目录里做。
    root = join(await createTestTmpRoot("nb-harness-kit", "local-paths"), "root");
    await mkdir(root);
});
afterEach(async () => {
    if (root !== "") await rm(dirname(root), {recursive: true, force: true});
});

const code = (result: {readonly ok: boolean; readonly code?: string}): string => (result.ok ? "ok" : result.code!);

describe("本机绝对路径", () => {
    test("认得出 POSIX、盘符与 UNC；资源地址、相对路径与 ~ 不是", () => {
        for (const path of ["/", "/a", "C:\\a", "c:/a", "\\\\server\\share"]) expect([path, isLocalPath(path)]).toEqual([path, true]);
        for (const path of ["project://a", "a/b", "./a", "~/a", "C:a", ""]) expect([path, isLocalPath(path)]).toEqual([path, false]);
    });

    test.if(posix)("规范化：去掉点段、重复与结尾的分隔符，再展开一次不变；别的平台的写法拒绝", () => {
        expect(expandLocalPath("/a//b/../c/./d/")).toEqual({ok: true, address: "/a/c/d"});
        expect(expandLocalPath("/a/c/d")).toEqual({ok: true, address: "/a/c/d"});
        expect(expandLocalPath("/")).toEqual({ok: true, address: "/"});
        expect(expandLocalPath("C:\\a")).toMatchObject({ok: false, code: "invalid-address"});
    });

    test("写：新建要 createParents；基线与 absent 不符为 conflict；目录、上级是文件各得自己的码", async () => {
        const local = localPaths();
        const file = join(root, "新", "a.ts");
        expect(code(await local.write(file, "一", {expect: "any"}))).toBe("not-found");
        const created = await local.write(file, "一", {expect: "absent", createParents: true});
        expect(await readFile(file, "utf8")).toBe("一");
        expect(code(await local.write(file, "二", {expect: "absent"}))).toBe("conflict");
        expect(created.ok && (await local.write(file, "二", {expect: created.value.baseline})).ok).toBe(true);
        expect(created.ok && code(await local.write(file, "三", {expect: created.value.baseline}))).toBe("conflict");
        expect(await readFile(file, "utf8")).toBe("二");
        expect(code(await local.write(join(root, "新"), "x", {expect: "any"}))).toBe("not-a-file");
        expect(code(await local.write(join(file, "b"), "x", {expect: "any", createParents: true}))).toBe("not-a-directory");
        // 没有留下临时文件。
        expect(await readdir(join(root, "新"))).toEqual(["a.ts"]);
    });

    test.if(posix)("写保留可执行位与链接本身；断开的链接不写；只读的文件不写；设备不被换成文件", async () => {
        const local = localPaths();
        const script = join(root, "run.sh");
        await writeFile(script, "echo 1");
        await chmod(script, 0o755);
        const link = join(root, "link.sh");
        await symlink(script, link);
        expect((await local.write(link, "echo 2", {expect: "any"})).ok).toBe(true);
        expect([await readFile(script, "utf8"), (await stat(script)).mode & 0o777, (await lstat(link)).isSymbolicLink()]).toEqual(["echo 2", 0o755, true]);
        await symlink(join(root, "没有"), join(root, "dangling"));
        expect(code(await local.write(join(root, "dangling"), "x", {expect: "any"}))).toBe("not-found");
        expect(code(await local.write("/dev/null", "x", {expect: "any"}))).toBe("not-a-file");
        if (process.getuid?.() !== 0) {
            await chmod(script, 0o444);
            expect(code(await local.write(script, "echo 3", {expect: "any"}))).toBe("permission-denied");
        }
    });

    test("取消之后不写，原文件不动", async () => {
        const file = join(root, "a.md");
        await writeFile(file, "原");
        expect(code(await localPaths().write(file, "新", {expect: "any", signal: AbortSignal.abort()}))).toBe("cancelled");
        expect([await readFile(file, "utf8"), await readdir(root)]).toEqual(["原", ["a.md"]]);
    });

    test("保护按真实位置判：经链接绕进去、要新建的文件都拦，读与写分开给", async () => {
        const secret = join(root, "book", ".nbook");
        await mkdir(secret, {recursive: true});
        await writeFile(join(secret, "world.db"), "数据");
        await symlink(secret, join(root, "alias"));
        const seen: string[] = [];
        const local = localPaths({guard: async (real, _address, access) => {
            seen.push(access);
            return real.startsWith(secret) ? {ok: false, code: "protected-path", detail: "控制目录"} : null;
        }});
        expect(code(await local.write(join(root, "alias", "world.db"), "x", {expect: "any"}))).toBe("protected-path");
        expect(code(await local.write(join(root, "alias", "深", "new"), "x", {expect: "any", createParents: true}))).toBe("protected-path");
        expect(code(await local.read(join(root, "alias", "world.db")))).toBe("protected-path");
        expect(seen).toEqual(["write", "write", "read"]);
        expect([await readFile(join(secret, "world.db"), "utf8"), await readdir(secret)]).toEqual(["数据", ["world.db"]]);
    });
});

describe("本机参考实现", () => {
    test("给了 localPaths 才收绝对路径，不给时读写都是 invalid-address；资源地址不受影响", async () => {
        const work = join(root, "work");
        await mkdir(work);
        const outside = join(root, "a.md");
        await writeFile(outside, "外面");
        const base = {roots: {work}, layout: LAYOUT, writeAccess: () => "allowed" as const, artifacts: "work://artifacts"};
        const closed = localFiles(base).files;
        expect([code(closed.expand(outside)), code(await closed.read(outside)), code(await closed.write(outside, "x", {expect: "any"}))]).toEqual(["invalid-address", "invalid-address", "invalid-address"]);
        const {files} = localFiles({...base, localPaths: localPaths()});
        expect(files.expand(outside)).toEqual({ok: true, address: outside.replaceAll("\\", "/")});
        expect((await files.call({invocation: "c", signal: new AbortController().signal}).write(outside, "改", {expect: "any"})).ok).toBe(true);
        expect(await readFile(outside, "utf8")).toBe("改");
        expect(await files.list(root)).toMatchObject({ok: true, value: {entries: [{name: "a.md", kind: "file"}, {name: "work", kind: "directory"}]}});
        expect((await files.write("work://b.md", "里面", {expect: "absent"})).ok).toBe(true);
    });
});
