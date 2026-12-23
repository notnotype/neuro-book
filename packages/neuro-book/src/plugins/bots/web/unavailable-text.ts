/**
 * bot 为什么不能用的文字（docs/specs/bots/view.md 输出 7）：联系人的 `unavailable`、`open` 得 `bot-unavailable` 时聊天区的盖层，与
 * “Bot”页主对话一行（bots.md 输出 17）都用这一句。文字归 `nbook.bots`，不借 Profile 页的（`agent/web/profile-view.ts`）。
 */

import type {BoundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import type {BotUnavailable, ChatUnavailableCode} from "../shared/contracts";

type Text = BoundText<typeof zhCN>;

/** `problem` 里按名字带的 id 列表；不是字符串数组时当作没有。 */
function ids(problem: BotUnavailable["problem"], field: string, t: Text): string | null {
    const value = problem?.[field];
    if (!Array.isArray(value)) return null;
    const names = value.filter((item): item is string => typeof item === "string");
    return names.length === 0 ? null : names.join(t("unavailable.separator"));
}

/** `profile-unavailable` 的原因：缺的工具或扩展按 `problem` 里的 id 列出；别的码原样写。 */
function problemText(problem: NonNullable<BotUnavailable["problem"]>, t: Text): string {
    if (problem.code === "tools-missing") {
        const tools = ids(problem, "tools", t);
        return tools === null ? t("unavailable.toolsMissingBare") : t("unavailable.toolsMissing", {ids: tools});
    }
    if (problem.code === "extensions-missing") {
        const extensions = ids(problem, "extensions", t);
        return extensions === null ? t("unavailable.extensionsMissingBare") : t("unavailable.extensionsMissing", {ids: extensions});
    }
    return problem.code;
}

/** 一场副聊天的记录不能用（chats.md 输出 9）时盖在聊天区上的文字。 */
export const chatUnavailableText = (code: ChatUnavailableCode, t: Text): string => (code === "record-invalid" ? t("unavailable.chatRecordInvalid") : t("unavailable.chatUnsupportedBackend"));

/** 新开、删除一场聊天没成的原因（chats.md“失败与恢复”）；没有专门说法的写上码。 */
export function chatFailureText(step: "create" | "remove", code: string, t: Text): string {
    if (code === "too-many-chats") return t("chats.tooMany");
    if (code === "unknown-bot") return t("chats.unknownBot");
    if (code === "storage-failed") return t("chats.storageFailed");
    return step === "create" ? t("chats.createFailed", {code}) : t("chats.removeFailed", {code});
}

export function unavailableText(reason: BotUnavailable, t: Text): string {
    const key = reason.profile;
    switch (reason.code) {
        case "unknown-profile":
            return t("unavailable.unknownProfile", {key});
        case "record-invalid":
            return t("unavailable.recordInvalid");
        case "unsupported-runtime":
            return t("unavailable.unsupportedRuntime");
        case "profile-invalid":
            return t("unavailable.profileInvalid", {key});
        case "profile-unavailable":
            return reason.problem === undefined ? t("unavailable.profileUnavailable", {key}) : t("unavailable.profileUnavailableBecause", {key, reason: problemText(reason.problem, t)});
    }
}
