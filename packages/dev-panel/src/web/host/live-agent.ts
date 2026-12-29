import {onScopeDispose, ref, type Ref} from "vue";
import {ApiError, getJson} from "./api.js";
import type {AgentTailData, DiffStatData, LiveAgent} from "./types.js";

/** 点开的那一个代理的最近输出与改动统计；同时只开一个，换一个或收起时丢掉还没到的回包。 */
export type AgentDetails = {
    openId: Ref<string | null>;
    tail: Ref<AgentTailData | null>;
    diff: Ref<DiffStatData | null>;
    error: Ref<string | null>;
    toggle: (agent: LiveAgent) => void;
};

export function useAgentDetails(): AgentDetails {
    const openId = ref<string | null>(null);
    const tail = ref<AgentTailData | null>(null);
    const diff = ref<DiffStatData | null>(null);
    const error = ref<string | null>(null);
    let controller: AbortController | null = null;

    function toggle(agent: LiveAgent): void {
        controller?.abort();
        controller = null;
        tail.value = null;
        diff.value = null;
        error.value = null;
        if (openId.value === agent.sessionId) {
            openId.value = null;
            return;
        }
        openId.value = agent.sessionId;
        const request = new AbortController();
        controller = request;
        const read = async <T>(path: string, into: Ref<T | null>): Promise<void> => {
            try {
                const reply = await getJson<T>(path, request.signal);
                if (!request.signal.aborted) into.value = reply.data;
            } catch (caught) {
                if (request.signal.aborted) return;
                error.value = caught instanceof ApiError ? caught.message : String(caught);
            }
        };
        void read(`/api/now/agents/${encodeURIComponent(agent.sessionId)}/tail`, tail);
        if (agent.checkoutKey !== null) void read(`/api/now/checkouts/${encodeURIComponent(agent.checkoutKey)}/diff-stat`, diff);
    }
    onScopeDispose(() => controller?.abort());
    return {openId, tail, diff, error, toggle};
}
