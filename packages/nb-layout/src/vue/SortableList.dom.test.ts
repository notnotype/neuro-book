import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {h, ref} from "vue";

import SortableList from "./SortableList.vue";
import {LAYOUT_TEXT_KEY, layoutCatalogTranslate} from "./text";
import type {LayoutTranslate} from "./text";
import type {SortableMove} from "./useSortable";

/**
 * SortableList 的接线（docs/specs/ui/sortable-list.md 输出 4、5、7）：键盘拖动不靠布局，happy-dom 里走得通，用它验组件经 `@move`
 * 拿到移动、等写入时留住放下的次序。指针拖动、跟手与判定的几何要真实布局，在 `e2e/lab-sortable-list.e2e.ts` 与 `sortable.test.ts`。
 */

const TITLES: Record<string, string> = {c1: "雨夜", c2: "旧码头", c3: "灯塔"};
const SECTIONS = [{id: "v1", title: "第一卷", keys: ["c1", "c2"]}, {id: "v2", title: "第二卷", keys: [] as string[]}];

beforeEach(() => {
    // happy-dom 没有 elementsFromPoint：会话判定时要找指针处最上层的元素，键盘一场里用不到它的结果。
    Object.assign(document, {elementsFromPoint: () => []});
    // 也没有 offsetParent（读到 undefined）：指针拿起时要量布局，这里的尺寸都是 0，只看拿没拿起。
    Object.defineProperty(HTMLElement.prototype, "offsetParent", {configurable: true, get: () => null});
});
afterEach(() => {
    document.body.innerHTML = "";
});

/**
 * 挂上并等一拍：会话在列表根挂上之后才建（`useSortable` 看着根）。缺省注入中文目录，下面的读屏文字按中文断言；`null` 是不注入，
 * 用自带的源语言（英文）目录。
 */
async function mountList(onMove: (move: SortableMove) => void | Promise<unknown>, sections = SECTIONS, translate: LayoutTranslate | null = layoutCatalogTranslate("zh-CN")) {
    const wrapper = mount(SortableList, {
        props: {sections, label: (key: string) => TITLES[key] ?? key, onMove},
        slots: {item: ({itemKey}: {itemKey: string}) => h("span", TITLES[itemKey])},
        attachTo: document.body,
        ...(translate === null ? {} : {global: {provide: {[LAYOUT_TEXT_KEY as symbol]: translate}}}),
    });
    await flushPromises();
    return wrapper;
}
type Mounted = Awaited<ReturnType<typeof mountList>>;
const press = (target: Element, key: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
};
const order = (wrapper: Mounted) => wrapper.findAll("[data-sortable-key]").map((row) => `${row.attributes("data-sortable-section")}:${row.attributes("data-sortable-key")}`);
const handleOf = (wrapper: Mounted, key: string) => wrapper.get(`[data-sortable-key="${key}"] [data-sortable-handle]`).element as HTMLElement;

describe("SortableList", () => {
    it("文字（nested-grid 输出 143）：没有注入时用自带的源语言（英文）目录", async () => {
        const wrapper = await mountList(() => undefined, SECTIONS, null);
        expect(handleOf(wrapper, "c2").getAttribute("aria-label")).toBe("Move 旧码头");
        expect(wrapper.find('[data-sortable-placeholder][data-sortable-section="v2"]').text()).toBe("Drop here");
    });

    it("文字（nested-grid 输出 143）：宿主经 LAYOUT_TEXT_KEY 注入时用宿主的，换语言后跟着变", async () => {
        const locale = ref("en-US");
        const catalogs: Record<string, Partial<Record<string, string>>> = {"en-US": {"sortable.handle": "Move {{name}}"}, fr: {"sortable.handle": "Déplacer {{name}}"}};
        // 读 `locale.value`：同真实宿主的端口，渲染期调用时建立依赖。
        const translate: LayoutTranslate = (key, params) => (catalogs[locale.value]?.[key] ?? key).replace("{{name}}", String(params?.["name"] ?? ""));
        const wrapper = await mountList(() => undefined, SECTIONS, translate);
        expect(handleOf(wrapper, "c2").getAttribute("aria-label")).toBe("Move 旧码头");
        locale.value = "fr";
        await flushPromises();
        expect(handleOf(wrapper, "c2").getAttribute("aria-label")).toBe("Déplacer 旧码头");
    });

    it("把手上空格拿起，下键进空的第二卷，回车放下：@move 收到一次移动，焦点回到把手", async () => {
        const moves: SortableMove[] = [];
        const wrapper = await mountList((move) => void moves.push(move));
        expect(wrapper.find('[data-sortable-placeholder][data-sortable-section="v2"]').text()).toBe("拖到这里");
        const handle = handleOf(wrapper, "c2");
        expect(handle.getAttribute("aria-label")).toBe("移动旧码头");
        handle.focus();
        press(handle, " ");
        await flushPromises();
        expect(wrapper.get('[data-sortable-key="c2"]').classes()).toContain("is-held");
        press(handle, "ArrowDown");
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c1", "v2:c2"]);
        expect(wrapper.get("[role='status']").text()).toBe("第二卷第 1 位");
        press(handle, "Enter");
        await flushPromises();
        expect(moves).toEqual([{key: "c2", from: {section: "v1", index: 1}, to: {section: "v2", index: 0}}]);
        expect(wrapper.get("[role='status']").text()).toBe("已把旧码头放到第二卷第 1 位");
    });

    it("回到原位不调 @move；Esc 回原样", async () => {
        const moves: SortableMove[] = [];
        const wrapper = await mountList((move) => void moves.push(move));
        const handle = handleOf(wrapper, "c1");
        handle.focus();
        press(handle, " ");
        press(handle, "ArrowDown");
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c2", "v1:c1"]);
        press(handle, "Escape");
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c1", "v1:c2"]);
        press(handle, " ");
        press(handle, "Enter");
        await flushPromises();
        expect(moves).toEqual([]);
        expect(wrapper.get("[role='status']").text()).toBe("雨夜仍在第一卷第 1 位");
    });

    it("拖动中变成停用：整场中止，次序回原样，不调 @move", async () => {
        const moves: SortableMove[] = [];
        const wrapper = await mountList((move) => void moves.push(move));
        const handle = handleOf(wrapper, "c1");
        handle.focus();
        press(handle, " ");
        press(handle, "ArrowDown");
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c2", "v1:c1"]);
        await wrapper.setProps({disabled: true});
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c1", "v1:c2"]);
        expect(wrapper.find(".is-held").exists()).toBe(false);
        press(handle, "Enter");
        await flushPromises();
        expect(moves).toEqual([]);
    });

    it("拖动中次序被别处改了：整场取消，按新的次序画，不调 @move", async () => {
        const moves: SortableMove[] = [];
        const wrapper = await mountList((move) => void moves.push(move));
        const handle = handleOf(wrapper, "c1");
        handle.focus();
        press(handle, " ");
        press(handle, "ArrowDown");
        await flushPromises();
        await wrapper.setProps({sections: [{id: "v1", title: "第一卷", keys: ["c2"]}, {id: "v2", title: "第二卷", keys: ["c1"]}]});
        // 会话在下一次判定时发现结构变了：再按一下方向键触发判定。
        press(handle, "ArrowUp");
        press(handle, "Enter");
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c2", "v2:c1"]);
        expect(moves).toEqual([]);
    });

    it("@move 返回的 Promise 没 settle 时，放下的次序留着、不能再拿起；settle 后跟着 sections（宿主没采纳就回到原样）", async () => {
        let settle: () => void = () => undefined;
        const wrapper = await mountList(() => new Promise<void>((resolve) => { settle = resolve; }));
        const handle = handleOf(wrapper, "c1");
        handle.focus();
        press(handle, " ");
        press(handle, "ArrowDown");
        press(handle, "Enter");
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c2", "v1:c1"]);
        press(handleOf(wrapper, "c2"), " ");
        await flushPromises();
        expect(wrapper.findAll(".is-held").map((row) => row.attributes("data-sortable-key"))).toEqual([]);
        settle();
        await flushPromises();
        expect(order(wrapper)).toEqual(["v1:c1", "v1:c2"]);
    });

    it("行里的按钮（输出 1）：标了 data-sortable-grab 的能抓着拖，空格仍归按钮；没标的不起拖", async () => {
        const wrapper = mount(SortableList, {
            props: {sections: SECTIONS, label: (key: string) => TITLES[key] ?? key},
            slots: {item: ({itemKey}: {itemKey: string}) => [h("button", {"data-sortable-grab": "", "data-line": itemKey}, TITLES[itemKey]), h("button", {"data-more": itemKey}, "更多")]},
            attachTo: document.body,
        });
        await flushPromises();
        const heldKeys = () => wrapper.findAll(".is-held").map((row) => row.attributes("data-sortable-key"));
        const drag = async (selector: string): Promise<void> => {
            const target = wrapper.get(selector).element;
            const at = (type: string, clientY: number) => target.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1, clientX: 0, clientY}));
            at("pointerdown", 0);
            at("pointermove", 12);
            await flushPromises();
        };
        await drag('[data-more="c1"]');
        expect(heldKeys()).toEqual([]);
        press(wrapper.get('[data-line="c1"]').element, " ");
        await flushPromises();
        expect(heldKeys()).toEqual([]);
        await drag('[data-line="c1"]');
        expect(heldKeys()).toEqual(["c1"]);
        wrapper.unmount();
    });

    it("停用时把手停用，空格不拿起", async () => {
        const wrapper = await mountList(() => undefined);
        await wrapper.setProps({disabled: true});
        const handle = handleOf(wrapper, "c1") as HTMLButtonElement;
        expect(handle.disabled).toBe(true);
        press(handle, " ");
        await flushPromises();
        expect(wrapper.find(".is-held").exists()).toBe(false);
    });
});
