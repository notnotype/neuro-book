/**
 * 涉及条目的样子（docs/specs/plot/brief.md 输出 13）：本章计划涉及的条目按纯文字写给写手（写手不回写，带值写法的注记与条目 id
 * 对他没有用）。名字、简介、别名、正文的每一块与字段值都经关卡（`gate.ts`，输出 16）。
 *
 * 跳过：知识点、目标（保密以上的内容只在这一场的秘密里，目标在在场的人里）、伏笔（只在伏笔段写）、名字不能照写的条目（用马甲而
 * 身份是秘密的本体：马甲条目本来就在本章涉及的条目里，他这一场就是那个样子；已删除；之后才出场）。不写 `know` 命名空间，
 * 对 `rel.关系` 无条件只投影 `关系` 与 `备注` 子字段（不输出 `态度`、`起因`、`称呼`，避免绕过在场/马甲保密关卡，brief.md 输出 13）。
 */

import {ENTRY_TYPES} from "../../shared/declarations";
import {isPositionFailure} from "../change-index";
import * as fixed from "./fixed";
import type {Gate} from "./gate";
import type {BriefItem} from "./types";

const SKIPPED_TYPES: ReadonlySet<string> = new Set([ENTRY_TYPES.point, ENTRY_TYPES.goal, ENTRY_TYPES.foreshadow]);
const SKIPPED_NAMESPACES: ReadonlySet<string> = new Set(["know"]);

/** `rel.关系` 只保留 `id`/`label`/`关系`/`备注`，且丢弃无公开 `关系`/`备注` 的纯态度/称呼行，绝不经默认样子段输出 `态度`/`起因`/`称呼`（brief.md 输出 13）。 */
function projectPublicRelation(value: unknown): unknown[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
        if (item === null || typeof item !== "object") return [];
        const record = item as Record<string, unknown>;
        const relation = record.关系;
        const note = record.备注;
        const hasText = (cell: unknown): boolean => typeof cell === "string" && cell.trim() !== "";
        if (!hasText(relation) && !hasText(note)) return [];
        const projected: Record<string, unknown> = {};
        for (const key of ["id", "label", "关系", "备注"]) {
            if (key in record && record[key] !== null && record[key] !== undefined) projected[key] = record[key];
        }
        return [projected];
    });
}

export function appearanceItems(gate: Gate, chapter: string): BriefItem[] {
    const view = gate.frame.view;
    const items: BriefItem[] = [];
    for (const id of view.chapterEntries(chapter, "planned")) {
        const stored = view.object({kind: "entry", id}) as {type?: string; deleted?: boolean} | undefined;
        if (stored === undefined || stored.deleted === true || SKIPPED_TYPES.has(stored.type ?? "") || gate.kind(id) !== "plain") continue;
        // 本章才出场的条目照写：章首读时它算没出场，字段值仍读得到（到章末还没出场的由关卡挡在上面）。
        const read = view.entry(id, gate.frame.position, "planned");
        if (read === null || isPositionFailure(read) || read.deleted) continue;
        const name = gate.name(id);
        const lines = [name];
        const summary = gate.summary(id);
        if (summary !== "") lines.push(summary);
        const aliases = gate.aliases(id);
        if (aliases.length > 0) lines.push(`别名：${aliases.join("、")}`);
        // 身份不给写手的马甲条目，正文与简介、别名同一条规则：不给。
        if (gate.describable(id)) for (const block of gate.blocks(id)) lines.push(block.withheld === null ? block.text : fixed.WITHHELD_BLOCK);
        for (const [namespace, data] of Object.entries(read.namespaces)) {
            if (SKIPPED_NAMESPACES.has(namespace)) continue;
            for (const [field, value] of Object.entries(data.fields)) {
                if (value.value === null || value.value === undefined || (Array.isArray(value.value) && value.value.length === 0)) continue;
                const isRel = namespace === "rel" && field === "关系";
                if (isRel) {
                    const projected = projectPublicRelation(value.value);
                    if (projected.length === 0) continue;
                    const formatted = gate.value(projected, id);
                    if (formatted === fixed.NONE) continue;
                    lines.push(`${value.label ?? field}：${formatted}`);
                } else {
                    lines.push(`${value.label ?? field}：${gate.value(value.value)}`);
                }
            }
        }
        items.push({label: name, text: lines.join("\n")});
    }
    return items;
}
