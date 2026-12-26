/**
 * “Bot”页失败的文字（docs/specs/bots/bots.md 输出 14–17、26）：页面模型交出动作与码，这里按当前语言拼成“名字没有保存：<原因>”这类一句。
 * 码按失败码表归成几类原因；远程层的码（连接断了、超时、提供方不在）都说“连不上”。认得的码只写人话，认不出的用通用的一句带上码
 * （同审批模式控件的停用原因）。
 */

import {CONNECTION_FAILURE_CODES as CONNECTION} from "nbook/shared/connection-failure";
import type {BoundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import type {BotFailure, FailureLine} from "./settings-page";

type Text = BoundText<typeof zhCN>;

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
    "unknown-preset": "reasons.unknownPreset",
    "create-failed": "reasons.createFailed",
    "last-bot": "reasons.lastBot",
    "busy": "reasons.busy",
    "bot-unavailable": "reasons.profileUnavailable",
    "switch-failed": "reasons.switchFailed",
};

export function reasonText(reason: BotFailure, t: Text): string {
    if (reason.code === "invalid-name" && reason.problem === "too-long") return t("reasons.tooLong");
    if (reason.code === "invalid-name" && reason.problem === "control") return t("reasons.control");
    // 改名时空名字不发请求、框里退回原名，只有新建会把它写出来。
    if (reason.code === "invalid-name" && reason.problem === "empty") return t("reasons.empty");
    // 提交点之前没做成（bots.md“失败与恢复”）：停不下在跑的一轮单说；写不下删除标记同存储写不了。
    if (reason.code === "remove-failed") return reason.step === "abort" ? t("reasons.abort") : t("reasons.storage");
    if (CONNECTION.has(reason.code)) return t("reasons.connection");
    const key = REASONS[reason.code];
    return key === undefined ? t("reasons.other", {code: reason.code}) : t(key);
}

const ACTIONS = {name: "identity.nameFailed", upload: "identity.uploadFailed", reset: "identity.resetFailed", remove: "identity.removeFailed", profile: "main.profileFailed"} as const;

export function failureText(line: FailureLine, t: Text): string {
    return t(ACTIONS[line.action], {reason: reasonText(line.reason, t)});
}

/** 新建对话框取不到预设（输出 26）。 */
export function presetsFailedText(code: string, t: Text): string {
    return t("create.loadFailed", {reason: reasonText({code}, t)});
}

/** 读 bot 列表失败（输出 14）：连不上写原因，别的带码。 */
export function loadFailedText(code: string, t: Text): string {
    return CONNECTION.has(code) ? t("page.loadFailedReason", {reason: t("reasons.connection")}) : t("page.loadFailed", {code});
}

/** `ensureMain` 的失败码（main-conversation.md“失败与恢复”）里用户看得懂、能照着做的几种。 */
const MAIN_REASONS: Readonly<Record<string, Parameters<Text>[0]>> = {
    "session-busy": "main.reasons.sessionBusy",
    "log-corrupt": "main.reasons.logCorrupt",
    "log-broken": "main.reasons.logBroken",
    "needs-migration": "main.reasons.needsMigration",
    "session-not-found": "main.reasons.sessionNotFound",
    "session-incomplete": "main.reasons.sessionIncomplete",
    "unknown-profile": "main.reasons.unknownProfile",
    "unknown-bot": "reasons.unknownBot",
};

/** 主对话打不开（输出 17）：审批模式控件取不到另有一句；认得的码写原因，别的带码。 */
export function mainFailedText(code: string, t: Text): string {
    if (code === "control-unavailable") return t("main.controlUnavailable");
    if (CONNECTION.has(code)) return t("main.failedReason", {reason: t("reasons.connection")});
    const key = MAIN_REASONS[code];
    return key === undefined ? t("main.failed", {code}) : t("main.failedReason", {reason: t(key)});
}
