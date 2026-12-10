/**
 * 搜索命中词的切段：只产出纯文本段，由模板用 `<mark>` 渲染，包内不用 `v-html`（`tests/design-guards.test.ts`）。
 */

export interface HighlightSegment {
    readonly text: string;
    readonly matched: boolean;
}

/** 搜索词按空白拆成多个词；与后端“每个词都要命中”的口径无关，页面只负责把各词出现的地方标亮。 */
export function splitQueryTerms(rawQuery: string): string[] {
    return [...new Set(rawQuery.split(/\s+/u).filter((term) => term !== ""))];
}

/**
 * 大小写折叠后与原文逐下标对齐：个别字符转小写会变长（例如 “İ” 变成两个码元），变长的字符保持原样，
 * 这样折叠串上找到的下标可以直接用来切原文。
 */
function fold(text: string): string {
    let folded = "";
    for (const char of text) {
        const lower = char.toLowerCase();
        folded += lower.length === char.length ? lower : char;
    }
    return folded;
}

/** 把 `text` 按搜索词切成命中段与未命中段，大小写不敏感；多个词各自的命中区间重叠或相接时并成一段。词按字面匹配，不当正则。 */
export function highlightSegments(text: string, rawQuery: string): HighlightSegment[] {
    if (text === "") return [];
    const terms = splitQueryTerms(rawQuery);
    if (terms.length === 0) return [{text, matched: false}];

    const haystack = fold(text);
    const ranges: [number, number][] = [];
    for (const term of terms) {
        const needle = fold(term);
        let from = 0;
        for (let at = haystack.indexOf(needle, from); at !== -1; at = haystack.indexOf(needle, from)) {
            ranges.push([at, at + needle.length]);
            from = at + needle.length;
        }
    }
    if (ranges.length === 0) return [{text, matched: false}];

    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: [number, number][] = [];
    for (const range of ranges) {
        const last = merged.at(-1);
        if (last !== undefined && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
        else merged.push([range[0], range[1]]);
    }

    const segments: HighlightSegment[] = [];
    let cursor = 0;
    for (const [start, end] of merged) {
        if (start > cursor) segments.push({text: text.slice(cursor, start), matched: false});
        segments.push({text: text.slice(start, end), matched: true});
        cursor = end;
    }
    if (cursor < text.length) segments.push({text: text.slice(cursor), matched: false});
    return segments;
}
