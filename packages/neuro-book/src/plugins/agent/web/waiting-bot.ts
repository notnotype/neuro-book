/**
 * 顶栏 Bot 等待状态点（docs/specs/agent/conversation.md，docs/specs/bots/view.md）：
 * 从全部归属插件联系人中找出第一个正在等你处理、且此刻不在屏幕上的 Bot（按联系人顺序），供顶栏状态点点亮与点击切换。
 */

import {effectScope, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";

import type {ActivityItem} from "../shared/remote";
import {contactKey} from "./contact-opener";
import {orderContacts} from "./contact-order";
import type {OwnerProvider} from "./owner-providers";

export interface VisibilityHandle {
    set(visible: boolean): void;
    detach(): void;
}

export interface VisibilityTracker {
    readonly visible: Readonly<Ref<boolean>>;
    attach(initial?: boolean): VisibilityHandle;
}

/**
 * 视图/浮窗/页面的可见性跟踪器：视图浮出、停靠或换组时新旧实例会短暂重叠（新实例先挂上、旧实例后卸载）。
 * 每个挂载实例各自持有独立令牌，卸载只撤回自己的令牌，不覆盖新实例的可见状态。
 */
export function createVisibilityTracker(): VisibilityTracker {
    const visible = shallowRef(false);
    const states = new Map<symbol, boolean>();
    const sync = (): void => {
        for (const active of states.values()) {
            if (active) {
                visible.value = true;
                return;
            }
        }
        visible.value = false;
    };
    return {
        visible,
        attach(initial = false) {
            const token = Symbol();
            states.set(token, initial);
            sync();
            return {
                set(next) {
                    if (!states.has(token) || states.get(token) === next) return;
                    states.set(token, next);
                    sync();
                },
                detach() {
                    if (!states.delete(token)) return;
                    sync();
                },
            };
        },
    };
}

export interface VisibleBotInput {
    readonly viewVisible: boolean;
    readonly companionMounted: number;
    readonly companionVisible: boolean;
    readonly viewRootOwner: SessionOwner | null | undefined;
    readonly pageVisible: boolean;
    readonly pageRootOwner: SessionOwner | null | undefined;
    readonly deskVisible: boolean;
    readonly deskRootOwner: SessionOwner | null | undefined;
}

/** 计算此刻在屏幕上可见的 Bot 联系人键集合；打开某 Bot 的子会话时按会话树根归属计入。 */
export function collectVisibleBotKeys(input: VisibleBotInput): ReadonlySet<string> {
    const keys = new Set<string>();
    if ((input.viewVisible && input.companionMounted === 0) || input.companionVisible) {
        if (input.viewRootOwner != null) keys.add(contactKey(input.viewRootOwner));
    }
    if (input.pageVisible && input.pageRootOwner != null) keys.add(contactKey(input.pageRootOwner));
    if (input.deskVisible && input.deskRootOwner != null) keys.add(contactKey(input.deskRootOwner));
    return keys;
}

export interface WaitingOtherBot {
    readonly plugin: string;
    readonly contactId: string;
    readonly key: string;
    readonly sessionId: string | null;
}

/** 找出第一个正在等你处理、且此刻不在屏幕上的 Bot（按联系人顺序）。 */
export function selectWaitingOtherBot(
    providers: readonly {readonly plugin: string; readonly provider: OwnerProvider}[],
    items: readonly ActivityItem[],
    visible: ReadonlySet<string>,
): WaitingOtherBot | null {
    for (const {plugin, provider} of providers) {
        for (const contact of orderContacts(provider.contacts.value)) {
            const key = contactKey({plugin, id: contact.id});
            if (visible.has(key)) continue;
            if (contact.sessionId !== null && items.some((entry) => entry.root === contact.sessionId && entry.state === "waiting")) {
                return {plugin, contactId: contact.id, key, sessionId: contact.sessionId};
            }
            if (provider.chatty) {
                const waitingChat = provider.chats.of(contact.id).items.find((chat) => chat.activity === "waiting" || items.some((entry) => entry.root === chat.sessionId && entry.state === "waiting"));
                if (waitingChat !== undefined) return {plugin, contactId: contact.id, key, sessionId: waitingChat.sessionId};
            }
            // 刷新后尚未展开过该 Bot 的聊天清单时，`chats.of` 还在 loading/空数组；用归属插件已汇总好的 `chats.waiting` 照常点亮顶栏状态点。
            if ((contact.chats?.waiting ?? 0) > 0) {
                return {plugin, contactId: contact.id, key, sessionId: null};
            }
        }
    }
    return null;
}

/**
 * 点顶栏状态点时若目标 Bot 的聊天清单尚未展开过（`sessionId === null`），临时 follow 它的聊天清单待就绪后定位到正在等你的具体那一场；
 * 超时或读不到时交回 null，由调用方退回 `openContact`。
 */
export function resolveWaitingChatSession(
    provider: OwnerProvider,
    contactId: string,
    items: () => readonly ActivityItem[],
    timeoutMs = 1_500,
): Promise<string | null> {
    if (!provider.chatty) return Promise.resolve(null);
    return new Promise((resolve) => {
        const scope = effectScope();
        let stopFollow: (() => void) | null = null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let settled = false;
        const finish = (sessionId: string | null): void => {
            if (settled) return;
            settled = true;
            if (timer !== null) clearTimeout(timer);
            stopFollow?.();
            scope.stop();
            resolve(sessionId);
        };
        const pick = (): string | null => {
            const list = provider.chats.of(contactId);
            const active = items();
            const found = list.items.find((chat) => chat.activity === "waiting" || active.some((entry) => entry.root === chat.sessionId && entry.state === "waiting"));
            return found?.sessionId ?? null;
        };
        // 之前加载失败过时 `follow()` 会触发一次重试；第一帧如果还读到旧 `failed`，等重试切入 loading 或产出新结果，不同步放弃。
        const wasFailed = provider.chats.of(contactId).state.kind === "failed";
        let firstCheck = true;
        stopFollow = provider.chats.follow(contactId);
        scope.run(() => {
            watch(() => provider.chats.of(contactId), (list) => {
                const hit = pick();
                if (hit !== null) {
                    finish(hit);
                    return;
                }
                if (list.state.kind === "loading") {
                    firstCheck = false;
                    return;
                }
                if (firstCheck && wasFailed && list.state.kind === "failed") {
                    firstCheck = false;
                    return;
                }
                firstCheck = false;
                finish(null);
            }, {immediate: true});
        });
        if (!settled) timer = setTimeout(() => finish(pick()), timeoutMs);
    });
}
