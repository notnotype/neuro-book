/**
 * 消息视图的状态（docs/specs/agent/conversation.md 输出 1–3、53，docs/specs/bots/view.md）：联系人分段、选中项与标签。点联系人到聊天
 * 出现之间的那一段与“看到”在 `contact-opener.ts`，由插件随宿主建好交进来（`focus-session` 与恢复也经它）。不碰 DOM，组件
 * （`MessagesHost.vue`）只把它画出来。
 *
 * 段内的联系人按显示次序交给组件（`orderContacts`，输出 53“显示次序”）；置顶只调提供者，不先改本地：次序等提供者推来新的 `pinnedAt` 再变。
 */

import {computed, ref, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import type {MessagesContactSection} from "@notnotype/nb-agent-ui";

import {contactKey} from "./contact-opener";
import type {ContactHostPart, ContactOpener, PendingContact} from "./contact-opener";
import {orderContacts} from "./contact-order";
import type {OwnerProvider} from "./owner-providers";

export interface MessagesModelOptions {
    readonly host: ContactHostPart;
    /** 同一个宿主的联系人打开流程。 */
    readonly opener: ContactOpener;
    readonly providers: () => readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    /** 选会话（“会话”视图里点了一行）。 */
    readonly selectSession: (id: string) => void;
    /**
     * 联系人第二行的状态（bots/view.md 输出 2：等你点头、在做）：按联系人的主对话算（`dispatch.ts`），没有要紧的事交 null、行上写最近一句。
     * 不给时都写最近一句。
     */
    readonly statusOf?: (sessionId: string | null) => {readonly kind: "waiting" | "running"; readonly text: string} | null;
    /** 文字：联系人读不到、置顶或取消置顶失败（`code` 是提供者交回的码）。 */
    readonly texts: {contactsFailed(code: string): string; pinFailed(pinned: boolean, code: string): string};
    /** 发警告通知（置顶失败，输出 53 与失败表）。 */
    readonly notify: (message: string) => void;
}

export interface MessagesModel {
    readonly sections: ComputedRef<MessagesContactSection[]>;
    readonly selected: ComputedRef<{readonly kind: "contact"; readonly key: string} | {readonly kind: "session"; readonly id: string} | null>;
    /** 点了联系人、聊天出现之前；聊天区显示着宿主的对话时为 null。 */
    readonly pending: ShallowRef<PendingContact | null>;
    /** 没有打开会话、上一个开着的是 bot（例如她被删了）：不画会隐式新建的第一屏，写“选一个 bot”（输出 2）。 */
    readonly pickBot: ComputedRef<boolean>;
    openContact(key: string): Promise<void>;
    /** 盖层上的“重试”（`ContactOpener.retry`）。 */
    retry(key: string): Promise<void>;
    openSession(id: string): void;
    /** 别处（“会话”视图）选了会话或新建了：作废还在路上的联系人。 */
    sessionOpened(): void;
    retryContacts(plugin: string): void;
    /**
     * 置顶或取消置顶（组件的 `pin-contact`）：调提供者，失败发警告通知。找不到联系人、提供者不能置顶时不做。有了结果才完成，宿主据此调组件的
     * `settled`：提供者先推新的置顶值、后交回结果（bots 的 `setPinned`），所以成功时完成之前新次序已经到了。
     */
    pinContact(key: string, pinned: boolean): Promise<void>;
    /** 交“看到”：有归属的会话开着、`active`（视图可见且窗口有焦点）、没有盖层时，把已应用的 seq 交给它的归属插件。 */
    watchSeen(active: () => boolean): () => void;
}

export function createMessagesModel(options: MessagesModelOptions): MessagesModel {
    const {host, opener} = options;
    const {pending} = opener;

    const sections = computed((): MessagesContactSection[] => options.providers().map(({plugin, provider}) => {
        const state = provider.state.value;
        return {
            key: plugin,
            state: state.kind === "failed" ? {kind: "failed", message: options.texts.contactsFailed(state.code)} : state,
            contacts: orderContacts(provider.contacts.value).map((contact) => ({
                key: contactKey({plugin, id: contact.id}),
                name: contact.name,
                ...(contact.avatar === undefined ? {} : {avatar: contact.avatar}),
                unread: contact.unread,
                activity: opener.activityOf(contact.sessionId),
                last: contact.last,
                status: options.statusOf?.(contact.sessionId) ?? null,
                pinnedAt: contact.pinnedAt,
                ...(provider.pinnable ? {} : {pinnable: false}),
            })),
        };
    }));

    const selected = computed(() => {
        if (pending.value !== null) return {kind: "contact" as const, key: pending.value.key};
        const owner = host.owner.value;
        if (owner) return {kind: "contact" as const, key: contactKey(owner)};
        const id = host.sessionId.value;
        return id === null ? null : {kind: "session" as const, id};
    });

    /**
     * 上一个开着的是不是 bot（点了联系人，或开着的会话有归属）：她被删、对话被撤下之后才写“选一个 bot”。一进来还没有会话、或上一个是普通会话时
     * 聊天区照旧是能直接写的新对话（旧版只在停在 Bot 页时盖，新版没有页，按“上一个是谁”判）。
     */
    const lastWasBot = ref(Boolean(host.owner.value));
    watch([host.sessionId, host.owner, pending], ([id, owner, waiting]) => {
        if (waiting !== null || owner) lastWasBot.value = true;
        else if (id !== null && owner === null) lastWasBot.value = false;
    }, {flush: "sync"});
    const pickBot = computed(() => pending.value === null && host.sessionId.value === null && lastWasBot.value);

    async function pinContact(key: string, pinned: boolean): Promise<void> {
        for (const {plugin, provider} of options.providers()) {
            const contact = provider.contacts.value.find((candidate) => contactKey({plugin, id: candidate.id}) === key);
            if (contact === undefined) continue;
            if (!provider.pinnable) return;
            const result = await provider.setPinned(contact.id, pinned);
            if (!result.ok) options.notify(options.texts.pinFailed(pinned, result.code));
            return;
        }
    }

    return {
        sections,
        selected,
        pending,
        pickBot,
        openContact: opener.openContact,
        retry: opener.retry,
        openSession: (id) => {
            opener.cancel();
            options.selectSession(id);
        },
        sessionOpened: opener.cancel,
        retryContacts: (plugin) => options.providers().find((entry) => entry.plugin === plugin)?.provider.reload(),
        pinContact,
        watchSeen: opener.watchSeen,
    };
}
