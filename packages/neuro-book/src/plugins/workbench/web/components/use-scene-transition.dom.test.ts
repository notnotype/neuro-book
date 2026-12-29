/**
 * 场景切换动画设置与 GPU 合成层编排（`sceneTransitionSetting` + `useSceneTransition`）的单元测试与 DOM 测试：
 * 覆盖设置声明与控件选择（必须走 Select 下拉，绝不走 SegmentedControl）、6 档合成关键帧纯计算、
 * `prefers-reduced-motion: reduce` 自动回退 `none`，以及切换期间同步屏蔽 NestedGrid 几何重排与动画调用。
 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, ref} from "vue";

import {resolveForm} from "@notnotype/nb-form";

import {testTextPort} from "nbook/shared/testing/text-port";
import type {SettingDeclaration} from "nbook/shared/settings";
import {settingForm} from "nbook/ui/settings/setting-form";

import {sceneTransitionSetting} from "../../shared/contracts";
import type {SceneTransitionMode} from "../../shared/contracts";
import type {WorkbenchMode} from "../../shared/scenes";
import {workbenchText} from "../../shared/text";
import {workbenchCatalogs} from "../text";
import {normalizeSceneTransitionMode, resolveSceneTransitionSpec, useSceneTransition} from "./use-scene-transition";

const mounted: Array<{unmount(): void}> = [];
const originalMatchMedia = window.matchMedia;

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    window.matchMedia = originalMatchMedia;
    document.body.innerHTML = "";
});

function installMatchMedia(initialReduced: boolean) {
    let matches = initialReduced;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    window.matchMedia = ((query: string): MediaQueryList => ({
        media: query,
        get matches() {
            return query.includes("prefers-reduced-motion") ? matches : false;
        },
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
            if (typeof listener === "function") listeners.add(listener as (event: MediaQueryListEvent) => void);
        },
        removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
            if (typeof listener === "function") listeners.delete(listener as (event: MediaQueryListEvent) => void);
        },
        dispatchEvent: () => true,
    })) as typeof window.matchMedia;

    return {
        setReduced(next: boolean): void {
            matches = next;
            for (const listener of listeners) listener({matches: next} as MediaQueryListEvent);
        },
    };
}

describe("sceneTransitionSetting 声明与控件选型", () => {
    it("注册在外观->界面分组，默认 crossfade，5 档选项完整且由表单选为 Select 下拉控件", () => {
        const decl = sceneTransitionSetting.declaration;
        expect(decl.section).toBe("nbook.appearance");
        expect(decl.group).toBe("ui");
        expect(decl.layers).toEqual(["user"]);
        expect(decl.default).toBe("crossfade");

        const choices = (Array.isArray(decl.choices) ? decl.choices : []).map((choice) => ({
            ...choice,
            title: choice.title ?? String(choice.value),
        }));
        const fullDecl: SettingDeclaration = {...decl, title: workbenchText("settings.sceneTransition.title"), choices};
        const portZh = testTextPort("zh-CN", {"nbook.workbench": workbenchCatalogs});
        const formZh = settingForm(fullDecl, "zh-CN", portZh);
        const resolved = resolveForm(formZh.schema);
        expect(resolved.root.widget).toBe("select");
        expect(formZh.hints.choices?.map((choice) => choice.value)).toEqual([
            "crossfade",
            "slide",
            "drawer",
            "focus",
            "none",
        ]);
        expect(formZh.hints.choices?.every((choice) => typeof choice.label === "string" && choice.label.length > 0)).toBe(true);

        const portEn = testTextPort("en-US", {"nbook.workbench": workbenchCatalogs});
        const formEn = settingForm(fullDecl, "en-US", portEn);
        expect(formEn.hints.choices?.map((choice) => choice.label)).toEqual([
            "Pure crossfade · 200ms",
            "Directional slide · 240ms",
            "Smooth drawer · 260ms",
            "Bookmark focus · 220ms",
            "Instant · 0ms",
        ]);
    });
});

describe("resolveSceneTransitionSpec 纯合成层关键帧", () => {
    const ALL_MODES: ReadonlyArray<SceneTransitionMode> = ["crossfade", "slide", "drawer", "focus", "none"];

    it("所有非 none 档位只触碰 GPU 合成属性（opacity/transform/clipPath），绝不改动 width/left/height", () => {
        const allowedKeys = new Set(["opacity", "transform", "clipPath"]);
        for (const mode of ALL_MODES) {
            for (const sidebar of ["same", "open", "close", "none"] as const) {
                const spec = resolveSceneTransitionSpec(mode, 1, sidebar, -275);
                if (mode === "none") {
                    expect(spec).toBeNull();
                    continue;
                }
                expect(spec).not.toBeNull();
                for (const frame of [...spec!.sidebarKeyframes, ...spec!.mainKeyframes]) {
                    for (const key of Object.keys(frame)) {
                        expect(allowedKeys.has(key), `${mode}/${sidebar} used non-composited key ${key}`).toBe(true);
                    }
                }
            }
        }
    });

    it("历史配置值 page-lift 或未知值安全回退为默认 crossfade", () => {
        expect(normalizeSceneTransitionMode("page-lift")).toBe("crossfade");
        expect(normalizeSceneTransitionMode("unknown")).toBe("crossfade");
        expect(normalizeSceneTransitionMode(undefined)).toBe("crossfade");
        const fallbackSpec = resolveSceneTransitionSpec("page-lift" as unknown as SceneTransitionMode, 1, "same")!;
        expect(fallbackSpec.mode).toBe("crossfade");
        expect(fallbackSpec.durationMs).toBe(200);
    });

    it("drawer 在同有侧栏无位移时走 200ms 静淡零外框动画，在无->有时走 260ms 抽屉推出并同步跟位主区", () => {
        const same = resolveSceneTransitionSpec("drawer", 1, "same", 0)!;
        expect(same.durationMs).toBe(200);
        expect(same.animateSidebarFrame).toBe(false);
        expect(same.mainKeyframes[0]).toEqual({opacity: 0});

        const ideShift = resolveSceneTransitionSpec("drawer", 1, "same", -57)!;
        expect(ideShift.mainKeyframes[0]?.transform).toBe("translateX(-57px)");

        const open = resolveSceneTransitionSpec("drawer", 1, "open", -275)!;
        expect(open.durationMs).toBe(260);
        expect(open.animateSidebarFrame).toBe(true);
        expect(open.mainKeyframes[0]?.transform).toBe("translateX(-140px)");

        const close = resolveSceneTransitionSpec("drawer", 1, "close", 275)!;
        expect(close.durationMs).toBe(260);
        expect(close.mainKeyframes[0]?.transform).toBe("translateX(140px)");
    });

    it("slide 与 focus 具备一眼可辨的清晰幅度与方向", () => {
        const forward = resolveSceneTransitionSpec("slide", 1, "same")!;
        const backward = resolveSceneTransitionSpec("slide", -1, "same")!;
        expect(forward.durationMs).toBe(240);
        expect(forward.mainKeyframes[0]?.transform).toBe("translateX(28px)");
        expect(backward.mainKeyframes[0]?.transform).toBe("translateX(-28px)");

        const focus = resolveSceneTransitionSpec("focus", 1, "same")!;
        expect(focus.durationMs).toBe(220);
        expect(focus.mainKeyframes[0]?.transform).toBe("scale(0.972)");
    });
});

describe("useSceneTransition 运行时编排", () => {
    it("系统开启 prefers-reduced-motion: reduce 时自动回退 none，关闭后恢复设置值", async () => {
        const media = installMatchMedia(true);
        const mode = ref<WorkbenchMode>("scene");
        const sceneId = ref<string | null>("writing");
        const sidebarVisible = ref(true);
        const preference = ref<SceneTransitionMode>("drawer");
        let exposed!: ReturnType<typeof useSceneTransition>;

        const Host = defineComponent({
            setup() {
                exposed = useSceneTransition({
                    surfaceRoot: () => null,
                    mode: () => mode.value,
                    sceneId: () => sceneId.value,
                    sceneOrder: () => ["writing", "canon", "causal", "arrange"],
                    sidebarVisible: () => sidebarVisible.value,
                    preference: () => preference.value,
                });
                return () => h("div");
            },
        });
        mounted.push(mount(Host));

        expect(exposed.reducedMotion.value).toBe(true);
        expect(exposed.effectiveMode.value).toBe("none");

        media.setReduced(false);
        await nextTick();
        expect(exposed.reducedMotion.value).toBe(false);
        expect(exposed.effectiveMode.value).toBe("drawer");

        preference.value = "slide";
        await nextTick();
        expect(exposed.effectiveMode.value).toBe("slide");

        // 历史废弃值 page-lift 传入时也安全回退到默认 crossfade
        preference.value = "page-lift" as unknown as SceneTransitionMode;
        await nextTick();
        expect(exposed.effectiveMode.value).toBe("crossfade");
    });

    it("切景同步屏蔽 NestedGrid 几何过渡并在侧栏/主区可见内容上播放所选档位动画", async () => {
        installMatchMedia(false);
        const mode = ref<WorkbenchMode>("scene");
        const sceneId = ref<string | null>("writing");
        const sidebarVisible = ref(true);
        const preference = ref<SceneTransitionMode>("focus");
        const suppressLog: boolean[] = [];
        const animatedCalls: Array<{region: string; frames: Keyframe[]; duration: number; fill: string | undefined; paused: boolean; played: boolean}> = [];
        const surfaceEl = ref<HTMLElement | null>(null);
        let exposed!: ReturnType<typeof useSceneTransition>;

        const Host = defineComponent({
            setup() {
                exposed = useSceneTransition({
                    surfaceRoot: () => surfaceEl.value,
                    mode: () => mode.value,
                    sceneId: () => sceneId.value,
                    sceneOrder: () => ["writing", "canon", "causal", "arrange"],
                    sidebarVisible: () => sidebarVisible.value,
                    preference: () => preference.value,
                    onSuppressChange: (suppressed) => suppressLog.push(suppressed),
                });
                return () => h("div", {ref: surfaceEl}, [
                    h("div", {"data-surface-region": "sidebar"}),
                    h("div", {class: "nb-grid-content"}, [
                        h("div", {"data-surface-content-region": "sidebar"}),
                    ]),
                    h("div", {class: "nb-grid-content"}, [
                        h("div", {"data-surface-content-region": "main"}),
                    ]),
                ]);
            },
        });

        const wrapper = mount(Host, {attachTo: document.body});
        mounted.push(wrapper);

        for (const el of (wrapper.element as HTMLElement).querySelectorAll<HTMLElement>("[data-surface-region], [data-surface-content-region]")) {
            el.animate = ((frames: Keyframe[], opts?: KeyframeAnimationOptions) => {
                const region = el.dataset.surfaceContentRegion ?? el.dataset.surfaceRegion ?? "";
                const rec = {region, frames, duration: Number(opts?.duration ?? 0), fill: opts?.fill, paused: false, played: false};
                animatedCalls.push(rec);
                return {
                    currentTime: 0,
                    pause: () => {
                        rec.paused = true;
                    },
                    play: () => {
                        rec.played = true;
                    },
                    cancel: () => undefined,
                } as unknown as Animation;
            }) as typeof el.animate;
        }

        // 同有侧栏切景：writing -> canon
        sceneId.value = "canon";
        // 同步阶段必须已开启屏蔽，赶在 NestedGrid pre-flush watcher 之前
        expect(suppressLog[0]).toBe(true);
        expect(exposed.lastDirection.value).toBe("forward");

        await nextTick();
        expect(exposed.lastSidebarKind.value).toBe("same");
        // nextTick 后立刻锁定第 0 帧起点（fill: backwards + paused），绝不先闪终态
        expect(animatedCalls.map((call) => [call.region, call.duration, call.fill, call.paused])).toEqual([
            ["sidebar", 220, "backwards", true],
            ["main", 220, "backwards", true],
        ]);
        expect(animatedCalls[0]?.frames[0]).toEqual({opacity: 0, transform: "scale(0.972)"});
        // 等待下一帧 rAF 正式开播
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(animatedCalls.every((call) => call.played)).toBe(true);

        // 切到 none 档后不应触发任何 animate 调用
        animatedCalls.length = 0;
        preference.value = "none";
        sidebarVisible.value = false;
        sceneId.value = "causal";
        await nextTick();
        expect(animatedCalls.length).toBe(0);
        expect(exposed.lastSidebarKind.value).toBe("close");
    });
});
