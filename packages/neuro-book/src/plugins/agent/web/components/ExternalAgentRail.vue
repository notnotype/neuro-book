<script setup lang="ts">
import {Select, Tooltip} from "@notnotype/nb-ui/components";
import type {SelectOption} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import ProviderLogo from "nbook/ui/provider-icons/ProviderLogo.vue";

import {useAgentPageText} from "../text";

export type ExternalSubTabId = "usage" | "access" | "mcp" | "codex" | "antigravity";

export interface ExternalRailProgramItem {
    readonly id: "codex" | "antigravity";
    readonly iconId: "openai-codex" | "google-antigravity";
    readonly name: string;
    readonly enabled: boolean;
    readonly enabledModelCount: number | null;
    readonly statusTone: "ok" | "warning" | "danger" | "muted";
    readonly statusText: string;
    readonly troubled: boolean;
}

defineOptions({name: "ExternalAgentRail"});

const props = defineProps<{
    selected: ExternalSubTabId;
    availableTabs: ReadonlySet<string>;
    usageTone: "ok" | "warning" | "danger" | "muted";
    accessEnabled: boolean;
    programs: readonly ExternalRailProgramItem[];
}>();

const emit = defineEmits<{
    (event: "select", id: ExternalSubTabId): void;
}>();

const text = useAgentPageText();
const root = ref<HTMLElement | null>(null);

const sharedItems = computed(() => ([
    {id: "usage" as const, label: text("externalUsage.rail.usage"), icon: "i-lucide-gauge"},
    {id: "access" as const, label: text("externalUsage.rail.access"), icon: "i-lucide-folder-pen"},
    {id: "mcp" as const, label: text("externalUsage.rail.mcp"), icon: "i-lucide-plug"},
]).filter((item) => props.availableTabs.has(item.id)));

const visiblePrograms = computed(() => props.programs.filter((item) => props.availableTabs.has(item.id)));

const navIds = computed<ExternalSubTabId[]>(() => [
    ...sharedItems.value.map((item) => item.id),
    ...visiblePrograms.value.map((item) => item.id),
]);

const selectOptions = computed<SelectOption[]>(() => [
    ...sharedItems.value.map((item): SelectOption => ({
        value: item.id,
        label: item.label,
        iconClass: item.icon,
        ...(item.id === "access" && !props.accessEnabled ? {description: text("externalUsage.rail.offBadge")} : {}),
    })),
    ...visiblePrograms.value.map((prog): SelectOption => ({
        value: prog.id,
        label: prog.name,
        description: !prog.enabled
            ? text("externalUsage.rail.disabledBadge")
            : prog.troubled
                ? prog.statusText
                : prog.enabledModelCount !== null
                    ? text("externalUsage.rail.usingCount", {count: prog.enabledModelCount})
                    : prog.statusText,
        tone: !prog.enabled
            ? "neutral"
            : prog.statusTone === "danger"
                ? "danger"
                : prog.statusTone === "warning"
                    ? "warning"
                    : prog.statusTone === "ok"
                        ? "success"
                        : "neutral",
    })),
]);

function selectTab(id: ExternalSubTabId): void {
    emit("select", id);
}

function focusItem(id: ExternalSubTabId): void {
    const button = root.value?.querySelector<HTMLElement>(`[data-external-nav="${id}"]`);
    if (button !== null && button !== undefined && button.offsetParent !== null) {
        button.focus();
        return;
    }
    root.value?.querySelector<HTMLElement>("[data-external-narrow-select]")?.focus();
}

defineExpose({focusItem});

async function onItemKeydown(event: KeyboardEvent, id: ExternalSubTabId): Promise<void> {
    const ids = navIds.value;
    const index = ids.indexOf(id);
    if (index < 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
        event.preventDefault();
        const nextIndex = event.key === "Home"
            ? 0
            : event.key === "End"
                ? ids.length - 1
                : (index + (event.key === "ArrowDown" ? 1 : -1) + ids.length) % ids.length;
        const nextId = ids[nextIndex]!;
        selectTab(nextId);
        await nextTick();
        focusItem(nextId);
    }
}
</script>

<template>
    <div ref="root" class="external-agent-rail-host">
        <!-- 窄容器（≤ 740px）顶部切换条 -->
        <div class="external-agent-rail-narrow" data-external-narrow-bar>
            <Select
                class="external-agent-rail-narrow__select"
                :model-value="selected"
                :options="selectOptions"
                size="sm"
                :aria-label="text('externalUsage.rail.narrowSelect')"
                data-external-narrow-select
                @update:model-value="(val) => selectTab(val as ExternalSubTabId)"
            />
        </div>

        <!-- 宽容器（> 740px）180px 常驻透明左栏 -->
        <aside class="external-agent-rail" :aria-label="text('externalUsage.rail.ariaLabel')" data-external-rail>
            <div class="external-agent-rail__list" role="list">
                <p v-if="sharedItems.length > 0" class="external-agent-rail__group-label external-agent-rail__group-label--first">
                    {{ text("externalUsage.rail.groupShared") }}
                </p>
                <div v-for="item in sharedItems" :key="item.id" role="listitem" class="external-agent-rail__entry">
                    <button
                        type="button"
                        class="external-agent-rail__item nb-ui-focus-ring-inset"
                        :class="{'external-agent-rail__item--active': selected === item.id}"
                        :aria-current="selected === item.id ? 'true' : undefined"
                        :data-external-nav="item.id"
                        @click="selectTab(item.id)"
                        @keydown="onItemKeydown($event, item.id)"
                    >
                        <span class="external-agent-rail__icon-box" aria-hidden="true">
                            <span :class="item.icon" class="external-agent-rail__icon" />
                        </span>
                        <span class="external-agent-rail__name nb-ui-bold-stable" :data-label="item.label">
                            <span>{{ item.label }}</span>
                        </span>
                        <span
                            v-if="item.id === 'usage'"
                            class="external-agent-rail__dot"
                            :class="`external-agent-rail__dot--${usageTone}`"
                            aria-hidden="true"
                        />
                        <template v-else-if="item.id === 'access'">
                            <span
                                v-if="accessEnabled"
                                class="external-agent-rail__dot external-agent-rail__dot--ok"
                                aria-hidden="true"
                            />
                            <span v-else class="external-agent-rail__muted-tag" aria-hidden="true">
                                {{ text("externalUsage.rail.offBadge") }}
                            </span>
                        </template>
                    </button>
                </div>

                <p v-if="visiblePrograms.length > 0" class="external-agent-rail__group-label">
                    {{ text("externalUsage.rail.groupPrograms") }}
                </p>
                <div v-for="prog in visiblePrograms" :key="prog.id" role="listitem" class="external-agent-rail__entry">
                    <button
                        type="button"
                        class="external-agent-rail__item nb-ui-focus-ring-inset"
                        :class="{
                            'external-agent-rail__item--active': selected === prog.id,
                            'external-agent-rail__item--disabled': !prog.enabled,
                        }"
                        :aria-current="selected === prog.id ? 'true' : undefined"
                        :data-external-nav="prog.id"
                        @click="selectTab(prog.id)"
                        @keydown="onItemKeydown($event, prog.id)"
                    >
                        <ProviderLogo :id="prog.iconId" :name="prog.name" :size="18" />
                        <span class="external-agent-rail__name nb-ui-bold-stable" :data-label="prog.name">
                            <span>{{ prog.name }}</span>
                        </span>
                        <span v-if="!prog.enabled" class="external-agent-rail__muted-tag" aria-hidden="true">
                            {{ text("externalUsage.rail.disabledBadge") }}
                        </span>
                        <Tooltip v-else-if="prog.troubled" :text="prog.statusText" side="right">
                            <span
                                class="external-agent-rail__alert"
                                :class="`external-agent-rail__alert--${prog.statusTone}`"
                                aria-hidden="true"
                            >
                                <span :class="prog.statusTone === 'danger' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'" aria-hidden="true" />
                            </span>
                        </Tooltip>
                        <span v-else-if="prog.enabledModelCount !== null" class="external-agent-rail__count" aria-hidden="true">
                            {{ prog.enabledModelCount }}
                        </span>
                    </button>
                </div>
            </div>
        </aside>
    </div>
</template>

<style scoped>
.external-agent-rail-host {
    display: flex;
    min-height: 0;
    flex-shrink: 0;
}

.external-agent-rail-narrow {
    display: none;
    width: 100%;
    align-items: center;
    gap: var(--space-3);
    padding: 4px 4px var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.external-agent-rail-narrow__select {
    min-width: 0;
    flex: 1;
}

.external-agent-rail {
    position: relative;
    display: flex;
    width: 180px;
    min-height: 0;
    flex-direction: column;
    padding: 0;
    user-select: none;
}

.external-agent-rail__list {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    padding: 2px 3px var(--space-3);
    overflow-y: auto;
    scrollbar-width: none;
}

.external-agent-rail__entry {
    min-width: 0;
}

.external-agent-rail__group-label {
    margin: 14px 0 4px;
    padding: 0 10px;
    font-size: 11px;
    font-weight: var(--weight-medium);
    line-height: 16px;
    color: var(--text-muted);
    user-select: none;
}

.external-agent-rail__group-label--first {
    margin-top: 2px;
}

.external-agent-rail__item {
    display: flex;
    width: 100%;
    height: 36px;
    align-items: center;
    gap: 10px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.external-agent-rail__item:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.external-agent-rail__item--active {
    background: var(--panel-surface);
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 7%, transparent);
}

.external-agent-rail__item--active:hover {
    background: var(--panel-surface);
}

.external-agent-rail__item--disabled:not(.external-agent-rail__item--active) {
    opacity: 0.72;
}

.external-agent-rail__icon-box {
    display: inline-flex;
    width: 18px;
    height: 18px;
    flex: none;
    align-items: center;
    justify-content: center;
}

.external-agent-rail__icon {
    width: 16px;
    height: 16px;
    flex: none;
    color: var(--text-muted);
}

.external-agent-rail__item--active .external-agent-rail__icon {
    color: var(--text-main);
}

.external-agent-rail__name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.external-agent-rail__dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: var(--radius-pill);
}

.external-agent-rail__dot--ok {
    background: var(--status-success);
}

.external-agent-rail__dot--warning {
    background: var(--status-warning);
}

.external-agent-rail__dot--danger {
    background: var(--status-danger);
}

.external-agent-rail__dot--muted {
    background: color-mix(in srgb, var(--text-muted) 45%, transparent);
}

.external-agent-rail__muted-tag {
    flex: none;
    font-size: var(--text-2xs);
    line-height: 16px;
    color: var(--text-muted);
}

.external-agent-rail__count {
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.external-agent-rail__alert {
    display: inline-flex;
    flex: none;
    align-items: center;
    font-size: 14px;
}

.external-agent-rail__alert--warning {
    color: var(--status-warning);
}

.external-agent-rail__alert--danger {
    color: var(--status-danger);
}

@container (max-width: 740px) {
    .external-agent-rail-host {
        width: 100%;
    }

    .external-agent-rail {
        display: none;
    }

    .external-agent-rail-narrow {
        display: flex;
    }
}
</style>
