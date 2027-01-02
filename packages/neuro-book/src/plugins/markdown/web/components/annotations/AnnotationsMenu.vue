<script setup lang="ts">
/** “正文标记”的按钮与弹层，画在编辑组标签条上（同名 .md）。禅模式的顶条另有 `ZenMarksMenu`。 */
import {IconButton, Popover, Slider, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";
import type {LineChars} from "nbook/shared/line-chars";
import LineCharsInput from "nbook/ui/LineCharsInput.vue";
import {usePageDark} from "nbook/ui/theme/use-page-dark";

import type zhCN from "../../../locales/zh-CN.json";
import {activeScheme, isTweaked, MARK_METHODS, markVars, schemesOf, STRENGTH_MAX, STRENGTH_MIN, STRENGTH_STEP, switchScheme, withoutTweaks} from "../../../shared/mark-look";
import type {MarkLook, MarkScheme} from "../../../shared/mark-look";
import type {LookChange} from "../../parts/annotations/look-port";
import type {AnnotationRow, AnnotationTabState} from "../../parts/annotations/useAnnotations";
import "../../parts/annotations/annotations.css";
import MarkCards from "./MarkCards.vue";
import type {MarkCard} from "./MarkCards.vue";
import MarkedSample from "./MarkedSample.vue";

defineOptions({inheritAttrs: false});

const props = defineProps<{
    rows: ReadonlyArray<AnnotationRow>;
    shown: boolean;
    enabled: boolean;
    /** 上一次打开没写进设置。 */
    enableFailed: boolean;
    /** 画法、配色与浓淡，含正在拖的预览。 */
    look: MarkLook;
    /** 正文每行几个字（设置“正文行宽”）。 */
    chars: LineChars;
    /** 编辑区此刻放得下几个字；量不出时为 null。设的比它多时在下面说一句。 */
    fits: number | null;
}>();
const emit = defineEmits<{update: [next: AnnotationTabState]; enable: [id: string | null]; settings: []; execute: [command: string]; open: [open: boolean]; look: [change: LookChange]; lookPreview: [change: LookChange | null]; chars: [value: LineChars]}>();

const port = useText();
const t = usePluginText<typeof zhCN>("nbook.markdown");

const open = ref(false);
watch(open, (value) => emit("open", value));
const on = computed(() => props.enabled && props.shown);
const hidden = computed(() => new Set(props.rows.filter((row) => row.hidden).map((row) => row.id)));
const touched = computed(() => !props.shown || hidden.value.size > 0);
/** 别的打开着的都藏着、只剩它一类。 */
const isOnly = (row: AnnotationRow): boolean => hidden.value.size > 0 && !row.hidden && props.rows.every((other) => other === row || !other.enabled || other.hidden);
const empty = computed(() => (on.value ? props.rows.find((row) => row.enabled && !row.hidden && row.status === "empty")?.declaration.empty : undefined));

const set = (next: {readonly shown?: boolean; readonly hidden?: ReadonlySet<string>}): void => emit("update", {shown: next.shown ?? props.shown, hidden: next.hidden ?? hidden.value});

function toggleAll(value: boolean): void {
    if (value && !props.enabled) emit("enable", null);
    set({shown: value});
}

function reset(): void {
    set({shown: true, hidden: new Set()});
}

function toggle(row: AnnotationRow): void {
    const next = new Set(hidden.value);
    if (!row.enabled) {
        next.delete(row.id);
        emit("enable", row.id);
        set({shown: true, hidden: next});
        return;
    }
    if (!next.delete(row.id)) next.add(row.id);
    set({hidden: next});
}

function only(row: AnnotationRow): void {
    set({shown: true, hidden: isOnly(row) ? new Set() : new Set(props.rows.filter((other) => other !== row).map((other) => other.id))});
}

function stateOf(row: AnnotationRow): string {
    if (!row.enabled) return t("annotations.menu.off");
    if (row.hidden || !props.shown) return t("annotations.menu.hidden");
    if (row.status === "failed") return t("annotations.menu.failed");
    if (row.status === "empty") return t("annotations.menu.empty");
    return t("annotations.menu.count", {count: row.count});
}

const dark = usePageDark();
const varsOf = (look: MarkLook, scheme?: MarkScheme): Record<string, string> => markVars(look, dark.value ? "dark" : "light", scheme);
const nameOf = (scheme: MarkScheme): string => scheme.name ?? t(`palette.schemes.${scheme.id as "cinnabar" | "amber"}`);
const methods = computed(() => MARK_METHODS.map((method): MarkCard => ({id: method, title: t(`palette.method.${method}`), note: t(`palette.method.${method}Note`), samples: [], vars: varsOf({...props.look, method})})));
const schemes = computed(() => schemesOf(props.look).map((scheme): MarkCard => ({id: scheme.id, title: nameOf(scheme), samples: [t("palette.sample.mini")], vars: varsOf(props.look, scheme)})));
/** 两样的浓淡在设置里可以各调各的；这里一起调，差着的时候取中间。 */
const strength = computed(() => Math.round((props.look.speech + props.look.name) / 2 / STRENGTH_STEP) * STRENGTH_STEP);
const both = (value: number | number[]): LookChange => ({speech: value as number, name: value as number});
/** 滑杆下面的三档：点一下就到。 */
const STRENGTHS = [{key: "light", value: STRENGTH_MIN}, {key: "middle", value: 100}, {key: "strong", value: STRENGTH_MAX}] as const;

/** 标题旁边的一句：只在有话说时出现，占的是标题行本来空着的地方，下面几行不跟着挪。 */
const aside = computed((): {readonly text: string; readonly full?: string; readonly action?: {readonly title: string; readonly run: () => void; readonly mark: string}} | null => {
    if (props.enableFailed) return {text: t("annotations.menu.saveFailed")};
    if (touched.value) return {text: t("annotations.menu.tabOnlyShort"), full: t("annotations.menu.tabOnly"), action: {title: t("annotations.menu.reset"), run: reset, mark: "reset"}};
    const {value} = empty;
    if (value === undefined) return null;
    return {text: port.t(value.text), ...(value.action === undefined ? {} : {action: {title: port.t(value.action.title), run: () => leave(() => emit("execute", value.action!.command)), mark: "empty"}})};
});

const isSpeech = (row: AnnotationRow): boolean => (row.declaration.channel as string) === "speech";
const sampleClass = (row: AnnotationRow): string => {
    const {channel, sample, level} = row.declaration;
    return `nb-mark-${channel} nb-mark-${sample.tone}-${channel}${channel === "wash" || channel === "name" ? " nb-mark-start nb-mark-end" : ""}${channel === "note" && level === "warning" ? " nb-mark-note-warning" : ""}`;
};

function leave(action: () => void): void {
    open.value = false;
    action();
}
</script>

<template>
    <Popover v-model:open="open" align="end" :label="t('annotations.menu.title')" content-class="nb-ui-popover-surface--solid max-h-[min(680px,85vh)] w-[356px] overflow-y-auto rounded-[13px] p-[7px]">
        <template #trigger>
            <IconButton size="sm" icon-class="i-lucide-baseline" class="annotations-menu__button" :class="{'annotations-menu__button--off': !on, 'annotations-menu__button--open': open}" :aria-label="t('annotations.menu.title')" :title="t('annotations.menu.title')" data-annotations-button :data-annotations-on="on ? '' : undefined" />
        </template>
        <div class="annotations-menu" data-annotations-menu>
            <div class="annotations-menu__head">
                <span class="annotations-menu__title">{{ t("annotations.menu.title") }}</span>
                <span class="annotations-menu__aside" role="status" data-annotations-hint>
                    <template v-if="aside !== null">
                        <span class="annotations-menu__aside-text" :title="aside.full ?? aside.text">{{ aside.text }}</span>
                        <button v-if="aside.action !== undefined" type="button" class="annotations-menu__link nb-ui-focus-ring-inset" :data-annotations-reset="aside.action.mark === 'reset' ? '' : undefined" :data-annotations-empty-action="aside.action.mark === 'empty' ? '' : undefined" @click="aside.action.run">{{ aside.action.title }}</button>
                    </template>
                </span>
                <Switch size="sm" :model-value="on" :aria-label="t('annotations.menu.all')" data-annotations-all @update:model-value="toggleAll" />
            </div>

            <div data-annotations-look>
                <div class="annotations-menu__label"><span>{{ t("palette.method.title") }}</span></div>
                <MarkCards compact class="annotations-menu__cards" :cards="methods" :selected="look.method" :label="t('palette.method.title')" data-mark-methods @select="(id) => emit('look', {method: MARK_METHODS.find((method) => method === id)!})" />
                <div class="annotations-menu__label">
                    <span>{{ t("palette.schemes.title") }}</span>
                    <button v-if="isTweaked(look)" type="button" class="annotations-menu__link nb-ui-focus-ring-inset" data-mark-restore @click="emit('look', withoutTweaks(look))">{{ t("palette.restoreTo", {name: nameOf(activeScheme(look))}) }}</button>
                </div>
                <MarkCards compact :columns="4" class="annotations-menu__cards" :cards="schemes" :selected="activeScheme(look).id" :label="t('palette.schemes.title')" data-mark-schemes @select="(id) => emit('look', switchScheme(look, id))" />
                <div class="annotations-menu__strength" data-mark-strength>
                    <div class="annotations-menu__strength-head"><span>{{ t("palette.strengthAll") }}</span><output>{{ strength }}%</output></div>
                    <Slider size="sm" class="annotations-menu__slider" :model-value="strength" :min="STRENGTH_MIN" :max="STRENGTH_MAX" :step="STRENGTH_STEP" :aria-label="t('palette.strengthAll')" @update:model-value="(value) => emit('lookPreview', both(value))" @value-commit="(value) => emit('look', both(value))" />
                    <div class="annotations-menu__ticks">
                        <button v-for="{key, value} in STRENGTHS" :key="key" type="button" class="nb-ui-focus-ring-inset" :data-at="strength === value ? '' : undefined" :data-mark-strength-at="value" @click="emit('look', both(value))">{{ t(`palette.strengthMarks.${key}`) }}</button>
                    </div>
                </div>
                <div class="annotations-menu__line">
                    <span class="annotations-menu__name">{{ t("palette.byKind") }}<small>{{ t("palette.byKindNote") }}</small></span>
                    <Switch size="sm" :model-value="look.byKind" :aria-label="t('palette.byKind')" data-mark-by-kind @update:model-value="(value) => emit('look', {byKind: value})" />
                </div>
            </div>

            <div class="annotations-menu__rule"></div>
            <div v-for="row in rows" :key="row.id" class="annotations-menu__row" :class="{'annotations-menu__row--dim': !on || !row.enabled || row.hidden}" :data-annotation-row="row.id">
                <button type="button" class="annotations-menu__toggle nb-ui-focus-ring-inset" :aria-pressed="on && row.enabled && !row.hidden" @click="toggle(row)">
                    <span class="annotations-menu__sample" aria-hidden="true">{{ row.declaration.sample.before === undefined ? "" : port.t(row.declaration.sample.before) }}<MarkedSample v-if="isSpeech(row)" :text="port.t(row.declaration.sample.text)" /><span v-else :class="sampleClass(row)">{{ port.t(row.declaration.sample.text) }}</span>{{ row.declaration.sample.after === undefined ? "" : port.t(row.declaration.sample.after) }}</span>
                    <span class="annotations-menu__name">{{ port.t(row.declaration.title) }}</span>
                    <span class="annotations-menu__end">
                        <span class="annotations-menu__state" data-annotation-state>{{ stateOf(row) }}</span>
                        <span class="annotations-menu__verb" aria-hidden="true">{{ row.enabled && !row.hidden ? t("annotations.menu.hide") : t("annotations.menu.show") }}</span>
                    </span>
                </button>
                <button v-if="row.enabled && rows.length > 1" type="button" class="annotations-menu__only nb-ui-focus-ring-inset" :aria-pressed="isOnly(row)" data-annotation-only @click="only(row)">{{ t("annotations.menu.only") }}</button>
            </div>

            <div class="annotations-menu__rule"></div>
            <div class="annotations-menu__line annotations-menu__line--icon" data-annotations-line-chars>
                <span class="i-lucide-ruler annotations-menu__icon" aria-hidden="true"></span>
                <span class="annotations-menu__name">{{ t("measure.label") }}<small v-if="typeof chars === 'number' && fits !== null && chars > fits" :title="t('measure.fitsFull', {count: fits})" data-annotations-fits>{{ t("measure.fits", {count: fits}) }}</small></span>
                <LineCharsInput :value="chars" :full-text="t('measure.full')" :label="t('measure.label')" @update="(value) => emit('chars', value)" />
            </div>
            <button type="button" class="annotations-menu__line annotations-menu__line--icon annotations-menu__settings nb-ui-focus-ring-inset" data-annotations-settings @click="leave(() => emit('settings'))">
                <span class="i-lucide-palette annotations-menu__icon" aria-hidden="true"></span>
                <span class="annotations-menu__name">{{ t("annotations.menu.settings") }}</span>
                <span class="i-lucide-chevron-right annotations-menu__icon" aria-hidden="true"></span>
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

/* 尺寸照 w00076 t21 `marks-palette-r3` 的弹层。三段：怎么画、标了哪些、版面与去处，中间两条细线。 */
.annotations-menu { font-size: 13px; }
.annotations-menu__head {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 34px;
    padding: 0 8px 0 10px;
}
.annotations-menu__title {
    flex: none;
    font-family: var(--font-prose);
    font-size: 14.5px;
    font-weight: 600;
}
.annotations-menu__aside {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    color: var(--text-muted);
    font-size: 11.5px;
}
.annotations-menu__aside-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.annotations-menu__link {
    flex: none;
    border-radius: 4px;
    padding: 1px 4px;
    color: var(--accent-text);
    font-size: 11.5px;
    line-height: 16px;
    cursor: pointer;
}
.annotations-menu__link:hover { background: color-mix(in srgb, var(--text-main) 6%, transparent); }

.annotations-menu__label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 28px;
    padding: 1px 10px 0;
    color: var(--text-muted);
    font-size: 11.5px;
}
/* 右端的字贴着 10 像素的边，悬停的底往外多出 4 像素。 */
.annotations-menu__label .annotations-menu__link { margin-inline-end: -4px; }
.annotations-menu__cards { padding: 0 6px 6px; }

.annotations-menu__strength { padding: 4px 10px 6px; }
.annotations-menu__strength-head {
    display: flex;
    justify-content: space-between;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 18px;
}
.annotations-menu__strength output {
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
}
.annotations-menu__slider { height: 26px; }
.annotations-menu__ticks {
    display: flex;
    justify-content: space-between;
    margin-inline: -3px;
}
.annotations-menu__ticks button {
    padding: 1px 3px;
    border-radius: 4px;
    color: var(--text-muted);
    font-size: 11px;
    line-height: 16.5px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.annotations-menu__ticks button:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}
.annotations-menu__ticks button[data-at] {
    color: var(--accent-text);
    font-weight: 500;
}

.annotations-menu__line {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 34px;
    padding-inline: 10px;
}
.annotations-menu__line--icon { grid-template-columns: 14px minmax(0, 1fr) auto; }
.annotations-menu__line small {
    margin-inline-start: 6px;
    color: var(--text-muted);
    font-size: 11.5px;
}
.annotations-menu__icon {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}
.annotations-menu__settings {
    border-radius: 8px;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.annotations-menu__settings:hover { background: color-mix(in srgb, var(--text-main) 5.5%, transparent); }

.annotations-menu__rule {
    height: 1px;
    margin: 4px 10px;
    background: var(--divider);
}

.annotations-menu__row {
    position: relative;
    border-radius: 8px;
}
.annotations-menu__row:is(:hover, :focus-within) { background: color-mix(in srgb, var(--text-main) 5.5%, transparent); }
.annotations-menu__toggle {
    display: grid;
    grid-template-columns: 62px minmax(0, 1fr) auto;
    align-items: center;
    width: 100%;
    height: 33px;
    padding-inline: 10px;
    border-radius: inherit;
    text-align: start;
    cursor: pointer;
}
.annotations-menu__sample {
    --nb-mark-focus: 1;
    overflow: hidden;
    font-family: var(--font-prose);
    font-weight: 500;
    line-height: 24px;
    white-space: nowrap;
}
.annotations-menu__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.annotations-menu__sample,
.annotations-menu__toggle .annotations-menu__name { transition: opacity var(--motion-fast) var(--ease-layout); }
.annotations-menu__row--dim .annotations-menu__sample { opacity: 0.34; }
.annotations-menu__row--dim .annotations-menu__toggle .annotations-menu__name { opacity: 0.6; }

/* 指针或键盘到了这一行，条数的位置换成点下去会怎样；两样叠在同一格里，换的时候谁也不挪。 */
.annotations-menu__end {
    display: grid;
    justify-items: end;
    color: var(--text-muted);
    font-size: 12px;
}
.annotations-menu__end > * {
    grid-area: 1 / 1;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.annotations-menu__verb {
    color: var(--accent-text);
    opacity: 0;
}
@media (hover: hover) {
    .annotations-menu__toggle:is(:hover, :focus-visible) .annotations-menu__state { opacity: 0; }
    .annotations-menu__toggle:is(:hover, :focus-visible) .annotations-menu__verb { opacity: 1; }
}

/* 盖在条数左边，不占位：指针或键盘到了这一行才出现，出现时名称不跟着挪。 */
.annotations-menu__only {
    position: absolute;
    top: 4.5px;
    right: 58px;
    height: 24px;
    padding-inline: 7px;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: 11.5px;
    opacity: 0;
    cursor: pointer;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.annotations-menu__row:is(:hover, :focus-within) .annotations-menu__only,
.annotations-menu__only[aria-pressed="true"] { opacity: 1; }
.annotations-menu__only:hover {
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
    color: var(--text-main);
}
.annotations-menu__only[aria-pressed="true"] {
    background: color-mix(in srgb, var(--accent-main) 11%, transparent);
    color: var(--accent-text);
}
@media (hover: none) { .annotations-menu__only { opacity: 1; } }
</style>
