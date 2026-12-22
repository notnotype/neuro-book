/**
 * `nbook.onboarding` 的合同（docs/specs/onboarding/first-run.md）：引导里选的两项写作偏好（用户层设置，工作台读它们定新作品的缺省）、
 * 重开引导的命令 id，与服务端读环境开关的远程服务。两端共用，不碰 DOM、Bun 与 Node API。
 */

import {Type} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/contracts";
import {defineSettings} from "nbook/shared/settings";

/** 第二步“登录”的贡献位，声明在 `./account-step`；别的插件跨插件只能引用本文件，所以从这里再交出。 */
export {accountStepPoint, ONBOARDING_ACCOUNT_POINT} from "./account-step";

export const ONBOARDING_PLUGIN = "nbook.onboarding";

/** “帮助”菜单与命令面板里重开引导的命令。 */
export const ONBOARDING_COMMAND = "nbook.help.onboarding";

/** 关掉自动弹出的环境变量（只认关，同 `NBOOK_TELEMETRY`）：测试夹具与冒烟脚本用，命令仍能手动打开。 */
export const ONBOARDING_ENV = "NBOOK_ONBOARDING";

/** 设置窗口里这两项所在的分区。 */
export const ONBOARDING_SECTION = "nbook.onboarding.preferences";
export const ONBOARDING_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    title: {"zh-CN": "写作偏好", "en-US": "Writing preferences"},
    description: {"zh-CN": "新作品打开时的工作台模式与 AI 助手的缺省呈现。", "en-US": "How the workbench opens for new works and how present the AI helper is by default."},
    icon: "i-lucide-sliders-horizontal",
    category: "app",
    place: "works",
    order: 20,
};

export type DefaultMode = "scene" | "ide";
/** AI 辅助程度：纯手搓不出现任何 AI 入口，轻量协作收成一枚胶囊、需要时再展开，深度共创打开浮窗。 */
export type AiAssist = "manual" | "light" | "deep";

export const {settings: onboardingSettings, contributions: onboardingSettingContributions} = defineSettings(ONBOARDING_PLUGIN, {
    defaultMode: {
        schema: Type.Union([Type.Literal("scene"), Type.Literal("ide")]),
        default: "scene",
        title: {"zh-CN": "新作品的工作台模式", "en-US": "Workbench mode for new works"},
        description: {"zh-CN": "还没有打开过的作品按这个模式开始；已经打开过的作品记着自己的模式。", "en-US": "Works you have not opened yet start in this mode; works opened before keep their own."},
        choices: [
            {value: "scene", title: {"zh-CN": "场景模式", "en-US": "Scene mode"}},
            {value: "ide", title: {"zh-CN": "IDE 模式", "en-US": "IDE mode"}},
        ],
        layers: ["user"],
        section: ONBOARDING_SECTION,
        order: 10,
    },
    aiAssist: {
        schema: Type.Union([Type.Literal("manual"), Type.Literal("light"), Type.Literal("deep")]),
        default: "light",
        title: {"zh-CN": "AI 辅助程度", "en-US": "AI assistance"},
        description: {"zh-CN": "决定 AI 助手浮窗缺省怎么出现：纯手搓隐藏，轻量协作收成胶囊，深度共创展开。已经调整过浮窗的作品不受影响。", "en-US": "How the AI helper window appears by default: hidden, collapsed to a pill, or open. Works where you already adjusted it are not affected."},
        choices: [
            {value: "manual", title: {"zh-CN": "纯手搓", "en-US": "Fully manual"}},
            {value: "light", title: {"zh-CN": "轻量协作", "en-US": "Light collaboration"}},
            {value: "deep", title: {"zh-CN": "深度共创", "en-US": "Deep co-creation"}},
        ],
        layers: ["user"],
        section: ONBOARDING_SECTION,
        order: 20,
    },
});

export const onboardingSectionContribution = {capability: SETTINGS_SECTIONS_POINT, id: ONBOARDING_SECTION, declaration: ONBOARDING_SECTION_DECLARATION};

const Empty = Type.Object({}, {additionalProperties: false});

export const onboardingRemoteContract = defineRemoteService({
    id: "nbook.onboarding/onboarding",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        /** 窗口要不要在记录还没有时自动弹出引导：启动环境关掉时为 `auto: false`。 */
        config: {input: Empty, output: Type.Object({auto: Type.Boolean()}, {additionalProperties: false}), effect: "read"},
    },
});
