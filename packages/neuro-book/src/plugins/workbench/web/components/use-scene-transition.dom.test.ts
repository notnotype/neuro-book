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
import {resolveSceneTransitionSpec, useSceneTransition} from "./use-scene-transition";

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
    it("注册在外观->界面分组，默认 drawer，6 档选项完整且由表单选为 Select 下拉控件", () => {
        const decl = sceneTransitionSetting.declaration;
        expect(decl.section).toBe("nbook.appearance");
        expect(decl.group).toBe("ui");
        expect(decl.layers).toEqual(["user"]);
        expect(decl.default).toBe("drawer");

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
            "drawer",
            "crossfade",
            "page-lift",
            "slide",
            "focus",
            "none",
        ]);
        expect(formZh.hints.choices?.every((choice) => typeof choice.label === "string" && choice.label.length > 0)).toBe(true);

        const portEn = testTextPort("en-US", {"nbook.workbench": workbenchCatalogs});
        const formEn = settingForm(fullDecl, "en-US", portEn);
        expect(formEn.hints.choices?.map((choice) => choice.label)).toEqual([
            "Smooth drawer · 220ms",
            "Pure crossfade · 120ms",
            "Page lift · 170ms",
            "Directional slide · 180ms",
            "Bookmark focus · 160ms",
            "Instant · 0ms",
        ]);
    });
});

describe("resolveSceneTransitionSpec 纯合成层关键帧", () => {
    const ALL_MODES: ReadonlyArray<SceneTransitionMode> = ["drawer", "crossfade", "page-lift", "slide", "focus", "none"];

    it("所有非 none 档位只触碰 GPU 合成属性（opacity/transform/clipPath），绝不改动 width/left/height", () => {
        const allowedKeys = new Set(["opacity", "transform", "clipPath"]);
        for (const mode of ALL_MODES) {
            for (const sidebar of ["same", "open", "close", "none"] as const) {
                const spec = resolveSceneTransitionSpec(mode, 1, sidebar);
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

    it("drawer 在同有侧栏时走 120ms 静淡零外框动画，在无->有时走 220ms 抽屉推出", () => {
        const same = resolveSceneTransitionSpec("drawer", 1, "same")!;
        expect(same.durationMs).toBe(120);
        expect(same.animateSidebarFrame).toBe(false);

        const open = resolveSceneTransitionSpec("drawer", 1, "open")!;
        expect(open.durationMs).toBe(220);
        expect(open.animateSidebarFrame).toBe(true);
    });

    it("slide 按切换方向给相反的 12px 水平位移", () => {
        const forward = resolveSceneTransitionSpec("slide", 1, "same")!;
        const backward = resolveSceneTransitionSpec("slide", -1, "same")!;
        expect(forward.mainKeyframes[0]?.transform).toBe("translateX(12px)");
        expect(backward.mainKeyframes[0]?.transform).toBe("translateX(-12px)");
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

        preference.value = "page-lift";
        await nextTick();
        expect(exposed.effectiveMode.value).toBe("page-lift");
    });

    it("切景同步屏蔽 NestedGrid 几何过渡并在侧栏/主区可见内容上播放所选档位动画", async () => {
        installMatchMedia(false);
        const mode = ref<WorkbenchMode>("scene");
        const sceneId = ref<string | null>("writing");
        const sidebarVisible = ref(true);
        const preference = ref<SceneTransitionMode>("focus");
        const suppressLog: boolean[] = [];
        const animatedCalls: Array<{region: string; frames: Keyframe[]; duration: number}> = [];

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
                animatedCalls.push({region, frames, duration: Number(opts?.duration ?? 0)});
                return {cancel: () => undefined} as unknown as Animation;
            }) as typeof el.animate;
        }

        // 同有侧栏切景：writing -> canon
        sceneId.value = "canon";
        // 同步阶段必须已开启屏蔽，赶在 NestedGrid pre-flush watcher 之前
        expect(suppressLog[0]).toBe(true);
        expect(exposed.lastDirection.value).toBe("forward");
        expect(exposed.lastSidebarKind.value).toBe("same");

        await nextTick();
        expect(animatedCalls.map((call) => [call.region, call.duration])).toEqual([
            ["sidebar", 160],
            ["main", 160],
        ]);
        expect(animatedCalls[0]?.frames[0]).toEqual({opacity: 0, transform: "scale(0.988)"});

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
