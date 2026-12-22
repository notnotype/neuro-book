/**
 * 稿纸上几种常用的正文字体。设置 `markdown.fontFamily` 存的是 CSS 的 font-family 写法，这里给每种一份跨平台的写法；空串是跟随
 * 主题。改某一份写法时，以前选过它的人会落到“自己填”，原文不丢。
 */

export type ProseFontId = "theme" | "song" | "kai" | "hei";

export const PROSE_FONTS: ReadonlyArray<{readonly id: ProseFontId; readonly stack: string}> = [
    {id: "theme", stack: ""},
    {id: "song", stack: "\"Noto Serif CJK SC\", \"Source Han Serif SC\", \"Noto Serif SC\", \"Songti SC\", SimSun, serif"},
    {id: "kai", stack: "KaiTi, STKaiti, \"Kaiti SC\", \"LXGW WenKai\", serif"},
    {id: "hei", stack: "\"Noto Sans CJK SC\", \"Source Han Sans SC\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif"},
];

/** 设置里的写法是哪一种；自己填的为 null。 */
export function proseFontOf(stack: string): ProseFontId | null {
    return PROSE_FONTS.find((font) => font.stack === stack)?.id ?? null;
}
