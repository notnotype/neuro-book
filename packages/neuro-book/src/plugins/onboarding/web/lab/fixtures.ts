import {defineComponent, h, ref} from "vue";
import type {Component} from "vue";

import AccountPanel from "nbook/plugins/account/web/components/AccountPanel.vue";
import type {AccountView} from "nbook/plugins/account/shared/contracts";
import {createSubjectFixture, defineLabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {SettingsPageSubject} from "nbook/plugins/settings/web/lab/page-fixture";
import type {SettingDefinition} from "nbook/shared/settings";

import {onboardingSettings} from "../../shared/contracts";
import type NewWorkSettingsPage from "../components/NewWorkSettingsPage.vue";
import type OnboardingWizard from "../components/OnboardingWizard.vue";
import {onboardingCatalogs} from "../text";
import type {ConnectView} from "../connect-ai";
import type {OnboardingView} from "../onboarding";
import {ONBOARDING_STEPS} from "../onboarding";
import {THEME_THUMBNAILS} from "../theme-thumbnails";
import {withOnboardingText} from "./onboarding-text";

type Props = {view: Omit<OnboardingView, "message">; error: string | null; accountSlot: boolean};

/**
 * 首次引导（onboarding.first-run）的场景：五步各一到几个子状态（外观与暗色、登录、两项偏好的各选项、连接 AI 的三种状态与成功失败、
 * 纯手搓的收起态、收尾的浏览器与桌面与遥测）。外框尺寸全程不变，所以这里每个场景都是同一块画布上同一尺寸的框。
 * 场景 id 是 `english` 或以 `-english` 结尾的用英文界面。
 */
const THEMES = [
    {id: "nbook", name: "米黄", thumbnails: THEME_THUMBNAILS.nbook ?? null},
    {id: "xiang", name: "缃黄", thumbnails: THEME_THUMBNAILS.xiang ?? null},
    {id: "nbook.theme-study.study", name: "书房", thumbnails: THEME_THUMBNAILS["nbook.theme-study.study"] ?? null},
    {id: "macos", name: "macOS", thumbnails: THEME_THUMBNAILS.macos ?? null},
    {id: "eye-green", name: "护眼绿", thumbnails: THEME_THUMBNAILS["eye-green"] ?? null},
    {id: "eye-sepia", name: "素笺暖", thumbnails: THEME_THUMBNAILS["eye-sepia"] ?? null},
    {id: "moon-gray", name: "月影灰", thumbnails: THEME_THUMBNAILS["moon-gray"] ?? null},
    {id: "acme.paper", name: "插件给的一个名字很长的主题", thumbnails: null},
];

const CHOOSE: ConnectView = {mode: "choose", provider: null, secret: "", name: "", address: "", phase: "idle", failure: null, connected: null};
const form = (patch: Partial<ConnectView> = {}): ConnectView => ({...CHOOSE, mode: "form", provider: "deepseek", ...patch});

const base: Props = {
    view: {
        open: true,
        step: 1,
        steps: ONBOARDING_STEPS,
        themes: THEMES,
        theme: "nbook",
        appearance: "light",
        dark: false,
        locales: [{value: "zh-CN", label: "简体中文"}, {value: "en-US", label: "English"}],
        locale: "zh-CN",
        defaultMode: "scene",
        aiAssist: "light",
        aiRevealed: false,
        ai: CHOOSE,
        aiConnected: false,
        account: {available: true, phase: "signed-out", name: null},
        desktop: null,
        hasTelemetry: false,
        busy: false,
    },
    error: null,
    accountSlot: true,
};

const at = (step: number, patch: Partial<Props["view"]> = {}, rest: Partial<Props> = {}) => ({props: {...base, ...rest, view: {...base.view, step, ...patch}}});

const DESKTOP: NonNullable<OnboardingView["desktop"]> = {
    options: {desktopShortcut: true, terminalCommand: true, openAtLogin: false, tray: false},
    shownOptions: ["desktopShortcut", "terminalCommand", "openAtLogin", "tray"],
    places: {stateRoot: "C:\\Users\\lin\\AppData\\Local\\NeuroBook", library: "C:\\Users\\lin\\Documents\\NeuroBook"},
    libraryMissing: false,
    message: null,
};

const SIGNED_OUT: AccountView = {status: {phase: "signed-out", configured: true, skipped: false, account: null, expiresAt: null, lastError: null, quota: null}, unavailable: false, starting: false, loginUrl: null, blocked: false, startError: null};

function scenes() {
    return [
        {id: "appearance", label: "第 1 步：外观与语言", input: at(1)},
        {id: "appearance-dark", label: "第 1 步：选了暗色", input: at(1, {appearance: "dark", dark: true})},
        {id: "appearance-more", label: "第 1 步：选中的在“更多主题”里", input: at(1, {theme: "eye-green"})},
        {id: "appearance-english", label: "英文界面（第 1 步）", input: at(1, {locale: "en-US"})},
        {id: "account", label: "第 2 步：登录", input: {...at(2), slots: {account: true}}},
        {id: "account-none", label: "第 2 步：这个版本没有账号登录", input: at(2, {account: {available: false, phase: null, name: null}}, {accountSlot: false})},
        {id: "preferences", label: "第 3 步：偏好（场景模式、轻量协作）", input: at(3)},
        {id: "preferences-ide-deep", label: "第 3 步：IDE 模式、深度共创", input: at(3, {defaultMode: "ide", aiAssist: "deep"})},
        {id: "preferences-manual", label: "第 3 步：纯手搓", input: at(3, {aiAssist: "manual"})},
        {id: "preferences-english", label: "英文界面（第 3 步）", input: at(3, {locale: "en-US"})},
        {id: "ai-choose", label: "第 4 步：三张方式卡片", input: at(4)},
        {id: "ai-key", label: "第 4 步：填写密钥（DeepSeek）", input: at(4, {ai: form()})},
        {id: "ai-ollama", label: "第 4 步：本机 Ollama 不要密钥", input: at(4, {ai: form({provider: "ollama", address: "http://localhost:11434/v1"})})},
        {id: "ai-custom", label: "第 4 步：自定义要名称与地址", input: at(4, {ai: form({provider: "custom"})})},
        {id: "ai-working", label: "第 4 步：正在测试连接", input: at(4, {ai: form({secret: "sk-demo", phase: "working"})})},
        {id: "ai-failed", label: "第 4 步：密钥不对", input: at(4, {ai: form({secret: "sk-demo", phase: "failed", failure: "auth"})})},
        {id: "ai-connected", label: "第 4 步：连通并设为默认", input: at(4, {aiConnected: true, ai: form({secret: "sk-demo", phase: "connected", connected: {ms: 612, providerName: "DeepSeek", reference: "deepseek/deepseek-v4-flash", bound: true, keptMain: false}})})},
        {id: "ai-kept-main", label: "第 4 步：连通、原来的默认没有换", input: at(4, {aiConnected: true, ai: form({secret: "sk-demo", phase: "connected", connected: {ms: 612, providerName: "DeepSeek", reference: "deepseek/deepseek-v4-flash", bound: false, keptMain: true}})})},
        {id: "ai-manual", label: "第 4 步：纯手搓，先收起", input: at(4, {aiAssist: "manual"})},
        {id: "ai-unavailable", label: "第 4 步：连不上模型服务", input: at(4, {ai: null})},
        {id: "ai-english", label: "英文界面（第 4 步）", input: at(4, {locale: "en-US"})},
        {id: "finish", label: "第 5 步：浏览器里的收尾", input: at(5)},
        {id: "finish-signed-in", label: "第 5 步：登录并连好 AI", input: at(5, {aiConnected: true, account: {available: true, phase: "signed-in", name: "林夕"}})},
        {id: "finish-desktop", label: "第 5 步：桌面里的收尾", input: at(5, {desktop: DESKTOP})},
        {id: "finish-desktop-error", label: "第 5 步：桌面设置写入失败", input: at(5, {desktop: DESKTOP}, {error: "登录时打开没有改成（设置文件写不进去），回到了原来的值。"})},
        {id: "finish-telemetry", label: "第 5 步：桌面加“发送哪些数据”", input: {props: {...at(5, {desktop: DESKTOP, hasTelemetry: true}).props}, slots: {telemetry: true}}},
        {id: "finish-busy", label: "第 5 步：按了开始写作、正在写", input: at(5, {desktop: DESKTOP, busy: true})},
        {id: "finish-english", label: "英文界面（第 5 步）", input: at(5, {locale: "en-US", desktop: DESKTOP})},
    ];
}

/** 登录一步的面板：用真实的账号面板，在场景里固定显示未登录。 */
const accountPreview: Component = defineComponent({name: "AccountPanelPreview", setup: () => () => h(AccountPanel, {view: SIGNED_OUT, variant: "step"})});

/** 插槽里放的“发送哪些数据”：遥测的零件本身是受控的，这里在本地记两个开关，拨了就跟着变（宿主的在途值在 `telemetry/web/wizard-step.ts`）。 */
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
    defineLabFixture<SettingsPageSubject<typeof NewWorkSettingsPage>>({
        component: "NewWorkSettingsPage",
        noInput: "页面只收窗口的上下文与配置服务，值从配置里读，没有可登记的 JSON 输入",
        scenes: [
            {id: "default", label: "场景、轻量协作"},
            {id: "ide-deep", label: "IDE、深度共创：左边有目录，右边有对话"},
            {id: "manual", label: "纯手搓：小样里没有助手"},
        ],
        load: async () => (await import("nbook/plugins/settings/web/lab/page-fixture")).createSettingsPageFixture((await import("../components/NewWorkSettingsPage.vue")).default, {
            plugin: "nbook.onboarding",
            catalogs: onboardingCatalogs,
            settings: [onboardingSettings.defaultMode, onboardingSettings.aiAssist] as ReadonlyArray<SettingDefinition<unknown>>,
            layers: {
                "ide-deep": {user: {values: {[onboardingSettings.defaultMode.key]: "ide", [onboardingSettings.aiAssist.key]: "deep"}}},
                "manual": {user: {values: {[onboardingSettings.aiAssist.key]: "manual"}}},
            },
        }),
    }),
    defineLabFixture<typeof OnboardingWizard>({
        component: "OnboardingWizard",
        slots: ["account", "telemetry"],
        scenes: scenes(),
        load: async () => {
            const [wizard, step] = await Promise.all([
                import("../components/OnboardingWizard.vue"),
                import("nbook/plugins/telemetry/web/components/TelemetryWizardStep.vue"),
            ]);
            const preview = telemetryStepPreview(step.default);
            return withOnboardingText(createSubjectFixture<typeof OnboardingWizard>(wizard.default, {
                events: ["change", "open-place", "next", "back", "skip", "finish", "reveal-ai", "ai-enter", "ai-choose", "ai-leave", "ai-set", "ai-connect", "ai-bind-main"],
                class: "",
                slotPresets: {account: () => h(accountPreview), telemetry: () => h(preview)},
            }));
        },
    }),
];
