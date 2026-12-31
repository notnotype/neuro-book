/**
 * 读模型回的话（docs/specs/writing/record.md 输出 2）。一行一条：断在半路时前面的照样能用。每行按有哪个键认种类，现在只认 `beat`；
 * 以后正文里新冒出来的设定、知情、因果各是别的键，写在同一份回话里，不认得的行跳过。
 */

export interface MatchRow {
    /** 第几条，从 0 数。 */
    readonly beat: number;
    readonly paragraph: number | null;
    readonly quote: string;
}

export interface RecordAnswer {
    readonly readable: boolean;
    readonly matches: readonly MatchRow[];
}

const UNREADABLE: RecordAnswer = {readable: false, matches: []};

function rowsOf(reply: string): readonly Record<string, unknown>[] {
    const text = reply.trim().replace(/^```[^\n]*\n?/u, "").replace(/\n?```$/u, "");
    const parsed = (source: string): unknown => {
        try {
            return JSON.parse(source) as unknown;
        } catch {
            return null;
        }
    };
    const whole = parsed(text);
    const values = Array.isArray(whole) ? whole as unknown[] : text.split("\n").map((line) => parsed(line.trim().replace(/^[-*]\s+/u, "").replace(/,$/u, "")));
    return values.filter((value): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value));
}

const integer = (value: unknown): number | null => {
    const found = typeof value === "number" ? value : typeof value === "string" ? Number(/^\s*[Bb[]?\s*(\d+)\s*\]?\s*$/u.exec(value)?.[1] ?? NaN) : NaN;
    return Number.isSafeInteger(found) ? found : null;
};

/** `count` 是问了几条。 */
export function readAnswer(reply: string, count: number): RecordAnswer {
    const rows = rowsOf(reply);
    if (rows.length === 0) return UNREADABLE;
    const matches: MatchRow[] = [];
    for (const row of rows) {
        if (!("beat" in row)) continue;
        const beat = integer(row["beat"]);
        // 代号超出问过的：多半整份都数错了位，标错比不标更糟。
        if (beat === null || beat < 1 || beat > count) return UNREADABLE;
        const quote = row["quote"];
        if (row["written"] === false || typeof quote !== "string" || quote.trim() === "") continue;
        matches.push({beat: beat - 1, paragraph: integer(row["at"]), quote});
    }
    return {readable: true, matches};
}
