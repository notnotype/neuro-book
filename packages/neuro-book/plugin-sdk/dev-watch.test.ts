/**
 * `nbooke dev` 的监视过滤（dev-watch.ts）：哪些事件不触发重新构建。进程级的行为（状态根在作者目录里时不自激）见 dev.test.ts。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, symlink} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createWatchFilter, isEditorTemporary, StateRootIsAuthorRootError} from "./dev-watch";

let tmp = "";

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-sdk", "dev-watch");
    await mkdir(join(tmp, "author", "src"), {recursive: true});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

describe("isEditorTemporary", () => {
    it("编辑器与工具的临时文件：vim 的交换文件与 4913、emacs 的锁文件、备份与 .tmp", () => {
        for (const name of ["plugin.ts~", ".plugin.ts.swp", ".plugin.ts.swx", ".#plugin.ts", "4913", "plugin.ts.tmp"]) expect(isEditorTemporary(name)).toBe(true);
    });

    it("正式的源码文件不是，包括名字里带 swp、tmp 字样与点开头的配置", () => {
        for (const name of ["plugin.ts", "swp.ts", "tmp.json", "a.tmpl", ".gitignore", ".env", "49130", "zh-CN.json"]) expect(isEditorTemporary(name)).toBe(false);
    });
});

describe("createWatchFilter", () => {
    it("不看产物、依赖、缺省状态根与版本库；源码改动与平台没给文件名的事件都算改动", async () => {
        const ignored = await createWatchFilter(join(tmp, "author"), join(tmp, "author", ".nbook-dev"));
        for (const path of ["dist/plugin.js", "node_modules/vue/index.js", ".nbook-dev/logs/a.log", ".git/HEAD"]) expect(ignored(path)).toBe(true);
        for (const path of ["plugin.ts", "src/view.vue", "locales/zh-CN.json", "src/dist/x.ts"]) expect(ignored(path)).toBe(false);
        expect(ignored(null)).toBe(false);
    });

    it("编辑器临时文件在任何层级都不算改动", async () => {
        const ignored = await createWatchFilter(join(tmp, "author"), join(tmp, "author", ".nbook-dev"));
        for (const path of ["plugin.ts~", "src/.view.vue.swp", "4913", "src/.#view.vue", "locales/zh-CN.json.tmp"]) expect(ignored(path)).toBe(true);
    });

    it("--state-root 指到作者目录里的任意位置（还不存在的也算）：它整个目录都不算改动，旁边的源码仍算", async () => {
        const ignored = await createWatchFilter(join(tmp, "author"), join(tmp, "author", "var", "state"));
        expect(ignored("var/state/logs/a.log")).toBe(true);
        expect(ignored("var/state")).toBe(true);
        expect(ignored("var")).toBe(true);
        expect(ignored("var/other.ts")).toBe(false);
        expect(ignored("src/state/x.ts")).toBe(false);
    });

    it("状态根经符号链接绕回作者目录里：按真实路径比较", async () => {
        await mkdir(join(tmp, "author", "real-state"), {recursive: true});
        await symlink(join(tmp, "author", "real-state"), join(tmp, "alias"));
        const ignored = await createWatchFilter(join(tmp, "author"), join(tmp, "alias"));
        expect(ignored("real-state/logs/a.log")).toBe(true);
        expect(ignored("src/view.vue")).toBe(false);
    });

    it("作者目录本身经符号链接给出：状态根在里面时同样排除", async () => {
        await symlink(join(tmp, "author"), join(tmp, "author-link"));
        const ignored = await createWatchFilter(join(tmp, "author-link"), join(tmp, "author", "state-b"));
        expect(ignored("state-b/x")).toBe(true);
        expect(ignored("src/view.vue")).toBe(false);
    });

    it("状态根在作者目录之外：没有额外排除", async () => {
        const ignored = await createWatchFilter(join(tmp, "author"), join(tmp, "elsewhere", "state"));
        expect(ignored("state/logs/a.log")).toBe(false);
        expect(ignored("plugin.ts")).toBe(false);
    });

    it("状态根就是作者目录本身：拒绝，监视分不开日志与源码", async () => {
        await expect(createWatchFilter(join(tmp, "author"), join(tmp, "author"))).rejects.toBeInstanceOf(StateRootIsAuthorRootError);
    });
});
