/** 正文里的 AI（docs/specs/workbench/inline-ai.md）：插件入口把 `nbook.inline-ai` 的服务交给 Markdown 控件；没装时不注入，控件里没有任何 AI 入口。 */

import type {InjectionKey} from "vue";

import type {InlineAiService} from "nbook/plugins/inline-ai/shared/contracts";

export const markdownInlineAiKey: InjectionKey<InlineAiService> = Symbol("nbook.markdown/inline-ai");
