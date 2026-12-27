/**
 * 代理对边界检测（供 `snippets.ts` 等共享层纯模块使用，不引入任何平台依赖）。
 */

export const SEARCH_SNIPPET_MAX_CHARS = 240;
export const SEARCH_CONTEXT_MAX_CHARS = 2400;

export function splitsSurrogatePairFallback(text: string, offset: number): boolean {
    if (offset <= 0 || offset >= text.length) return false;
    const prev = text.charCodeAt(offset - 1);
    const curr = text.charCodeAt(offset);
    return prev >= 0xd800 && prev <= 0xdbff && curr >= 0xdc00 && curr <= 0xdfff;
}
