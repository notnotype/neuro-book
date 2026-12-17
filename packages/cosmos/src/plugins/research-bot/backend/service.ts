/**
 * 研究机器人对话服务：在 `cosmos.agent` 的会话上跑 `cosmos.research-bot` Profile。
 *
 * 一次 `chat` = 向会话发一条用户消息并等这次运行结束。工具调用的痕迹由工具自己经 `trace` 回报
 * （会话同一时刻只有一个运行，所以按会话 id 累积、运行结束后取走即可）。
 */

import {randomUUID} from "node:crypto";

import type {CosmosAgentService} from "cosmos/plugins/agent/shared/contracts";

import {RESEARCH_BOT_PROFILE} from "../shared/contracts";
import type {CosmosResearchBotService, ResearchToolTrace} from "../shared/contracts";

/** 内核在“选不出模型”时拒绝消息用的码（ModelResolutionCode）；对调用方统一表现为模型不可用。 */
const MODEL_UNAVAILABLE_CODES: ReadonlySet<string> = new Set(["no-model", "no-credentials", "unknown-model", "role-unbound"]);

export interface ResearchBotServiceDeps {
    readonly agent: CosmosAgentService;
    /** 工具回报的痕迹先放在这里，`chat` 结束时取走。 */
    readonly traces: Map<string, ResearchToolTrace[]>;
}

export function createResearchBotService(deps: ResearchBotServiceDeps): CosmosResearchBotService {
    const {agent, traces} = deps;
    // 同一会话的消息按到达顺序串行，避免两条消息的工具痕迹混在一起。
    const tails = new Map<string, Promise<void>>();

    const runChat: CosmosResearchBotService["chat"] = async (input) => {
        let sessionId = input.sessionId;
        if (sessionId === undefined) {
            const created = await agent.sessions.create({profile: RESEARCH_BOT_PROFILE});
            if (!created.ok) {
                const code = (created as {code?: string}).code;
                return {ok: false, code: "run_failed", message: `Cannot create session (${code ?? "unknown"}).`};
            }
            sessionId = created.value.id;
        } else {
            const header = await agent.sessions.header(sessionId);
            if (!header.ok || header.value.profile !== RESEARCH_BOT_PROFILE) {
                return {ok: false, code: "session_not_found", message: "Research session not found."};
            }
        }

        traces.set(sessionId, []);
        const session = agent.sessions.view(sessionId);
        const sent = await session.send({commandId: `chat-${randomUUID()}`, input: {text: input.message}});
        if (!sent.ok) {
            traces.delete(sessionId);
            if (MODEL_UNAVAILABLE_CODES.has(sent.code)) return {ok: false, code: "model_unavailable", message: "No usable model is configured."};
            return {ok: false, code: "run_failed", message: `Message rejected (${sent.code}).`};
        }
        const runId = sent.value.runId;
        if (runId === null || runId === undefined) {
            traces.delete(sessionId);
            return {ok: false, code: "run_failed", message: "The message did not start a run."};
        }
        const result = await session.waitRun(runId);
        const tools = traces.get(sessionId) ?? [];
        traces.delete(sessionId);
        if (result.error !== null) {
            const unavailable = result.error.kind === "auth" || MODEL_UNAVAILABLE_CODES.has(result.error.code ?? "");
            return {
                ok: false,
                code: unavailable ? "model_unavailable" : "run_failed",
                message: unavailable ? "No usable model is configured." : `Model run failed (${result.error.code ?? result.error.kind}).`,
            };
        }
        return {ok: true, sessionId, runId, text: result.text, tools};
    };

    return {
        chat(input) {
            const key = input.sessionId ?? `new-${randomUUID()}`;
            const next = (tails.get(key) ?? Promise.resolve()).then(() => runChat(input));
            const tail = next.then(() => undefined, () => undefined);
            tails.set(key, tail);
            void tail.then(() => {
                if (tails.get(key) === tail) tails.delete(key);
            });
            return next;
        },
        async listSessions() {
            return (await agent.listSessions())
                .filter((entry) => entry.profile === RESEARCH_BOT_PROFILE)
                .map((entry) => ({id: entry.id, createdAt: entry.createdAt}));
        },
    };
}
