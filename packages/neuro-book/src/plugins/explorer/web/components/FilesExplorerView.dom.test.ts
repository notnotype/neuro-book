/**
 * FilesExplorerView 与 ExplorerFeedback（同名 .md）：还没就绪时的加载中、未打开项目与停止同步的提示、偏好记录的三种
 * 问题、结果区的提示与关闭、英文界面。行数据由真实的投影算出。标题上的五个动作由外壳按视图声明画（views.md 输出 10）。
 */

import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";

import {filesCatalogs} from "nbook/plugins/files/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import type {DisplayLocale} from "nbook/shared/localized-text";

import type {ReportResult} from "../controller";
import type {RootState} from "../tree/model";
import {projectRows} from "../tree/rows";
import {explorerCatalogs} from "../text";
import FilesExplorerView from "./FilesExplorerView.vue";

const rows = (roots: RootState[]) => projectRows({roots, slots: new Map(), expanded: new Set(), showManifests: false});

const LIVE: RootState[] = [
    {scheme: "project", address: "project://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "live"}},
    {scheme: "user", address: "user://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "live"}},
];

/** 界面语言由注入的翻译端口决定，属性里没有语言。 */
function view(props: Record<string, unknown> = {}, locale: DisplayLocale = "zh-CN") {
    return mount(FilesExplorerView, {props: {rows: rows(LIVE), selected: [], focus: null, ready: true, notice: null, problem: null, handleKey: () => "none" as const, ...props}, global: {provide: provideText(testTextPort(locale, {"nbook.explorer": explorerCatalogs, "nbook.files": filesCatalogs}))}});
}

describe("FilesExplorerView", () => {
    it("头上的查找：按钮与树上的 / 打开，有字时结果替换树，点结果先看看、双击留下，Escape 关掉", async () => {
        const head = {title: document.createElement("div"), afterTitle: document.createElement("div"), end: document.createElement("div")};
        document.body.append(head.title, head.afterTitle, head.end);
        const closed = {open: false, query: "", matches: null, truncated: false, failed: false};
        const wrapper = view({headSlots: head, find: closed});
        head.end.querySelector<HTMLElement>("[data-explorer-find]")!.click();
        await wrapper.get("[role=tree]").trigger("keydown", {key: "/"});
        expect(wrapper.emitted("find-toggle")).toEqual([[true], [true]]);
        await wrapper.setProps({find: {...closed, open: true, query: "旧账", matches: [{address: "project://m/00004-旧账.md", name: "00004-旧账.md", folder: "m"}]}});
        expect(wrapper.find("[role=tree]").exists()).toBe(false);
        const match = wrapper.findAll("button").find((button) => button.text().includes("00004-旧账.md"))!;
        await match.trigger("click");
        await match.trigger("dblclick");
        expect(wrapper.emitted("find-open")).toEqual([["project://m/00004-旧账.md", false], ["project://m/00004-旧账.md", true]]);
        head.end.querySelector("input")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        expect(wrapper.emitted("find-toggle")?.at(-1)).toEqual([false]);
        wrapper.unmount();
        for (const element of Object.values(head)) element.remove();
    });

    it("还没就绪时树换成加载中，按状态播报；视图里不再画自己的工具栏", async () => {
        const wrapper = view();
        expect(wrapper.find("[role=toolbar]").exists()).toBe(false);
        await wrapper.setProps({ready: false});
        expect(wrapper.find("[role=tree]").exists()).toBe(false);
        const loading = wrapper.get("[data-explorer-loading]");
        expect(loading.text()).toBe("正在读取…");
        expect([loading.attributes("role"), loading.attributes("aria-busy")]).toEqual(["status", "true"]);
    });

    it("没有绑定项目：提示与“打开项目”；某个根停止同步：原因与“重新连接”", async () => {
        const wrapper = view({rows: rows([{scheme: "project", address: "project://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "unbound"}}, {scheme: "user", address: "user://", kind: "local", group: "work", readOnly: false, focus: null, mounts: null, status: {kind: "ended", reason: "provider-stopped"}}])});
        expect(wrapper.get("[data-explorer-unbound]").text()).toContain("尚未打开项目");
        await wrapper.get("[data-explorer-unbound] button").trigger("click");
        expect(wrapper.emitted("open-project")).toHaveLength(1);
        const ended = wrapper.get("[data-explorer-ended=\"user\"]");
        // 原因是码，只在“详情”里。
        expect(ended.text()).not.toContain("provider-stopped");
        await ended.get("[data-failure-detail-toggle]").trigger("click");
        expect(ended.get("[data-failure-detail-text]").text()).toBe("provider-stopped");
        await ended.get("button").trigger("click");
        expect(wrapper.emitted("reconnect")).toEqual([["user"]]);
        expect(wrapper.get("[data-explorer-row=\"project://\"]").text()).toContain("尚未打开项目");
    });

    it("偏好记录：读不到给“重新读取”；没保存上给重试与放弃；损坏或版本不认识只说明", async () => {
        const wrapper = view({problem: {kind: "unread", code: "unavailable"}});
        const problem = wrapper.get("[data-explorer-problem]");
        // 没读到的码只在“详情”里。
        expect(problem.text()).not.toContain("unavailable");
        await problem.get("[data-failure-detail-toggle]").trigger("click");
        expect(problem.get("[data-failure-detail-text]").text()).toBe("unavailable");
        const actions = () => wrapper.findAll("[data-explorer-problem] button:not([data-failure-detail-toggle])");
        expect(actions().map((button) => button.text())).toEqual(["重新读取"]);
        await actions()[0]?.trigger("click");
        await wrapper.setProps({problem: {kind: "unsaved", code: "conflict"}});
        const buttons = actions();
        expect(buttons.map((button) => button.text())).toEqual(["重试", "放弃"]);
        await buttons[0]?.trigger("click");
        await buttons[1]?.trigger("click");
        expect(wrapper.emitted("prefs-retry")).toHaveLength(2);
        expect(wrapper.emitted("prefs-discard")).toHaveLength(1);
        await wrapper.setProps({problem: {kind: "protected", code: "corrupt"}});
        expect(actions()).toEqual([]);
    });

    it("结果区的失败：主文案按码给原因，不带码与服务端原文；原文在“详情”里，一批的失败逐项一行", async () => {
        const wrapper = view({notice: {kind: "failed", action: "rename", address: "project://a.md", code: "permission-denied", detail: "EACCES: a.md"}});
        const notice = wrapper.get("[data-explorer-notice]");
        expect(notice.get("[role=status]").text()).toContain("没有权限");
        expect(notice.text()).not.toMatch(/permission-denied|EACCES/u);
        await notice.get("[data-failure-detail-toggle]").trigger("click");
        expect(notice.get("[data-failure-detail-text]").text()).toBe("project://a.md: permission-denied: EACCES: a.md");

        const item = (address: string, result: ReportResult) => ({address, target: null, result});
        await wrapper.setProps({notice: null, report: {action: "delete", manifests: [], truncated: false, items: [
            item("project://a.md", {status: "failed", code: "io-failed", detail: "EIO"}),
            item("project://b.md", {status: "done"}),
            item("project://c.md", {status: "failed", code: "not-found", detail: ""}),
        ]}});
        const report = wrapper.get("[data-explorer-report]");
        expect(report.text()).not.toMatch(/io-failed|EIO|not-found/u);
        await report.get("[data-failure-detail-toggle]").trigger("click");
        expect(report.get("[data-failure-detail-text]").text()).toBe("project://a.md: io-failed: EIO\nproject://c.md: not-found");
    });

    it("结果区：有提示才出现，关闭发出 dismiss-notice；英文界面", async () => {
        const wrapper = view();
        expect(wrapper.find("[data-explorer-feedback]").exists()).toBe(false);
        await wrapper.setProps({notice: {kind: "editor-missing", address: "project://a.md"}});
        expect(wrapper.get("[data-explorer-feedback] [role=status]").text()).toBe("编辑器尚未接入，不能打开 project://a.md");
        await wrapper.get("[data-explorer-feedback] button").trigger("click");
        expect(wrapper.emitted("dismiss-notice")).toHaveLength(1);
        const english = view({notice: {kind: "open-failed", address: "project://a.md", reason: "boom"}}, "en-US");
        expect(english.get("[data-explorer-feedback]").text()).toContain("Could not open project://a.md: boom");
        expect(english.get("[data-explorer-row=\"user://\"]").text()).toContain("User Assets");
    });
});
