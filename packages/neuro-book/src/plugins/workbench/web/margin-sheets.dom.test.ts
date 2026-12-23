/** 页边薄纸的承载（`workbench.margin-sheets`）：挂上才加载、`close` 原样转出；加载失败、渲染出错与撤回后按没有这张纸算。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick} from "vue";
import type {Component} from "vue";

import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import type {MarginSheetDeclaration} from "../shared/margin-sheets";
import {validateMarginSheetContribution} from "../shared/margin-sheets";
import type {WorkbenchMarginSheetImplementation} from "./contracts";
import {MarginSheets} from "./margin-sheets";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

const Paper = defineComponent({emits: ["close"], setup: (_props, {emit}) => () => h("button", {"data-test-paper": "", onClick: () => emit("close")})});
const ID = "test.a.paper";

function published(load: () => Promise<Component>) {
    const reports: string[] = [];
    const abort = new AbortController();
    const sheets = new MarginSheets(abort.signal, (message) => reports.push(message));
    const handle = {id: ID, implementation: () => ({load})} as unknown as ContributionHandle<MarginSheetDeclaration, WorkbenchMarginSheetImplementation>;
    const receiver = sheets.receiver();
    receiver.published!(handle, undefined);
    const closed: number[] = [];
    const wrapper = mount(defineComponent({
        render: () => {
            const sheet = sheets.component(ID);
            return sheet === null ? h("i", {"data-test-none": ""}) : h(sheet, {onClose: () => closed.push(1)});
        },
    }));
    mounted.push(wrapper);
    return {sheets, receiver, handle, reports, abort, wrapper, closed};
}

describe("页边薄纸的承载", () => {
    it("加载完才出现，纸上发的 close 原样转出；撤回后没有这张纸", async () => {
        const {wrapper, closed, receiver, handle, sheets} = published(async () => Paper);
        expect(wrapper.find("[data-test-paper]").exists()).toBe(false);
        await flushPromises();
        await wrapper.get("[data-test-paper]").trigger("click");
        expect(closed).toEqual([1]);
        receiver.revoke!(handle, undefined, "scope-closed");
        await nextTick();
        expect(sheets.component(ID)).toBeNull();
        expect(wrapper.find("[data-test-none]").exists()).toBe(true);
    });

    it("加载失败或渲染出错：记一条诊断，此后按没有这张纸算", async () => {
        const failing = published(async () => {
            throw new Error("取不到");
        });
        await flushPromises();
        expect(failing.reports).toEqual([expect.stringContaining("取不到")]);
        expect(failing.sheets.component(ID)).toBeNull();

        const broken = published(async () => defineComponent({render: () => {
            throw new Error("画坏了");
        }}));
        await flushPromises();
        expect(broken.reports).toEqual([expect.stringContaining("画坏了")]);
        expect(broken.sheets.component(ID)).toBeNull();
        expect(broken.wrapper.find("[data-test-none]").exists()).toBe(true);
    });

    it("只收浏览器入口、没有字段的声明", () => {
        const descriptor = (more: object) => ({id: ID, location: "browser", declaration: {}, ...more}) as unknown as Parameters<typeof validateMarginSheetContribution>[0];
        expect(validateMarginSheetContribution(descriptor({}))).toBeNull();
        expect(validateMarginSheetContribution(descriptor({location: "server"}))).toContain("浏览器入口");
        expect(validateMarginSheetContribution(descriptor({id: "Bad"}))).toContain("Bad");
        expect(validateMarginSheetContribution(descriptor({declaration: {width: 3}}))).toContain("声明不合格");
    });
});
