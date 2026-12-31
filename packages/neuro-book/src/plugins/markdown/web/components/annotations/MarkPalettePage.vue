<script setup lang="ts">
/** 设置窗口的“正文配色”（同名 .md）：一张样张，画法、配色、两种颜色与浓淡、其余段落、按类分色。 */
import {AlertDialog, Button, ChoiceGroup, Input, Popover, Slider, ViewSwitch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {computed, onBeforeUnmount, ref, shallowRef} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {settingsFailureRef} from "nbook/shared/settings-failure-text";
import {usePluginText} from "nbook/shared/use-plugin-text";
import ColorPickerPanel from "nbook/ui/color/ColorPickerPanel.vue";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";
import {usePageDark} from "nbook/ui/theme/use-page-dark";

import type zhCN from "../../../locales/zh-CN.json";
import {activeScheme, BUILTIN_SCHEMES, colorsOf, deleteScheme, isReadable, isTweaked, MARK_KINDS, MARK_METHODS, MARK_RESTS, markVars, MAX_OWN_SCHEMES, MAX_SCHEME_NAME, PAPER, saveScheme, schemeNameProblem, schemesOf, slotsOf, STRENGTH_MAX, STRENGTH_MIN, STRENGTH_STEP, strengthOfScheme, switchScheme, withColor, withoutTweaks} from "../../../shared/mark-look";
import type {MarkRest, MarkScheme, MarkSide, MarkSlot} from "../../../shared/mark-look";
import {lookSettings} from "../../../shared/settings";
import {createMarkLookPort} from "../../parts/annotations/look-port";
import type {LookChange, MarkLookPort} from "../../parts/annotations/look-port";
import type {SampleRun} from "../../parts/annotations/sample";
import MarkCards from "./MarkCards.vue";
import type {MarkCard} from "./MarkCards.vue";
import MarkedSample from "./MarkedSample.vue";

defineOptions({name: "MarkPalettePage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    /** 正文正在用的那个读写口：拖滑块时窗口后面的正文跟着变。不给时自己建一个，只有样张跟着变。 */
    look?: MarkLookPort;
}>();

const port = useText();
const t = usePluginText<typeof zhCN>("nbook.markdown");
const access = props.look ?? createMarkLookPort(props.settings);
const look = computed(() => access.current());
const locked = computed(() => !props.context.writable.value);
const {"marks.rest": restSetting, "marks.byKind": byKindSetting} = lookSettings.settings;

async function write(change: LookChange, subject: string): Promise<void> {
    const result = await access.write(change);
    if (!result.ok) props.context.reportWriteFailure(subject, {reason: port.t(settingsFailureRef(result.code)), detail: result.detail, uncertain: result.code === "unknown-outcome"});
}

// 看哪一种明暗：只换样张与正在改的那一份颜色，不动软件的外观。
const dark = usePageDark();
const chosen = ref<MarkSide | null>(null);
const side = computed((): MarkSide => chosen.value ?? (dark.value ? "dark" : "light"));
const paper = computed(() => ({"--mark-paper": PAPER[side.value].paper, "--mark-paper-text": PAPER[side.value].text}));
const varsOf = (scheme?: MarkScheme, method = look.value.method): Record<string, string> => markVars({...look.value, method}, side.value, scheme, PAPER[side.value].text);
const vars = computed(() => varsOf());
const sides = computed(() => (["light", "dark"] as const).map((value) => ({value, label: t(`palette.side.${value}`), iconClass: value === "light" ? "i-lucide-sun" : "i-lucide-moon"})));

const nameOf = (scheme: MarkScheme): string => scheme.name ?? t(`palette.schemes.${scheme.id as "cinnabar" | "amber"}`);
const active = computed(() => activeScheme(look.value));
const tweaked = computed(() => isTweaked(look.value));

const methods = computed(() => MARK_METHODS.map((id): MarkCard => ({id, title: t(`settings.marks.method.choices.${id}.title`), sample: t("palette.sample.method"), vars: varsOf(undefined, id)})));
const schemes = computed(() => schemesOf(look.value).map((scheme): MarkCard => ({
    id: scheme.id,
    title: isTweaked(look.value, scheme) ? t("palette.changed", {name: nameOf(scheme)}) : nameOf(scheme),
    sample: t("palette.sample.scheme"),
    vars: varsOf(scheme),
    ...(scheme.name === undefined ? {} : {removeLabel: t("palette.remove", {name: scheme.name})}),
})));

const slots = computed(() => slotsOf(look.value.method));
const kindSlot = (tone: string): MarkSlot | null => MARK_KINDS.find((kind) => kind === tone) ?? null;
/** 样张里的这一截用的是哪个颜色。 */
const slotOf = ({tone, note}: SampleRun): MarkSlot | null => (tone === null || note !== undefined ? null : tone === "speech" ? slots.value.speech : look.value.byKind ? kindSlot(tone) : slots.value.name);

interface ColorRow {
    readonly key: "speech" | "name" | (typeof MARK_KINDS)[number];
    readonly title: string;
    readonly sample: string;
    /** 按类分色时名词没有共用的那一种颜色。 */
    readonly slot: MarkSlot | null;
    readonly strength: number | null;
    readonly changed: boolean;
    readonly readable: boolean;
}
/** 这套配色本来的浓淡：还原时回到它。 */
const original = computed(() => strengthOfScheme(active.value));
const isChanged = (slot: MarkSlot): boolean => look.value.tweaks[active.value.id]?.[side.value]?.[slot] !== undefined;
const rows = computed(() => (["speech", "name"] as const).map((key): ColorRow => {
    const slot = key === "name" && look.value.byKind ? null : slots.value[key];
    return {key, title: t(`palette.row.${key}`), sample: t(`palette.sample.${key}`), slot, strength: look.value[key], changed: look.value[key] !== original.value[key] || (slot !== null && isChanged(slot)), readable: slot === null || isReadable(look.value, side.value, slot)};
}));
const kindRows = computed(() => MARK_KINDS.map((key): ColorRow => ({key, title: t(`palette.row.${key}`), sample: t(`palette.sample.${key}`), slot: key, strength: null, changed: isChanged(key), readable: isReadable(look.value, side.value, key)})));
const hexOf = (slot: MarkSlot): string => colorsOf(look.value, side.value)[slot];

function restoreRow(row: ColorRow): void {
    const color = row.slot === null ? {} : withColor(look.value, side.value, row.slot, null);
    void write({...color, ...(row.key === "speech" ? {speech: original.value.speech} : row.key === "name" ? {name: original.value.name} : {})}, row.title);
}
const restoreAll = (): void => void write(withoutTweaks(look.value), t("palette.colors"));
const drag = (row: ColorRow, value: number | number[]): void => access.preview(row.key === "speech" ? {speech: value as number} : {name: value as number});
const drop = (row: ColorRow, value: number | number[]): void => void write(row.key === "speech" ? {speech: value as number} : {name: value as number}, row.title);

// 取色：拖着的时候一直在变，先只给看，停手一会儿或关掉取色框时才写。
const SETTLE_MS = 400;
const picking = shallowRef<{readonly slot: MarkSlot; readonly anchor: HTMLElement} | null>(null);
/** 关掉时还留着上一次的内容，退场动画里不闪空。 */
const picked = shallowRef<{readonly slot: MarkSlot; readonly anchor: HTMLElement} | null>(null);
let pending: LookChange | null = null;
let cancelWrite: (() => void) | null = null;
const titleOf = (slot: MarkSlot): string => t(`palette.row.${slot === "speechWash" || slot === "speechInk" ? "speech" : slot === "nameWash" || slot === "nameInk" ? "name" : slot}`);
/** 取色框里现成的几格：这个位置在别的配色里用的颜色，加上四类的。 */
const swatches = computed(() => {
    const slot = picked.value?.slot;
    return slot === undefined ? [] : [...new Set([...schemesOf(look.value).map((scheme) => scheme[side.value][slot]), ...MARK_KINDS.map((kind) => BUILTIN_SCHEMES[0]![side.value][kind])])];
});
function flush(): void {
    cancelWrite?.();
    cancelWrite = null;
    if (pending === null) return;
    const change = pending;
    pending = null;
    void write(change, titleOf(picked.value!.slot));
}
function pick(slot: MarkSlot, anchor: HTMLElement): void {
    if (locked.value) return;
    flush();
    picking.value = {slot, anchor};
    picked.value = picking.value;
}
function closePicker(open: boolean): void {
    if (open) return;
    flush();
    picking.value = null;
}
function paint(hex: string | null): void {
    const {slot} = picked.value!;
    if (hex !== null && hex.toLowerCase() === hexOf(slot)) return;
    pending = withColor(look.value, side.value, slot, hex);
    access.preview(pending);
    cancelWrite?.();
    cancelWrite = systemClock.schedule(flush, SETTLE_MS);
}
onBeforeUnmount(flush);

const saving = ref(false);
const saveName = ref("");
const triedName = ref(false);
const nameProblem = computed(() => schemeNameProblem(saveName.value, schemesOf(look.value).map(nameOf)));
const nameError = computed(() => (nameProblem.value === null || (nameProblem.value === "empty" && !triedName.value) ? undefined : t(`palette.save.${nameProblem.value}`, {count: MAX_SCHEME_NAME})));
const full = computed(() => look.value.own.length >= MAX_OWN_SCHEMES);
function openSave(open: boolean): void {
    saving.value = open;
    if (!open) return;
    flush();
    saveName.value = "";
    triedName.value = false;
}
function save(): void {
    triedName.value = true;
    if (nameProblem.value !== null) return;
    saving.value = false;
    void write(saveScheme(look.value, saveName.value), saveName.value.trim());
}

const removing = shallowRef<MarkScheme | null>(null);
const removeOpen = ref(false);
function askRemove(id: string): void {
    removing.value = look.value.own.find((scheme) => scheme.id === id) ?? null;
    removeOpen.value = removing.value !== null;
}

const rests = computed(() => MARK_RESTS.map((value) => ({value, label: t(`settings.marks.rest.choices.${value}.title`)})));
const PARAGRAPHS = ["here", "rest"] as const;
</script>

<template>
    <div class="mark-palette" data-mark-palette>
        <SettingsGroup :title="t('palette.title')" bare>
            <template #actions>
                <ViewSwitch :model-value="side" :options="sides" :aria-label="t('palette.side.label')" data-mark-side @update:model-value="(value) => (chosen = value as MarkSide)" />
            </template>
            <div class="mark-palette__paper" :style="[paper, vars]" data-mark-specimen :data-side="side">
                <div class="mark-palette__using">
                    <span><b data-mark-using>{{ tweaked ? t("palette.changed", {name: nameOf(active)}) : nameOf(active) }}</b><i>{{ t(`palette.method.${look.method}`) }}</i></span>
                    <Popover :open="saving" align="end" :label="t('palette.save.title')" content-class="nb-ui-popover-surface--solid w-[264px] p-3" @update:open="openSave">
                        <template #trigger>
                            <button type="button" class="mark-palette__save nb-ui-focus-ring" :disabled="locked || full" :title="full ? t('palette.save.full', {count: MAX_OWN_SCHEMES}) : undefined" data-mark-save>{{ t("palette.save.open") }}</button>
                        </template>
                        <form class="mark-palette__name" data-mark-save-form @submit.prevent="save">
                            <Input v-model="saveName" :placeholder="t('palette.save.name')" :aria-label="t('palette.save.name')" :invalid="nameError !== undefined" aria-describedby="mark-palette-name-error" data-mark-save-name />
                            <div class="mark-palette__name-foot">
                                <span id="mark-palette-name-error" role="alert">{{ nameError }}</span>
                                <Button type="submit" size="sm" variant="primary">{{ t("palette.save.confirm") }}</Button>
                            </div>
                        </form>
                    </Popover>
                </div>
                <p v-for="key in PARAGRAPHS" :key="key" :class="{'mark-palette__here': key === 'here'}">
                    <MarkedSample :text="t(`palette.sample.${key}`)" :slot-of="locked ? undefined : slotOf" @pick="pick" />
                </p>
            </div>
        </SettingsGroup>

        <SettingsGroup :title="t('palette.method.title')" bare>
            <MarkCards class="mark-palette__cards" :cards="methods" :selected="look.method" :label="t('palette.method.title')" :paper="paper" :disabled="locked" data-mark-methods @select="(id) => write({method: MARK_METHODS.find((method) => method === id)!}, t('palette.method.title'))" />
        </SettingsGroup>

        <SettingsGroup :title="t('palette.schemes.title')" bare>
            <MarkCards class="mark-palette__cards" :cards="schemes" :selected="active.id" :label="t('palette.schemes.title')" :paper="paper" :disabled="locked" data-mark-schemes @select="(id) => write(switchScheme(look, id), t('palette.schemes.title'))" @remove="askRemove" />
        </SettingsGroup>

        <SettingsGroup :title="t('palette.colors')">
            <template #actions>
                <Button v-if="tweaked" size="sm" variant="ghost" :disabled="locked" data-mark-restore-all @click="restoreAll">{{ t("palette.restoreTo", {name: nameOf(active)}) }}</Button>
            </template>
            <div v-for="row in rows" :key="row.key" class="mark-palette__row" :data-mark-row="row.key">
                <span class="mark-palette__name-cell">
                    <b>{{ row.title }}</b>
                    <button v-if="row.changed" type="button" class="mark-palette__restore nb-ui-focus-ring" :aria-label="t('palette.restoreOne', {name: row.title})" :disabled="locked" data-mark-restore @click="restoreRow(row)">{{ t("palette.restore") }}</button>
                    <small v-if="!row.readable" role="status" data-mark-faint>{{ t("palette.faint") }}</small>
                </span>
                <span class="mark-palette__demo" :style="[paper, vars]" aria-hidden="true"><MarkedSample :text="row.sample" /></span>
                <span class="mark-palette__strength">
                    <Slider :model-value="row.strength ?? 100" :min="STRENGTH_MIN" :max="STRENGTH_MAX" :step="STRENGTH_STEP" :marks="[100]" :aria-label="t('palette.strengthOf', {name: row.title})" :disabled="locked" @update:model-value="(value) => drag(row, value)" @value-commit="(value) => drop(row, value)" />
                    <output>{{ row.strength }}%</output>
                </span>
                <button v-if="row.slot !== null" type="button" class="mark-palette__swatch nb-ui-focus-ring" :style="{background: hexOf(row.slot)}" :aria-label="t('palette.colorOf', {name: row.title})" :title="t('palette.colorOf', {name: row.title})" :disabled="locked" :data-mark-color="row.slot" @click="(event) => pick(row.slot!, event.currentTarget as HTMLElement)"></button>
                <span v-else class="mark-palette__swatch-none"></span>
            </div>
            <SettingsFieldRow v-slot="field" :context="context" :settings="settings" :setting="restSetting">
                <ChoiceGroup :model-value="field.value" :options="rests" size="sm" :aria-label="field.label" :describedby="field.describedby" :disabled="field.disabled" data-mark-rest @update:model-value="(value) => field.write(value as MarkRest)" />
            </SettingsFieldRow>
            <SettingsFieldRow :context="context" :settings="settings" :setting="byKindSetting" data-mark-by-kind />
            <Transition name="mark-palette-kinds">
                <div v-if="look.byKind" class="mark-palette__kinds" data-mark-kinds>
                    <div class="mark-palette__kinds-inner">
                        <div v-for="row in kindRows" :key="row.key" class="mark-palette__row mark-palette__row--kind" :data-mark-row="row.key">
                            <span class="mark-palette__name-cell">
                                <b>{{ row.title }}</b>
                                <button v-if="row.changed" type="button" class="mark-palette__restore nb-ui-focus-ring" :aria-label="t('palette.restoreOne', {name: row.title})" :disabled="locked" data-mark-restore @click="restoreRow(row)">{{ t("palette.restore") }}</button>
                                <small v-if="!row.readable" role="status" data-mark-faint>{{ t("palette.faint") }}</small>
                            </span>
                            <span class="mark-palette__demo" :style="[paper, vars]" aria-hidden="true"><MarkedSample :text="row.sample" /></span>
                            <button type="button" class="mark-palette__swatch nb-ui-focus-ring" :style="{background: hexOf(row.slot!)}" :aria-label="t('palette.colorOf', {name: row.title})" :title="t('palette.colorOf', {name: row.title})" :disabled="locked" :data-mark-color="row.slot" @click="(event) => pick(row.slot!, event.currentTarget as HTMLElement)"></button>
                        </div>
                    </div>
                </div>
            </Transition>
        </SettingsGroup>

        <Popover :open="picking !== null" :anchor="picked?.anchor ?? null" align="end" :label="picked === null ? '' : t('palette.colorOf', {name: titleOf(picked.slot)})" content-class="nb-ui-popover-surface--solid w-[248px] p-3" @update:open="closePicker">
            <div v-if="picked !== null" class="mark-palette__picker" data-mark-picker>
                <div class="mark-palette__picker-head">
                    <b>{{ titleOf(picked.slot) }}</b>
                    <button v-if="isChanged(picked.slot)" type="button" class="mark-palette__restore nb-ui-focus-ring" @click="paint(null)">{{ t("palette.restore") }}</button>
                </div>
                <ColorPickerPanel :model-value="hexOf(picked.slot)" :swatches="swatches" @update:model-value="paint" />
            </div>
        </Popover>
        <AlertDialog v-model:open="removeOpen" :title="t('palette.remove', {name: removing?.name ?? ''})" :description="t('palette.removeHint')" :confirm-label="t('palette.removeConfirm')" @confirm="removing === null ? undefined : write(deleteScheme(look, removing.id), removing.name ?? '')" />
    </div>
</template>

<style scoped>
.mark-palette__paper {
    padding: 12px 34px 30px;
    border-radius: inherit;
    background: var(--mark-paper);
    color: var(--mark-paper-text);
    transition: background-color var(--motion-base) var(--ease-layout), color var(--motion-base) var(--ease-layout);
}
.mark-palette__paper p {
    max-width: 34em;
    margin: 0 auto;
    font-family: var(--font-prose);
    font-size: 17px;
    line-height: 2;
    user-select: none;
}
.mark-palette__here { --nb-mark-focus: 1; }
.mark-palette__using {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
    margin-bottom: 12px;
    font-size: 13px;
}
.mark-palette__using b { font-weight: var(--weight-strong); }
.mark-palette__using i {
    margin-inline-start: 10px;
    font-style: normal;
    opacity: 0.68;
}
.mark-palette__save {
    height: 28px;
    margin-inline-end: -10px;
    padding-inline: 10px;
    border-radius: 8px;
    color: inherit;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.mark-palette__save:hover:not(:disabled) { background: color-mix(in srgb, currentColor 8%, transparent); }
.mark-palette__save:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}
.mark-palette__name {
    display: grid;
    gap: 10px;
}
.mark-palette__name-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    color: var(--status-danger);
    font-size: 12px;
}

.mark-palette__cards { padding: 14px 16px; }

.mark-palette__row {
    display: grid;
    grid-template-columns: minmax(118px, 1fr) minmax(0, 210px) 190px 28px;
    align-items: center;
    gap: 20px;
    min-height: 56px;
}
.mark-palette__row--kind .mark-palette__swatch { grid-column: 4; }
.mark-palette__name-cell {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 8px;
    font-size: var(--text-sm);
}
.mark-palette__name-cell b { font-weight: var(--weight-medium); }
.mark-palette__name-cell small {
    width: 100%;
    color: var(--status-warning);
    font-size: var(--text-xs);
}
.mark-palette__restore {
    height: 24px;
    padding-inline: 6px;
    border-radius: 6px;
    color: var(--accent-text);
    font-size: var(--text-xs);
    cursor: pointer;
}
.mark-palette__restore:hover { background: color-mix(in srgb, var(--accent-main) 11%, transparent); }
.mark-palette__demo {
    --nb-mark-focus: 1;
    overflow: hidden;
    padding: 3px 12px;
    border-radius: 8px;
    background: var(--mark-paper);
    color: var(--mark-paper-text);
    font-family: var(--font-prose);
    font-size: 15px;
    line-height: 1.9;
    white-space: nowrap;
}
.mark-palette__strength {
    display: flex;
    align-items: center;
    gap: 12px;
}
.mark-palette__strength > :first-child { flex: 1; }
.mark-palette__strength output {
    width: 3em;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    text-align: end;
}
.mark-palette__swatch,
.mark-palette__swatch-none {
    width: 28px;
    height: 28px;
}
.mark-palette__swatch {
    border-radius: 9px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 14%, transparent);
    cursor: pointer;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.mark-palette__swatch:hover:not(:disabled) { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 14%, transparent), 0 0 0 3px color-mix(in srgb, var(--text-main) 12%, transparent); }
.mark-palette__swatch:disabled { cursor: not-allowed; }

/* 展开时四行一起推出来：行高从 0 走到自己的高度。 */
.mark-palette__kinds {
    display: grid;
    grid-template-rows: 1fr;
}
.mark-palette__kinds-inner {
    /* 裁的是展开途中多出来的行；左右放宽一点，色块的焦点圈不被切。 */
    overflow: clip;
    overflow-clip-margin: 6px;
    min-height: 0;
}
.mark-palette-kinds-enter-active,
.mark-palette-kinds-leave-active { transition: grid-template-rows var(--motion-base) var(--ease-layout), opacity var(--motion-base) var(--ease-layout); }
.mark-palette-kinds-enter-from,
.mark-palette-kinds-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
}

.mark-palette__picker {
    display: grid;
    gap: 10px;
}
.mark-palette__picker-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 24px;
    font-size: 13px;
}
.mark-palette__picker-head b { font-weight: var(--weight-strong); }

/* 卡片是尺寸容器：窄了就把样例收掉、卡片一列一张。 */
@container (max-width: 620px) {
    .mark-palette__row { grid-template-columns: minmax(0, 1fr) minmax(120px, 170px) 28px; }
    .mark-palette__row--kind .mark-palette__swatch { grid-column: 3; }
    .mark-palette__demo { display: none; }
    .mark-palette__paper { padding-inline: 20px; }
}
@container (max-width: 460px) {
    .mark-palette__cards { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
    .mark-palette__paper,
    .mark-palette__swatch,
    .mark-palette-kinds-enter-active,
    .mark-palette-kinds-leave-active { transition: none; }
}
</style>
