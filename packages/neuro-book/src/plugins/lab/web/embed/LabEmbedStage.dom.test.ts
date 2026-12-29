import {afterEach, describe, expect, it} from "vitest";
import {mount, type VueWrapper} from "@vue/test-utils";
import {defineComponent, h, nextTick} from "vue";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {hostTextProvides} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {defineDraftFixture} from "../fixtures/define";
import {labFixtures} from "../fixtures";
import LabEmbedStage from "./LabEmbedStage.vue";
import type {LabEmbedCommand, LabEmbedEvent} from "./protocol";

const mounted: VueWrapper[] = [];

function mountEmbed(initialSearch: string) {
    const events: LabEmbedEvent[] = [];
    const originalParent = Object.getOwnPropertyDescriptor(window, "parent");
    const fakeParent = {
        postMessage(message: unknown) {
            events.push(message as LabEmbedEvent);
        },
    };
    Object.defineProperty(window, "parent", {configurable: true, value: fakeParent});

    const text = createHostTextEngine({locale: "zh-CN"});
    const wrapper = mount(LabEmbedStage, {
        props: {initialSearch},
        attachTo: document.body,
        global: {
            provide: hostTextProvides(text.port),
        },
    });
    mounted.push(wrapper);

    const sendCommand = (cmd: LabEmbedCommand) => {
        window.dispatchEvent(new MessageEvent("message", {data: cmd, source: fakeParent as unknown as Window}));
    };

    const cleanup = () => {
        wrapper.unmount();
        if (originalParent) Object.defineProperty(window, "parent", originalParent);
        else Object.defineProperty(window, "parent", {configurable: true, value: window});
    };

    return {wrapper, events, sendCommand, cleanup};
}

const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const fn of cleanups.splice(0).reverse()) fn();
    for (const w of mounted.splice(0).reverse()) {
        try {
            w.unmount();
        } catch {
            // 已卸载时忽略
        }
    }
});

describe("LabEmbedStage 裸舞台嵌入行为", () => {
    it("按 URL 参数首帧同步套用主题、动态加载单个 fixture、上报 nb-lab:ready 并暴露 window.__nbLab", async () => {
        const ctx = mountEmbed("?embed=1&c=SkillChip&s=skill&cw=light&theme=nbook&embedId=emb-1");
        cleanups.push(ctx.cleanup);

        // 首帧即同步应用浅色主题，无偏好等待闪烁
        expect(document.documentElement.dataset.nbAppearance).toBe("light");
        expect(document.documentElement.dataset.nbTheme).toBe("nbook");

        await waitUntil("fixture 就绪并上报 nb-lab:ready", () => ctx.events.some((e) => e.type === "nb-lab:ready"), {timeoutMs: 15_000});
        const ready = ctx.events.find((e): e is Extract<LabEmbedEvent, {type: "nb-lab:ready"}> => e.type === "nb-lab:ready")!;
        expect(ready.embedId).toBe("emb-1");
        expect(ready.component).toBe("SkillChip");
        expect(ready.scene).toBe("skill");
        expect(ready.scenes.length).toBeGreaterThanOrEqual(2);
        expect(ctx.wrapper.text()).toContain("novel-outline");

        expect(window.__nbLab).toBeDefined();
        const state = window.__nbLab!.state();
        expect(state.ready).toBe(true);
        expect(state.component).toBe("SkillChip");
        expect(state.scene).toBe("skill");
        expect(state.colorwayId).toBe("nbook-light");
        expect(typeof window.__nbLab!.measure).toBe("function");
        expect(ctx.wrapper.find("[data-lab-stage]").exists()).toBe(true);
    });

    it("收到 nb-lab:set-state 后无刷新切换亮暗、场景、视口与底材质", async () => {
        const ctx = mountEmbed("?embed=1&c=SkillChip&s=skill&cw=light&embedId=emb-2");
        cleanups.push(ctx.cleanup);

        await waitUntil("首次就绪", () => ctx.events.some((e) => e.type === "nb-lab:ready"), {timeoutMs: 15_000});
        ctx.sendCommand({
            type: "nb-lab:set-state",
            embedId: "emb-2",
            cw: "dark",
            scene: "long-name",
            vp: "phone",
            backdrop: "checker",
        });
        await nextTick();
        await waitUntil("场景切换渲染", () => ctx.wrapper.text().includes("novel-character-motivation-and-continuity-review"), {timeoutMs: 5_000});

        expect(document.documentElement.dataset.nbAppearance).toBe("dark");
        expect(window.__nbLab!.state().colorwayId).toBe("nbook-dark");
        expect(window.__nbLab!.state().scene).toBe("long-name");
        expect(window.__nbLab!.state().canvas).toEqual({width: 390, height: 844});
        expect(ctx.wrapper.find("[data-lab-embed-stage]").classes()).toContain("nb-lab-embed-bg--checker");
    });

    it("浮层打开（overlayRoot 或 body 下 Reka Popper）时上报膨胀后的 requiredHeight 防底边裁切", async () => {
        const ctx = mountEmbed("?embed=1&c=SkillChip&s=skill&cw=light&embedId=emb-3");
        cleanups.push(ctx.cleanup);

        await waitUntil("就绪", () => ctx.events.some((e) => e.type === "nb-lab:ready"), {timeoutMs: 15_000});

        // 1. 模拟 Reka Popper 挂载到 document.body，底边延伸到 420px
        const popper = document.createElement("div");
        popper.setAttribute("data-reka-popper-content-wrapper", "");
        Object.defineProperty(popper, "getBoundingClientRect", {
            configurable: true,
            value: () => ({top: 120, left: 20, width: 220, height: 300, right: 240, bottom: 420, x: 20, y: 120, toJSON: () => ({})}),
        });
        document.body.append(popper);
        cleanups.push(() => popper.remove());

        await waitUntil("上报 Popper 所需高度", () =>
            ctx.events.some((e) => e.type === "nb-lab:resize" && e.hasOpenOverlay && e.requiredHeight >= 436),
        {timeoutMs: 5_000});

        // 2. 模拟居中模态挂载到 data-lab-overlay-root，至少保底 560px
        const overlayRoot = ctx.wrapper.find("[data-lab-overlay-root]").element as HTMLElement;
        const modal = document.createElement("div");
        modal.setAttribute("role", "dialog");
        overlayRoot.append(modal);
        await waitUntil("上报居中模态保底高度 560", () =>
            ctx.events.some((e) => e.type === "nb-lab:resize" && e.hasOpenOverlay && e.requiredHeight >= 560),
        {timeoutMs: 5_000});

        // 3. 无浮层时按 Escape 上抛 nb-lab:escape
        modal.remove();
        popper.remove();
        await waitUntil("浮层关闭后 hasOpenOverlay 恢复 false", () => {
            const resizes = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:resize"}> => e.type === "nb-lab:resize");
            return resizes.length > 0 && resizes.at(-1)!.hasOpenOverlay === false;
        }, {timeoutMs: 5_000});

        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", cancelable: true}));
        expect(ctx.events.some((e) => e.type === "nb-lab:escape" && e.embedId === "emb-3")).toBe(true);
    });

    it("组件不存在时展示隔离错误卡并上报 nb-lab:error", async () => {
        const ctx = mountEmbed("?embed=1&c=NonExistentWidget999&embedId=emb-4");
        cleanups.push(ctx.cleanup);

        await waitUntil("上报 not-found 错误", () => ctx.events.some((e) => e.type === "nb-lab:error" && e.kind === "not-found"), {timeoutMs: 30_000});
        expect(ctx.wrapper.find("[data-lab-embed-error]").exists()).toBe(true);
        expect(ctx.wrapper.find("[data-lab-embed-error]").text()).toContain("NonExistentWidget999");
    });

    it("P1-3 回归：fill 类组件自动启用 fill 模式与确定高度；全视口 fixed 遮罩不加 +16px 防无限撑高，超大高度封顶 2400px", async () => {
        const ctx = mountEmbed("?embed=1&c=ModalDialog&s=closed&theme=nbook&cw=light&embedId=emb-5");
        cleanups.push(ctx.cleanup);

        const ready = await waitUntil(
            "ModalDialog 就绪并上报 fill 模式",
            () => ctx.events.find((e): e is Extract<LabEmbedEvent, {type: "nb-lab:ready"}> => e.type === "nb-lab:ready") ?? null,
            {timeoutMs: 15_000},
        );
        expect(ready.displayMode).toBe("fill");
        const canvas = ctx.wrapper.find("[data-lab-canvas]");
        expect(canvas.classes()).toContain("nb-lab-embed-canvas--fill");
        expect((canvas.element as HTMLElement).style.height).toBe("560px");

        // 模拟 document.body 上出现全视口 fixed 遮罩（height === window.innerHeight）：不应叠 +16px 引发无限撑高。
        const origInnerHeight = window.innerHeight;
        Object.defineProperty(window, "innerHeight", {configurable: true, value: 700});
        const fixedMask = document.createElement("div");
        fixedMask.setAttribute("role", "dialog");
        fixedMask.style.position = "fixed";
        fixedMask.style.inset = "0";
        fixedMask.getBoundingClientRect = () => ({
            top: 0,
            left: 0,
            right: 800,
            bottom: 700,
            width: 800,
            height: 700,
            x: 0,
            y: 0,
            toJSON: () => ({}),
        });
        document.body.append(fixedMask);

        try {
            await waitUntil("收到 fixed 遮罩 resize", () => {
                const resizes = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:resize"}> => e.type === "nb-lab:resize");
                return resizes.length > 0 && resizes.at(-1)!.hasOpenOverlay === true;
            }, {timeoutMs: 5_000});
            const afterMask = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:resize"}> => e.type === "nb-lab:resize").at(-1)!;
            expect(afterMask.requiredHeight).toBeLessThanOrEqual(700);

            // 再验证异常巨型浮层被封顶在 MAX_EMBED_HEIGHT (2400px)
            fixedMask.style.position = "absolute";
            fixedMask.getBoundingClientRect = () => ({
                top: 10,
                left: 10,
                right: 200,
                bottom: 5000,
                width: 190,
                height: 4990,
                x: 10,
                y: 10,
                toJSON: () => ({}),
            });
            fixedMask.setAttribute("data-state", "open");
            await waitUntil("超大浮层封顶 2400px", () => {
                const resizes = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:resize"}> => e.type === "nb-lab:resize");
                return resizes.at(-1)?.requiredHeight === 2400;
            }, {timeoutMs: 5_000});
        } finally {
            fixedMask.remove();
            Object.defineProperty(window, "innerHeight", {configurable: true, value: origInnerHeight});
        }
    });

    it("BotPanelShowcase 按 fixture.defaultHeight=800 以 fill 模式整块直嵌，无 560px 矮框挤压", async () => {
        const ctx = mountEmbed("?embed=1&c=BotPanelShowcase&s=approval&theme=nbook&cw=light&embedId=emb-bp");
        cleanups.push(ctx.cleanup);

        const ready = await waitUntil(
            "BotPanelShowcase 就绪并上报 fill 模式与 800+ 高度",
            () => ctx.events.find((e): e is Extract<LabEmbedEvent, {type: "nb-lab:ready"}> => e.type === "nb-lab:ready") ?? null,
            {timeoutMs: 15_000},
        );
        expect(ready.displayMode).toBe("fill");
        expect(ready.component).toBe("BotPanelShowcase");
        expect(ready.scenes.map((item) => item.id)).toEqual(expect.arrayContaining(["approval", "approval-third-party", "question", "running", "files", "subchat"]));
        const canvas = ctx.wrapper.find("[data-lab-canvas]");
        expect(canvas.classes()).toContain("nb-lab-embed-canvas--fill");
        expect((canvas.element as HTMLElement).style.height).toBe("800px");
        expect(ctx.wrapper.find("[data-bot-panel-showcase]").exists()).toBe(true);
    });

    it("Phase 2：无 .md 的 defineDraftFixture 草稿直接识别显式 displayMode 并挂载，且支持 nb-lab:probe 精确拾取子元素", async () => {
        const DraftActionButton = defineComponent({
            name: "DraftActionButton",
            props: {label: {type: String, default: "默认按钮"}},
            setup(props) {
                return () => h("button", {type: "button", class: "nb-ui-btn"}, [
                    h("svg", {viewBox: "0 0 16 16", width: "16", height: "16"}, [h("path", {d: "M0 0h16v16H0z"})]),
                    props.label,
                ]);
            },
        });
        const SyntheticDraftView = defineComponent({
            name: "SyntheticDraftView",
            props: {empty: {type: Boolean, default: false}},
            setup(props) {
                return () => h("div", {class: "draft-shell"}, [
                    props.empty ? h("span", "空态提示") : h(DraftActionButton, {label: "连接服务"}),
                ]);
            },
        });
        const syntheticFixture = defineDraftFixture({
            component: "SyntheticNoMdDraft999",
            title: "无文档自由草稿",
            displayMode: "fill",
            scenes: [
                {id: "default", label: "默认态"},
                {id: "empty", label: "空态", props: {empty: true}},
            ],
            load: async () => ({default: SyntheticDraftView}),
        });

        labFixtures.push(syntheticFixture);
        const origElementFromPoint = document.elementFromPoint;
        try {
            const ctx = mountEmbed("?embed=1&c=SyntheticNoMdDraft999&s=default&cw=light&embedId=emb-draft");
            cleanups.push(ctx.cleanup);

            const ready = await waitUntil(
                "无 .md 草稿就绪并识别 fill displayMode",
                () => ctx.events.find((e): e is Extract<LabEmbedEvent, {type: "nb-lab:ready"}> => e.type === "nb-lab:ready") ?? null,
                {timeoutMs: 15_000},
            );
            expect(ready.displayMode).toBe("fill");
            expect(ctx.wrapper.find("[data-lab-canvas]").classes()).toContain("nb-lab-embed-canvas--fill");
            expect(ctx.wrapper.text()).toContain("连接服务");

            // 标注态探针：命中的子按钮（及内联 <svg>/<path> 子节点）均通过 describeNode 返回组件名、文本与矩形；舞台外坐标返回 null。
            const btn = ctx.wrapper.find("button").element as HTMLElement;
            const svgPath = ctx.wrapper.find("button svg path").element;
            btn.getBoundingClientRect = () => ({
                top: 40,
                left: 32,
                right: 152,
                bottom: 72,
                width: 120,
                height: 32,
                x: 32,
                y: 40,
                toJSON: () => ({}),
            });
            document.elementFromPoint = (x: number, y: number) => {
                if (x === 60 && y === 50) return btn;
                if (x === 40 && y === 50) return svgPath;
                return document.body;
            };

            ctx.sendCommand({type: "nb-lab:probe", embedId: "emb-draft", x: 60, y: 50});
            const probed = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:probe-result"}> => e.type === "nb-lab:probe-result").at(-1);
            expect(probed?.node).not.toBeNull();
            expect(probed?.node?.tag).toBe("button");
            expect(probed?.node?.text).toBe("连接服务");
            expect(probed?.node?.componentName).toBe("DraftActionButton");
            expect(probed?.node?.rect).toEqual({left: 32, top: 40, width: 120, height: 32});

            // P2-2 回归：指针落到内联 <svg><path> 时回落至外层 <button> HTMLElement，不闪烁回退整画布。
            ctx.sendCommand({type: "nb-lab:probe", embedId: "emb-draft", x: 40, y: 50});
            const svgProbed = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:probe-result"}> => e.type === "nb-lab:probe-result").at(-1);
            expect(svgProbed?.node).not.toBeNull();
            expect(svgProbed?.node?.tag).toBe("button");
            expect(svgProbed?.node?.componentName).toBe("DraftActionButton");
            expect(svgProbed?.node?.rect).toEqual({left: 32, top: 40, width: 120, height: 32});

            ctx.sendCommand({type: "nb-lab:probe", embedId: "emb-draft", x: 1, y: 1});
            const outside = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:probe-result"}> => e.type === "nb-lab:probe-result").at(-1);
            expect(outside?.node).toBeNull();

            // 切到带 props 的 empty 场景立即生效
            ctx.sendCommand({type: "nb-lab:set-state", embedId: "emb-draft", scene: "empty"});
            await waitUntil("草稿切换至空态", () => ctx.wrapper.text().includes("空态提示"), {timeoutMs: 5_000});
        } finally {
            document.elementFromPoint = origElementFromPoint;
            const idx = labFixtures.indexOf(syntheticFixture);
            if (idx >= 0) labFixtures.splice(idx, 1);
        }
    });

    it("响应 nb-lab:highlight 绘制聚光高亮框与角标、仅滚内部滚动区、兼容缩放补偿并容错非法选择器", async () => {
        const ScrollableDraftView = defineComponent({
            name: "ScrollableDraftView",
            setup() {
                return () => h("div", {class: "hl-test-root"}, [
                    h("div", {"data-scroll-pane": "1", style: {height: "140px", overflowY: "auto"}}, [
                        h("button", {type: "button", "data-title-action": "nbook.plot.title.cheat"}, "本章剧情"),
                        h("div", {"data-run-item": "a"}, "运行 1"),
                        h("div", {"data-run-item": "b"}, "运行 2"),
                    ]),
                ]);
            },
        });
        const hlFixture = defineDraftFixture({
            component: "SyntheticHighlightDraft999",
            title: "高亮测试草稿",
            displayMode: "fill",
            scenes: [{id: "default", label: "默认"}],
            load: async () => ({default: ScrollableDraftView}),
        });
        labFixtures.push(hlFixture);

        try {
            const ctx = mountEmbed("?embed=1&c=SyntheticHighlightDraft999&s=default&cw=light&embedId=emb-hl");
            cleanups.push(ctx.cleanup);

            await waitUntil("高亮测试草稿就绪", () => ctx.events.some((e) => e.type === "nb-lab:ready"), {timeoutMs: 15_000});

            const scrollPane = ctx.wrapper.find("[data-scroll-pane]").element as HTMLElement;
            const plotBtn = ctx.wrapper.find('[data-title-action="nbook.plot.title.cheat"]').element as HTMLElement;
            const runItems = ctx.wrapper.findAll("[data-run-item]").map((w) => w.element as HTMLElement);

            Object.defineProperty(scrollPane, "clientHeight", {configurable: true, value: 140});
            Object.defineProperty(scrollPane, "scrollHeight", {configurable: true, value: 420});
            let innerScrollDelta = 0;
            scrollPane.scrollBy = ((opts?: ScrollToOptions | number) => {
                if (typeof opts === "object" && opts && typeof opts.top === "number") innerScrollDelta += opts.top;
            }) as typeof scrollPane.scrollBy;

            let nativeScrollIntoViewCalled = false;
            plotBtn.scrollIntoView = () => {
                nativeScrollIntoViewCalled = true;
            };

            scrollPane.getBoundingClientRect = () => ({
                top: 20, left: 10, right: 410, bottom: 160, width: 400, height: 140, x: 10, y: 20, toJSON: () => ({}),
            });
            plotBtn.getBoundingClientRect = () => ({
                top: 260, left: 48, right: 136, bottom: 292, width: 88, height: 32, x: 48, y: 260, toJSON: () => ({}),
            });
            runItems[0]!.getBoundingClientRect = () => ({
                top: 40, left: 24, right: 224, bottom: 68, width: 200, height: 28, x: 24, y: 40, toJSON: () => ({}),
            });
            runItems[1]!.getBoundingClientRect = () => ({
                top: 76, left: 24, right: 224, bottom: 104, width: 200, height: 28, x: 24, y: 76, toJSON: () => ({}),
            });

            // 1. 单目标 + scale=0.5 缩放补偿 + 内部滚动区自动滚入视野（不触发原生 scrollIntoView 拉扯外层页面）
            ctx.sendCommand({
                type: "nb-lab:highlight",
                embedId: "emb-hl",
                requestId: "req-1",
                selector: '[data-title-action="nbook.plot.title.cheat"]',
                label: "本章剧情分屏钮",
                pinned: true,
                scrollIntoView: true,
                scale: 0.5,
            });

            const res1 = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:highlight-result"}> => e.type === "nb-lab:highlight-result").at(-1);
            expect(res1).toEqual({type: "nb-lab:highlight-result", embedId: "emb-hl", requestId: "req-1", matchedCount: 1});
            expect(innerScrollDelta).toBeGreaterThan(0);
            expect(nativeScrollIntoViewCalled).toBe(false);

            const hlHost = document.documentElement.querySelector("[data-nbdev-highlight-host]")!;
            expect(hlHost).not.toBeNull();
            const boxes1 = hlHost.shadowRoot!.querySelectorAll<HTMLElement>("[data-lab-highlight-box]");
            expect(boxes1.length).toBe(1);
            // scale=0.5 → invScale=2 → pad=6px, borderWidth=4px
            expect(boxes1[0]!.style.left).toBe("42px");
            expect(boxes1[0]!.style.top).toBe("254px");
            expect(boxes1[0]!.style.width).toBe("100px");
            expect(boxes1[0]!.style.height).toBe("44px");
            expect(Number.parseFloat(boxes1[0]!.style.borderWidth)).toBe(4);
            expect(boxes1[0]!.getAttribute("data-pinned")).toBe("true");
            const badge1 = hlHost.shadowRoot!.querySelector<HTMLElement>(".hl-badge")!;
            expect(badge1.hidden).toBe(false);
            expect(badge1.textContent).toBe("本章剧情分屏钮");
            expect(badge1.style.transform).toBe("scale(2)");

            // 2. 多元素匹配：同时框住 2 处，角标显示计数
            ctx.sendCommand({
                type: "nb-lab:highlight",
                requestId: "req-2",
                selector: "[data-run-item]",
                label: "运行行",
                pinned: false,
                scrollIntoView: false,
            });
            const res2 = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:highlight-result"}> => e.type === "nb-lab:highlight-result").at(-1);
            expect(res2?.matchedCount).toBe(2);
            expect(hlHost.shadowRoot!.querySelectorAll("[data-lab-highlight-box]").length).toBe(2);
            expect(badge1.textContent).toBe("运行行 · 2 处");

            // 3. 非法 CSS 选择器与不存在的元素：0 异常并回传 matchedCount=0，聚光层收起
            ctx.sendCommand({
                type: "nb-lab:highlight",
                embedId: "emb-hl",
                requestId: "req-bad",
                selector: "[unclosed-selector",
                label: "坏选择器",
            });
            const resBad = ctx.events.filter((e): e is Extract<LabEmbedEvent, {type: "nb-lab:highlight-result"}> => e.type === "nb-lab:highlight-result").at(-1);
            expect(resBad).toEqual({type: "nb-lab:highlight-result", embedId: "emb-hl", requestId: "req-bad", matchedCount: 0});
            expect(hlHost.shadowRoot!.querySelector(".hl-stage")?.getAttribute("data-visible")).toBe("false");

            // 4. 卸载时彻底移除 documentElement 下的高亮宿主节点
            ctx.cleanup();
            expect(document.documentElement.querySelector("[data-nbdev-highlight-host]")).toBeNull();
        } finally {
            const idx = labFixtures.indexOf(hlFixture);
            if (idx >= 0) labFixtures.splice(idx, 1);
        }
    });
});
