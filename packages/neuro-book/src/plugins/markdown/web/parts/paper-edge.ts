/** 稿面上缘的浮层（docs/specs/workbench/editor.md 的“稿面上缘”）：别的插件经 `markdownKey` 登记，控件按登记的先后画。 */

import type {Component, InjectionKey, Ref} from "vue";

export const markdownPaperEdgeKey: InjectionKey<Readonly<Ref<readonly Component[]>>> = Symbol("nbook.markdown/paper-edge");
