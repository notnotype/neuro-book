/**
 * 资源管理器会话视图的来源（贡献点 `explorer.conversation-source`，docs/specs/agent/conversation.md 的“开着的对话”）。会话按当前
 * 作品分批取（`nbook.agent/sessions` 的 `page`）；打开与新建走已有的命令，有归属会话转给消息视图的分流照旧。
 */

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {ExplorerConversationSource} from "nbook/plugins/explorer/shared/contracts";

import {SESSION_QUERY_CHARS} from "../shared/remote";
import type {agentSessionsContract} from "../shared/remote";
import type {OpenConversation} from "./conversation-focus";

export interface ExplorerConversationsOptions {
    readonly remote: RemoteClient<typeof agentSessionsContract>;
    /** 窗口绑定的作品；没有时列全部作品的。 */
    readonly project: string | null;
    /** 在计算里读会随开着的对话变。 */
    readonly open: () => readonly OpenConversation[];
    readonly focus: (sessionId: string) => void;
    readonly create: () => void;
    readonly report: (code: string, message: string) => void;
}

export function explorerConversations(options: ExplorerConversationsOptions): ExplorerConversationSource {
    const {remote, project} = options;
    return {
        open: options.open,
        page: async ({ids, tree, ...input}) => {
            // 搜索框不限长度，超过合同上限的部分不发：超长会让整个请求被拒、显示成取失败。
            const asked = input.query === undefined ? input : {...input, query: input.query.slice(0, SESSION_QUERY_CHARS)};
            const result = await remote.page(ids !== undefined ? {ids: [...ids]} : tree !== undefined ? {tree} : {...(project === null ? {} : {project}), ...asked});
            if (!result.ok) return {ok: false, code: result.code};
            return {ok: true, items: result.value.items.map(({id, title, updatedAt, hasTemps, parent}) => ({id, title, updatedAt, hasTemps, ...(parent === undefined ? {} : {parent})})), nextCursor: result.value.nextCursor, total: result.value.total};
        },
        changed: (listener) => {
            let stopped = false;
            let release: (() => void) | null = null;
            void remote.events.sessionsChanged.subscribe({}, () => listener(), {onResync: () => listener()}).then((subscription) => {
                if (!subscription.ok) {
                    options.report("sessions-watch-failed", `subscribing sessionsChanged failed: ${subscription.code}`);
                    return;
                }
                if (stopped) subscription.value.release();
                else release = () => subscription.value.release();
            });
            return () => {
                stopped = true;
                release?.();
                release = null;
            };
        },
        focus: options.focus,
        create: options.create,
    };
}
