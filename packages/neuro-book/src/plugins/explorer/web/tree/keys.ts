/**
 * 树内按键（docs/specs/workbench/files-explorer.md 的“基础文件操作”与“焦点”）：纯函数，按键加当前状态给出要做的事。各种树都一样的
 * 导航键（上下、翻页、左右、Space、Ctrl/Meta+A、开菜单）交给共用树核心的 `navigate`，无修饰的方向键同时移动焦点与选择；这里接着判
 * 资源管理器自己的键：Enter 打开，F2、Delete、复制剪切粘贴、Escape（清除剪切）、Alt 加上下（上移下移）这些具名动作给出命令
 * id，由控制器经命令服务执行，与菜单、工具栏、命令面板同一入口。它们不写成命令声明里的键位：宿主的键位分发是全局的，树没有
 * 焦点时 Delete 不能删文件。
 */

import {navigate} from "@notnotype/nb-tree";
import type {NavEffect, NavOptions, Selection, TreeKey} from "@notnotype/nb-tree";

import {CLEAR_CUT_COMMAND, COPY_COMMAND, CUT_COMMAND, DELETE_COMMAND, MOVE_DOWN_COMMAND, MOVE_UP_COMMAND, OPEN_TO_SIDE_COMMAND, PASTE_COMMAND, RENAME_COMMAND} from "../commands";
import type {Row} from "./rows";

export type KeyEffect =
    | NavEffect
    | {readonly kind: "open"; readonly address: string}
    | {readonly kind: "command"; readonly id: string};

const NONE: KeyEffect = {kind: "none"};

const NAV: NavOptions<Row> = {
    selectOnMove: true,
    // Ctrl/Meta+A 选入可见的资源行：不含根与缺失条目（状态行本来不能选中，隐藏的正文本来不在可见行里）。
    selectAllRows: (row) => row.kind === "entry" && row.type !== "missing",
};

/** `page` 是一页的行数（视口能放下的行数）。 */
export function treeKey(rows: ReadonlyArray<Row>, selection: Selection, key: TreeKey, page: number): KeyEffect {
    const nav = navigate(rows, selection, key, page, NAV);
    if (nav !== null) return nav;
    if (key.alt) {
        if (key.shift || key.toggle) return NONE;
        if (key.key === "ArrowUp") return {kind: "command", id: MOVE_UP_COMMAND};
        if (key.key === "ArrowDown") return {kind: "command", id: MOVE_DOWN_COMMAND};
        return NONE;
    }
    const focused = selection.focus === null ? null : rows.find((row) => row.id === selection.focus) ?? null;
    // 焦点在“子会话”分组上时选择还是别处的那几行：文件动作不能作用到看不出来的对象上。
    if (focused?.kind === "session-group" && key.key !== "Enter" && key.key !== "Escape") return NONE;
    switch (key.key) {
        case "Enter": {
            // Ctrl/Meta+Enter：在侧边打开选中项（命令作用于选择）。
            if (key.toggle) return key.shift || focused?.kind !== "entry" || focused.opens === null ? NONE : {kind: "command", id: OPEN_TO_SIDE_COMMAND};
            if (focused?.kind === "entry" && focused.opens !== null) return {kind: "open", address: focused.opens};
            if ((focused?.kind === "entry" || focused?.kind === "session-group") && focused.expandable) return {kind: focused.expanded ? "collapse" : "expand", id: focused.id};
            return NONE;
        }
        case "F2":
            return key.shift || key.toggle ? NONE : {kind: "command", id: RENAME_COMMAND};
        case "Delete":
            return key.shift || key.toggle ? NONE : {kind: "command", id: DELETE_COMMAND};
        case "c":
        case "C":
            return key.toggle && !key.shift ? {kind: "command", id: COPY_COMMAND} : NONE;
        case "x":
        case "X":
            return key.toggle && !key.shift ? {kind: "command", id: CUT_COMMAND} : NONE;
        case "v":
        case "V":
            return key.toggle && !key.shift ? {kind: "command", id: PASTE_COMMAND} : NONE;
        case "Escape":
            return key.shift || key.toggle ? NONE : {kind: "command", id: CLEAR_CUT_COMMAND};
        default:
            return NONE;
    }
}
