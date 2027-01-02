/**
 * 欢迎页宿主取数期间的标记（docs/specs/workbench/bookshelf.md 输出 20）：作品信息与项目根的列出取完之前（成功或失败）欢迎页
 * 根上带 `aria-busy="true"`，取完撤掉。用真实的 WelcomePage，远程与文件服务由测试决定何时返回。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
import {ref} from "vue";

import type {CommandResult} from "nbook/plugins/commands/shared/contracts";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {ShelfItem} from "../shared/shelf";
import WelcomePage from "./components/WelcomePage.vue";
import {projectsCatalogs} from "./text";
import {createWelcomeHost} from "./welcome";
import type {WelcomeHostOptions} from "./welcome";

/** 窗口同款的翻译端口（严格模式）：宿主的失败文字与页面都经它。 */
const port = testTextPort("zh-CN", {"nbook.projects": projectsCatalogs});

type ShelfResult = Awaited<ReturnType<WelcomeHostOptions["remote"]["shelf"]>>;
type ListResult = Awaited<ReturnType<NonNullable<WelcomeHostOptions["files"]>["list"]>>;

/** 由测试决定何时返回的结果。 */
function deferred<T>(): {readonly promise: Promise<T>; resolve(value: T): void} {
    const settle: {resolve: (value: T) => void} = {resolve: () => undefined};
    const promise = new Promise<T>((resolve) => Object.assign(settle, {resolve}));
    return {promise, resolve: (value) => settle.resolve(value)};
}

const ITEM: ShelfItem = {
    id: "fog", name: "fog", title: "雾港", description: "雾港旧事", color: null, cover: null, path: "/books/fog", state: "running",
    stats: {freshness: "none", computedAt: null, words: 0, files: 0, unreadable: 0, today: null, last: null},
};

function mountHost(shelf: Promise<ShelfResult>, list: Promise<ListResult> | null, result: CommandResult<unknown> = {ok: true, value: null}, current: WelcomeHostOptions["current"] = undefined) {
    const reports: string[] = [];
    const executed: Array<{readonly id: string; readonly args: unknown}> = [];
    const Host = createWelcomeHost({
        component: WelcomePage,
        project: {id: "fog", title: "雾港"},
        current,
        remote: {shelf: () => shelf},
        files: list === null ? null : {list: () => list},
        commands: {execute: (id, args) => {
            executed.push({id, args});
            return Promise.resolve(result);
        }},
        text: port,
        now: () => Date.parse("2026-10-12T16:30:00+01:00"),
        shortcut: () => null,
        report: (message) => reports.push(message),
    });
    return {wrapper: mount(Host, {global: {provide: provideText(port)}, props: {context: {recent: []}}}), reports, executed};
}

describe("欢迎页宿主的取数标记", () => {
    it("作品信息与项目根的列出都返回之前根上带 aria-busy；都返回后撤掉，显示取到的简介", async () => {
        const shelf = deferred<ShelfResult>();
        const list = deferred<ListResult>();
        const {wrapper} = mountHost(shelf.promise, list.promise);
        await flushPromises();
        expect(wrapper.attributes("aria-busy")).toBe("true");

        shelf.resolve({ok: true, value: [ITEM]});
        await flushPromises();
        expect(wrapper.attributes("aria-busy")).toBe("true");

        list.resolve({ok: true, value: {folder: "plain", contentRoot: null, entries: []}});
        await flushPromises();
        expect(wrapper.attributes("aria-busy")).toBeUndefined();
        expect(wrapper.get("[data-welcome-description]").text()).toBe("雾港旧事");
    });

    it("在书籍信息窗口里改了书名与简介，欢迎页跟着变", async () => {
        const current = ref<{title: string; description: string | null} | null>(null);
        const {wrapper} = mountHost(Promise.resolve({ok: true, value: [ITEM]}), null, undefined, () => current.value);
        await flushPromises();
        expect(wrapper.get("[data-welcome-description]").text()).toBe("雾港旧事");

        current.value = {title: "雾港夜航", description: "灯塔熄了以后"};
        await flushPromises();
        expect(wrapper.text()).toContain("雾港夜航");
        expect(wrapper.get("[data-welcome-description]").text()).toBe("灯塔熄了以后");
    });

    it("“回到书架”执行命令 nbook.project.back-to-shelf（bookshelf 输出 19）", async () => {
        const {wrapper, executed} = mountHost(Promise.resolve({ok: true, value: [ITEM]}), Promise.resolve({ok: true, value: {folder: "plain", contentRoot: null, entries: []}}));
        await flushPromises();
        await wrapper.get("[data-welcome-shelf]").trigger("click");
        expect(executed).toEqual([{id: "nbook.project.back-to-shelf", args: {}}]);
    });

    it("“新建章节”执行命令 nbook.canon.new-chapter；失败时按钮下写出原因（bookshelf 输出 19）", async () => {
        const listing = Promise.resolve<ListResult>({ok: true, value: {folder: "plain", contentRoot: null, entries: []}});
        const done = mountHost(Promise.resolve({ok: true, value: [ITEM]}), listing);
        await flushPromises();
        await done.wrapper.get("[data-welcome-new-chapter]").trigger("click");
        await flushPromises();
        expect(done.executed).toEqual([{id: "nbook.canon.new-chapter", args: {}}]);
        expect(done.wrapper.text()).not.toContain("新建章节失败");

        const refused = mountHost(Promise.resolve({ok: true, value: [ITEM]}), listing, {ok: false, code: "unavailable", reason: {"zh-CN": "世界正忙", "en-US": "The world is busy"}});
        await flushPromises();
        await refused.wrapper.get("[data-welcome-new-chapter]").trigger("click");
        await flushPromises();
        expect(refused.wrapper.text()).toContain("新建章节失败：世界正忙");
        expect(refused.wrapper.get("[data-welcome-new-chapter]").attributes("disabled")).toBeUndefined();
    });

    it("取数失败也撤掉 aria-busy，失败记下来", async () => {
        const shelf = deferred<ShelfResult>();
        const {wrapper, reports} = mountHost(shelf.promise, null);
        await flushPromises();
        expect(wrapper.attributes("aria-busy")).toBe("true");

        shelf.resolve({ok: false, code: "unavailable"});
        await flushPromises();
        expect(wrapper.attributes("aria-busy")).toBeUndefined();
        expect(reports).toEqual(["The welcome page could not read the project info: unavailable"]);
    });
});
