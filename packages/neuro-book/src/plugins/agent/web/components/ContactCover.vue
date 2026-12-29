<script setup lang="ts">
/**
 * 聊天区上的盖层（同名 .md）：点联系人到聊天出现之间（没有模型、正在打开、打不开），联系人不能用，还没选 bot，或找不到 bot（面板里
 * 没有会话、按会话 id 进的主对话的 bot 已删除）。
 * 只发事件。盖层本身的出现与消失由宿主包的 `<Transition name="contact-cover-fade">` 做（类在下面），换内容在这里淡出再淡入。
 */
import {computed} from "vue";
import type {Component} from "vue";

import {Button, IconButton, Spinner} from "@notnotype/nb-ui/components";

import type {PendingContact} from "../contact-opener";
import {useAgentPageText} from "../text";
import ModelDoor from "./ModelDoor.vue";

defineOptions({name: "ContactCover"});

export type ContactCoverState =
    | {readonly kind: "pick-bot"}
    /** 还没有模型、也没有在途的联系人（没有会话时的聊天区，conversation.md 输出 79）：`name` 是第一屏那句话里的名字。 */
    | {readonly kind: "no-model"; readonly name: string; readonly avatar?: string | null}
    | {readonly kind: "missing"}
    | {readonly kind: "pending"; readonly pending: PendingContact};

const props = defineProps<{
    cover: ContactCoverState;
    /**
     * 右上角画“关闭”（书房的面板）：盖层盖住了对话的头，头上的“关闭”这时点不到。书房的面板里离开盖层只有关闭，所以“找不到 bot”
     * 带“关闭”时不画回到 bot 列表的“全部 bot”（conversation.md 输出 53）。
     */
    closable?: boolean;
    /** 接上模型面板的组件：开着面板时由宿主给（没有模型的那一步里画它，盖住第一屏），否则 null。 */
    connectPanel?: Component | null;
    /** 自绘头的浮动窗里由宿主传入 true：在盖层顶端留出与对话头同高的 `data-window-drag` 拖动带，避免引导层盖住浮窗标题导致无法拖动。 */
    windowDrag?: boolean;
}>();

const emit = defineEmits<{
    /** 第一屏的“接上模型”。 */
    (e: "connect"): void;
    /** 面板在选一家上返回：回到第一屏。 */
    (e: "leave-connect"): void;
    (e: "retry", key: string): void;
    (e: "close"): void;
    /** 还没选 bot、找不到 bot 时的按钮：等同视图段的“全部 bot”（conversation.md 输出 53、57）。 */
    (e: "show-bots"): void;
}>();

const t = useAgentPageText();

/** 找不到 bot：面板里没有会话，或按会话 id 进的主对话的联系人已不在（在途联系人的 `missing` 一步）。两种画法相同。 */
const missing = computed(() => props.cover.kind === "missing" || (props.cover.kind === "pending" && props.cover.pending.step === "missing"));

/** 换内容的键：步骤变了才淡出再淡入；同一步里换字（例如不能用的原因）不重播。两种“找不到 bot”同一个键。 */
const noModel = computed(() => props.cover.kind === "no-model" || (props.cover.kind === "pending" && props.cover.pending.step === "no-model"));
const panel = computed(() => (noModel.value ? props.connectPanel ?? null : null));
const doorName = computed(() => (props.cover.kind === "no-model" ? props.cover.name : props.cover.kind === "pending" ? props.cover.pending.name : ""));
const contentKey = computed(() => {
    if (missing.value) return "missing";
    if (noModel.value) return panel.value === null ? "no-model" : "connect";
    return props.cover.kind === "pending" ? `pending:${props.cover.pending.step}` : props.cover.kind;
});
</script>

<template>
    <div class="contact-cover" :class="{'contact-cover--panel': panel !== null, 'contact-cover--door': noModel && panel === null}" data-messages-cover>
        <div v-if="props.windowDrag" class="contact-cover__drag-band" data-window-drag aria-hidden="true" />
        <IconButton v-if="props.closable" size="xs" icon-class="i-lucide-x" class="contact-cover__close" :title="t('conversation.desk.close')" :aria-label="t('conversation.desk.close')" data-messages-cover-close @click="emit('close')" />
        <div class="contact-cover__stage">
            <Transition name="nb-ui-switch" mode="out-in">
                <div v-if="panel !== null" key="connect" class="contact-cover__panel" data-messages-connect>
                    <component :is="panel" @leave="emit('leave-connect')" />
                </div>
                <ModelDoor v-else-if="noModel" key="no-model" :name="doorName" :avatar="props.cover.kind === 'no-model' ? props.cover.avatar ?? null : null" @connect="emit('connect')" />
                <div v-else :key="contentKey" class="contact-cover__content">
                    <template v-if="props.cover.kind === 'pick-bot'">
                        <p class="contact-cover__body" data-messages-pick-bot>{{ t("conversation.messages.pickBot") }}</p>
                        <Button variant="primary" size="sm" data-messages-pick-bot-open @click="emit('show-bots')">{{ t("conversation.messages.allBots") }}</Button>
                    </template>
                    <!-- 同 `missing`，写在这里让后面几支收窄成在途的联系人。 -->
                    <template v-else-if="props.cover.kind === 'missing' || props.cover.kind === 'no-model' || props.cover.pending.step === 'missing'">
                        <p class="contact-cover__body" data-messages-missing>{{ t("conversation.messages.missing") }}</p>
                        <Button v-if="!props.closable" variant="primary" size="sm" data-messages-pick-bot-open @click="emit('show-bots')">{{ t("conversation.messages.allBots") }}</Button>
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
    </div>
</template>

<style scoped>
.contact-cover {
    position: absolute;
    z-index: 5;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: stretch;
    padding: 0;
    /* 不给面：透出宿主的面（工作台工具岛、下角场景图，或搭子与侧面板的毛玻璃）；底层 inert 的对话由宿主淡出。 */
    background: transparent;
    text-align: center;
}

.contact-cover__drag-band {
    flex: none;
    width: 100%;
    height: var(--acv-head-height, 40px);
}

.contact-cover__stage {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
}

.contact-cover--panel {
    text-align: left;
}
.contact-cover__panel {
    flex: 1;
    min-height: 0;
}

.contact-cover__content {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: 0;
    padding: var(--space-4);
}

.contact-cover__close {
    position: absolute;
    z-index: 2;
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
