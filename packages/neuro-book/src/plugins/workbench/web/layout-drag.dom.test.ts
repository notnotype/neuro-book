/**
 * 视图自绘头里“按在哪儿算整窗移动”（docs/specs/workbench/views.md 输出 19 的“自绘头”）：视图写 `data-window-drag` 标出拖动区，
 * 按在区里的空白、文字、图片上是拖窗口，中间隔着按钮、链接、输入框、标签等可交互元素的不算。判定只读元素树（`closest` 与 `matches`），不需要布局，所以在 happy-dom 里测。
 */

import {afterEach, describe, expect, it} from "vitest";
import {openFloatPanel} from "@notnotype/nb-workbench-layout";

import {createLayoutDrag, windowDragRegion} from "./layout-drag";
import type {SceneDragEnd, ScenePlace} from "./layout-drag";
import {createLayoutPolicy, layoutProjectionOptions} from "./state/layout-constraints";
import {defaultLayoutDoc} from "./state/default-tree";
import {viewKey} from "./state/layout-present";
import type {ViewCatalog} from "./views/registry";

afterEach(() => {
    document.body.innerHTML = "";
});

/** 挂一段 HTML，按 `data-probe` 取元素。 */
function mountHtml(html: string): (probe: string) => Element {
    document.body.innerHTML = html;
    return (probe) => {
        const found = document.querySelector(`[data-probe="${probe}"]`);
        if (found === null) throw new Error(`没有 ${probe}`);
        return found;
    };
}

describe("windowDragRegion", () => {
    it("拖动区自己、区里的空白与文字、图片都算这个区", () => {
        const probe = mountHtml(`
            <div data-probe="outside"><span data-probe="outside-text">窗外</span></div>
            <header data-probe="region" data-window-drag>
                <div data-probe="blank"></div>
                <span data-probe="title">会话标题</span>
                <img data-probe="avatar" alt="">
            </header>`);
        const region = probe("region");
        expect(windowDragRegion(region)).toBe(region);
        expect(windowDragRegion(probe("blank"))).toBe(region);
        expect(windowDragRegion(probe("title"))).toBe(region);
        expect(windowDragRegion(probe("avatar"))).toBe(region);
    });

    it("按在区外不算：区的祖先、兄弟、区外的文字都是 null", () => {
        const probe = mountHtml(`
            <div data-probe="ancestor">
                <header data-window-drag><span>标题</span></header>
                <div data-probe="sibling"><span data-probe="sibling-text">别处</span></div>
            </div>`);
        expect(windowDragRegion(probe("ancestor"))).toBeNull();
        expect(windowDragRegion(probe("sibling"))).toBeNull();
        expect(windowDragRegion(probe("sibling-text"))).toBeNull();
    });

    it("按钮、链接、输入类控件、角色为按钮或标签的元素上不算，按在它们里面的文字与图标上也不算", () => {
        const probe = mountHtml(`
            <header data-probe="region" data-window-drag>
                <button data-probe="button" type="button"><span data-probe="button-text">更多</span></button>
                <a data-probe="link" href="#x"><i data-probe="link-icon"></i></a>
                <input data-probe="input">
                <textarea data-probe="textarea"></textarea>
                <select data-probe="select"><option data-probe="option">甲</option></select>
                <label data-probe="label"><span data-probe="label-text">名称</span></label>
                <details><summary data-probe="summary">摘要</summary></details>
                <div data-probe="editable" contenteditable="true"><span data-probe="editable-text">写</span></div>
                <div data-probe="role-button" role="button"><span data-probe="role-button-text">自绘按钮</span></div>
                <div data-probe="role-tab" role="tab"></div>
                <div data-probe="role-menuitem" role="menuitem"></div>
                <div data-probe="focusable" tabindex="0"><span data-probe="focusable-text">可聚焦</span></div>
            </header>`);
        for (const name of [
            "button", "button-text", "link", "link-icon", "input", "textarea", "select", "option", "label", "label-text", "summary",
            "editable", "editable-text", "role-button", "role-button-text", "role-tab", "role-menuitem", "focusable", "focusable-text",
        ]) expect(windowDragRegion(probe(name)), name).toBeNull();
    });

    it("不算的只是有用的那些：没有 href 的 a、contenteditable=false、tabindex=-1 的元素仍是拖动区的一部分", () => {
        const probe = mountHtml(`
            <header data-probe="region" data-window-drag>
                <a data-probe="anchor">没有 href</a>
                <div data-probe="locked" contenteditable="false"></div>
                <div data-probe="programmatic" tabindex="-1"></div>
            </header>`);
        const region = probe("region");
        expect(windowDragRegion(probe("anchor"))).toBe(region);
        expect(windowDragRegion(probe("locked"))).toBe(region);
        expect(windowDragRegion(probe("programmatic"))).toBe(region);
    });

    it("可交互元素只在拖动区之内拦：区本身带 tabindex 或在按钮里嵌着，区内空白仍算", () => {
        const probe = mountHtml(`
            <button type="button" data-probe="outer-button">
                <header data-probe="focusable-region" data-window-drag tabindex="0"><span data-probe="inner"></span></header>
            </button>`);
        const region = probe("focusable-region");
        expect(windowDragRegion(probe("inner"))).toBe(region);
        expect(windowDragRegion(region)).toBe(region);
    });

    it("拖动区嵌套时取最近的那个，它与按下的元素之间有按钮就不算（不会退到外层的区）", () => {
        const probe = mountHtml(`
            <section data-probe="outer" data-window-drag>
                <div data-probe="inner" data-window-drag>
                    <button type="button"><span data-probe="inner-button-text">按钮</span></button>
                    <span data-probe="inner-text">文字</span>
                </div>
            </section>`);
        expect(windowDragRegion(probe("inner-text"))).toBe(probe("inner"));
        expect(windowDragRegion(probe("inner-button-text"))).toBeNull();
    });
});

describe("createLayoutDrag 场景浮窗收尾时序", () => {
    const VIEW_ID = "nbook.plot.chapter-beats";
    const PANEL_ID = `scene-float:${VIEW_ID}`;
    const FLOAT_RECT = {x: 100, y: 80, width: 365, height: 420};
    const STACK_HIT = {left: 800, top: 60, right: 1200, bottom: 700};

    function setupSceneFloatDrag() {
        const root = document.createElement("div");
        const surface = document.createElement("div");
        surface.setAttribute("data-workbench-surface", "");
        const content = document.createElement("div");
        content.setAttribute("data-content-leaf", PANEL_ID);
        content.setAttribute("data-float", "");
        const handle = document.createElement("header");
        handle.setAttribute("data-window-drag", "");
        content.appendChild(handle);
        surface.appendChild(content);
        root.appendChild(surface);
        document.body.appendChild(root);

        root.setPointerCapture = () => undefined;
        root.hasPointerCapture = () => true;
        root.releasePointerCapture = () => undefined;
        surface.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 900);
        // happy-dom 没有 elementsFromPoint，这里返回画布以通过顶层遮挡检查。
        Object.assign(document, {elementsFromPoint: () => [surface]});

        const catalog: ViewCatalog = new Map();
        const opened = openFloatPanel(defaultLayoutDoc(catalog), {
            id: PANEL_ID,
            panel: {role: "tool", tabs: [{kind: "view", viewId: VIEW_ID}], active: viewKey(VIEW_ID)},
            rect: FLOAT_RECT,
        });
        if (!opened.ok) throw new Error("打开测试浮窗失败");
        const doc = opened.doc;
        const events: string[] = [];
        const ends: SceneDragEnd[] = [];
        let placed = 0;
        const places: ScenePlace[] = [{id: "stack", label: "shell.sceneFloat.stack", hit: STACK_HIT, area: null, current: false, place: () => { placed += 1; }}];

        const drag = createLayoutDrag({
            root,
            doc: () => doc,
            scene: () => ({
                item: (tab) => (tab === viewKey(VIEW_ID) ? {size: {width: 365, height: 420}, places: () => places, lift: () => null, over: () => undefined} : null),
                capture: () => events.push("capture"),
                end: (result) => {
                    events.push(`end:${result.kind}:${result.action?.kind ?? "none"}`);
                    ends.push(result);
                },
            }),
            catalog: () => catalog,
            policy: () => createLayoutPolicy(),
            projection: (of) => layoutProjectionOptions({doc: of ?? doc, catalog, viewportWidth: 1440}),
            extent: () => ({width: 1440, height: 900}),
            maximized: () => null,
            enabled: () => true,
            editorTabs: () => null,
            titleOnly: () => true,
            ownHead: (panel) => panel === PANEL_ID,
            sectors: () => false,
            feel: () => "indicator",
            cardShrink: () => "strip",
            cardRefresh: () => "display",
            grid: () => null,
            showPreview: () => undefined,
            moveGhost: () => undefined,
            floats: () => [{id: PANEL_ID, rect: FLOAT_RECT}],
            markFloatMove: (panel) => { if (panel === null) events.push("markFloatMove:null"); },
            placeFloat: (_panel, offset) => { if (offset === null) events.push("placeFloat:null"); },
            floatMinimum: () => ({width: 240, height: 180}),
            commit: () => undefined,
        });

        return {root, handle, drag, events, ends, placed: () => placed};
    }

    it("拖浮窗到右栏落点上按 Esc 取消：先拍位置再撤偏移，end 收到 cancelled 而非 committed，且不提交收回", () => {
        const {handle, drag, events, ends, placed} = setupSceneFloatDrag();
        try {
            handle.dispatchEvent(new PointerEvent("pointerdown", {pointerId: 1, button: 0, isPrimary: true, clientX: 160, clientY: 100, bubbles: true}));
            window.dispatchEvent(new PointerEvent("pointermove", {pointerId: 1, buttons: 1, clientX: 900, clientY: 200, bubbles: true}));
            drag.session.flush();
            window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));

            expect(events.indexOf("capture")).toBeGreaterThanOrEqual(0);
            expect(events.indexOf("capture")).toBeLessThan(events.indexOf("placeFloat:null"));
            expect(events.indexOf("placeFloat:null")).toBeLessThan(events.indexOf("end:cancelled:scene-dock"));
            expect(ends).toHaveLength(1);
            expect(ends[0]?.kind).toBe("cancelled");
            expect(placed()).toBe(0);
        } finally {
            drag.dispose();
        }
    });

    it("拖浮窗到右栏落点上松手：先拍位置再撤偏移，end 收到 committed + scene-dock 并提交收回", () => {
        const {handle, drag, events, ends, placed} = setupSceneFloatDrag();
        try {
            handle.dispatchEvent(new PointerEvent("pointerdown", {pointerId: 2, button: 0, isPrimary: true, clientX: 160, clientY: 100, bubbles: true}));
            window.dispatchEvent(new PointerEvent("pointermove", {pointerId: 2, buttons: 1, clientX: 900, clientY: 200, bubbles: true}));
            drag.session.flush();
            window.dispatchEvent(new PointerEvent("pointerup", {pointerId: 2, clientX: 900, clientY: 200, bubbles: true}));

            expect(events.indexOf("capture")).toBeGreaterThanOrEqual(0);
            expect(events.indexOf("capture")).toBeLessThan(events.indexOf("placeFloat:null"));
            expect(ends).toHaveLength(1);
            expect(ends[0]?.kind).toBe("committed");
            expect(ends[0]?.action?.kind).toBe("scene-dock");
            expect(placed()).toBe(1);
        } finally {
            drag.dispose();
        }
    });

    it("快甩浮窗跨入右栏在 rAF 发布前同帧松手：end 收到松手时刻的 scene-dock 而非上一帧的 float，且提交收回", () => {
        const {handle, drag, events, ends, placed} = setupSceneFloatDrag();
        try {
            handle.dispatchEvent(new PointerEvent("pointerdown", {pointerId: 3, button: 0, isPrimary: true, clientX: 160, clientY: 100, bubbles: true}));
            // 先在画布内移动并发布一帧，让 `last.drop` 停留在 `float`。
            window.dispatchEvent(new PointerEvent("pointermove", {pointerId: 3, buttons: 1, clientX: 320, clientY: 160, bubbles: true}));
            drag.session.flush();
            // 不调用 `flush()` 模拟 rAF 发布前快速甩入右栏并立即松手。
            window.dispatchEvent(new PointerEvent("pointermove", {pointerId: 3, buttons: 1, clientX: 900, clientY: 200, bubbles: true}));
            window.dispatchEvent(new PointerEvent("pointerup", {pointerId: 3, clientX: 900, clientY: 200, bubbles: true}));

            expect(events.indexOf("capture")).toBeGreaterThanOrEqual(0);
            expect(events.indexOf("capture")).toBeLessThan(events.indexOf("placeFloat:null"));
            expect(ends).toHaveLength(1);
            expect(ends[0]?.kind).toBe("committed");
            expect(ends[0]?.action?.kind).toBe("scene-dock");
            if (ends[0]?.action?.kind === "scene-dock") expect(ends[0].action.id).toBe("stack");
            expect(placed()).toBe(1);
        } finally {
            drag.dispose();
        }
    });

    it("浮窗停在右栏上后快甩回画布并在 rAF 发布前同帧松手：end 收到松手时刻的 float 而非上一帧的 scene-dock，且不提交收回", () => {
        const {handle, drag, ends, placed} = setupSceneFloatDrag();
        try {
            handle.dispatchEvent(new PointerEvent("pointerdown", {pointerId: 4, button: 0, isPrimary: true, clientX: 160, clientY: 100, bubbles: true}));
            // 先在右栏内发布一帧，让 `last.drop` 停留在 `scene-dock`。
            window.dispatchEvent(new PointerEvent("pointermove", {pointerId: 4, buttons: 1, clientX: 900, clientY: 200, bubbles: true}));
            drag.session.flush();
            // 不调用 `flush()` 模拟 rAF 发布前快速甩回画布并松手。
            window.dispatchEvent(new PointerEvent("pointermove", {pointerId: 4, buttons: 1, clientX: 320, clientY: 160, bubbles: true}));
            window.dispatchEvent(new PointerEvent("pointerup", {pointerId: 4, clientX: 320, clientY: 160, bubbles: true}));

            expect(ends).toHaveLength(1);
            expect(ends[0]?.kind).toBe("committed");
            expect(ends[0]?.action?.kind).toBe("float");
            expect(placed()).toBe(0);
        } finally {
            drag.dispose();
        }
    });
});
