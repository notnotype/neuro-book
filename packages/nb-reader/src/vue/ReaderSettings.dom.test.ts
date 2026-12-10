/**
 * 设置面板的行为：每项修改发出完整的新偏好、恢复默认、窄屏不显示列宽、不能双页时折回单页。
 */
import {describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";

import {DEFAULT_READER_PREFS} from "../prefs";
import type {ReaderPrefs} from "../prefs";
import ReaderSettings from "./ReaderSettings.vue";

type Props = InstanceType<typeof ReaderSettings>["$props"];

function settings(overrides: Partial<Props> = {}) {
    return mount(ReaderSettings, {attachTo: document.body, props: {prefs: DEFAULT_READER_PREFS, canSpread: true, ...overrides}});
}

type Wrapper = ReturnType<typeof settings>;

const lastPrefs = (wrapper: Wrapper): ReaderPrefs => {
    const events = wrapper.emitted("update:prefs") as ReaderPrefs[][];
    return events[events.length - 1]![0]!;
};

/** 分段控件里按测试标识取一个选项。 */
const option = (wrapper: Wrapper, testId: string) => wrapper.get(`[data-testid="${testId}"]`);

describe("ReaderSettings", () => {
    it("每项修改都发出完整的新偏好，只有被改的那一项变了", async () => {
        const wrapper = settings();
        const cases: Array<[string, Partial<ReaderPrefs>]> = [
            ["reader-setting-mode-paged-single", {mode: "paged-single"}],
            ["reader-setting-font-21", {fontSize: 21}],
            ["reader-setting-line-height-2.2", {lineHeight: 2.2}],
            ["reader-setting-para-spacing-1.35", {paraSpacing: 1.35}],
            ["reader-setting-measure-760", {measure: 760}],
            ["reader-setting-font-family-kai", {fontFamily: "kai"}],
            ["reader-setting-font-family-sans", {fontFamily: "sans"}],
            ["reader-setting-folio-left", {folio: "left"}],
        ];
        for (const [testId, patch] of cases) {
            await option(wrapper, testId).trigger("click");
            expect(lastPrefs(wrapper), testId).toEqual({...DEFAULT_READER_PREFS, ...patch});
        }
        wrapper.unmount();
    });

    it("主题三选一、段评开关各发出新偏好", async () => {
        const wrapper = settings();
        await wrapper.get('[data-reader-theme-option="dark"]').trigger("click");
        expect(lastPrefs(wrapper)).toEqual({...DEFAULT_READER_PREFS, theme: "dark"});
        await wrapper.get('[data-reader-setting="show-paragraph-comments"] [role="switch"], [data-reader-setting="show-paragraph-comments"][role="switch"]').trigger("click");
        expect(lastPrefs(wrapper)).toEqual({...DEFAULT_READER_PREFS, showParagraphComments: false});
        wrapper.unmount();
    });

    it("字号加减按档位走一档，到头的按钮禁用", async () => {
        const wrapper = settings({prefs: {...DEFAULT_READER_PREFS, fontSize: 16}});
        expect(wrapper.get('[data-reader-setting="font-dec"]').attributes("disabled")).toBeDefined();
        await wrapper.get('[data-reader-setting="font-inc"]').trigger("click");
        expect(lastPrefs(wrapper).fontSize).toBe(17);
        await wrapper.setProps({prefs: {...DEFAULT_READER_PREFS, fontSize: 21}});
        expect(wrapper.get('[data-reader-setting="font-inc"]').attributes("disabled")).toBeDefined();
        await wrapper.get('[data-reader-setting="font-dec"]').trigger("click");
        expect(lastPrefs(wrapper).fontSize).toBe(19);
        wrapper.unmount();
    });

    it("恢复默认：偏好已是缺省值时禁用，改过之后可点并发出 reset", async () => {
        const wrapper = settings();
        const reset = () => wrapper.get('[data-reader-setting="reset"]');
        expect(reset().attributes("disabled")).toBeDefined();
        await wrapper.setProps({prefs: {...DEFAULT_READER_PREFS, folio: "left"}});
        expect(reset().attributes("disabled")).toBeUndefined();
        await reset().trigger("click");
        expect(wrapper.emitted("reset")).toHaveLength(1);
        wrapper.unmount();
    });

    it("窄屏不显示正文列宽与快捷键；桌面显示", () => {
        const mobile = settings({isMobile: true});
        expect(mobile.find('[data-reader-setting="measure"]').exists()).toBe(false);
        expect(mobile.find("[data-reader-shortcuts]").exists()).toBe(false);
        mobile.unmount();
        const hidden = settings({hideMeasure: true});
        expect(hidden.find('[data-reader-setting="measure"]').exists()).toBe(false);
        hidden.unmount();
        const desktop = settings();
        expect(desktop.find('[data-reader-setting="measure"]').exists()).toBe(true);
        expect(desktop.find("[data-reader-shortcuts]").exists()).toBe(true);
        desktop.unmount();
    });

    it("不能双页时没有双页档，偏好里是双页就显示成单页", () => {
        const wrapper = settings({canSpread: false, prefs: {...DEFAULT_READER_PREFS, mode: "paged-spread"}});
        expect(wrapper.find('[data-testid="reader-setting-mode-paged-spread"]').exists()).toBe(false);
        expect(option(wrapper, "reader-setting-mode-paged-single").attributes("aria-checked")).toBe("true");
        wrapper.unmount();
    });
});
