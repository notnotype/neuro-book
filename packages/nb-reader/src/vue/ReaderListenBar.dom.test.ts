/**
 * 听书迷你条的行为：各按钮发出对应事件，隐藏时不可交互（inert 与 aria-hidden）。
 */
import {describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";

import ReaderListenBar from "./ReaderListenBar.vue";

type Props = InstanceType<typeof ReaderListenBar>["$props"];

function bar(overrides: Partial<Props> = {}) {
    return mount(ReaderListenBar, {
        attachTo: document.body,
        props: {visible: true, playing: false, statusLabel: "第 3 / 18 句", isMobile: false, bottomBarOpen: false, ...overrides},
    });
}

describe("ReaderListenBar", () => {
    it("五个按钮各发出一个事件；播放状态决定播放键的读屏名", async () => {
        const wrapper = bar();
        const events: Array<[string, string]> = [
            ["prev", "prev-sentence"],
            ["toggle-play", "toggle-play"],
            ["next", "next-sentence"],
            ["expand", "expand"],
            ["stop", "stop"],
        ];
        for (const [name, event] of events) {
            await wrapper.get(`[data-listen-action="${name}"]`).trigger("click");
            expect(wrapper.emitted(event), event).toHaveLength(1);
        }
        expect(wrapper.get('[data-listen-action="toggle-play"]').attributes("aria-label")).toBe("播放");
        await wrapper.setProps({playing: true});
        expect(wrapper.get('[data-listen-action="toggle-play"]').attributes("aria-label")).toBe("暂停");
        expect(wrapper.get("[data-reader-listen-bar]").attributes("data-listen-playing")).toBe("true");
        wrapper.unmount();
    });

    it("隐藏时 inert 与 aria-hidden 一起写上，显示时一起去掉", async () => {
        const wrapper = bar({visible: false});
        const root = wrapper.get("[data-reader-listen-bar]");
        expect(root.attributes("aria-hidden")).toBe("true");
        expect(root.attributes("inert")).toBeDefined();
        await wrapper.setProps({visible: true});
        expect(root.attributes("aria-hidden")).toBeUndefined();
        expect(root.attributes("inert")).toBeUndefined();
        wrapper.unmount();
    });

    it("状态文字原样显示", () => {
        const wrapper = bar({statusLabel: "第 7 / 18 句"});
        expect(wrapper.text()).toContain("第 7 / 18 句");
        wrapper.unmount();
    });
});
