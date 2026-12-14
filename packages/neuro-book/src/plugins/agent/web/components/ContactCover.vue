<script setup lang="ts">
/**
 * 聊天区上的盖层（同名 .md）：点联系人到聊天出现之间（没有模型、正在打开、打不开），联系人不能用，还没选 bot，或找不到 bot（面板里
 * 没有会话、按会话 id 进的主对话的 bot 已删除）。
 * 只发事件。盖层本身的出现与消失由宿主包的 `<Transition name="contact-cover-fade">` 做（类在下面），换内容在这里淡出再淡入。
 */
import {computed} from "vue";

import {Button, IconButton, Spinner} from "@notnotype/nb-ui/components";

import type {PendingContact} from "../contact-opener";
import {useAgentPageText} from "../text";

defineOptions({name: "ContactCover"});

export type ContactCoverState =
    | {readonly kind: "pick-bot"}
    | {readonly kind: "missing"}
    | {readonly kind: "pending"; readonly pending: PendingContact};

const props = defineProps<{
    cover: ContactCoverState;
    /**
     * 右上角画“关闭”（书房的面板）：盖层盖住了对话的头，头上的“关闭”这时点不到。书房的面板里离开盖层只有关闭，所以“找不到 bot”
     * 带“关闭”时不画回到 bot 列表的“全部 bot”（conversation.md 输出 53）。
     */
    closable?: boolean;
}>();

const emit = defineEmits<{
    (e: "add-provider"): void;
    (e: "retry", key: string): void;
    (e: "close"): void;
    /** 还没选 bot、找不到 bot 时的按钮：等同视图段的“全部 bot”（conversation.md 输出 53、57）。 */
    (e: "show-bots"): void;
}>();

const t = useAgentPageText();

/** 找不到 bot：面板里没有会话，或按会话 id 进的主对话的联系人已不在（在途联系人的 `missing` 一步）。两种画法相同。 */
const missing = computed(() => props.cover.kind === "missing" || (props.cover.kind === "pending" && props.cover.pending.step === "missing"));

/** 换内容的键：步骤变了才淡出再淡入；同一步里换字（例如不能用的原因）不重播。两种“找不到 bot”同一个键。 */
const contentKey = computed(() => {
    if (missing.value) return "missing";
    return props.cover.kind === "pending" ? `pending:${props.cover.pending.step}` : props.cover.kind;
});
</script>

<template>
    <div class="contact-cover" data-messages-cover>
        <IconButton v-if="props.closable" size="xs" icon-class="i-lucide-x" class="contact-cover__close" :title="t('conversation.desk.close')" :aria-label="t('conversation.desk.close')" data-messages-cover-close @click="emit('close')" />
        <Transition name="nb-ui-switch" mode="out-in">
            <div :key="contentKey" class="contact-cover__content">
                <template v-if="props.cover.kind === 'pick-bot'">
                    <p class="contact-cover__body" data-messages-pick-bot>{{ t("conversation.messages.pickBot") }}</p>
                    <Button variant="primary" size="sm" data-messages-pick-bot-open @click="emit('show-bots')">{{ t("conversation.messages.allBots") }}</Button>
                </template>
                <!-- 同 `missing`，写在这里让后面几支收窄成在途的联系人。 -->
                <template v-else-if="props.cover.kind === 'missing' || props.cover.pending.step === 'missing'">
                    <p class="contact-cover__body" data-messages-missing>{{ t("conversation.messages.missing") }}</p>
                    <Button v-if="!props.closable" variant="primary" size="sm" data-messages-pick-bot-open @click="emit('show-bots')">{{ t("conversation.messages.allBots") }}</Button>
                </template>
                <template v-else-if="props.cover.pending.step === 'no-model'">
                    <span class="i-lucide-plug-zap contact-cover__icon" aria-hidden="true" />
                    <p class="contact-cover__title">{{ t("conversation.messages.noModel.title") }}</p>
                    <p class="contact-cover__body">{{ t("conversation.messages.noModel.body", {name: props.cover.pending.name}) }}</p>
                    <Button size="sm" variant="primary" data-messages-add-provider @click="emit('add-provider')">{{ t("conversation.messages.noModel.action") }}</Button>
                </template>
                <template v-else-if="props.cover.pending.step === 'opening'">
                    <Spinner />
                    <p class="contact-cover__body" data-messages-opening>{{ t("conversation.messages.opening") }}</p>
                </template>
                <template v-else-if="props.cover.pending.step === 'unavailable'">
                    <p class="contact-cover__body" role="alert" data-messages-unavailable>{{ props.cover.pending.reason }}</p>
                    <Button variant="primary" size="sm" data-messages-open-retry @click="props.cover.kind === 'pending' && emit('retry', props.cover.pending.key)">{{ t("conversation.messages.retry") }}</Button>
                </template>
                <template v-else>
                    <p class="contact-cover__body" data-messages-open-failed>{{ t("conversation.messages.openFailed", {name: props.cover.pending.name, code: props.cover.pending.code ?? ""}) }}</p>
                    <Button variant="primary" size="sm" data-messages-open-retry @click="props.cover.kind === 'pending' && emit('retry', props.cover.pending.key)">{{ t("conversation.messages.retry") }}</Button>
                </template>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.contact-cover {
    position: absolute;
    z-index: 5;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-4);
    background: var(--bg-panel);
    text-align: center;
}

.contact-cover__content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
}

.contact-cover__close {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
}

.contact-cover__icon {
    width: 24px;
    height: 24px;
    color: var(--text-muted);
}

.contact-cover__title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: 600;
}

.contact-cover__body {
    max-width: 32ch;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

/* 盖层整块的出现与消失（宿主包 `<Transition name="contact-cover-fade">`，类落在本组件的根上）：没有位移的进出，出现取 `--motion-base`、
   消失取 `--motion-fast`（设计语言“内容切换”的交叠配方）。首次挂载不播。 */
.contact-cover-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.contact-cover-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.contact-cover-fade-enter-from,
.contact-cover-fade-leave-to {
    opacity: 0;
}
</style>
