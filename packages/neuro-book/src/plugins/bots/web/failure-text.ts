/**
 * 失败原因一行的文字（docs/specs/bots/bots.md 输出 15、16）：页面模型交出动作与码，这里按当前语言拼成“名字没有保存：<原因>”这类一句。
 * 码按失败码表归成几类原因；远程层的码（连接断了、超时、提供方不在）都说“连不上”，认不出的写码。
 */

import type {BoundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import type {BotFailure, FailureLine} from "./settings-page";

type Text = BoundText<typeof zhCN>;

const CONNECTION = new Set(["unavailable", "target-gone", "not-provided", "timeout", "cancelled", "unknown-outcome", "network"]);

const REASONS: Readonly<Record<string, Parameters<Text>[0]>> = {
    "storage-failed": "reasons.storage",
    "unknown-bot": "reasons.unknownBot",
    "too-large": "reasons.tooLarge",
    "file-too-large": "reasons.fileTooLarge",
    "unsupported-type": "reasons.unsupportedType",
    "undecodable": "reasons.undecodable",
    "too-many-pixels": "reasons.tooManyPixels",
    "write-failed": "reasons.writeFailed",
    "encode-failed": "reasons.encodeFailed",
};

export function reasonText(reason: BotFailure, t: Text): string {
    if (reason.code === "invalid-name" && reason.problem === "too-long") return t("reasons.tooLong");
    if (reason.code === "invalid-name" && reason.problem === "control") return t("reasons.control");
    if (CONNECTION.has(reason.code)) return t("reasons.connection");
    const key = REASONS[reason.code];
    return key === undefined ? t("reasons.other", {code: reason.code}) : t(key);
}

const ACTIONS = {name: "identity.nameFailed", upload: "identity.uploadFailed", reset: "identity.resetFailed"} as const;

export function failureText(line: FailureLine, t: Text): string {
    return t(ACTIONS[line.action], {reason: reasonText(line.reason, t)});
}
