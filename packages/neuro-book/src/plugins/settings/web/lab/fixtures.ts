import {defineLabFixture, defineSubjectFixture, type LabFixture, type LabHostDriven} from "nbook/plugins/lab/web/scene-kit";
import {SETTINGS_PLACES} from "nbook/plugins/settings/shared/contracts";
import type AboutSettingsPage from "nbook/plugins/settings/web/components/AboutSettingsPage.vue";
import type SettingsPlaceTile from "nbook/plugins/settings/web/components/SettingsPlaceTile.vue";
import type SettingsScopeCover from "nbook/plugins/settings/web/components/SettingsScopeCover.vue";
import type BookSettingsPage from "nbook/plugins/settings/web/components/BookSettingsPage.vue";
import type SettingsWindow from "nbook/plugins/settings/web/components/SettingsWindow.vue";
import {SETTINGS_WINDOW_SCENES} from "./scene-settings";

/** 固定的十三页在场景名里的叫法。 */
const PLACE_NAMES: Readonly<Record<(typeof SETTINGS_PLACES)[number], string>> = {
    appearance: "外观",
    writing: "写作与编辑",
    palette: "正文配色",
    works: "作品",
    models: "服务商与模型",
    bots: "Bot",
    skills: "本领与联网",
    external: "外部 Agent",
    network: "网络代理",
    privacy: "统计与隐私",
    plugins: "插件",
    advanced: "高级",
    about: "关于",
};

/**
 * 设置窗口（docs/specs/settings/settings-window.md）由设置场景的局部宿主驱动（`settings-host.ts`）：产品里同一个窗口模型与
 * 配置实例，配置层换成内存里的拥有者。
 */
export const fixtures: LabFixture[] = [
    defineLabFixture<LabHostDriven<typeof BookSettingsPage>>({
        component: "BookSettingsPage",
        noInput: "窗口的宿主与配置实例由夹具给，值从内存里的配置层读",
        scenes: [
            {id: "own", label: "另设了两项"},
            {id: "follow", label: "没有另设"},
            {id: "category", label: "进到一类：设置行"},
            {id: "broken", label: "这本书的设置文件格式有误，改不了"},
            {id: "own-english", label: "英文界面"},
        ],
        load: async () => (await import("./book-settings-fixture")).bookSettingsFixture,
    }),
    defineLabFixture<typeof SettingsWindow>({
        component: "SettingsWindow",
        noInput: "窗口由场景的局部宿主驱动（窗口模型、配置实例与分区注册表，配置层在内存里），没有可登记的 JSON 输入",
        scenes: SETTINGS_WINDOW_SCENES.map((scene) => ({id: scene.id, label: scene.label})),
        load: async () => (await import("./SettingsWindowFixture.vue")).default,
    }),
    defineSubjectFixture<typeof SettingsPlaceTile>({
        component: "SettingsPlaceTile",
        scenes: [
            ...SETTINGS_PLACES.map((place) => ({id: place, label: PLACE_NAMES[place], input: {props: {place, icon: "i-lucide-square"}}})),
            {id: "other", label: "插件自己的一页：灰色块加它的图标", input: {props: {place: null, icon: "i-lucide-plug"}}},
        ],
        frame: "p-2",
        subject: () => import("nbook/plugins/settings/web/components/SettingsPlaceTile.vue"),
    }),
    defineSubjectFixture<typeof SettingsScopeCover>({
        component: "SettingsScopeCover",
        scenes: [
            {id: "user", label: "所有作品：一摞书", input: {props: {layer: "user"}}},
            {id: "project", label: "打开的这一本", input: {props: {layer: "project"}}},
        ],
        frame: "p-2",
        subject: () => import("nbook/plugins/settings/web/components/SettingsScopeCover.vue"),
    }),
    defineLabFixture<typeof AboutSettingsPage>({
        component: "AboutSettingsPage",
        scenes: [
            {
                id: "desktop-idle",
                label: "桌面端：当前版本、GitHub 主入口与环境诊断复制",
                input: {props: {environment: {version: "0.21.4", stage: "canary", runtimeMode: "desktop", os: "linux", locale: "zh-CN"}}},
            },
            {
                id: "desktop-available",
                label: "桌面端：发现新版本可下载",
                input: {props: {environment: {version: "0.21.4", stage: "canary", runtimeMode: "desktop", os: "windows", locale: "zh-CN"}}},
            },
            {
                id: "desktop-download-failed",
                label: "桌面端：下载未完成可重试",
                input: {props: {environment: {version: "0.21.4", stage: "canary", runtimeMode: "desktop", os: "macos", locale: "zh-CN"}}},
            },
            {
                id: "web-cli",
                label: "网页 / 命令行模式：无报错展示发行页入口",
                input: {props: {environment: {version: "0.21.4", stage: "canary", runtimeMode: "web-cli", os: "linux", locale: "zh-CN"}}},
            },
            {
                id: "desktop-english",
                label: "英文界面（en-US）：桌面端有可用更新",
                input: {props: {environment: {version: "0.21.4", stage: "canary", runtimeMode: "desktop", os: "macos", locale: "en-US"}}},
            },
        ],
        load: async () => (await import("./AboutSettingsPageFixture.vue")).default,
    }),
];
