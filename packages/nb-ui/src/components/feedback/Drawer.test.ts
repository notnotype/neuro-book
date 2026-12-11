/** Drawer（同名 .md）：自定义标题区时读屏名称与描述仍取 `title`、`description`；`closeSize` 只改关闭按钮的点按区。 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {h, nextTick} from "vue";

import Drawer from "./Drawer.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
});

async function settle(): Promise<void> {
    for (let index = 0; index < 4; index += 1) await nextTick();
}

function open(props: Record<string, unknown>, slots: Record<string, () => unknown> = {}) {
    const wrapper = mount(Drawer, {attachTo: document.body, props: {open: true, ...props}, slots});
    mounted.push(wrapper);
    return wrapper;
}

const dialog = (): HTMLElement => document.querySelector<HTMLElement>("[role='dialog']")!;
const textOf = (attribute: "aria-labelledby" | "aria-describedby"): string | undefined => document.getElementById(dialog().getAttribute(attribute) ?? "")?.textContent?.trim();

describe("Drawer 的读屏名称", () => {
    it("title 与 header 插槽同用时，名称与描述仍取 title、description，控制台没有告警", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        open({title: "雾城灯火", description: "三卷四十二章"}, {header: () => h("h2", "自定义抬头")});
        await settle();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(textOf("aria-labelledby")).toBe("雾城灯火");
        expect(textOf("aria-describedby")).toBe("三卷四十二章");
        expect(dialog().textContent).toContain("自定义抬头");
        expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([]);
    });
});

describe("Drawer 的关闭按钮", () => {
    it("缺省 28px；closeSize 为 touch 时点按区是 44px", async () => {
        open({title: "目录"});
        await settle();
        const close = (): HTMLElement => document.querySelector<HTMLElement>("[aria-label='关闭']")!;
        expect(close().classList).toContain("h-7");
        mounted.splice(0).forEach((wrapper) => wrapper.unmount());
        document.body.innerHTML = "";
        open({title: "目录", closeSize: "touch"});
        await settle();
        expect(close().classList).toContain("h-[44px]");
        expect(close().classList).toContain("w-[44px]");
        expect(close().classList).not.toContain("h-7");
    });
});
