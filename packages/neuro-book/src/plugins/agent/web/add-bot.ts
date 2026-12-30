/**
 * 名单的加号（docs/specs/bots/view.md 输出 10）：读预设、建一位、等它出现在名单里再打开。消息视图与“Bot 对话”视图各用一份。
 */
import {computed, ref, shallowRef, watch} from "vue";
import type {ComputedRef} from "vue";

import type {MessagesAddBot, MessagesContactSection} from "@notnotype/nb-agent-ui";

import {contactKey} from "./contact-opener";
import type {OwnerProvider} from "./owner-providers";
import type {AgentT} from "./work-text";

/** 建好以后等联系人出现的时限：过了写“建好了，但还没出现在名单里”。 */
const APPEAR_WITHIN_MS = 10_000;

export interface AddBotOptions {
    readonly providers: () => readonly {readonly plugin: string; readonly provider: OwnerProvider}[];
    readonly sections: ComputedRef<readonly MessagesContactSection[]>;
    readonly openContact: (key: string) => void;
    readonly t: AgentT;
}

export interface AddBot {
    /** 没有能添联系人的提供者时是 null：名单上没有加号。 */
    readonly state: ComputedRef<MessagesAddBot | null>;
    setOpen(open: boolean): void;
    create(presetId: string): Promise<void>;
}

export function useAddBot({providers, sections, openContact, t}: AddBotOptions): AddBot {
    const creator = computed(() => providers().find((entry) => entry.provider.creatable) ?? null);
    const open = ref(false);
    const presets = shallowRef<MessagesAddBot["presets"]>({kind: "loading"});
    const creating = ref<string | null>(null);
    const problem = shallowRef<MessagesAddBot["problem"]>(null);
    let reads = 0;

    async function readPresets(): Promise<void> {
        const entry = creator.value;
        if (entry === null) return;
        const seq = ++reads;
        presets.value = {kind: "loading"};
        const result = await entry.provider.presets();
        if (seq !== reads) return;
        presets.value = result.ok ? {kind: "ready", items: result.items} : {kind: "failed", message: t("conversation.messages.addBotFailed", {code: result.code})};
    }

    return {
        state: computed(() => (creator.value === null ? null : {open: open.value, presets: presets.value, creating: creating.value, problem: problem.value})),
        setOpen: (next) => {
            // 建的过程中不收：建好之后要在这里接着打开它。
            if (!next && creating.value !== null) return;
            open.value = next;
            problem.value = null;
            if (next) void readPresets();
        },
        /** 成功后等它出现在名单里，收起浮层并打开它；失败写在那一行下面。 */
        create: async (presetId) => {
            const entry = creator.value;
            if (entry === null || creating.value !== null) return;
            creating.value = presetId;
            problem.value = null;
            const created = await entry.provider.create(presetId);
            if (!created.ok) {
                creating.value = null;
                problem.value = {presetId, message: t("conversation.messages.addBotFailed", {code: created.code})};
                return;
            }
            const key = contactKey({plugin: entry.plugin, id: created.id});
            const appeared = await new Promise<boolean>((resolve) => {
                const timer = setTimeout(() => {
                    stop();
                    resolve(false);
                }, APPEAR_WITHIN_MS);
                const stop = watch(sections, (current) => {
                    if (!current.some((section) => section.contacts.some((contact) => contact.key === key))) return;
                    clearTimeout(timer);
                    queueMicrotask(() => stop());
                    resolve(true);
                }, {immediate: true});
            });
            creating.value = null;
            if (!appeared) {
                problem.value = {presetId, message: t("conversation.messages.addBotLate")};
                return;
            }
            open.value = false;
            openContact(key);
        },
    };
}
