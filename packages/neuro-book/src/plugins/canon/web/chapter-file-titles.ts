/**
 * 编辑器标签上的章名（docs/specs/workbench/editor.md 输出 78）：与章节目录（`components/chapters/ChaptersView.vue`）同一套规则，
 * 章名是文件名里编号后面的那一段，空着的写“第 N 章”。章名直接从地址里取而不等世界的章表：世界没读到时标签也有名字，文件改名时
 * 标签和地址一起变。第几章只有章表知道，没读到、或活页夹没点名这一章时，空名字的章仍写文件名。
 */

import {computed} from "vue";

import type {EditorFileTitleSource} from "nbook/plugins/editor/shared/contracts";

import {chapterOfFile, chapterTitleOfFile} from "../shared/binder-files";
import {binderFileOf} from "./components/chapters/chapters-outline";
import {canonText} from "../shared/text";
import type {CanonWorld} from "./world";

export interface ChapterFileTitles {
    readonly of: EditorFileTitleSource;
    release(): void;
}

/** 章表的读取随窗口一直占着（标签一直在），与章节目录共用同一份。没有绑定作品的窗口没有章。 */
export function createChapterFileTitles(world: CanonWorld | null): ChapterFileTitles {
    if (world === null) return {of: () => null, release: () => undefined};
    const handle = world.read("chapters", {});
    const indexes = computed(() => new Map((handle.state.value.data?.items ?? []).map((item) => [item.id, item.index])));
    return {
        of: (address) => {
            const name = binderFileOf(address);
            const chapter = name === null ? null : chapterOfFile(name);
            if (name === null || chapter === null) return null;
            const title = chapterTitleOfFile(name);
            const index = indexes.value.get(chapter);
            const ordinal = index === undefined ? null : canonText("chapterOutline.untitled", {index});
            if (title === null) return ordinal === null ? null : {title: ordinal};
            return ordinal === null ? {title} : {title, detail: ordinal};
        },
        release: () => handle.release(),
    };
}
