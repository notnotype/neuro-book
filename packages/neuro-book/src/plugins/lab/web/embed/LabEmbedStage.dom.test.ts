import {afterEach, describe, expect, it} from "vitest";
import {mount, type VueWrapper} from "@vue/test-utils";
import {nextTick} from "vue";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {hostTextProvides} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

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
});
