/**
 * `memory/vocab.md` 的读写格式与复习规则（每日词汇微应用的真相源，也是研究机器人可读写的记忆文件）。
 *
 * 一行一个词：`- 词 | 释义 | 例句 | level=N | due=YYYY-MM-DD`。`due=-` 表示还没学过。
 * 日期按 UTC 日历日计，复习间隔是固定的间隔重复阶梯（level 越高间隔越长），level 达到 5 视为掌握。
 */

export const VOCAB_PATH = "vocab.md";
export const MASTERED_LEVEL = 5;

/** 答对后进入各 level 时的复习间隔（天）。 */
const INTERVAL_DAYS = [1, 1, 2, 4, 7, 15] as const;

export type ReviewResult = "know" | "unsure" | "forgot";

export interface VocabEntry {
    readonly term: string;
    readonly meaning: string;
    readonly example: string;
    readonly level: number;
    /** 下次复习日（UTC 日期）；`null` 表示新词。 */
    readonly due: string | null;
}

/** 表格分隔符与换行不能出现在字段里。 */
function cleanField(value: string): string {
    return value.replaceAll("|", "/").replace(/[\r\n]+/gu, " ").trim();
}

export function newVocabEntry(input: {readonly term: string; readonly meaning: string; readonly example?: string}): VocabEntry {
    return {term: cleanField(input.term), meaning: cleanField(input.meaning), example: cleanField(input.example ?? ""), level: 0, due: null};
}

export function parseVocab(markdown: string): VocabEntry[] {
    const entries: VocabEntry[] = [];
    for (const line of markdown.split(/\r?\n/u)) {
        if (!line.startsWith("- ")) continue;
        const parts = line.slice(2).split(" | ");
        if (parts.length < 5) continue;
        const level = /^level=(\d+)$/u.exec(parts[3]!.trim());
        const due = /^due=(\d{4}-\d{2}-\d{2}|-)$/u.exec(parts[4]!.trim());
        if (level === null || due === null || parts[0]!.trim() === "") continue;
        entries.push({
            term: parts[0]!.trim(),
            meaning: parts[1]!.trim(),
            example: parts[2]!.trim(),
            level: Math.min(MASTERED_LEVEL, Number(level[1])),
            due: due[1] === "-" ? null : due[1]!,
        });
    }
    return entries;
}

export function renderVocab(entries: readonly VocabEntry[]): string {
    const lines = ["# 词汇本", "", "格式：词 | 释义 | 例句 | 掌握等级 | 下次复习日", ""];
    for (const entry of entries) {
        lines.push(`- ${cleanField(entry.term)} | ${cleanField(entry.meaning)} | ${cleanField(entry.example)} | level=${String(entry.level)} | due=${entry.due ?? "-"}`);
    }
    lines.push("");
    return lines.join("\n");
}

export function utcDay(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
    return utcDay(Date.parse(`${day}T00:00:00.000Z`) + days * 86_400_000);
}

export function reviewVocabEntry(entry: VocabEntry, result: ReviewResult, today: string): VocabEntry {
    if (result === "know") {
        const level = Math.min(MASTERED_LEVEL, entry.level + 1);
        return {...entry, level, due: addDays(today, INTERVAL_DAYS[level]!)};
    }
    if (result === "unsure") return {...entry, due: addDays(today, 1)};
    return {...entry, level: 0, due: addDays(today, 1)};
}

export function isDue(entry: VocabEntry, today: string): boolean {
    return entry.level < MASTERED_LEVEL && (entry.due === null || entry.due <= today);
}
