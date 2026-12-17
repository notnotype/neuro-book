/**
 * 本机回环的假 LLBot（OneBot 11 HTTP，真实 HTTP）：按动作名提供 `get_login_info`、`get_group_list`、
 * `get_group_msg_history`、`send_group_msg`、`send_private_msg`，校验 `Authorization: Bearer` 令牌，
 * 记录每次调用（含发出的消息）供断言。群历史由测试用 `pushGroupMessage` 追加。
 */

import type {OneBotMessage} from "cosmos/plugins/channels-qq/backend/onebot-client";

export interface LlbotCall {
    readonly action: string;
    readonly params: Record<string, unknown>;
    readonly authorization: string | null;
}

export interface FakeLlbot {
    readonly url: string;
    readonly selfId: number;
    readonly calls: LlbotCall[];
    /**
     * 发出去的消息（`send_group_msg` / `send_private_msg`）。`text` 是各 text 段文字（或字符串形态的整条消息）；
     * `segmentTypes` 是收到的消息段类型，`null` 表示收到的是字符串形态——真实 OneBot 实现会把字符串里的
     * `[CQ:...]` 当 CQ 码解析，所以断言推送是纯文本要看这里，不能只看 `text`。
     */
    readonly sent: Array<{readonly kind: "group" | "private"; readonly targetId: number; readonly text: string; readonly segmentTypes: readonly string[] | null}>;
    pushGroupMessage(groupId: number, message: Omit<OneBotMessage, "message_id"> & {message_id?: number}): number;
    /** 让某个动作固定失败：HTTP 状态码或 OneBot retcode。 */
    failAction(action: string, failure: {readonly httpStatus?: number; readonly retcode?: number} | null): void;
    stop(): void;
}

function describeMessage(message: unknown): {readonly text: string; readonly segmentTypes: readonly string[] | null} {
    if (!Array.isArray(message)) return {text: String(message), segmentTypes: null};
    const segments = message as ReadonlyArray<{type?: unknown; data?: {text?: unknown}}>;
    return {
        text: segments.map((segment) => (segment.type === "text" ? String(segment.data?.text ?? "") : "")).join(""),
        segmentTypes: segments.map((segment) => String(segment.type)),
    };
}

export function startFakeLlbot(options: {readonly token?: string; readonly groups?: readonly number[]; readonly selfId?: number} = {}): FakeLlbot {
    const selfId = options.selfId ?? 90001;
    const groups = new Set(options.groups ?? []);
    const history = new Map<number, OneBotMessage[]>();
    const failures = new Map<string, {readonly httpStatus?: number; readonly retcode?: number}>();
    const calls: LlbotCall[] = [];
    const sent: FakeLlbot["sent"] = [];
    let nextMessageId = 1000;

    const server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        async fetch(request) {
            const action = new URL(request.url).pathname.replace(/^\//u, "");
            const authorization = request.headers.get("authorization");
            const params = request.method === "POST" ? ((await request.json().catch(() => ({}))) as Record<string, unknown>) : {};
            calls.push({action, params, authorization});
            if (options.token !== undefined && authorization !== `Bearer ${options.token}`) {
                return new Response("unauthorized", {status: 401});
            }
            const failure = failures.get(action);
            if (failure?.httpStatus !== undefined) return new Response("boom", {status: failure.httpStatus});
            if (failure?.retcode !== undefined) return Response.json({status: "failed", retcode: failure.retcode, data: null});
            const ok = (data: unknown): Response => Response.json({status: "ok", retcode: 0, data});
            switch (action) {
                case "get_login_info":
                    return ok({user_id: selfId, nickname: "Cosmos Bot"});
                case "get_group_list":
                    return ok([...groups].map((group_id) => ({group_id, group_name: "should-never-reach-the-ui"})));
                case "get_group_msg_history": {
                    const groupId = Number(params["group_id"]);
                    if (!groups.has(groupId)) return Response.json({status: "failed", retcode: 100, data: null});
                    const all = history.get(groupId) ?? [];
                    const count = typeof params["count"] === "number" ? params["count"] : 20;
                    return ok({messages: all.slice(-count)});
                }
                case "send_group_msg":
                    sent.push({kind: "group", targetId: Number(params["group_id"]), ...describeMessage(params["message"])});
                    return ok({message_id: nextMessageId++});
                case "send_private_msg":
                    sent.push({kind: "private", targetId: Number(params["user_id"]), ...describeMessage(params["message"])});
                    return ok({message_id: nextMessageId++});
                default:
                    return Response.json({status: "failed", retcode: 1404, data: null});
            }
        },
    });

    return {
        url: `http://127.0.0.1:${String(server.port)}`,
        selfId,
        calls,
        sent,
        pushGroupMessage(groupId, message) {
            groups.add(groupId);
            const id = message.message_id ?? nextMessageId++;
            const list = history.get(groupId) ?? [];
            list.push({...message, message_id: id, self_id: selfId});
            history.set(groupId, list);
            return id;
        },
        failAction(action, failure) {
            if (failure === null) failures.delete(action);
            else failures.set(action, failure);
        },
        stop() {
            void server.stop(true);
        },
    };
}
