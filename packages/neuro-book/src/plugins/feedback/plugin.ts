import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {FEEDBACK_PLUGIN, feedbackSettings} from "./shared/contracts";

/**
 * 问卷（docs/specs/feedback/surveys.md）：从官方站的反馈模块取问卷、在本机判断邀请谁、把用户确认过的答卷按
 * docs/specs/feedback/protocol.md 交上去。
 *
 * 服务端入口（`backend/plugin.ts`）取清单、选窗口交出邀请、存下与发送答卷；窗口入口（`web/plugin.ts`）显示邀请、作答对话框与设置页
 * “问卷”，报告窗口在不在前台。
 */
export const descriptor: PluginDescriptor = {
    id: FEEDBACK_PLUGIN,
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [...feedbackSettings.contributions],
};
