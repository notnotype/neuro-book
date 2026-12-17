/**
 * 研究机器人的对话状态。首页侧栏和精读弹层里的研究栏是同一段对话，所以放在组件外面。
 */

import {ref, shallowRef} from "vue";
import type {Ref, ShallowRef} from "vue";

import {CosmosApiError, RouteMissingError} from "../api/http";
import type {CosmosServices, ResearchToolTrace} from "../api/services";

export interface ResearchMessage {
    readonly id: number;
    readonly role: "user" | "bot";
    readonly text: string;
    readonly tools: ReadonlyArray<ResearchToolTrace>;
    /** 这条回答没拿到，`text` 是原因。 */
    readonly failed?: boolean;
}

export interface ResearchSession {
    readonly messages: ShallowRef<ReadonlyArray<ResearchMessage>>;
    readonly draft: Ref<string>;
    readonly busy: Ref<boolean>;
    /** 后端没装研究机器人。 */
    readonly unavailable: Ref<boolean>;
    /** 发出草稿；`context` 是正在读的标题，拼在问题前面让机器人知道指的是什么。 */
    send(context?: string): Promise<void>;
}

export function createResearchSession(services: Pick<CosmosServices, "researchChat">): ResearchSession {
    const messages = shallowRef<ReadonlyArray<ResearchMessage>>([]);
    const draft = ref("");
    const busy = ref(false);
    const unavailable = ref(false);
    let sessionId: string | undefined;
    let nextId = 0;

    function append(message: Omit<ResearchMessage, "id">): void {
        messages.value = [...messages.value, {id: nextId++, ...message}];
    }

    return {
        messages,
        draft,
        busy,
        unavailable,
        async send(context) {
            const question = draft.value.trim();
            if (question === "" || busy.value) return;
            busy.value = true;
            draft.value = "";
            append({role: "user", text: question, tools: []});
            const message = context === undefined ? question : `${context}\n${question}`;
            try {
                const answer = await services.researchChat(message, sessionId).catch((error: unknown) => {
                    // 后端的会话已经不在（例如清过状态根）：开一段新的
                    if (!(error instanceof CosmosApiError) || error.code !== "session_not_found") throw error;
                    return services.researchChat(message);
                });
                sessionId = answer.sessionId;
                append({role: "bot", text: answer.text, tools: answer.tools});
            } catch (error) {
                if (error instanceof RouteMissingError) unavailable.value = true;
                else append({role: "bot", text: error instanceof Error ? error.message : String(error), tools: [], failed: true});
                // 没发出去的问题放回输入框，不用重打
                if (draft.value === "") draft.value = question;
            } finally {
                busy.value = false;
            }
        },
    };
}
