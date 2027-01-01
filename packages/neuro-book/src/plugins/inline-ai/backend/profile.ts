/**
 * 行内编辑器的岗位：稿纸上那场对话用的 Profile（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”）。没有工具，也不装插件自动加的
 * 扩展：人设、记忆、起标题都与改稿无关，装上会串口吻、多花钱。
 */

import {defineProfile, standardLayout} from "@notnotype/nb-harness/kernel";

import type {AgentProfileDeclaration, AgentProfileImplementation} from "nbook/plugins/agent/shared/points";

import {INLINE_PROFILE, InlinePayloadSchema} from "../shared/contracts";
import type {InlinePayload, InlineRequest} from "../shared/contracts";
import {messageBrief, messagePrompt, SYSTEM} from "./prompt";

const NAME = "稿纸改稿";
const DESCRIPTION = "在稿纸上按作者的话改写几处、接着写。";
/** 前面说过的带几轮。 */
const ROUNDS = 6;

export const INLINE_PROFILE_DECLARATION: AgentProfileDeclaration = {
    name: NAME,
    description: DESCRIPTION,
    display: {name: {"zh-CN": NAME, "en-US": "Inline editing"}, description: {"zh-CN": DESCRIPTION, "en-US": "Rewrites passages and continues the draft right on the page."}},
    tools: {required: [], optional: []},
    role: "fast",
    hidden: true,
    defaultTools: false,
};

type Said = {readonly data: {readonly text: string; readonly payload?: unknown}};
const written = (write: (request: InlineRequest) => string) => (event: Said): string => {
    const payload = event.data.payload as InlinePayload | undefined;
    return payload === undefined ? event.data.text : write(payload.request);
};

export function inlineProfile(): AgentProfileImplementation {
    return defineProfile({
        id: INLINE_PROFILE,
        version: "1",
        name: NAME,
        description: DESCRIPTION,
        payload: InlinePayloadSchema,
        system: SYSTEM,
        prompt: standardLayout({history: {last: ROUNDS}}),
        render: {input: written(messagePrompt), steer: written(messagePrompt)},
        commit: (turn, format) => format.withRender({input: written(messageBrief), steer: written(messageBrief)}).turn(turn),
        pluginExtensions: "none",
        compaction: false,
    });
}
