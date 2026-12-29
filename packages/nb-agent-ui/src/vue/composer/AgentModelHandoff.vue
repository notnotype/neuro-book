<script setup lang="ts">
/** 换模型接着聊：选模型浮层里的一页（同名 .md）。 */
import {computed, ref} from "vue";
import {Button, IconButton} from "@notnotype/nb-ui/components";

import type {ComposerHandoffChoice, ComposerHandoffView} from "../../types";
import {useBrokenAvatar} from "../broken-avatar";
import {useAgentText} from "../host";
import AgentIcon from "./AgentIcon.vue";

defineOptions({name: "AgentModelHandoff"});

const props = defineProps<{handoff: ComposerHandoffView}>();
const emit = defineEmits<{(e: "choose", choice: ComposerHandoffChoice): void}>();

const {t, text} = useAgentText();
const {src: avatar, onError: onAvatarError} = useBrokenAvatar(() => props.handoff.companion.avatar ?? null);
const step = computed(() => props.handoff.step);
const busy = computed(() => step.value.kind === "moving" || step.value.kind === "settling");

const rootRef = ref<HTMLElement | null>(null);
defineExpose({
    focusMain: () => rootRef.value?.querySelector<HTMLElement>("[data-handoff-main]")?.focus(),
});
</script>

<template>
    <div ref="rootRef" class="acv-handoff" data-model-handoff :data-handoff-step="step.kind">
        <div class="acv-handoff__head">
            <IconButton size="sm" icon-class="i-lucide-chevron-left" :title="t('composer.handoff.back')" :aria-label="t('composer.handoff.back')" :disabled="busy" data-handoff-choice="back" @click="emit('choose', 'back')" />
            <strong class="acv-handoff__title">{{ t("composer.handoff.title") }}</strong>
            <span class="acv-handoff__tag">{{ text(props.handoff.tag) }}</span>
        </div>
        <div class="acv-handoff__body">
            <div class="acv-handoff__bridge" :class="{'is-moving': step.kind === 'moving'}">
                <div class="acv-handoff__end">
                    <AgentIcon :icon="props.handoff.from.icon ?? null" :size="20" />
                    <span class="acv-handoff__name" :title="props.handoff.from.name">{{ props.handoff.from.name }}</span>
                    <span class="acv-handoff__source">{{ text(props.handoff.from.origin) }}</span>
                </div>
                <div class="acv-handoff__middle">
                    <span class="acv-handoff__relay">
                        <img v-if="avatar !== null" :src="avatar" alt="" class="acv-handoff__avatar" draggable="false" @error="onAvatarError">
                        <span v-else class="acv-handoff__avatar acv-handoff__avatar--icon" aria-hidden="true"><span :class="props.handoff.companion.icon ?? 'i-lucide-message-circle'" /></span>
                    </span>
                    <span class="acv-handoff__still">{{ text(props.handoff.companion.still) }}</span>
                </div>
                <div class="acv-handoff__end">
                    <AgentIcon :icon="props.handoff.to.icon ?? null" :size="20" />
                    <span class="acv-handoff__name" :title="props.handoff.to.name">{{ props.handoff.to.name }}</span>
                    <span class="acv-handoff__source">{{ text(props.handoff.to.origin) }}</span>
                </div>
            </div>

            <ul class="acv-handoff__facts">
                <li class="acv-handoff__fact">
                    <span class="i-lucide-check acv-handoff__fact-icon" aria-hidden="true" />
                    <span><strong>{{ t("composer.handoff.stays") }}</strong>{{ text(props.handoff.stays) }}</span>
                </li>
                <li class="acv-handoff__fact">
                    <span class="i-lucide-arrow-right acv-handoff__fact-icon" aria-hidden="true" />
                    <span><strong>{{ t("composer.handoff.carries") }}</strong>{{ text(props.handoff.carries) }}</span>
                </li>
            </ul>

            <!-- 状态区一直在：换步骤时读屏念的是里面的字，不是新冒出来的一块。 -->
            <div class="acv-handoff__state" role="status">
                <div v-if="step.kind === 'running' || step.kind === 'approval'" class="acv-handoff__alert">
                    <span class="i-lucide-triangle-alert acv-handoff__alert-icon" aria-hidden="true" />
                    <span>{{ text(step.text) }}</span>
                </div>
                <div v-else-if="step.kind === 'moving' || step.kind === 'settling'" class="acv-handoff__progress">
                    <span class="acv-handoff__stage" data-handoff-stage>{{ step.kind === "moving" && step.cancelling === true ? t("composer.handoff.cancelling") : text(step.text) }}</span>
                    <span class="acv-handoff__track" role="progressbar" :aria-label="text(step.text)"><span class="acv-handoff__flow" /></span>
                </div>
                <div v-else-if="step.kind === 'failed'" class="acv-handoff__alert is-failed" data-handoff-failure>
                    <span class="i-lucide-circle-alert acv-handoff__alert-icon" aria-hidden="true" />
                    <span><strong>{{ text(step.title) }}</strong>{{ text(step.reason) }}<span class="acv-handoff__safe">{{ t("composer.handoff.untouched") }}</span></span>
                </div>
            </div>
        </div>
        <div class="acv-handoff__foot">
            <template v-if="step.kind === 'confirm'">
                <Button size="sm" variant="ghost" data-handoff-choice="back" @click="emit('choose', 'back')">{{ t("composer.handoff.back") }}</Button>
                <Button size="sm" variant="primary" data-handoff-choice="confirm" data-handoff-main @click="emit('choose', 'confirm')">{{ t("composer.handoff.confirm") }}</Button>
            </template>
            <template v-else-if="step.kind === 'running'">
                <Button size="sm" variant="ghost" class="acv-handoff__aside" data-handoff-choice="back" data-handoff-main @click="emit('choose', 'back')">{{ t("composer.handoff.notNow") }}</Button>
                <Button size="sm" variant="secondary" data-handoff-choice="stop" @click="emit('choose', 'stop')">{{ t("composer.handoff.stop") }}</Button>
                <Button size="sm" variant="primary" data-handoff-choice="wait" @click="emit('choose', 'wait')">{{ t("composer.handoff.wait") }}</Button>
            </template>
            <template v-else-if="step.kind === 'approval'">
                <Button size="sm" variant="ghost" class="acv-handoff__aside" data-handoff-choice="back" data-handoff-main @click="emit('choose', 'back')">{{ t("composer.handoff.notNow") }}</Button>
                <Button size="sm" variant="secondary" data-handoff-choice="withdraw" @click="emit('choose', 'withdraw')">{{ t("composer.handoff.withdraw") }}</Button>
                <Button size="sm" variant="primary" data-handoff-choice="review" @click="emit('choose', 'review')">{{ t("composer.handoff.review") }}</Button>
            </template>
            <template v-else-if="step.kind === 'failed'">
                <Button size="sm" variant="ghost" class="acv-handoff__aside" data-handoff-choice="back" @click="emit('choose', 'back')">{{ t("composer.handoff.back") }}</Button>
                <Button v-if="step.fix !== undefined" size="sm" variant="secondary" data-handoff-choice="fix" @click="emit('choose', 'fix')">{{ text(step.fix) }}</Button>
                <Button size="sm" variant="primary" data-handoff-choice="retry" data-handoff-main @click="emit('choose', 'retry')">{{ t("composer.handoff.retry") }}</Button>
            </template>
            <Button v-else size="sm" variant="secondary" :disabled="step.kind === 'moving' && step.cancelling === true" data-handoff-choice="cancel" data-handoff-main @click="emit('choose', 'cancel')">{{ t("composer.handoff.cancel") }}</Button>
        </div>
    </div>
</template>

<style scoped>
.acv-handoff {
    display: flex;
    min-height: 0;
    flex-direction: column;
    animation: acv-handoff-in var(--motion-base) var(--ease-layout);
}

@keyframes acv-handoff-in {
    from {
        opacity: 0;
        transform: translateX(6px);
    }
}

.acv-handoff__head {
    display: flex;
    height: 40px;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 14px 0 8px;
}

.acv-handoff__title {
    flex: none;
    font-size: var(--text-sm);
    font-weight: 600;
}

.acv-handoff__tag {
    min-width: 0;
    margin-left: auto;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-handoff__body {
    display: flex;
    min-height: 0;
    flex-direction: column;
    gap: 12px;
    overflow-y: auto;
    padding: 4px 14px 2px;
}

.acv-handoff__bridge {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    padding: 12px;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--bg-sidebar) 68%, var(--bg-panel));
}

.acv-handoff__end,
.acv-handoff__middle {
    display: flex;
    min-width: 0;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    text-align: center;
}

.acv-handoff__name {
    max-width: 100%;
    overflow: hidden;
    font-size: var(--text-xs);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-handoff__source,
.acv-handoff__still {
    max-width: 100%;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-handoff__still {
    max-width: 8em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-handoff__relay {
    display: flex;
    align-items: center;
    gap: 6px;
}

.acv-handoff__relay::before,
.acv-handoff__relay::after {
    width: 14px;
    height: 1px;
    background: var(--border-strong, var(--border-color));
    content: "";
}

.acv-handoff__avatar {
    width: 30px;
    height: 30px;
    flex: none;
    border-radius: 50%;
    object-fit: cover;
}

.acv-handoff__avatar--icon {
    display: grid;
    place-items: center;
    background: var(--accent-bg);
    color: var(--accent-text);
}

.acv-handoff__facts {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 0 2px;
    margin: 0;
    list-style: none;
}

.acv-handoff__fact {
    text-wrap: pretty;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.6;
}

.acv-handoff__fact strong {
    color: var(--text-main);
    font-weight: 600;
}

.acv-handoff__fact-icon {
    width: 14px;
    height: 14px;
    flex: none;
    margin-top: 3px;
    color: var(--accent-text);
}

.acv-handoff__alert {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    background: var(--status-warning-bg);
    color: var(--status-warning);
    font-size: var(--text-xs);
    line-height: 1.6;
}

.acv-handoff__alert.is-failed {
    background: var(--status-danger-bg);
    color: var(--status-danger);
}

.acv-handoff__alert strong {
    display: block;
    font-weight: 600;
}

.acv-handoff__alert-icon {
    width: 14px;
    height: 14px;
    flex: none;
    margin-top: 3px;
}

.acv-handoff__safe {
    display: block;
    color: var(--text-secondary);
}

.acv-handoff__progress {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 0 2px 4px;
}

.acv-handoff__stage {
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.acv-handoff__track {
    position: relative;
    display: block;
    height: 4px;
    overflow: hidden;
    border-radius: 2px;
    background: color-mix(in srgb, var(--text-main) 9%, transparent);
}

.acv-handoff__flow {
    position: absolute;
    inset: 0;
    width: 38%;
    border-radius: inherit;
    background: var(--accent-main);
    animation: acv-handoff-flow 1.5s ease-in-out infinite;
}

@keyframes acv-handoff-flow {
    from {
        transform: translateX(-100%);
    }

    to {
        transform: translateX(264%);
    }
}

.acv-handoff__foot {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    padding: 12px 14px;
}

.acv-handoff__aside {
    margin-right: auto;
}

@media (prefers-reduced-motion: reduce) {
    .acv-handoff,
    .acv-handoff__flow {
        animation: none;
    }

    .acv-handoff__flow {
        width: 100%;
        opacity: 0.45;
    }
}
</style>
