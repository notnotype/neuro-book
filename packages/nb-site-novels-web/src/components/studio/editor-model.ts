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

/**
 * `reload`（页面换了整篇：载入远端草稿等）那次事务带的标记：文档整篇换了，工具条的控制器据此收起全部卡片
 * （批注卡里的 `ref`、被选中的文字在新文档里都没有意义，写模式里没存的意见随之丢弃）。回填写法等别的宿主事务不带它，卡片不受影响。
 */
export const RELOAD_TRANSACTION_META = "nbSiteReload";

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

/**
 * 跟踪稿面的输入法组字：宿主（`StudioEditor.vue`）与工具条控制器（`use-editor-tools.ts`）各自要一份组字状态，用同一套判断。
 * 只看可编辑区上的 `compositionstart` 与 `compositionend`，不看 ProseMirror 的 `view.composing`：后者同样只靠 `compositionend` 复位，
 * 取消组字却不发 `compositionend` 的浏览器会让两者一起卡住。兜底有两路：这里在已有不在组字中（`isComposing` 为假）的按键或输入时
 * 视为组字已结束；失焦由调用方在自己的失焦处理里调返回值的 `endIfActive`。
 */
export function trackComposition(
    dom: HTMLElement,
    hooks: {onStart(): void; onEnd(): void},
): {endIfActive(): void; stop(): void} {
    let active = false;
    const end = (): void => {
        active = false;
        hooks.onEnd();
    };
    const onStart = (): void => {
        active = true;
        hooks.onStart();
    };
    const onStuck = (event: Event): void => {
        if (active && !(event as KeyboardEvent | InputEvent).isComposing) end();
    };
    dom.addEventListener("compositionstart", onStart);
    dom.addEventListener("compositionend", end);
    dom.addEventListener("keydown", onStuck);
    dom.addEventListener("input", onStuck);
    return {
        endIfActive: () => {
            if (active) end();
        },
        stop: () => {
            dom.removeEventListener("compositionstart", onStart);
            dom.removeEventListener("compositionend", end);
            dom.removeEventListener("keydown", onStuck);
            dom.removeEventListener("input", onStuck);
        },
    };
}

/**
 * 这一次按键是不是输入法的：`isComposing`，或 `keyCode === 229`（WebKit 上组字结束后才发的、确认候选词的那一下 Enter，
 * 此时 `isComposing` 已为假）。nb-ui 的 `SearchSelect`、`TagInput` 与 `PromptEditor` 同一写法。
 */
export function isImeKeydown(event: KeyboardEvent): boolean {
    return event.isComposing || event.keyCode === 229;
}
