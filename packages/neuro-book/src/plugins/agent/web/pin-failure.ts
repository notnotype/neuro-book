/**
 * 置顶失败的通知（docs/specs/agent/conversation.md 输出 53 的失败表）：“置顶失败：<原因>”。原因按码归类，同“Bot”页的失败原因
 * （bots/web/failure-text.ts）：认得的码写结果，连不上一类的通道码说“连不上服务”，认不出的用通用的一句带上码。
 */

import {CONNECTION_FAILURE_CODES} from "nbook/shared/connection-failure";
import type {BoundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";

type Text = BoundText<typeof zhCN>;

/** 归属插件的业务码（`unknown-bot`、`storage-failed`）与提供者表停了（`provider-stopped`，owner-providers.ts）。 */
const REASONS: Readonly<Record<string, Parameters<Text>[0]>> = {
    "unknown-bot": "conversation.messages.pinReasons.unknown-bot",
    "storage-failed": "conversation.messages.pinReasons.storage-failed",
    "provider-stopped": "conversation.messages.pinReasons.provider-stopped",
};

export function pinFailedText(pinned: boolean, code: string, t: Text): string {
    const key = REASONS[code];
    const reason = CONNECTION_FAILURE_CODES.has(code)
        ? t("conversation.messages.pinReasons.connection")
        : key === undefined ? t("conversation.messages.pinReasons.other", {code}) : t(key);
    return pinned ? t("conversation.messages.pinFailed", {reason}) : t("conversation.messages.unpinFailed", {reason});
}
