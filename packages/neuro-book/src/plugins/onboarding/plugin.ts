import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {ONBOARDING_PLUGIN, onboardingSectionContribution, onboardingSettingContributions} from "./shared/contracts";

/**
 * 应用首次引导（docs/specs/onboarding/first-run.md）：第一次打开 NeuroBook 时的五步引导（外观与语言、登录、工作台与 AI 协作偏好、连接
 * AI、收尾），桌面版与浏览器版共用；帮助菜单随时可以重开。浏览器入口持有引导的流程与“看过了”的记录；服务端入口只读环境开关，让测试
 * 与冒烟能关掉自动弹出。引导里选的两项写作偏好是本插件声明的用户层设置，工作台读它们定新作品的缺省。
 */
export const descriptor: PluginDescriptor = {
    id: ONBOARDING_PLUGIN,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [...onboardingSettingContributions, onboardingSectionContribution],
};
