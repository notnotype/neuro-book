/**
 * 设定工具在对话里的行标题与折叠行那一句（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）：标题按调用的状态写
 * （运行中、成功、被拒、出错；还原一次修订另写一套），而不是一个静态的工具名，所以“改了设定”只在真的改了之后才出现。
 * 折叠行只数成功的调用（接收者不给被拒、出错的），所以这里只写成功的说法。
 *
 * 状态到说法的对应：`streaming`、`running` 写进行时；`error`、`invalid`、`unknown`（开始了但不知道有没有执行完）都写“没成功”，
 * `unknown` 不替用户断言“改了”。
 *
 * 成功但没有写入的调用（主文字原样交回，后端结果的 `details.unchanged` 为真，见 `backend/agent-tools.ts` 的 `writeTool`）标题写“设定没有改动”，
 * 折叠行不给它们那一句：全是这类调用时折叠行没有这一句（它们照旧算进“另有 N 次操作”）；与真写了的调用混在一起时只按真写了的写，
 * 对话视图把这一批调用都当作已经写了那一句，不再单独计数。
 */

import type {Text} from "@notnotype/nb-ui/text";

import type {ToolCardCall} from "nbook/plugins/agent/shared/tool-card-point";

import {canonText} from "../shared/text";

type Stage = "Running" | "Done" | "Denied" | "Failed";

const stageOf = (status: ToolCardCall["status"]): Stage => {
    if (status === "success") return "Done";
    if (status === "denied") return "Denied";
    if (status === "error" || status === "invalid" || status === "unknown") return "Failed";
    return "Running";
};

/** 成功、但后端说没有写入任何东西（`details.unchanged`）。 */
const isUnchanged = (call: ToolCardCall): boolean => call.status === "success" && typeof call.details === "object" && call.details !== null && (call.details as {unchanged?: unknown}).unchanged === true;

/** 这一次写入调用是不是在还原一次修订（参数里有 `revert`）。 */
export const isRevert = (args: unknown): boolean => args !== null && typeof args === "object" && !Array.isArray(args) && typeof (args as {revert?: unknown}).revert === "object" && (args as {revert?: unknown}).revert !== null;

/** 写设定的行标题。 */
export function writeTitle(call: ToolCardCall): Text {
    if (isUnchanged(call)) return canonText("toolCard.writeUnchanged");
    const stage = stageOf(call.status);
    return isRevert(call.args) ? canonText(`toolCard.revert${stage}`) : canonText(`toolCard.write${stage}`);
}

/** 查设定的行标题（`canon_lookup`、`canon_tree`、`canon_read` 共用）。 */
export const readTitle = (call: ToolCardCall): Text => canonText(`toolCard.read${stageOf(call.status)}`);

/** 折叠行：这条链上真写了的成功调用都是还原时写“还原了设定”，否则“改了设定”；没有写入的（`unchanged`）不算，滤光了不写。 */
export function writePhrase(calls: readonly ToolCardCall[]): Text | undefined {
    const written = calls.filter((call) => !isUnchanged(call));
    if (written.length === 0) return undefined;
    return canonText(written.every((call) => isRevert(call.args)) ? "toolCard.revertDone" : "toolCard.writeDone");
}

/** 折叠行：查了设定。 */
export const readPhrase = (calls: readonly ToolCardCall[]): Text | undefined => (calls.length === 0 ? undefined : canonText("toolCard.readDone"));
