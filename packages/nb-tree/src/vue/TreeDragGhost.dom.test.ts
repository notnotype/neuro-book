/**
 * `TreeDragGhost` 与 `useTreeSelection` 的 DOM 合同测试（docs/specs/ui/virtual-tree.md）：
 * - 拖影胶囊挂载于 body、指针坐标偏移、落点动作播报与取消飞回标记契约；
 * - 响应式多选（Ctrl 切选、Shift 跨卷连选跳过卷头、Escape 清空多选、右键命中已选行保留多选、行折叠修剪、与 useDragSession 起拖吞 click 时序）。
 */

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {useDragSession} from "@notnotype/nb-layout/vue";
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, shallowRef} from "vue";

import type {TreeRow} from "../rows";
import TreeDragGhost from "./TreeDragGhost.vue";
import {modifiersOf, useTreeSelection} from "./useTreeSelection";

const originalElementsFromPoint = document.elementsFromPoint;
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.elementsFromPoint = originalElementsFromPoint;
    document.body.innerHTML = "";
    document.documentElement.style.removeProperty("--motion-move");
    document.documentElement.style.removeProperty("--motion-base");
});

type SampleRow = TreeRow & {readonly kind: "group" | "chapter"};
const makeRow = (id: string, kind: "group" | "chapter", depth: number, parent: string | null, expanded = false): SampleRow => ({
    id,
    kind,
    depth,
    parent,
    expandable: kind === "group",
    expanded,
});

const INITIAL_ROWS: SampleRow[] = [
    makeRow("vol:1", "group", 0, null, true),
    makeRow("ch:1", "chapter", 1, "vol:1"),
    makeRow("ch:2", "chapter", 1, "vol:1"),
    makeRow("vol:2", "group", 0, null, true),
    makeRow("ch:3", "chapter", 1, "vol:2"),
    makeRow("ch:4", "chapter", 1, "vol:2"),
];

describe("TreeDragGhost", () => {
    it("未拖动时仅常驻空播报区；拖动时在指针右下偏移渲染拖影胶囊并同步 aria-live", async () => {
        const wrapper = mount(TreeDragGhost, {
            props: {point: null, what: "", action: ""},
            attachTo: document.body,
        });
        mounted.push(wrapper);

        expect(document.querySelector("[data-tree-drag-ghost]")).toBeNull();
        const live = document.querySelector<HTMLElement>("[data-tree-drop-live]");
        expect(live).not.toBeNull();
        expect(live?.getAttribute("aria-live")).toBe("polite");
        expect(live?.textContent).toBe("");

        await wrapper.setProps({point: {x: 100, y: 200}, what: "移动 3 章", action: "放在 第 5 章 后面"});
        const ghost = document.querySelector<HTMLElement>("[data-tree-drag-ghost]");
        expect(ghost).not.toBeNull();
        expect(ghost?.style.left).toBe("112px");
        expect(ghost?.style.top).toBe("204px");
        expect(ghost?.textContent).toContain("移动 3 章");
        expect(document.querySelector("[data-tree-drag-action]")?.textContent).toBe("放在 第 5 章 后面");
        expect(document.querySelector("[data-tree-drop-live]")?.textContent).toBe("放在 第 5 章 后面");

        await wrapper.setProps({point: null, active: false});
        expect(document.querySelector("[data-tree-drag-ghost]")).toBeNull();
        expect(document.querySelector("[data-tree-drop-live]")?.textContent).toBe("");
    });

    it("开启动效时长时取消拖动渲染 data-tree-drag-return 回飞胶囊并在过渡后自动卸载；减弱动效为 0 时直接不渲染", async () => {
        const wrapper = mount(TreeDragGhost, {
            props: {point: null, what: ""},
            attachTo: document.body,
        });
        mounted.push(wrapper);

        const exposed = wrapper.vm as unknown as {flyBack: InstanceType<typeof TreeDragGhost>["flyBack"]};
        // --motion-move 为 0（减弱动效或无时长）：不挂飞回胶囊
        document.documentElement.style.setProperty("--motion-move", "0ms");
        exposed.flyBack({from: {x: 80, y: 90}, to: {x: 20, y: 30}, what: "移动 2 章"});
        expect(document.querySelector("[data-tree-drag-return]")).toBeNull();

        // 开启动效时长：先出现在起点，再切到目标点并打上 data-flying，结束后卸载
        document.documentElement.style.setProperty("--motion-move", "20ms");
        document.documentElement.style.setProperty("--motion-base", "10ms");
        exposed.flyBack({from: {x: 80, y: 90}, to: {x: 20, y: 30}, what: "移动 2 章"});
        await wrapper.vm.$nextTick();
        const returning = document.querySelector<HTMLElement>("[data-tree-drag-return]");
        expect(returning).not.toBeNull();
        expect(returning?.textContent).toBe("移动 2 章");
        expect(returning?.style.left).toBe("92px");
        expect(returning?.style.top).toBe("94px");

        await waitUntil("进入飞行态", () => document.querySelector<HTMLElement>("[data-tree-drag-return]")?.hasAttribute("data-flying") === true);
        expect(document.querySelector<HTMLElement>("[data-tree-drag-return]")?.style.left).toBe("20px");
        await waitUntil("飞回结束后卸载", () => document.querySelector("[data-tree-drag-return]") === null);
    });
});

describe("useTreeSelection", () => {
    it("正交激活树（selectOnPlainClick=false）：Ctrl 点选、Shift 跨卷连选跳过卷头、点卷头不丢多选、右键保多选、Escape 清空", async () => {
        const rows = shallowRef<ReadonlyArray<SampleRow>>(INITIAL_ROWS);
        const activated: string[] = [];
        let handle!: ReturnType<typeof useTreeSelection<SampleRow>>;
        let draggedFromSession: readonly string[] = [];

        const Harness = defineComponent({
            setup() {
                const root = shallowRef<HTMLElement | null>(null);
                handle = useTreeSelection({
                    rows: () => rows.value,
                    selectOnPlainClick: false,
                    selectableRow: (item) => item.kind === "chapter",
                });
                useDragSession<readonly string[], string>(root, (el) => ({
                    sourceAt: (target) => {
                        const id = target.closest<HTMLElement>("[data-row]")?.dataset["row"] ?? null;
                        if (id === null || !el.contains(target)) return null;
                        const sources = handle.dragSources(id);
                        return sources.length === 0 ? null : sources;
                    },
                    resolve: () => "drop-target",
                    actionKey: (drop) => drop,
                    commit: (_drop, sources) => {
                        draggedFromSession = sources;
                    },
                }));
                return () => h("div", {ref: root, "data-harness": ""}, rows.value.map((item) =>
                    h("div", {
                        key: item.id,
                        "data-row": item.id,
                        "aria-selected": String(handle.selectedSet.value.has(item.id)),
                        onClick: (event: MouseEvent) => {
                            if (handle.press(item.id, modifiersOf(event)) === "activate") activated.push(item.id);
                        },
                        onContextmenu: (event: MouseEvent) => {
                            event.preventDefault();
                            handle.context(item.id);
                        },
                    }, item.id),
                ));
            },
        });

        const wrapper = mount(Harness, {attachTo: document.body});
        mounted.push(wrapper);

        // 1. 普通单击章：激活该章且不进多选集，锚点落在该章
        await wrapper.get('[data-row="ch:1"]').trigger("click");
        expect(activated).toEqual(["ch:1"]);
        expect([...handle.selectedSet.value]).toEqual([]);

        // 2. Shift 跨卷连选到 ch:4：自动跳过中间的 vol:2，不触发激活
        await wrapper.get('[data-row="ch:4"]').trigger("click", {shiftKey: true});
        expect(activated).toEqual(["ch:1"]);
        expect(handle.selection.value.selected).toEqual(["ch:1", "ch:2", "ch:3", "ch:4"]);

        // 3. Ctrl 点选去掉 ch:2，点卷头展开/收起不清空章多选集
        await wrapper.get('[data-row="ch:2"]').trigger("click", {ctrlKey: true});
        expect(handle.selection.value.selected).toEqual(["ch:1", "ch:3", "ch:4"]);
        await wrapper.get('[data-row="vol:2"]').trigger("click");
        expect(activated).toEqual(["ch:1", "vol:2"]);
        expect(handle.selection.value.selected).toEqual(["ch:1", "ch:3", "ch:4"]);

        // 4. 右键命中已选章 ch:3：保留整个多选集合；在已选行上起拖过门槛松手后吞掉末尾 click，多选集不被提前冲掉
        await wrapper.get('[data-row="ch:3"]').trigger("contextmenu");
        expect(handle.selection.value.selected).toEqual(["ch:1", "ch:3", "ch:4"]);

        const row3 = wrapper.get('[data-row="ch:3"]').element;
        document.elementsFromPoint = () => [row3];
        row3.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: 10, clientY: 10, isPrimary: true}));
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: 10, clientY: 30, isPrimary: true}));
        window.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, button: 0, buttons: 0, pointerId: 1, pointerType: "mouse", clientX: 10, clientY: 30, isPrimary: true}));
        row3.dispatchEvent(new MouseEvent("click", {bubbles: true, detail: 1, clientX: 10, clientY: 30}));
        expect(draggedFromSession).toEqual(["ch:1", "ch:3", "ch:4"]);
        expect(handle.selection.value.selected).toEqual(["ch:1", "ch:3", "ch:4"]);

        // 5. 收起卷二：不可见章自动从多选集修剪掉
        rows.value = INITIAL_ROWS.filter((item) => item.parent !== "vol:2").map((item) => (item.id === "vol:2" ? {...item, expanded: false} : item));
        await wrapper.vm.$nextTick();
        expect(handle.selection.value.selected).toEqual(["ch:1"]);

        // 6. Escape 清空多选集，焦点保留
        expect(handle.handleKey({key: "Escape", shift: false, toggle: false, alt: false}, 10)).toEqual({kind: "escape-cleared"});
        expect(handle.selection.value.selected).toEqual([]);
        expect(handle.handleKey({key: "Escape", shift: false, toggle: false, alt: false}, 10)).toBeNull();
    });
});
