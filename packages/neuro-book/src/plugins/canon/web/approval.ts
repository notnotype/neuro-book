/**
 * 写设定的审批卡上写什么（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）：标题“修改设定”与一句话，只由调用的参数算出，
 * 不向 canon 服务查任何东西（审批卡出现时世界可能正在变，也不该因为一次查询而迟迟画不出来）。原始参数仍在卡的“详情”里。
 *
 * 一句话说这一批大致做什么：只新建一个条目时写出种类与名字，其余按动作计数；写了 `project` 的在前面带上书名。名字、种类、书名取自模型写的
 * 参数（模型写的是名字不是 id），照写，但先把换行与连续空白折成一个空格、过长的截断：这句话是用户判断批不批的依据，
 * 一段由被审对象控制的文字不能把句子撑高或在换行处断成别的意思；原始参数不受影响，仍在卡的“详情”里。读不懂的写法一律当作“修改”，不猜。
 *
 * 同时给了 `revert` 与 `edits` 时按还原写：与后端同一优先级（`backend/agent-tools.ts` 的 `writeTool` 先走 `revert`，`edits` 不执行）；
 * `withDependents` 为真时还原会连带依赖这次修订的后续修订，范围更大，所以卡上写明。参数声明不拒绝这种并存，卡上只照实说会发生的那一半。
 */

import type {ToolApprovalCard, ToolApprovalContext} from "nbook/plugins/agent/shared/tool-card-point";

import {canonText} from "../shared/text";

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** 模型写的名字、种类、书名在卡上最多显示的字符数；超出的截断加省略号。 */
const WORD_LIMIT = 40;
/** 折成一行、截断后的文字；空白或不是字符串为 `null`。按码点数，不把一个字拆开。 */
const word = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const flat = value.replace(/[\p{Cc}\s]+/gu, " ").trim();
    if (flat === "") return null;
    const chars = Array.from(flat);
    return chars.length > WORD_LIMIT ? `${chars.slice(0, WORD_LIMIT).join("")}…` : flat;
};

export function canonWriteApproval(args: unknown, {text}: ToolApprovalContext): ToolApprovalCard | undefined {
    if (!isRecord(args)) return undefined;
    const book = word(args.project);
    const inBook = (what: string): string => (book === null ? what : text(canonText("approval.inBook", {book, what})));
    const edits = Array.isArray(args.edits) ? args.edits.filter(isRecord) : [];
    const title = canonText("approval.title");
    if (isRecord(args.revert)) return {title, summary: inBook(text(canonText(args.revert.withDependents === true ? "approval.revertWithDependents" : "approval.revert")))};
    if (edits.length === 0) return undefined;
    const ops = edits.map((edit) => (edit.op === "create" ? "create" : edit.op === "delete" ? "delete" : "change"));
    const count = (op: string): number => ops.filter((candidate) => candidate === op).length;
    const only = edits[0]!;
    const name = word(only.name);
    const kind = word(only.kind);
    if (edits.length === 1 && ops[0] === "create" && name !== null && kind !== null) return {title, summary: inBook(text(canonText("approval.createOne", {kind, name})))};
    const kinds = ["create", "change", "delete"].filter((op) => count(op) > 0);
    // 三类都有、写不进一句话时只数总数。
    if (kinds.length === 3) return {title, summary: inBook(text(canonText("approval.many", {n: edits.length})))};
    const parts = kinds.map((op) => text(canonText(`approval.${op}` as "approval.create", {n: count(op)})));
    return {title, summary: inBook(parts.join(text(canonText("approval.join"))))};
}
