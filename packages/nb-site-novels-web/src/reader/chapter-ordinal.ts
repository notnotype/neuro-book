/**
 * 标题以“第N章”（或回、节）开头时取出 N，其余返回 `null`。
 * 阅读器章扉的“第 N 章”与详情页“继续阅读 第N章”都用它：章序以标题为准，不数已发布章的下标，
 * 中间有未发布或撤回的章时两处才不会各报各的。
 */

const ORDINAL_PATTERN = /^第([一二三四五六七八九十百千万零〇\d]+)[章回节]/u;

export function parseChapterOrdinal(title: string): string | null {
    return ORDINAL_PATTERN.exec(title)?.[1] ?? null;
}
