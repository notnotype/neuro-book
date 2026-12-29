/**
 * 副聊天顶部轻标题流的宿主状态（fidelity.md T11 / C2）：
 * 仅在当前打开的是某位 Bot 的副聊天（非主聊天、非子代理会话）时产出视图，提供所属 Bot 名、副聊天标题、回主聊天与就地改名能力；
 * 主聊天与普通会话一律返回 null。刷新恢复落在副聊天而左侧名单未展开时，自动临时订阅该 Bot 的聊天清单以取到准确标题。
 */

import {computed, effectScope, ref, watch} from "vue";
import type {ComputedRef, EffectScope} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {agentSessionsContract} from "../shared/remote";
import {chatTitle} from "./chat-trees";
import type {OwnerProvider} from "./owner-providers";
import type {SessionHost} from "./session-host";
import type {AgentT} from "./work-text";

export interface SubchatBarView {
    readonly sessionId: string;
    readonly botName: string;
    readonly mainSessionId: string | null;
    readonly title: string;
    /** 读不懂的一场副聊天不能改名（delegates.md 输出 3）。 */
    readonly canRename: boolean;
    readonly problem: string | null;
}

export interface SubchatBarDeps {
    readonly host: Pick<SessionHost, "sessionId" | "owner" | "ctx">;
    readonly providerOf: (plugin: string) => OwnerProvider | null;
    readonly remote: Pick<RemoteClient<typeof agentSessionsContract>, "setTitle">;
    readonly openMainChat: (sessionId: string) => void;
    readonly t: AgentT;
    readonly newId: () => string;
}

export interface SubchatBar {
    readonly view: ComputedRef<SubchatBarView | null>;
    rename(title: string): Promise<boolean>;
    openMain(): void;
    dispose(): void;
}

export function createSubchatBar(deps: SubchatBarDeps): SubchatBar {
    const scope: EffectScope = effectScope(true);
    return scope.run(() => {
        const problem = ref<string | null>(null);
        const renaming = ref(false);

        const target = computed(() => {
            const owner = deps.host.owner.value;
            const sessionId = deps.host.sessionId.value;
            if (owner == null || sessionId === null) return null;
            // 子代理会话（带父路径）不属于副聊天，顶栏已有返回按钮。
            const path = deps.host.ctx.value.session?.path;
            if (path !== undefined && path.length > 0) return null;
            const provider = deps.providerOf(owner.plugin);
            if (provider === null || !provider.chatty) return null;
            const contact = provider.contacts.value.find((item) => item.id === owner.id) ?? null;
            if (contact !== null && contact.sessionId === sessionId) return null;
            return {owner, sessionId, provider, contact};
        });

        // 切会话时清上次改名出错提示。
        watch(() => deps.host.sessionId.value, () => {
            problem.value = null;
        }, {flush: "sync"});

        // 当前在副聊天时临时订阅该 Bot 的聊天清单：即使名单未展开（如刷新恢复），也能拿到实时标题并在改名后同步。
        let stopFollow: (() => void) | null = null;
        watch(() => {
            const current = target.value;
            return current === null ? null : `${current.owner.plugin}/${current.owner.id}`;
        }, (key) => {
            stopFollow?.();
            stopFollow = null;
            const current = target.value;
            if (key === null || current === null) return;
            stopFollow = current.provider.chats.follow(current.owner.id);
        }, {immediate: true});

        const view = computed<SubchatBarView | null>(() => {
            const current = target.value;
            if (current === null) return null;
            const list = current.provider.chats.of(current.owner.id).items;
            const chat = list.find((item) => item.sessionId === current.sessionId) ?? null;
            // 清单已读到且明确是主聊天，不画副聊天栏。
            if (chat !== null && chat.main) return null;
            // 清单读到了但这一场根本不在聊天列表里（例如独立非聊天归属会话），也不误画。
            if (list.length > 0 && chat === null && current.contact?.sessionId === current.sessionId) return null;
            const mainChat = list.find((item) => item.main) ?? null;
            const mainSessionId = mainChat?.sessionId ?? current.contact?.sessionId ?? null;
            const botName = current.contact?.name ?? deps.host.ctx.value.session?.identity?.name ?? deps.host.ctx.value.session?.profileName ?? "";
            const title = chat !== null
                ? chatTitle(chat, deps.t)
                : deps.t("conversation.chats.untitled");
            return {
                sessionId: current.sessionId,
                botName,
                mainSessionId,
                title,
                canRename: chat === null || chat.unavailable === null,
                problem: problem.value,
            };
        });

        async function rename(rawTitle: string): Promise<boolean> {
            const current = view.value;
            const next = rawTitle.trim();
            if (current === null || !current.canRename || next === "" || next === current.title || renaming.value) return false;
            renaming.value = true;
            problem.value = null;
            try {
                const result = await deps.remote.setTitle({sessionId: current.sessionId, commandId: deps.newId(), title: next});
                if (!result.ok) {
                    problem.value = deps.t("conversation.subchat.renameFailed", {code: result.code});
                    return false;
                }
                return true;
            } catch (error) {
                problem.value = deps.t("conversation.subchat.renameFailed", {code: error instanceof Error ? error.message : "failed"});
                return false;
            } finally {
                renaming.value = false;
            }
        }

        function openMain(): void {
            const mainId = view.value?.mainSessionId ?? null;
            if (mainId !== null) deps.openMainChat(mainId);
        }

        return {
            view,
            rename,
            openMain,
            dispose: () => {
                stopFollow?.();
                stopFollow = null;
                scope.stop();
            },
        };
    })!;
}
