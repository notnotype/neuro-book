<script setup lang="ts">
/** 出错气泡（同名 .md）：这一条发生了什么，能接着做的给重试与换模型，技术细节收在“详情”里。 */
import {computed, ref, useId} from "vue";
import {Button} from "@notnotype/nb-ui/components";
import type {Text} from "@notnotype/nb-ui/text";

import type {AgentConversationContext, ErrorDetailView} from "../../types";
import {useAgentText} from "../host";
import type {ViewAction} from "../view-action";

defineOptions({name: "AgentErrorBubble"});

const props = withDefaults(defineProps<{
    message: Text;
    detail?: ErrorDetailView | null;
    ctx: AgentConversationContext;
    /** 是最新一轮的出错：只有它还能接着做，历史里的只是记录。 */
    latest?: boolean;
}>(), {detail: null, latest: false});

const emit = defineEmits<{(e: "action", action: ViewAction): void}>();

const {t, text} = useAgentText();
const detailId = useId();
const open = ref(false);

/** 输入框上方有故障或换模型的浮签时，要做的事都在那张签上，这里只说发生了什么，不出第二组按钮。 */
const slipShown = computed(() => props.ctx.availability.status === "profile-unavailable" || (props.ctx.composer.fault ?? null) !== null || (props.ctx.composer.handoff ?? null) !== null);
const idle = computed(() => props.latest && props.ctx.run.status === "idle" && !slipShown.value);
/** “重试”就是输入框空着按回车的“继续”：同一个动作，不另开一条路（docs/specs/agent/conversation.md 输出 9）。 */
const canRetry = computed(() => idle.value && props.ctx.interaction.canSend && (props.ctx.composer.resume?.startsWith("error") ?? false));
const canSwitch = computed(() => idle.value && props.ctx.interaction.canChangeRuntime && props.ctx.composer.models.length > 0);

const rows = computed(() => {
    const {detail} = props;
    if (detail === null) return [];
    return [
        ...(detail.status === undefined ? [] : [{label: t("turn.errorStatus"), value: String(detail.status)}]),
        ...(detail.code === undefined ? [] : [{label: t("turn.errorCode"), value: detail.code}]),
        ...(detail.message === undefined ? [] : [{label: t("turn.errorRaw"), value: detail.message}]),
        ...(detail.request === undefined ? [] : [{label: t("turn.errorRequest"), value: t("turn.errorRequestValue", {index: detail.request})}]),
    ];
});
const hasRow = computed(() => canRetry.value || canSwitch.value || rows.value.length > 0);
</script>

<template>
    <div class="acv-error" data-error>
        <p class="acv-error__title">
            <span class="i-lucide-circle-alert acv-error__icon" aria-hidden="true" />
            <span class="acv-error__text">{{ text(props.message) }}</span>
        </p>
        <p v-if="canRetry" class="acv-error__hint">{{ t("turn.errorKept") }}</p>
        <div v-if="hasRow" class="acv-error__actions" :class="{'is-lone': !canRetry && !canSwitch}">
            <Button v-if="canRetry" size="sm" variant="primary" icon-class="i-lucide-rotate-cw" :disabled="props.ctx.interaction.continuing === true" data-error-retry @click="emit('action', {type: 'run.continue'})">{{ t("turn.errorRetry") }}</Button>
            <Button v-if="canSwitch" size="sm" variant="secondary" data-error-switch @click="emit('action', {type: 'model.pick'})">{{ t("turn.errorSwitch") }}</Button>
            <button v-if="rows.length > 0" type="button" class="acv-error__toggle nb-ui-focus-ring" :aria-expanded="open" :aria-controls="detailId" data-error-detail @click="open = !open">
                {{ t("turn.errorDetail") }}<span class="i-lucide-chevron-right acv-error__chevron" aria-hidden="true" />
            </button>
        </div>
        <Transition name="nb-ui-expand">
            <div v-if="open && rows.length > 0" :id="detailId" class="nb-ui-expand">
                <div>
                    <dl class="acv-error__detail">
                        <template v-for="row in rows" :key="row.label"><dt>{{ row.label }}</dt><dd>{{ row.value }}</dd></template>
                    </dl>
                </div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
/* 与回复气泡同一个形状，只换成暖红的纸色；颜色压得很淡，靠标题的红字说话，不做成横幅。 */
.acv-error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    padding: 10px 14px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--status-danger) 24%, var(--border-color));
    border-radius: var(--nb-agent-bubble-radius, var(--radius-panel));
    background: color-mix(in srgb, var(--status-danger) 6%, var(--panel-surface));
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.acv-error > * {
    flex: 1 0 100%;
}

.acv-error > .acv-error__title {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    gap: 7px;
    margin: 0;
    color: var(--status-danger);
    font-weight: var(--weight-strong);
    line-height: 1.55;
}

.acv-error__icon {
    flex: none;
    width: 15px;
    height: 15px;
    margin-top: 3px;
}

.acv-error__text {
    min-width: 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.acv-error__hint {
    margin: 2px 0 0 22px;
    font-size: var(--text-xs);
}

.acv-error__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 9px;
}

/* 只有“详情”时放在标题那一行的末尾，不为它单独占一行。 */
.acv-error > .acv-error__title:has(+ .is-lone) {
    flex: 1 1 0;
}

.acv-error > .is-lone {
    flex: none;
    margin-top: 0;
}

.acv-error__toggle {
    display: inline-flex;
    height: 26px;
    align-items: center;
    gap: 2px;
    margin-left: auto;
    padding: 0 6px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-error__toggle:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.acv-error__chevron {
    width: 12px;
    height: 12px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-error__toggle[aria-expanded="true"] .acv-error__chevron {
    transform: rotate(90deg);
}

.acv-error__detail {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 3px 12px;
    margin: 9px 0 0;
    padding: 8px 11px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    font-size: var(--text-xs);
}

.acv-error__detail dt {
    color: var(--text-muted);
}

.acv-error__detail dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    overflow-wrap: anywhere;
}
</style>
