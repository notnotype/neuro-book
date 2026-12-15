/**
 * `findProject`（docs/specs/runtime/projects.md 输出 25）：真实临时目录与真实登记表。同一本作品的各种写法（id、短名、登记的路径、
 * 里面的子目录、符号链接、末尾分隔符、`~`）找到同一条记录；没登记的路径与相对路径找不到。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, symlink} from "node:fs/promises";
import {join, sep} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {findProject, pathReference} from "./find";
import {createProjectRegistry} from "./registry";

let tmp = "";
let counter = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-projects", "find-project");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 每个用例一个独立的工作区：状态根、主目录与若干已登记的作品目录；`records` 取自真实登记表。 */
async function world(names: readonly string[]) {
    counter += 1;
    const root = join(tmp, `case-${String(counter)}`);
    const home = join(root, "home");
    const stateRoot = join(root, "state");
    await mkdir(home, {recursive: true});
    const registry = createProjectRegistry({stateRoot, cwd: root, home});
    for (const name of names) {
        await mkdir(join(root, name), {recursive: true});
        const registered = await registry.register(join(root, name));
        if (!registered.ok) throw new Error(registered.detail);
    }
    const listed = await registry.list();
    if (!listed.ok) throw new Error(listed.detail);
    return {root, home, records: listed.value};
}

describe("findProject", () => {
    it("id、短名与登记的路径找到同一本；作品里的子目录也是这一本", async () => {
        const {root, records} = await world(["Alpha", "Beta"]);
        const alpha = records.find((record) => record.path === join(root, "Alpha"))!;
        await mkdir(join(root, "Alpha", "chapters", "one"), {recursive: true});
        for (const reference of [alpha.id, alpha.name, alpha.path, join(alpha.path, "chapters", "one")]) {
            expect(await findProject(records, reference)).toEqual(alpha);
        }
    });

    it("末尾分隔符与多余的 `..` 不影响；符号链接指到作品或作品里的子目录时找到作品", async () => {
        const {root, records} = await world(["Alpha"]);
        const alpha = records[0]!;
        await mkdir(join(root, "Alpha", "sub"), {recursive: true});
        await symlink(join(root, "Alpha"), join(root, "link-to-book"));
        await symlink(join(root, "Alpha", "sub"), join(root, "link-to-sub"));
        for (const reference of [`${alpha.path}${sep}`, `${alpha.path}${sep}sub${sep}..`, join(root, "link-to-book"), `${join(root, "link-to-sub")}${sep}`]) {
            expect(await findProject(records, reference)).toEqual(alpha);
        }
    });

    it("没登记的路径、与作品同前缀的兄弟目录和相对路径都找不到", async () => {
        const {root, records} = await world(["Alpha"]);
        await mkdir(join(root, "Alpha-sibling"), {recursive: true});
        await mkdir(join(root, "Stranger"), {recursive: true});
        for (const reference of [join(root, "Stranger"), join(root, "Alpha-sibling"), join(root, "Alpha-sibling", "x"), "Alpha/chapters", "./Alpha", "没有这本", ""]) {
            expect(await findProject(records, reference)).toBeNull();
        }
    });

    it("登记里套着登记：取路径最长的那一本", async () => {
        const {root, records} = await world(["Outer"]);
        const outer = records[0]!;
        const inner = {id: "inner-id", name: "inner", path: join(root, "Outer", "inner")};
        await mkdir(inner.path, {recursive: true});
        const both = [outer, inner];
        expect(await findProject(both, join(inner.path, "deep"))).toEqual(inner);
        expect(await findProject([...both].reverse(), join(inner.path, "deep"))).toEqual(inner);
        expect(await findProject(both, join(root, "Outer", "other"))).toEqual(outer);
    });

    it("目录已经不在了：仍按字面路径找到登记着它的那一本", async () => {
        const {root, records} = await world(["Gone"]);
        await rm(join(root, "Gone"), {recursive: true});
        expect(await findProject(records, join(root, "Gone"))).toEqual(records[0]!);
        expect(await findProject(records, join(root, "Gone", "chapters"))).toEqual(records[0]!);
    });

    it("`~` 按给定的主目录展开；引用优先于路径：叫作某个路径的短名不存在，所以只有 id 与短名会命中引用", async () => {
        const {home, records} = await world([]);
        const inHome = {id: "home-id", name: "home-book", path: join(home, "book")};
        await mkdir(inHome.path, {recursive: true});
        expect(await findProject([inHome], "~/book/ch", {home})).toEqual(inHome);
        expect(await findProject([inHome], "~", {home})).toBeNull();
        expect(await findProject([inHome], "home-book")).toEqual(inHome);
        expect(records).toEqual([]);
    });
});

describe("pathReference", () => {
    it("绝对路径规范化，`~` 展开，其它（短名、相对路径、空串）不是路径", () => {
        expect(pathReference(`${join(tmp, "a")}${sep}`)).toBe(join(tmp, "a"));
        expect(pathReference("~/x", {home: "/home/u"})).toBe("/home/u/x");
        for (const value of ["book", "./a", "a/b", "", "  "]) expect(pathReference(value)).toBeNull();
    });
});
