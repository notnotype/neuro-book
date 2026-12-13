/**
 * 写设定的审批卡上写什么（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）：标题“修改设定”与一句话，只由调用的参数算出，
 * 不向 canon 服务查任何东西（审批卡出现时世界可能正在变，也不该因为一次查询而迟迟画不出来）。原始参数仍在卡的“详情”里。
 *
 * 一句话说这一批大致做什么：只新建一个条目时写出种类与名字，其余按动作计数；写了 `project` 的在前面带上书名。名字、种类取自模型写的
 * 参数（模型写的是名字不是 id），所以直接照写；读不懂的写法一律当作“修改”，不猜。
 */

import type {ToolApprovalCard, ToolApprovalContext} from "nbook/plugins/agent/shared/tool-card-point";

import {canonText} from "../shared/text";

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const word = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

export function canonWriteApproval(args: unknown, {text}: ToolApprovalContext): ToolApprovalCard | undefined {
    if (!isRecord(args)) return undefined;
    const book = word(args.project);
    const inBook = (what: string): string => (book === null ? what : text(canonText("approval.inBook", {book, what})));
    const edits = Array.isArray(args.edits) ? args.edits.filter(isRecord) : [];
    const title = canonText("approval.title");
    if (edits.length === 0) return isRecord(args.revert) ? {title, summary: inBook(text(canonText("approval.revert")))} : undefined;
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
