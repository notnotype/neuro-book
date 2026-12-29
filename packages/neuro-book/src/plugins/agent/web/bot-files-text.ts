/**
 * “记忆与文件”页用的文字处理：去掉 frontmatter、取摘要、检索片段与高亮切分。都是纯函数，正文的排印仍交给宿主的 Markdown 显示。
 */

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {markdownPreviewLine} from "@notnotype/nb-agent-ui";

const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u;
const HEADING = /^\s*#{1,6}\s/u;
const EXCERPT_LENGTH = 160;
/** 片段里命中词前后各留多少字。 */
const SNIPPET_BEFORE = 22;
const SNIPPET_AFTER = 80;

/** 正文：不含开头的 frontmatter（常驻标记之类，给程序读的）。编辑时用的是全文，不经这里。 */
export function bodyOf(text: string): string {
    return text.replace(FRONTMATTER, "");
}

/** 正文字数，与章节的写作字数同一套算法。 */
export function wordsOf(text: string): number {
    return countWords(bodyOf(text), BUILTIN_DIALECT_TABLE);
}

/** 去完 Markdown 标记的一段话；标题与表格不进摘要。 */
export function excerptOf(text: string): string {
    const parts: string[] = [];
    let length = 0;
    for (const line of bodyOf(text).split("\n")) {
        if (HEADING.test(line)) continue;
        const plain = markdownPreviewLine(line);
        if (plain === "") continue;
        parts.push(plain);
        length += plain.length;
        if (length >= EXCERPT_LENGTH) break;
    }
    return parts.join(" ").slice(0, EXCERPT_LENGTH);
}

/** 检索命中正文时，截出带命中词的一段；摘要里已经有、或没有命中时交回摘要。 */
export function snippetOf(text: string, query: string, excerpt: string): string {
    const needle = query.trim().toLowerCase();
    if (needle === "" || excerpt.toLowerCase().includes(needle)) return excerpt;
    for (const line of bodyOf(text).split("\n")) {
        if (!line.toLowerCase().includes(needle)) continue;
        const plain = markdownPreviewLine(line);
        // 表格行没有预览文字，标记夹在词中间时预览里也找不到：退回原行，只把竖线换成空格。
        const shown = plain.toLowerCase().includes(needle) ? plain : line.replace(/\s*\|\s*/gu, " ").trim();
        const at = shown.toLowerCase().indexOf(needle);
        if (at < 0) continue;
        const start = Math.max(0, at - SNIPPET_BEFORE);
        const end = Math.min(shown.length, at + needle.length + SNIPPET_AFTER);
        return `${start > 0 ? "…" : ""}${shown.slice(start, end)}${end < shown.length ? "…" : ""}`;
    }
    return excerpt;
}

export interface TextSegment {
    readonly text: string;
    readonly match: boolean;
}

/** 按检索词切开，大小写不敏感。 */
export function splitMatches(text: string, query: string): readonly TextSegment[] {
    const needle = query.trim().toLowerCase();
    const lower = text.toLowerCase();
    // 少数字符转小写后长度会变，位置对不上原文：这时不标高亮。
    if (needle === "" || lower.length !== text.length) return [{text, match: false}];
    const segments: TextSegment[] = [];
    let cursor = 0;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, cursor)) {
        if (at > cursor) segments.push({text: text.slice(cursor, at), match: false});
        segments.push({text: text.slice(at, at + needle.length), match: true});
        cursor = at + needle.length;
    }
    if (cursor < text.length || segments.length === 0) segments.push({text: text.slice(cursor), match: false});
    return segments;
}
