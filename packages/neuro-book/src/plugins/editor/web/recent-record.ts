/**
 * 最近打开（docs/specs/workbench/editor.md 输出 31）：绑定项目的窗口把打开过的地址按最近在前存进 project/local 记录
 * `editor.recent`，至多 10 个，供欢迎页列出。打开时记一条；文件改名、移动、删除时由 `recent-follow.ts` 换成新地址或去掉。
 */

import {Type} from "typebox";

import {ADDRESS_PATTERN} from "nbook/plugins/files/shared/contracts";
import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

import {isWithin, rebase} from "./documents/address";

export const MAX_RECENT = 10;

export const EDITOR_RECENT_RECORD = defineRecord({
    key: "editor.recent",
    scope: "project",
    locality: "local",
    version: 1,
    schema: Type.Object({addresses: Type.Array(Type.String({pattern: ADDRESS_PATTERN}), {maxItems: MAX_RECENT, uniqueItems: true})}, {additionalProperties: false}),
});

export const editorRecentStore = defineStore("editor-recent", ({persist}) => {
    const recent = persist(EDITOR_RECENT_RECORD, {initial: {addresses: []}});
    return {
        state: {recent},
        actions: {
            /** 打开了一个地址：移到最前，超出上限的从末尾丢掉；已经在最前时不写。 */
            opened: (address: string): void => {
                if (recent.display.addresses[0] === address) return;
                void recent.commit((value) => ({addresses: [address, ...value.addresses.filter((candidate) => candidate !== address)].slice(0, MAX_RECENT)}));
            },
            /** `from` 改名或移动成了 `to`（文件夹连同里面的文件）：地址换成新的、次序不变；新地址已经在表里时留靠前的那条。没有涉及的不写。 */
            moved: (from: string, to: string): void => {
                if (!recent.display.addresses.some((address) => isWithin(address, from))) return;
                void recent.commit((value) => ({addresses: [...new Set(value.addresses.map((address) => rebase(address, from, to)))]}));
            },
            /** 这些文件已经不在：从表里去掉。 */
            dropped: (addresses: ReadonlyArray<string>): void => {
                void recent.commit((value) => ({addresses: value.addresses.filter((address) => !addresses.includes(address))}));
            },
        },
    };
});

export type EditorRecentStore = ReturnType<typeof editorRecentStore.create>;
