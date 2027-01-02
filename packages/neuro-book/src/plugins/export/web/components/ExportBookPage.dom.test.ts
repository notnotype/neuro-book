/**
 * ExportBookPage（同名 .md）：在书籍信息窗口里选格式与范围，操作画进窗口的操作栏，提交的内容与导出对话框同一形状。选择规则的细节在
 * `ExportDialog.dom.test.ts`。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {createTestBookPageHost} from "nbook/plugins/projects/web/lab/book-page-host";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {LAB_EXPORT_BOOK, LAB_EXPORT_BOOK_EMPTY, LAB_EXPORT_FORMATS, LAB_EXPORT_VOLUMES} from "../lab/fixture-data";
import {exportCatalogs} from "../text";
import ExportBookPage from "./ExportBookPage.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const run of cleanup.splice(0)) run();
    document.body.innerHTML = "";
});

async function open(props: Partial<InstanceType<typeof ExportBookPage>["$props"]> = {}) {
    const host = createTestBookPageHost({title: LAB_EXPORT_BOOK.title});
    const foot = document.createElement("div");
    document.body.append(foot);
    host.foot.value = foot;
    const wrapper = mount(ExportBookPage, {
        props: {host, open: true, phase: "ready", book: LAB_EXPORT_BOOK, volumes: LAB_EXPORT_VOLUMES, formats: LAB_EXPORT_FORMATS, ...props},
        global: {provide: provideText(testTextPort("zh-CN", {"nbook.export": exportCatalogs}))},
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    await flushPromises();
    return {wrapper, foot, confirm: () => foot.querySelector<HTMLButtonElement>("[data-export-confirm]")!};
}

describe("ExportBookPage", () => {
    it("选格式、选章节后从操作栏提交；一章没选时不能导出", async () => {
        const {wrapper, confirm} = await open();
        await wrapper.get('[data-export-format="nbook.export.txt"]').trigger("click");
        [...wrapper.get("[data-export-scope]").element.querySelectorAll<HTMLElement>("button, input")].find((item) => (item.closest("label") ?? item).textContent?.includes("选定"))!.click();
        await flushPromises();
        const checks = wrapper.findAll("[data-export-chapter-check]");
        expect(checks.length).toBeGreaterThan(1);
        await wrapper.get("[data-export-invert]").trigger("click");
        await flushPromises();
        const wasDisabled = confirm().disabled;
        await wrapper.get("[data-export-invert]").trigger("click");
        await flushPromises();
        expect(confirm().disabled).not.toBe(wasDisabled);
        await wrapper.get("[data-export-select-all]").trigger("click");
        await flushPromises();
        confirm().click();
        await flushPromises();
        expect(wrapper.emitted("submit")?.[0]?.[0]).toMatchObject({formatId: "nbook.export.txt"});
    });

    it("空书：说明没有章节，操作栏的导出停用", async () => {
        const {wrapper, confirm} = await open({book: LAB_EXPORT_BOOK_EMPTY, volumes: []});
        expect(wrapper.find("[data-export-empty-book]").exists()).toBe(true);
        expect(confirm().disabled).toBe(true);
    });

    it("目录没取到：写出原因，能重试，操作栏空着", async () => {
        const {wrapper, foot} = await open({phase: "error", error: "没取到目录"});
        expect(wrapper.get("[data-export-error]").text()).toContain("没取到目录");
        await wrapper.get("[data-export-retry]").trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);
        expect(foot.textContent).toBe("");
    });
});
