/**
 * 渲染层的宿主数据形状：章元信息、目录、跳转锚点由宿主（小说站、应用）按自己的数据组装后经 props 交给部件，
 * 阅读器不认识接口与路由。块内容与偏好的类型在核心（`../source`、`../prefs`）。
 */

import type {ReadingMode} from "../prefs";

/** 听书位的形态：`reserved` 只占位灰显，`demo` 让迷你条可以切出来（Lab 演示用，产品里是 `reserved`）。 */
export type ListenBarMode = "reserved" | "demo";

/** 阅读舞台当前章的元信息；显示用的文字（章序、卷名、作者的话）由宿主按语言备好。 */
export interface ReaderChapterMeta {
    readonly id: string;
    readonly title: string;
    readonly volumeTitle: string;
    /** 章序的显示文字，例如“第三十八章”。 */
    readonly ordinal: string;
    readonly wordCount: number;
    readonly updatedAt: string;
    readonly authorNote: string;
    readonly prevChapterId: string | null;
    readonly nextChapterId: string | null;
}

/** 目录里的一章。 */
export interface ReaderChapterSummary {
    readonly id: string;
    readonly title: string;
    readonly wordCount: number;
    readonly updatedAt: string;
}

/** 目录里的一卷。 */
export interface ReaderVolumeGroup {
    readonly id: string;
    readonly title: string;
    readonly chapters: readonly ReaderChapterSummary[];
}

/**
 * 跳转前的位置，供“回到刚才的位置”使用。`label` 是按钮上写的位置说明（例如“第 38 章 62%”），由宿主按语言备好；
 * 过期时间见核心的 `JUMP_RETURN_TIMEOUT_MS`。
 */
export interface ReaderJumpAnchor {
    readonly chapterId: string;
    readonly chapterTitle: string;
    readonly mode: ReadingMode;
    readonly progress: number;
    readonly pageIndex: number;
    readonly totalPages: number;
    readonly blockIndex: number;
    readonly label: string;
}
