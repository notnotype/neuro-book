/**
 * 写作台编辑器宿主的共用常量与小函数（行为合同：`docs/specs/site/novels.md` 输出 26）。
 */

/** 停手这么久后把编辑器的文档写成 Markdown 交给页面；组字期间顺延到组字结束。 */
export const WRITE_DEBOUNCE_MS = 150;

/**
 * 输入后字数延后这么久再算。字数口径是发布时的 `countWords`，长章节一次要几毫秒；打字时不每次重算，停手后算一次。
 * 码点数与是否超限不延后：它们决定保存与发布能不能点，且只在写出时数一遍。
 */
export const WORD_COUNT_DEBOUNCE_MS = 300;

/**
 * `flush()` 的结果：`flushed` 页面手里的文字已是编辑器此刻的内容；`composing` 正在输入法组字，没写（可以等 `settled()` 后再调一次）；
 * `unwritable` 文档写不出 Markdown，没写（不会自己好，要作者改动或换稿）。
 */
export type StudioEditorFlushResult = "flushed" | "composing" | "unwritable";

/** 站点服务端接受的方言（`docs/adr/0066`、净化器 `sanitizer.ts`）：批注、提示块、对齐、双语、注音、文字标记；另加核心语法。 */
export const SITE_DIALECTS: ReadonlySet<string> = new Set(["comment", "callout", "align", "bilingual", "ruby", "text-marks"]);

/** 编辑器对页面报告的状态；任何一项变化都整体重发一次。 */
export interface StudioEditorStats {
    /** 与发布时同一口径的字数（`countWords`）：被批注的正文计入，批注意见不计。 */
    readonly wordCount: number;
    /** 正文按 Unicode 码点数的长度，与服务端的上限同一口径。 */
    readonly codePointCount: number;
    /** 私有批注条数。 */
    readonly commentCount: number;
    /** 码点数超过章节正文上限：页面要禁用保存与发布。 */
    readonly overLimit: boolean;
    /** 编辑器的文档写不出 Markdown：没有新稿交出，页面要禁用保存与发布并提示。 */
    readonly unwritable: boolean;
}

/** 按码点（不是 UTF-16 单元）数字符，与服务端 `assertChapterContentLength` 同口径。 */
export function countCodePoints(text: string): number {
    let count = 0;
    for (const _ of text) count += 1;
    return count;
}
