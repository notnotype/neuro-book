/**
 * 委托单的宿主一半（docs/specs/bots/delegates.md）：开着的那位 bot 全部聊天派出去的活，与正在看的一件。活、经过与等你拍板的事项都从会话树来，
 * 停掉、再试、追问同聊天里那一条（`work-detail.ts`），确认卡的答法同聊天里的向导（`pending-view.ts`）。
 *
 * 每个对话位置一份。委托单盖在聊天上：打开、收起只改这里的状态，不动开着的会话。
 */

import {computed, effectScope, ref, shallowRef, watch} from "vue";
import type {ComputedRef, EffectScope, Ref} from "vue";

import type {AgentDelegatesAction, AgentDelegatesView, AgentDelegateView, ApprovalPreviewView} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {OwnerChat, ProfileEntry} from "../shared/contracts";
import type {agentSessionsContract} from "../shared/remote";
import {chatTitle} from "./chat-trees";
import {contactKey} from "./contact-opener";
import {WORK_ORDER, worksOf} from "./dispatch";
import type {DispatchTrees, Work} from "./dispatch";
import type {OwnerProvider} from "./owner-providers";
import {fetchApprovalPreview, pendingView, resolvePending} from "./pending-view";
import type {PendingResolution, PendingViewDeps, ResolveDeps} from "./pending-view";
import type {SessionHost} from "./session-host";
import {createWorkDetail} from "./work-detail";
import type {WorkDetailDeps, WorkViews} from "./work-detail";

export interface DelegatesDeps {
    readonly host: Pick<SessionHost, "sessionId" | "owner" | "act">;
    readonly providerOf: (plugin: string) => OwnerProvider | null;
    readonly trees: DispatchTrees;
    readonly remote: WorkDetailDeps["remote"] & Pick<RemoteClient<typeof agentSessionsContract>, "resolve" | "approvalPreview" | "previewChunk">;
    readonly views: WorkViews;
    readonly activity: WorkDetailDeps["activity"];
    readonly profiles: () => readonly ProfileEntry[];
    readonly card: PendingViewDeps["card"];
    readonly translate: PendingViewDeps["translate"];
    readonly rememberRules: ResolveDeps["rememberRules"];
    readonly t: WorkDetailDeps["t"];
    readonly now: () => number;
    readonly newId: () => string;
    /** 换到这位 bot 的另一场聊天。 */
    readonly openChat: (sessionId: string) => void;
    /** “在会话里看”（conversation.md 输出 82）：委托单详情里可跳转到“会话”视图并标出这一件；书房里没有，不给。 */
    readonly viewInSessions?: (root: string, workId: string) => void;
    readonly report: (code: string, message: string) => void;
}

export interface Delegates {
    /** 开着的会话有归属时是委托单；别的会话为 null。 */
    readonly view: ComputedRef<AgentDelegatesView | null>;
    /** 委托单盖着聊天没有；`view` 为 null 时总是假。 */
    readonly shown: ComputedRef<boolean>;
    /** 等你拍板的几件：入口上的数。 */
    readonly waiting: ComputedRef<number>;
    show(): void;
    hide(): void;
    /** 直接看一件（名单里点了它）：交回时委托单已经盖上。 */
    showWork(id: string): void;
    handle(action: AgentDelegatesAction): void;
    dispose(): void;
}

export function createDelegates(deps: DelegatesDeps): Delegates {
    const scope: EffectScope = effectScope(true);
    const {t} = deps;
    return scope.run(() => {
        const wanted = ref(false);
        const ownerKey = computed(() => {
            const owner = deps.host.owner.value;
            return owner == null || deps.host.sessionId.value === null ? null : contactKey(owner);
        });
        /** 归属插件有几场聊天时跟着它们；没有这个口子时只有开着的那一场。 */
        const source = computed(() => {
            const owner = deps.host.owner.value;
            const sessionId = deps.host.sessionId.value;
            if (owner == null || sessionId === null) return null;
            const provider = deps.providerOf(owner.plugin);
            if (provider?.chatty === true) return {provider, id: owner.id};
            const only: OwnerChat = {id: sessionId, sessionId, main: true, title: null, unread: null, at: null, activity: "idle", unavailable: null};
            return {provider: null, only};
        });
        const list = computed(() => {
            const from = source.value;
            if (from === null) return null;
            return from.provider === null ? {state: {kind: "ready" as const}, items: [from.only]} : from.provider.chats.of(from.id);
        });

        let stopFollowing: (() => void) | null = null;
        watch(() => (source.value?.provider == null ? null : ownerKey.value), (key) => {
            stopFollowing?.();
            const from = source.value;
            stopFollowing = key === null || from?.provider == null ? null : from.provider.chats.follow(from.id);
        }, {immediate: true});

        // 盖着时借全部聊天的树；没盖着只借开着的那一场与有动静的几场，够数出等你拍板的几件。
        const roots = computed(() => (list.value?.items ?? []).filter((chat) => wanted.value || chat.activity !== "idle" || chat.sessionId === deps.host.sessionId.value).map((chat) => chat.sessionId).join("\n"));
        const borrowed = new Map<string, () => void>();
        watch(roots, (joined) => {
            const next = new Set(joined === "" ? [] : joined.split("\n"));
            for (const [root, release] of [...borrowed]) {
                if (next.has(root)) continue;
                release();
                borrowed.delete(root);
            }
            for (const root of next) if (!borrowed.has(root)) borrowed.set(root, deps.trees.borrow(root));
        }, {immediate: true});

        interface Entry {
            readonly work: Work;
            readonly chat: AgentDelegateView["chat"];
        }
        const entries = computed((): Entry[] => (list.value?.items ?? []).flatMap((chat) => {
            const items = deps.trees.trees.value.get(chat.sessionId)?.items ?? null;
            return items === null ? [] : worksOf(chat.sessionId, items).map((work) => ({work, chat: {sessionId: chat.sessionId, title: chatTitle(chat, t)}}));
        }).sort((a, b) => WORK_ORDER.indexOf(a.work.state) - WORK_ORDER.indexOf(b.work.state) || b.work.at - a.work.at));
        watch(entries, (current) => deps.views.load(current.map((entry) => entry.work)), {immediate: true});

        const item = createWorkDetail({
            works: () => entries.value.map((entry) => entry.work),
            complete: () => list.value?.state.kind === "ready" && list.value.items.every((chat) => deps.trees.trees.value.get(chat.sessionId)?.items != null),
            revision: (work) => deps.trees.trees.value.get(entries.value.find((entry) => entry.work.id === work.id)?.chat.sessionId ?? "")?.items,
            views: deps.views,
            remote: deps.remote,
            activity: deps.activity,
            t,
            now: deps.now,
            newId: deps.newId,
            viewInSessions: deps.viewInSessions !== undefined,
            stopWaiting: true,
            report: deps.report,
        });

        // 换了 bot：收起，不把上一位的委托单带过来。换了聊天（同一位）也收起：用户点的是聊天。
        watch([ownerKey, deps.host.sessionId as Ref<string | null>], () => {
            wanted.value = false;
            item.show(null);
        }, {flush: "sync"});

        // ─── 确认卡 ────────────────────────────────────────────────────

        const previews = shallowRef<ReadonlyMap<string, ApprovalPreviewView>>(new Map());
        const setPreview = (id: string, preview: ApprovalPreviewView): void => {
            previews.value = new Map(previews.value).set(id, preview);
        };
        watch(() => item.current.value?.asks, (asks) => {
            for (const {from, item: ask} of asks ?? []) {
                if (ask.kind !== "approval" || previews.value.has(ask.id)) continue;
                setPreview(ask.id, {state: "loading"});
                void fetchApprovalPreview(deps.remote, from.id, ask.id).then((preview) => setPreview(ask.id, preview), (error: unknown) => {
                    deps.report("delegate-preview-failed", String(error));
                    setPreview(ask.id, {state: "failed"});
                });
            }
        }, {immediate: true});
        const nameOf = (from: Work["asks"][number]["from"]): string => from.name ?? deps.profiles().find((entry) => entry.key === from.profile)?.name ?? from.id;
        const viewDeps: PendingViewDeps = {card: deps.card, translate: deps.translate, preview: (id) => previews.value.get(id)};

        async function answer(id: string, resolution: PendingResolution): Promise<void> {
            const work = item.current.value;
            const ask = work?.asks.find((entry) => entry.item.id === id);
            // 途中没了（别的窗口先答了）：卡已经跟着换了。
            if (work == null || ask === undefined) return;
            const problem = await resolvePending({sessionId: ask.from.id, id, request: ask.item.request}, resolution, deps);
            if (problem !== null) item.fail(work.id, deps.translate(problem));
        }

        // ─── 画什么 ────────────────────────────────────────────────────

        const view = computed((): AgentDelegatesView | null => {
            const current = list.value;
            if (current === null) return null;
            const treeStates = current.items.map((chat) => deps.trees.trees.value.get(chat.sessionId));
            const failed = current.state.kind === "failed" ? current.state.code : treeStates.some((tree) => tree?.failed === true && tree.items === null) ? "tree" : null;
            const loading = entries.value.length === 0 && (current.state.kind === "loading" || treeStates.some((tree) => tree?.items == null));
            const work = item.current.value;
            const detail = item.detail.value;
            return {
                state: failed !== null ? {kind: "failed", message: t("conversation.delegates.failed", {code: failed})} : {kind: loading ? "loading" : "ready"},
                works: entries.value.map((entry) => ({...deps.views.view(entry.work), chat: entry.chat})),
                detail: work === null || detail === null ? null : {
                    ...detail,
                    asks: work.asks.map(({from, item: ask}) => pendingView(ask, {source: {sessionId: from.id, name: nameOf(from), icon: from.profileIcon ?? "i-lucide-bot"}}, viewDeps)),
                },
            };
        });
        let returnToChat = false;
        const hide = (): void => {
            returnToChat = false;
            wanted.value = false;
            item.show(null);
        };

        return {
            view,
            shown: computed(() => wanted.value && list.value !== null),
            waiting: computed(() => entries.value.filter((entry) => entry.work.state === "wait").length),
            show: () => {
                returnToChat = false;
                wanted.value = true;
            },
            hide,
            showWork: (id) => {
                if (!wanted.value) returnToChat = true;
                wanted.value = true;
                item.show(id);
            },
            handle: (action) => {
                switch (action.type) {
                    case "work.show":
                        if (action.id === null) {
                            if (returnToChat) {
                                hide();
                                return;
                            }
                            returnToChat = false;
                        }
                        item.show(action.id);
                        return;
                    case "work.stop":
                        void item.stop(action.id);
                        return;
                    case "work.again":
                        void item.again(action.id);
                        return;
                    case "work.followUp":
                        void item.followUp(action.text);
                        return;
                    case "work.openSession":
                        deps.host.act({type: "session.select", sessionId: action.id});
                        return;
                    case "work.viewInSessions": {
                        const entry = entries.value.find((candidate) => candidate.work.id === action.id);
                        const root = entry?.chat.sessionId ?? deps.host.sessionId.value;
                        if (root !== null) deps.viewInSessions?.(root, action.id);
                        return;
                    }
                    case "input.submit":
                        void answer(action.batchKey, action.resolutions as PendingResolution);
                        return;
                    case "delegates.openChat":
                        hide();
                        if (action.sessionId !== deps.host.sessionId.value) deps.openChat(action.sessionId);
                        return;
                    case "delegates.retry": {
                        const from = source.value;
                        if (from?.provider != null) from.provider.chats.reload(from.id);
                        for (const chat of list.value?.items ?? []) if (deps.trees.trees.value.get(chat.sessionId)?.failed === true) deps.trees.reload(chat.sessionId);
                        return;
                    }
                }
            },
            dispose: () => {
                stopFollowing?.();
                for (const release of borrowed.values()) release();
                borrowed.clear();
                scope.stop();
            },
        };
    })!;
}
