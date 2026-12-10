/**
 * 作者工作台外壳（顶栏、目录、状态轨）的共用类型、常量与纯函数。
 * 行为合同：`docs/specs/site/novels.md` 输出 26e（桌面）、26f（手机）。
 */
import {NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract/constants";
import type {TocChapterItem} from "@notnotype/nb-site-novels-contract/constants";

/** 工作台容器宽度不超过它即进入手机壳：单行 52px 头、左抽屉目录、触控工具条吸在稿面底部。 */
export const COMPACT_MAX_WIDTH = 720;

/** 容器宽度不超过它时目录不再常驻侧栏，改由抽屉承载（桌面窄窗与平板）。 */
export const DRAWER_MAX_WIDTH = 860;

/**
 * 容器宽度不超过它时，桌面顶栏右侧的次要动作只留图标（目录总表的“新建卷”“导入”）：标签组靠两侧等宽的栏居中，
 * 目录总表三个带字的按钮加头像要 390 像素左右，比这个宽度下每栏剩的还多。
 */
export const HEADER_TIGHT_MAX_WIDTH = 1100;

/** 停手后自动保存草稿的等待时间。组字期间的顺延由 `flushEditor` 等 `settled()` 完成，不在这里。 */
export const AUTOSAVE_MS = 1500;

/** visualViewport 比布局视口矮多少以上才算软键盘弹出；更小的差（地址栏收放）不抬工具条。 */
export const KEYBOARD_MIN_LIFT = 80;

/** 码点数达到上限的这个比例起，状态轨显示“当前 / 上限”徽标。 */
export const LIMIT_HINT_RATIO = 0.8;

/** 状态轨的七种状态，原位切换：见 Spec 26d。 */
export type StudioRailState = "saved" | "dirty" | "saving" | "error" | "conflict" | "unwritable" | "readonly";

export type StudioView = "write" | "toc" | "settings";

export interface RailStateInput {
    readonly readonly: boolean;
    readonly conflict: boolean;
    /** 编辑器报告正文写不出 Markdown。 */
    readonly unwritable: boolean;
    /** 保存或加载失败的提示、目录失败的提示、批注标签格式错误中任一存在。 */
    readonly failed: boolean;
    readonly saving: boolean;
    readonly dirty: boolean;
}

/**
 * 同时成立多项时取最需要作者处理的一项：只读与冲突让保存无从谈起，所以排在前面；
 * 写不出时保存会把旧文字当新稿，必须先于一切“保存中”“已保存”的说法。
 */
export function resolveRailState(input: RailStateInput): StudioRailState {
    if (input.readonly) return "readonly";
    if (input.conflict) return "conflict";
    if (input.unwritable) return "unwritable";
    if (input.failed) return "error";
    if (input.saving) return "saving";
    if (input.dirty) return "dirty";
    return "saved";
}

/** 是否显示“当前 / 上限”徽标：达到上限的 80% 起。 */
export function showsLimitHint(codePointCount: number): boolean {
    return codePointCount >= NOVELS_LIMITS.chapterContentMax * LIMIT_HINT_RATIO;
}

export type ChapterMark = "draft" | "modified" | "published";

/** 目录里只标“还没发过”和“发过但有未发布改动”，已发布且无改动的留白。 */
export function chapterMark(chapter: TocChapterItem): ChapterMark {
    if (chapter.status !== "published") return "draft";
    const pending = chapter.latestRevisionId !== null && chapter.publishedRevisionId !== chapter.latestRevisionId;
    return pending ? "modified" : "published";
}

export interface StudioTreeVolume {
    readonly key: string;
    readonly id: string | null;
    readonly title: string;
    readonly chapters: readonly TocChapterItem[];
}

/** 顶栏上随视图变化的动作（目录总表、作品设置视图）。手机上只保留第一个主动作，其余进“更多”。 */
export interface StudioHeaderAction {
    readonly id: string;
    readonly label: string;
    readonly iconClass?: string;
    readonly variant: "primary" | "secondary" | "ghost";
    readonly disabled?: boolean;
    /** 写进按钮上的 `data-*` 属性名（不含值），供测试与 e2e 定位。 */
    readonly attr?: string;
}
