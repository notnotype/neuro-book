/**
 * `nbook.feedback` 的窗口定义：工作台页里的邀请、前台报告与作答对话框的浮层（`invite.ts`），设置窗口的“问卷”页（`settings-page.ts`）。
 * 两个入口分开：设置页只在窗口第一次显示它时激活，邀请在每个窗口启动时激活。对话里的 `feedback_draft` 卡片（`tool-cards.ts`）也在启动时登记给
 * `nbook.agent`。
 */

import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {descriptor} from "../plugin";
import {inviteEntry} from "./invite";
import {surveysPageEntry} from "./settings-page";
import {draftCardsEntry} from "./tool-cards";

export const feedbackWindowPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [inviteEntry, surveysPageEntry, draftCardsEntry],
};
