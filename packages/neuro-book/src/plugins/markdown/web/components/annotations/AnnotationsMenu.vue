<script setup lang="ts">
/** “正文标记”的按钮与弹层，画在编辑组标签条上或禅模式的顶条上（同名 .md）。 */
import {IconButton, Popover, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../locales/zh-CN.json";
import type {AnnotationRow, AnnotationTabState} from "../../parts/annotations/useAnnotations";
import "../../parts/annotations/annotations.css";

defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    rows: ReadonlyArray<AnnotationRow>;
    shown: boolean;
    enabled: boolean;
    /** 上一次打开没写进设置。 */
    enableFailed: boolean;
    /** 宿主把全部标记暂时收着没有（禅模式）；给了它，总开关就归宿主。标签条上不给。 */
    hostHidden?: boolean | undefined;
}>(), {hostHidden: undefined});
const emit = defineEmits<{update: [next: AnnotationTabState]; enable: [id: string | null]; settings: []; execute: [command: string]; hostHidden: [hidden: boolean]; open: [open: boolean]}>();
defineSlots<{/** 换成宿主自己的按钮。 */ trigger?(props: {menu: boolean}): unknown}>();

const port = useText();
const t = usePluginText<typeof zhCN>("nbook.markdown");

const open = ref(false);
watch(open, (value) => emit("open", value));
const on = computed(() => props.enabled && props.shown && props.hostHidden !== true);
const hidden = computed(() => new Set(props.rows.filter((row) => row.hidden).map((row) => row.id)));
const touched = computed(() => !props.shown || hidden.value.size > 0 || props.hostHidden === true);
/** 别的打开着的都藏着、只剩它一类。 */
const isOnly = (row: AnnotationRow): boolean => hidden.value.size > 0 && !row.hidden && props.rows.every((other) => other === row || !other.enabled || other.hidden);
const empty = computed(() => (on.value ? props.rows.find((row) => row.enabled && !row.hidden && row.status === "empty")?.declaration.empty : undefined));

const set = (next: {readonly shown?: boolean; readonly hidden?: ReadonlySet<string>}): void => emit("update", {shown: next.shown ?? props.shown, hidden: next.hidden ?? hidden.value});

/** 要看得见标记的动作：宿主收着的话先请它放开。 */
function reveal(): void {
    if (props.hostHidden === true) emit("hostHidden", false);
}

function toggleAll(value: boolean): void {
    if (value && !props.enabled) emit("enable", null);
    if (props.hostHidden === undefined) return set({shown: value});
    if (value && !props.shown) set({shown: true});
    emit("hostHidden", !value);
}

function reset(): void {
    reveal();
    set({shown: true, hidden: new Set()});
}

function toggle(row: AnnotationRow): void {
    const next = new Set(hidden.value);
    if (!row.enabled) {
        next.delete(row.id);
        emit("enable", row.id);
        reveal();
        set({shown: true, hidden: next});
        return;
    }
    if (!next.delete(row.id)) next.add(row.id);
    set({hidden: next});
}

function only(row: AnnotationRow): void {
    reveal();
    set({shown: true, hidden: isOnly(row) ? new Set() : new Set(props.rows.filter((other) => other !== row).map((other) => other.id))});
}

function stateOf(row: AnnotationRow): string {
    if (!row.enabled) return t("annotations.menu.off");
    if (row.hidden || !props.shown || props.hostHidden === true) return t("annotations.menu.hidden");
    if (row.status === "failed") return t("annotations.menu.failed");
    if (row.status === "empty") return t("annotations.menu.empty");
    return t("annotations.menu.count", {count: row.count});
}

const sampleClass = (row: AnnotationRow): string => {
    const {channel, sample, level} = row.declaration;
    return `nb-mark-${channel} nb-mark-${sample.tone}-${channel}${channel === "wash" ? " nb-mark-start nb-mark-end" : ""}${channel === "note" && level === "warning" ? " nb-mark-note-warning" : ""}`;
};

function leave(action: () => void): void {
    open.value = false;
    action();
}
</script>

<template>
    <Popover v-model:open="open" align="end" :label="t('annotations.menu.title')" content-class="nb-ui-popover-surface--solid max-h-[min(560px,80vh)] w-[308px] overflow-y-auto rounded-[13px] p-1.5">
        <template #trigger>
            <slot v-if="$slots.trigger !== undefined" name="trigger" :menu="true" />
            <IconButton v-else size="sm" icon-class="i-lucide-baseline" class="annotations-menu__button" :class="{'annotations-menu__button--off': !on, 'annotations-menu__button--open': open}" :aria-label="t('annotations.menu.title')" :title="t('annotations.menu.title')" data-annotations-button :data-annotations-on="on ? '' : undefined" />
        </template>
        <div data-annotations-menu>
            <div class="flex h-9 items-center justify-between ps-[11px] pe-[9px]">
                <span class="annotations-menu__title">{{ t("annotations.menu.title") }}</span>
                <Switch size="sm" :model-value="on" :aria-label="t('annotations.menu.all')" data-annotations-all @update:model-value="toggleAll" />
            </div>
            <div v-for="row in rows" :key="row.id" class="annotations-menu__row group" :class="{'annotations-menu__row--dim': !on || !row.enabled || row.hidden}" :data-annotation-row="row.id">
                <button type="button" class="annotations-menu__toggle nb-ui-focus-ring-inset" :aria-pressed="on && row.enabled && !row.hidden" @click="toggle(row)">
                    <span class="annotations-menu__sample" aria-hidden="true">{{ row.declaration.sample.before === undefined ? "" : port.t(row.declaration.sample.before) }}<span :class="sampleClass(row)">{{ port.t(row.declaration.sample.text) }}</span>{{ row.declaration.sample.after === undefined ? "" : port.t(row.declaration.sample.after) }}</span>
                    <span class="annotations-menu__name">{{ port.t(row.declaration.title) }}</span>
                    <span class="annotations-menu__state" data-annotation-state>{{ stateOf(row) }}</span>
                </button>
                <button v-if="row.enabled && rows.length > 1" type="button" class="annotations-menu__only nb-ui-focus-ring-inset" :aria-pressed="isOnly(row)" data-annotation-only @click="only(row)">{{ t("annotations.menu.only") }}</button>
            </div>
            <div class="annotations-menu__hint" role="status" data-annotations-hint>
                <span v-if="enableFailed">{{ t("annotations.menu.saveFailed") }}</span>
                <template v-else-if="touched">
                    <span>{{ hostHidden === true ? t("annotations.menu.suspended") : t("annotations.menu.tabOnly") }}</span>
                    <button type="button" class="annotations-menu__link nb-ui-focus-ring-inset" data-annotations-reset @click="reset">{{ t("annotations.menu.reset") }}</button>
                </template>
                <template v-else-if="empty !== undefined">
                    <span>{{ port.t(empty.text) }}</span>
                    <button v-if="empty.action !== undefined" type="button" class="annotations-menu__link nb-ui-focus-ring-inset" data-annotations-empty-action @click="leave(() => emit('execute', empty!.action!.command))">{{ port.t(empty.action.title) }}</button>
                </template>
                <span v-else>{{ t("annotations.menu.hint") }}</span>
            </div>
            <button type="button" class="annotations-menu__settings nb-ui-focus-ring-inset" data-annotations-settings @click="leave(() => emit('settings'))">
                <span class="i-lucide-settings-2 h-[15px] w-[15px] text-[var(--text-secondary)]" aria-hidden="true"></span>
                {{ t("annotations.menu.settings") }}
            </button>
        </div>
    </Popover>
</template>

<style scoped>
.annotations-menu__button {
    width: 28px;
    height: 28px;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.annotations-menu__button--off { opacity: 0.5; }
.annotations-menu__button--open { background: var(--bg-hover); color: var(--text-main); }

.annotations-menu__title {
    font-family: var(--font-prose);
    font-size: 15px;
    font-weight: var(--weight-strong);
}

.annotations-menu__row {
    position: relative;
    border-radius: 8px;
}
.annotations-menu__row:is(:hover, :focus-within) { background: var(--bg-hover); }

.annotations-menu__toggle {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) auto;
    align-items: center;
    width: 100%;
    height: 36px;
    padding-inline: 11px;
    border-radius: inherit;
    text-align: start;
    font-size: 13px;
    cursor: pointer;
}

.annotations-menu__sample {
    --nb-mark-wash-level: 1;
    --nb-mark-wash-focus: 1;
    overflow: hidden;
    font-family: var(--font-prose);
    font-size: 14px;
    /* 引号按半个字宽画：整字宽的引号会把样字顶到名称上。 */
    font-feature-settings: "halt";
    font-weight: 500;
    white-space: nowrap;
}
.annotations-menu__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.annotations-menu__sample,
.annotations-menu__name { transition: opacity var(--motion-fast) var(--ease-layout); }
.annotations-menu__row--dim :is(.annotations-menu__sample, .annotations-menu__name) { opacity: 0.5; }
.annotations-menu__state { color: var(--text-secondary); font-size: 12px; }

/* 盖在条数左边，不占位：指针或键盘到了这一行才出现，出现时名称不跟着挪。 */
.annotations-menu__only {
    position: absolute;
    top: 5px;
    right: 68px;
    height: 26px;
    padding-inline: 8px;
    border-radius: 7px;
    color: var(--text-secondary);
    font-size: 12px;
    opacity: 0;
    cursor: pointer;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.annotations-menu__row:is(:hover, :focus-within) .annotations-menu__only,
.annotations-menu__only[aria-pressed="true"] { opacity: 1; }
.annotations-menu__only:hover { background: var(--bg-hover); color: var(--text-main); }
@media (hover: none) { .annotations-menu__only { opacity: 1; } }

.annotations-menu__hint {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 30px;
    padding: 5px 11px;
    color: var(--text-secondary);
    font-size: 12px;
}
.annotations-menu__link {
    flex: none;
    border-radius: 5px;
    padding-inline: 5px;
    color: var(--accent-text);
    cursor: pointer;
}
.annotations-menu__link:hover { text-decoration: underline; }

.annotations-menu__settings {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 34px;
    padding-inline: 11px;
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
}
.annotations-menu__settings:hover { background: var(--bg-hover); }
</style>
