<script setup lang="ts">
import {DropdownMenu, Spinner} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, useId} from "vue";

import type {ApprovalModeOptionView} from "../approval-mode-control";
import {useAgentPageText} from "../text";

/** 别处嵌的审批模式控件（同名 .md）：只管呈现与发出选择，读写在 `approval-mode-control.ts` 的宿主。 */
const props = withDefaults(defineProps<{
    options: readonly ApprovalModeOptionView[];
    value: string | null;
    loading?: boolean;
    writing?: boolean;
    reason?: string | null;
}>(), {loading: false, writing: false, reason: null});

const emit = defineEmits<{
    (e: "select", key: string): void;
}>();

const text = useAgentPageText();
const reasonId = useId();
const current = computed(() => props.options.find((option) => option.key === props.value) ?? null);
const disabled = computed(() => props.loading || props.reason !== null);
const items = computed<DropdownMenuItemData[]>(() => props.options.map((option) => ({
    id: option.key,
    label: option.label,
    title: option.description,
    iconClass: option.icon,
    type: "radio",
    group: "approval",
    checked: option.key === props.value,
    ...(option.danger ? {tone: "danger" as const} : {}),
})));
const descriptionOf = (key: string): string => props.options.find((option) => option.key === key)?.description ?? "";
const label = computed(() => (props.loading ? text("approvalControl.loading") : (current.value?.label ?? text("approvalControl.label"))));
</script>

<template>
    <div
        class="approval-control"
        :data-state="loading ? 'loading' : reason !== null ? 'disabled' : 'ready'"
        :aria-busy="writing ? 'true' : undefined"
        data-approval-mode-control
    >
        <DropdownMenu :items="items" :disabled="disabled" wrap align="end" menu-class="approval-control__menu" @select="(key) => emit('select', key)">
            <button
                type="button"
                class="approval-control__trigger nb-ui-control"
                :class="{'is-danger': current?.danger === true}"
                :disabled="disabled"
                :aria-label="`${text('approvalControl.label')}：${label}`"
                :aria-describedby="reason === null ? undefined : reasonId"
                data-approval-mode-trigger
            >
                <span v-if="current !== null && !loading" :class="current.icon" class="approval-control__icon" aria-hidden="true" />
                <span class="approval-control__label">{{ label }}</span>
                <Spinner v-if="writing" size="sm" class="approval-control__busy" />
                <span class="i-lucide-chevron-down approval-control__chevron" aria-hidden="true" />
            </button>
            <template #item="{item}">
                <span class="approval-control__item">
                    <span>{{ item.label }}</span>
                    <small>{{ descriptionOf(item.id) }}</small>
                </span>
            </template>
        </DropdownMenu>
        <Transition name="approval-control-reason">
            <p v-if="reason !== null" :id="reasonId" class="approval-control__reason" data-approval-mode-reason>{{ reason }}</p>
        </Transition>
    </div>
</template>

<style scoped>
.approval-control {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: var(--space-2);
}

/* 照 nb-ui `Select` 的 sm 触发器：同一个控件外框类，高度、内距与字号同档，放进设置行里与别的下拉框对齐。 */
.approval-control__trigger {
    display: flex;
    width: 100%;
    min-width: 0;
    height: var(--control-h-sm);
    align-items: center;
    gap: 6px;
    padding: 0 calc(var(--control-px) * 0.75);
    border-width: 1px;
    border-style: solid;
    border-radius: var(--radius-control);
    background: var(--control-surface);
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: 500;
    cursor: pointer;
    user-select: none;
}

.approval-control__trigger:disabled {
    cursor: not-allowed;
    opacity: 0.6;
}

.approval-control__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--text-secondary);
}

.approval-control__trigger.is-danger,
.approval-control__trigger.is-danger .approval-control__icon {
    color: var(--status-danger);
}

.approval-control__label {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 写入通常几十毫秒就定：转圈等 1 秒才淡入，快的写入不闪。 */
.approval-control__busy {
    flex-shrink: 0;
    opacity: 0;
    animation: approval-control-busy var(--motion-base) var(--ease-layout) 1s forwards;
}

@keyframes approval-control-busy {
    to {
        opacity: 1;
    }
}

.approval-control__chevron {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--text-muted);
}

:global(.approval-control__menu) {
    min-width: 280px;
}

.approval-control__item {
    display: flex;
    min-width: 0;
    flex-direction: column;
}

.approval-control__item small {
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.approval-control__reason {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 1.5;
}

.approval-control-reason-enter-active,
.approval-control-reason-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.approval-control-reason-enter-from,
.approval-control-reason-leave-to {
    opacity: 0;
}
</style>
