/**
 * 进度面板的行为：拖动发出滚动百分比或页下标、章切换按钮、“回到刚才的位置”出现与点击。
 */
import {describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";

import ReaderProgress from "./ReaderProgress.vue";
import type {ReaderJumpAnchor} from "./types";

type Props = InstanceType<typeof ReaderProgress>["$props"];

const ANCHOR: ReaderJumpAnchor = {chapterId: "c38", chapterTitle: "第三十八章", mode: "scroll", progress: 62, pageIndex: 0, totalPages: 1, blockIndex: 9, label: "第三十八章 62%"};

function progress(overrides: Partial<Props> = {}) {
    return mount(ReaderProgress, {
        attachTo: document.body,
        props: {chapterTitle: "第三十八章", isPaged: false, progress: 40, currentPage: 1, totalPages: 1, hasPrevChapter: true, hasNextChapter: true, returnAnchor: null, ...overrides},
    });
}

/** 用键盘推滑块：happy-dom 没有真实布局，指针拖动量不出位置，键盘一步等于一个 step。 */
async function nudge(wrapper: ReturnType<typeof progress>, key: "ArrowRight" | "ArrowLeft"): Promise<void> {
    await wrapper.get('[role="slider"]').trigger("keydown", {key});
}

describe("ReaderProgress", () => {
    it("滚动模式：读数写百分比，拖动发出新的百分比", async () => {
        const wrapper = progress();
        expect(wrapper.get("[data-reader-progress-value]").text()).toBe("40%");
        await nudge(wrapper, "ArrowRight");
        expect(wrapper.emitted("seek-progress")).toEqual([[41]]);
        expect(wrapper.emitted("seek-page")).toBeUndefined();
        wrapper.unmount();
    });

    it("分页模式：读数写页码，拖动发出从 0 起的页下标；只有一页时滑块禁用", async () => {
        const wrapper = progress({isPaged: true, currentPage: 3, totalPages: 8});
        expect(wrapper.get("[data-reader-progress-value]").text()).toBe("第 3 / 8 页");
        await nudge(wrapper, "ArrowRight");
        expect(wrapper.emitted("seek-page")).toEqual([[3]]);
        expect(wrapper.emitted("seek-progress")).toBeUndefined();
        await wrapper.setProps({totalPages: 1, currentPage: 1});
        expect(wrapper.get('[role="slider"]').attributes("data-disabled")).toBeDefined();
        wrapper.unmount();
    });

    it("上一章、下一章按钮发出事件，没有对应章时禁用", async () => {
        const wrapper = progress({hasPrevChapter: false});
        const prev = wrapper.get('[data-reader-progress-action="prev-chapter"]');
        const next = wrapper.get('[data-reader-progress-action="next-chapter"]');
        expect(prev.attributes("disabled")).toBeDefined();
        await next.trigger("click");
        expect(wrapper.emitted("next-chapter")).toHaveLength(1);
        expect(wrapper.emitted("prev-chapter")).toBeUndefined();
        wrapper.unmount();
    });

    it("“回到刚才的位置”：没有锚点时按钮不可聚焦、对读屏隐藏，有锚点时显示位置说明、点击发出事件", async () => {
        const wrapper = progress();
        const button = () => wrapper.get('[data-reader-action="return-jump"]');
        expect(button().attributes("tabindex")).toBe("-1");
        expect(button().attributes("aria-hidden")).toBe("true");

        await wrapper.setProps({returnAnchor: ANCHOR});
        expect(button().attributes("tabindex")).toBe("0");
        expect(button().text()).toBe("回到刚才的位置（第三十八章 62%）");
        await button().trigger("click");
        expect(wrapper.emitted("return-to-anchor")).toHaveLength(1);
        wrapper.unmount();
    });
});
