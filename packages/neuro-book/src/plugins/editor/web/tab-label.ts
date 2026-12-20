/** 标签显示的名字：标签条与拖动标签的拖影共用，两处写的是同一个名字。 */

import type {TextResolver} from "nbook/shared/localized-text";

import {editorText} from "../shared/text";
import type {EditorArea} from "./area";
import {nameOf} from "./documents/address";
import {LOST_TAB_ADDRESS} from "./groups/groups";
import type {EditorTab} from "./groups/groups";
import {pageIdOf} from "./pages";
import type {EditorPageSource} from "./pages";

/** 文件的名字（输出 78）：有来源认得它（作品的章节）就用给的名字，否则是文件名。 */
export function fileLabel(area: EditorArea, address: string, text: TextResolver): string {
    const given = area.fileTitle(address);
    return given === null ? nameOf(address) : text.t(given.title);
}

/** 重名时附的小字（输出 56）：来源给的；来源没给就是文件名；名字本来就是文件名的为 null，由上级目录区分。 */
export function fileDetail(area: EditorArea, address: string, text: TextResolver): string | null {
    const given = area.fileTitle(address);
    return given === null ? null : given.detail === undefined ? nameOf(address) : text.t(given.detail);
}

export function tabLabel(area: EditorArea, tab: EditorTab, text: TextResolver, pages: EditorPageSource | null): string {
    // 页面标签（docs/specs/workbench/editor.md 输出 33）按页面的标题显示：页面此刻给的、标签上记着的、声明的，依次取；都没有时显示页面 id。
    if (tab.address === LOST_TAB_ADDRESS) return text.t(editorText("tab.lost"));
    const page = pageIdOf(tab.address);
    if (page !== null) return pages?.title(tab, text) ?? (tab.kind === "page" ? tab.title : undefined) ?? page;
    // 预览视图的标题写“预览 a.html”（输出 47），与同组里这个文件的源码标签分得开。
    const preview = tab.kind === "file" && area.editors.declaration(tab.editor)?.role === "preview";
    const name = fileLabel(area, tab.address, text);
    return preview ? text.t(editorText("tab.previewOf", {name})) : name;
}
