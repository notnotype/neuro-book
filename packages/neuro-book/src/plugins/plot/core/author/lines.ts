/**
 * 剧情线清单（docs/specs/plot/author-ui.md 输入表 `plotLines`）：种类为“剧情线”的条目，在读取位置上已出场、未删除，
 * 按条目树的顺序。`plotLineDetails` 另附 `plotline` 内置模块字段（层级、状态、主题、核心人物、简介）与有效节拍计数。
 */

import type {CanonReadView, Mode, ReadPosition} from "@notnotype/nb-canon/schema";

import {PLOT_LINE_TYPE} from "../decisions";
import {compareKeys, treeKey} from "./secrets";

export interface PlotLineCoreCharacter {
    readonly id: string;
    readonly role: string | null;
}

export interface PlotLineSummary {
    readonly id: string;
    readonly name: string;
    readonly tier: "main" | "side" | null;
    readonly status: "active" | "paused" | "resolved" | "abandoned" | null;
    readonly theme: string | null;
    readonly coreCharacters: readonly PlotLineCoreCharacter[];
    readonly brief: string | null;
    readonly beatCount: number;
    readonly writtenCount: number;
    readonly planCount: number;
}

export function plotLines(view: CanonReadView, position: ReadPosition, mode: Mode): string[] {
    return plotLineDetails(view, position, mode).map((item) => item.id);
}

export function plotLineDetails(view: CanonReadView, position: ReadPosition, mode: Mode): PlotLineSummary[] {
    const counts = new Map<string, {total: number; written: number; plan: number}>();
    for (const change of view.changes({status: "active"})) {
        for (const lineId of change.lines) {
            let bucket = counts.get(lineId);
            if (bucket === undefined) {
                bucket = {total: 0, written: 0, plan: 0};
                counts.set(lineId, bucket);
            }
            bucket.total += 1;
            if (change.kind === "written") bucket.written += 1;
            else bucket.plan += 1;
        }
    }

    return view.entries()
        .flatMap((entry) => {
            if (entry.type !== PLOT_LINE_TYPE || entry.deleted === true) return [];
            const read = view.entry(entry.id, position, mode);
            if (read === null || read === "chapter-not-found" || read.deleted || !read.appeared) return [];
            const fields = read.namespaces.plotline?.fields;
            const str = (key: string): string | null => {
                const value = fields?.[key]?.value;
                return typeof value === "string" && value !== "" ? value : null;
            };
            const rawTier = str("层级");
            const rawStatus = str("状态");
            const rawCore = fields?.核心人物?.value;
            const coreCharacters: PlotLineCoreCharacter[] = Array.isArray(rawCore)
                ? rawCore.flatMap((item) => {
                    if (item === null || typeof item !== "object") return [];
                    const rec = item as {id?: unknown; 角色?: unknown};
                    return typeof rec.id === "string" ? [{id: rec.id, role: typeof rec.角色 === "string" && rec.角色 !== "" ? rec.角色 : null}] : [];
                })
                : [];
            const bucket = counts.get(entry.id) ?? {total: 0, written: 0, plan: 0};
            return [{
                key: treeKey(view, entry.id),
                summary: {
                    id: entry.id,
                    name: read.name,
                    tier: rawTier === "main" || rawTier === "side" ? rawTier : null,
                    status: rawStatus === "active" || rawStatus === "paused" || rawStatus === "resolved" || rawStatus === "abandoned" ? rawStatus : null,
                    theme: str("主题"),
                    coreCharacters,
                    brief: str("简介"),
                    beatCount: bucket.total,
                    writtenCount: bucket.written,
                    planCount: bucket.plan,
                } satisfies PlotLineSummary,
            }];
        })
        .sort((left, right) => compareKeys(left.key, right.key))
        .map((item) => item.summary);
}
