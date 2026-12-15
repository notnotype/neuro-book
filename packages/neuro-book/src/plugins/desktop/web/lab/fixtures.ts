import {defineComponent, h, ref} from "vue";
import type {Component} from "vue";

import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type FirstRunWizard from "nbook/plugins/desktop/web/components/FirstRunWizard.vue";
import {withDesktopText} from "./desktop-text";
import {FIRST_RUN_THUMBNAILS} from "nbook/plugins/desktop/web/first-run-assets";

/**
 * 首次启动向导（desktop-shell 输出 34）的场景：四步、便携版、写入失败、作品目录还没建、插件主题、英文；遥测交出那一步时的五步
 * （`telemetry-` 开头，打开 `telemetry` 插槽放那一步的内容；含写入中与两种写入失败）。
 */
function firstRunScenes() {
    const themes = [
        {id: "nbook", name: "NeuroBook", thumbnails: FIRST_RUN_THUMBNAILS.nbook ?? null},
        {id: "macos", name: "macOS", thumbnails: FIRST_RUN_THUMBNAILS.macos ?? null},
        {id: "eye-green", name: "护眼绿", thumbnails: FIRST_RUN_THUMBNAILS["eye-green"] ?? null},
        {id: "eye-sepia", name: "护眼米黄", thumbnails: FIRST_RUN_THUMBNAILS["eye-sepia"] ?? null},
    ];
    const base = {
        open: true,
        step: 1 as const,
        themes,
        theme: "nbook",
        appearance: "system" as const,
        dark: false,
        locales: [{value: "zh-CN", label: "简体中文"}, {value: "en-US", label: "English"}],
        locale: "zh-CN",
        options: {desktopShortcut: true, terminalCommand: true, openAtLogin: false, tray: false},
        shownOptions: ["desktopShortcut", "terminalCommand", "openAtLogin", "tray"] as Array<"desktopShortcut" | "terminalCommand" | "openAtLogin" | "tray">,
        places: {stateRoot: "C:\\Users\\lin\\AppData\\Local\\NeuroBook", library: "C:\\Users\\lin\\Documents\\NeuroBook"},
        libraryMissing: false,
        error: null,
    };
    return [
        {id: "welcome", label: "第 1 步：欢迎", input: {props: base}},
        {id: "appearance", label: "第 2 步：外观", input: {props: {...base, step: 2 as const}}},
        {id: "appearance-dark", label: "第 2 步：选了暗色", input: {props: {...base, step: 2 as const, appearance: "dark" as const, dark: true, theme: "eye-green"}}},
        {id: "plugin-theme", label: "第 2 步：插件主题没有缩略图，当前是自建主题", input: {props: {...base, step: 2 as const, theme: "user.my-theme", themes: [...themes, {id: "acme.paper", name: "Paper", thumbnails: null}]}}},
        {id: "desktop", label: "第 3 步：桌面", input: {props: {...base, step: 3 as const}}},
        {id: "desktop-portable", label: "第 3 步：便携版只有关窗去向", input: {props: {...base, step: 3 as const, shownOptions: ["tray"] as Array<"desktopShortcut" | "terminalCommand" | "openAtLogin" | "tray">}}},
        {id: "desktop-error", label: "第 3 步：写入失败", input: {props: {...base, step: 3 as const, error: "登录时打开没有改成，回到了原来的值。"}}},
        {id: "ready", label: "第 4 步：准备好了", input: {props: {...base, step: 4 as const}}},
        {id: "ready-missing", label: "第 4 步：作品目录还没建、路径很长", input: {props: {...base, step: 4 as const, libraryMissing: true, places: {stateRoot: "C:\\Users\\a-very-long-user-name-for-testing\\AppData\\Local\\NeuroBook\\with\\a\\deep\\nested\\path\\to\\wrap", library: "D:\\Writing\\NeuroBook"}}}},
        {id: "english", label: "英文界面（第 3 步）", input: {props: {...base, step: 3 as const, locale: "en-US"}}},
        {id: "appearance-english", label: "英文界面（第 2 步）", input: {props: {...base, step: 2 as const, locale: "en-US"}}},
        {id: "telemetry", label: "五步：第 4 步发送哪些数据", input: {props: {...base, steps: FIVE_STEPS, step: 4}, slots: {telemetry: true}}},
        {id: "telemetry-busy", label: "五步：按了下一步、正在写", input: {props: {...base, steps: FIVE_STEPS, step: 4, busy: true}, slots: {telemetry: true}}},
        {id: "telemetry-error", label: "五步：选择没有保存", input: {props: {...base, steps: FIVE_STEPS, step: 4, error: "选择没有保存（设置文件写不进去），再按一次“下一步”试试。"}, slots: {telemetry: true}}},
        {id: "telemetry-record-failed", label: "五步：选择已经保存、这一步没记下", input: {props: {...base, steps: FIVE_STEPS, step: 4, error: "选择已经保存，这一步没能记下，再按一次“下一步”。"}, slots: {telemetry: true}}},
        {id: "telemetry-ready", label: "五步：第 5 步准备好了", input: {props: {...base, steps: FIVE_STEPS, step: 5}}},
        {id: "telemetry-english", label: "英文界面（五步，第 4 步）", input: {props: {...base, steps: FIVE_STEPS, step: 4, locale: "en-US"}, slots: {telemetry: true}}},
    ];
}

const FIVE_STEPS = ["welcome", "appearance", "desktop", "telemetry", "ready"] as Array<"welcome" | "appearance" | "desktop" | "telemetry" | "ready">;

/** 插槽里放的那一步：遥测的零件本身是受控的，这里在本地记两个开关，拨了就跟着变（宿主的在途值在 `telemetry/web/wizard-step.ts`）。 */
function telemetryStepPreview(step: Component): Component {
    return defineComponent({
        name: "TelemetryStepPreview",
        setup() {
            const basic = ref(true);
            const usage = ref(false);
            return () => h(step, {
                "basic": basic.value,
                "usage": basic.value && usage.value,
                "onUpdate:basic": (value: boolean) => (basic.value = value),
                "onUpdate:usage": (value: boolean) => (usage.value = value),
            });
        },
    });
}

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof FirstRunWizard>({
        component: "FirstRunWizard",
        slots: ["telemetry"],
        scenes: firstRunScenes(),
        load: async () => {
            const [wizard, step] = await Promise.all([
                import("nbook/plugins/desktop/web/components/FirstRunWizard.vue"),
                import("nbook/plugins/telemetry/web/components/TelemetryWizardStep.vue"),
            ]);
            const preview = telemetryStepPreview(step.default);
            return withDesktopText(createSubjectFixture<typeof FirstRunWizard>(wizard.default, {
                events: ["change", "open-place", "next", "back", "skip", "finish"],
                class: "",
                slotPresets: {telemetry: () => h(preview)},
            }));
        },
    }),
];
