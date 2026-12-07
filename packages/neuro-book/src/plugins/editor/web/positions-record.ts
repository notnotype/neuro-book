/**
 * 重新打开回到原处（docs/specs/workbench/editor.md 输出 74）：绑定项目的窗口把关掉的标签上次的光标与视野顶端按地址存进
 * project/local 记录 `editor.positions`，最近在前。地址只在关闭时记，改名、删除不回头改：同名的新文件取到旧位置时由控件
 * 夹到文件里。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {ADDRESS_PATTERN} from "nbook/plugins/files/shared/contracts";
import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

import {EDITOR_ID_PATTERN, TabCursorSchema} from "./tabs-record";

export const MAX_POSITIONS = 50;

const PositionSchema = Type.Object({
    address: Type.String({pattern: ADDRESS_PATTERN}),
    editor: Type.String({pattern: EDITOR_ID_PATTERN}),
    cursor: Type.Optional(TabCursorSchema),
    // 视野顶端，写法见 `TextEditorBinding.top`。
    top: Type.Optional(Type.Integer({minimum: 0})),
}, {additionalProperties: false});

export type EditorPosition = Static<typeof PositionSchema>;

/** 编辑器区用到的那一面；未绑定项目的窗口不给。记录读完之前 `get` 取不到。 */
export interface EditorPositions {
    get(address: string): EditorPosition | null;
    put(position: EditorPosition): void;
}

export const EDITOR_POSITIONS_RECORD = defineRecord({
    key: "editor.positions",
    scope: "project",
    locality: "local",
    version: 1,
    schema: Type.Object({entries: Type.Array(PositionSchema, {maxItems: MAX_POSITIONS})}, {additionalProperties: false}),
    // 缺省的 64 KiB 装不下 50 条很长的地址。
    maxBytes: 256 * 1024,
});

export const editorPositionsStore = defineStore("editor-positions", ({persist}) => {
    const positions = persist(EDITOR_POSITIONS_RECORD, {initial: {entries: []}});
    return {
        state: {positions},
        actions: {
            get: (address: string): EditorPosition | null => positions.display.entries.find((entry) => entry.address === address) ?? null,
            /** 记下一个地址的位置：移到最前，超出上限的从末尾丢掉。 */
            put: (position: EditorPosition): void => {
                void positions.commit((value) => ({entries: [position, ...value.entries.filter((entry) => entry.address !== position.address)].slice(0, MAX_POSITIONS)}));
            },
        },
    };
});

export type EditorPositionsStore = ReturnType<typeof editorPositionsStore.create>;
