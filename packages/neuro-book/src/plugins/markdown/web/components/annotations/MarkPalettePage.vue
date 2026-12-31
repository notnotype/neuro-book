<script setup lang="ts">
/** 设置窗口的“正文配色”页（同名 .md）：一张样张，画法、配色、两种颜色与浓淡、其余段落与按类型分色。 */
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
import SettingsPageActions from "nbook/ui/settings/SettingsPageActions.vue";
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
    /** 去“写作与编辑”里的“正文标记”。不给时不画那一行。 */
    openMarks?: () => void;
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

const methods = computed(() => MARK_METHODS.map((id): MarkCard => ({id, title: t(`settings.marks.method.choices.${id}.title`), description: t(`palette.method.${id}Hint`), samples: [t("palette.sample.method")], vars: varsOf(undefined, id)})));
const schemes = computed(() => schemesOf(look.value).map((scheme): MarkCard => ({
    id: scheme.id,
    title: isTweaked(look.value, scheme) ? t("palette.changed", {name: nameOf(scheme)}) : nameOf(scheme),
    note: scheme.name === undefined ? t(`palette.schemes.${scheme.id as "cinnabar" | "amber"}Note`) : t("palette.schemes.ownNote"),
    samples: [t("palette.sample.schemeNarration"), t("palette.sample.scheme")],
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
    readonly note: string;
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
    return {key, title: t(`palette.row.${key}`), note: t(slot === null ? "palette.row.nameKindNote" : `palette.row.${slot as "speechWash" | "speechInk" | "nameWash" | "nameInk"}Note`), sample: t(`palette.sample.${key}`), slot, strength: look.value[key], changed: look.value[key] !== original.value[key] || (slot !== null && isChanged(slot)), readable: slot === null || isReadable(look.value, side.value, slot)};
}));
const kindRows = computed(() => MARK_KINDS.map((key): ColorRow => ({key, title: t(`palette.row.${key}`), note: t(`palette.row.${key}Note`), sample: t(`palette.sample.${key}`), slot: key, strength: null, changed: isChanged(key), readable: isReadable(look.value, side.value, key)})));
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
/** 样张的三行：前两行是光标在的那一段，末一行是别的段落。 */
const SPECIMEN = ["narration", "speech", "rest"] as const;
</script>

<template>
    <div class="mark-palette" data-mark-palette>
        <SettingsPageActions>
            <ViewSwitch class="mark-palette__sides" :model-value="side" :options="sides" :aria-label="t('palette.side.label')" data-mark-side @update:model-value="(value) => (chosen = value as MarkSide)" />
        </SettingsPageActions>

        <section class="mark-palette__stage" :style="[paper, vars]" data-mark-specimen :data-side="side">
            <div class="mark-palette__bar">
                <span class="mark-palette__using"><b data-mark-using>{{ tweaked ? t("palette.changed", {name: nameOf(active)}) : nameOf(active) }}</b><span>{{ t(`palette.method.${look.method}`) }}</span></span>
                <button v-if="tweaked" type="button" class="mark-palette__tool nb-ui-focus-ring" :disabled="locked" data-mark-restore-all @click="restoreAll"><span class="i-lucide-rotate-ccw" aria-hidden="true"></span>{{ t("palette.restoreTo", {name: nameOf(active)}) }}</button>
                <Popover :open="saving" align="end" :label="t('palette.save.title')" content-class="nb-ui-popover-surface--solid w-[264px] p-3" @update:open="openSave">
                    <template #trigger>
                        <button type="button" class="mark-palette__tool mark-palette__tool--raised nb-ui-focus-ring" :disabled="locked || full" :title="full ? t('palette.save.full', {count: MAX_OWN_SCHEMES}) : undefined" data-mark-save><span class="i-lucide-plus" aria-hidden="true"></span>{{ t("palette.save.open") }}</button>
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
            <div class="mark-palette__specimen">
                <p v-for="key in SPECIMEN" :key="key" :class="`mark-palette__${key}`">
                    <span class="mark-palette__tag">{{ t(`palette.tag.${key}`) }}</span>
                    <MarkedSample :text="t(`palette.sample.${key === 'speech' ? 'dialogue' : key}`)" :slot-of="locked ? undefined : slotOf" @pick="pick" />
                </p>
            </div>
            <div class="mark-palette__hint">{{ t("palette.pickHint") }}</div>
        </section>

        <section class="mark-palette__section">
            <h3>{{ t("palette.method.title") }}</h3>
            <MarkCards :cards="methods" :selected="look.method" :label="t('palette.method.title')" :paper="paper" :disabled="locked" data-mark-methods @select="(id) => write({method: MARK_METHODS.find((method) => method === id)!}, t('palette.method.title'))" />
        </section>

        <section class="mark-palette__section">
            <h3>{{ t("palette.schemes.title") }}</h3>
            <MarkCards :cards="schemes" :selected="active.id" :label="t('palette.schemes.title')" :paper="paper" :disabled="locked" data-mark-schemes @select="(id) => write(switchScheme(look, id), t('palette.schemes.title'))" @remove="askRemove" />
        </section>

        <section class="mark-palette__section">
            <h3>{{ t("palette.colors") }}</h3>
            <SettingsGroup class="mark-palette__card">
                <div v-for="row in rows" :key="row.key" class="mark-palette__row" :data-mark-row="row.key">
                    <span class="mark-palette__name-cell">
                        <span><b>{{ row.title }}</b><button v-if="row.changed" type="button" class="mark-palette__restore nb-ui-focus-ring" :aria-label="t('palette.restoreOne', {name: row.title})" :disabled="locked" data-mark-restore @click="restoreRow(row)">{{ t("palette.restore") }}</button></span>
                        <small>{{ row.note }}</small>
                    </span>
                    <span class="mark-palette__demo">
                        <span class="mark-palette__line" :style="[paper, vars]" aria-hidden="true"><MarkedSample :text="row.sample" /></span>
                        <small v-if="!row.readable" role="status" data-mark-faint>{{ t("palette.faint") }}</small>
                    </span>
                    <span class="mark-palette__strength">
                        <span class="mark-palette__strength-head"><span>{{ t("palette.strength") }}</span><output>{{ row.strength }}%</output></span>
                        <Slider size="sm" class="mark-palette__slider" :model-value="row.strength ?? 100" :min="STRENGTH_MIN" :max="STRENGTH_MAX" :step="STRENGTH_STEP" :aria-label="t('palette.strengthOf', {name: row.title})" :disabled="locked" @update:model-value="(value) => drag(row, value)" @value-commit="(value) => drop(row, value)" />
                    </span>
                    <span class="mark-palette__ops">
                        <button v-if="row.slot !== null" type="button" class="mark-palette__swatch nb-ui-focus-ring" :aria-label="t('palette.colorOf', {name: row.title})" :title="t('palette.colorOf', {name: row.title})" :disabled="locked" :data-mark-color="row.slot" @click="(event) => pick(row.slot!, event.currentTarget as HTMLElement)"><i :style="{background: hexOf(row.slot)}"></i>{{ t("palette.recolor") }}</button>
                        <!-- 按类分色时这一行没有颜色可改，位置照留，两行的滑杆才对得齐。 -->
                        <span v-else class="mark-palette__swatch mark-palette__swatch--none" aria-hidden="true"><i></i>{{ t("palette.recolor") }}</span>
                    </span>
                </div>
            </SettingsGroup>
        </section>

        <section class="mark-palette__section">
            <h3>{{ t("palette.more") }}</h3>
            <SettingsGroup class="mark-palette__card">
                <SettingsFieldRow v-slot="field" :context="context" :settings="settings" :setting="restSetting">
                    <ChoiceGroup :model-value="field.value" :options="rests" size="sm" :aria-label="field.label" :describedby="field.describedby" :disabled="field.disabled" data-mark-rest @update:model-value="(value) => field.write(value as MarkRest)" />
                </SettingsFieldRow>
                <SettingsFieldRow :context="context" :settings="settings" :setting="byKindSetting" data-mark-by-kind />
                <Transition name="mark-palette-kinds">
                    <div v-if="look.byKind" class="mark-palette__kinds" data-mark-kinds>
                        <div class="mark-palette__kinds-inner">
                            <div v-for="row in kindRows" :key="row.key" class="mark-palette__row mark-palette__row--kind" :data-mark-row="row.key">
                                <span class="mark-palette__name-cell">
                                    <span><b>{{ row.title }}</b><button v-if="row.changed" type="button" class="mark-palette__restore nb-ui-focus-ring" :aria-label="t('palette.restoreOne', {name: row.title})" :disabled="locked" data-mark-restore @click="restoreRow(row)">{{ t("palette.restore") }}</button></span>
                                    <small>{{ row.note }}</small>
                                </span>
                                <span class="mark-palette__demo">
                                    <span class="mark-palette__line" :style="[paper, vars]" aria-hidden="true"><MarkedSample :text="row.sample" /></span>
                                    <small v-if="!row.readable" role="status" data-mark-faint>{{ t("palette.faint") }}</small>
                                </span>
                                <span class="mark-palette__ops">
                                    <button type="button" class="mark-palette__swatch nb-ui-focus-ring" :aria-label="t('palette.colorOf', {name: row.title})" :title="t('palette.colorOf', {name: row.title})" :disabled="locked" :data-mark-color="row.slot" @click="(event) => pick(row.slot!, event.currentTarget as HTMLElement)"><i :style="{background: hexOf(row.slot!)}"></i>{{ t("palette.recolor") }}</button>
                                </span>
                            </div>
                        </div>
                    </div>
                </Transition>
            </SettingsGroup>
            <p v-if="openMarks !== undefined" class="mark-palette__foot">{{ t("palette.marksLink.text") }}<button type="button" class="nb-ui-focus-ring" data-mark-open-marks @click="openMarks">{{ t("palette.marksLink.open") }}</button></p>
        </section>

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
/* 尺寸照 w00076 t21 `marks-palette-r3` 的设置页：样张与各张卡直接放在页面上，外面不再套一层卡片。 */
.mark-palette { container-type: inline-size; }
.mark-palette__stage {
    padding: 16px 20px 18px;
    border-radius: var(--radius-panel);
    background: var(--mark-paper);
    color: var(--mark-paper-text);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent), 0 1px 2px color-mix(in srgb, var(--shadow-color) 5%, transparent);
    transition: background-color var(--motion-base) var(--ease-layout), color var(--motion-base) var(--ease-layout);
}
.mark-palette__bar {
    display: flex;
    align-items: center;
    gap: 5px;
    min-height: 26px;
    margin-bottom: 12px;
    font-size: 12px;
}
.mark-palette__using {
    display: flex;
    min-width: 0;
    flex: 1;
    gap: 6px;
}
.mark-palette__using b {
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.mark-palette__using > span {
    flex: none;
    color: color-mix(in srgb, currentColor 74%, transparent);
}
.mark-palette__tool {
    display: inline-flex;
    height: 26px;
    flex: none;
    align-items: center;
    gap: 6px;
    padding-inline: 10px;
    border-radius: var(--radius-control);
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.mark-palette__tool:not(.mark-palette__tool--raised) { color: color-mix(in srgb, currentColor 80%, transparent); }
.mark-palette__tool--raised {
    background: color-mix(in srgb, currentColor 2%, var(--mark-paper));
    box-shadow: 0 0 0 1px color-mix(in srgb, currentColor 9%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color) 13%, transparent);
}
.mark-palette__tool:hover:not(:disabled) { background: color-mix(in srgb, currentColor 8%, var(--mark-paper)); }
.mark-palette__tool:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}
/* 三行开头对齐：标签同占一列，折行时也不钻到标签下面。 */
.mark-palette__specimen {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 7px;
}
.mark-palette__specimen p {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    margin: 0 0 4px;
    font-family: var(--font-prose);
    font-size: 15.5px;
    line-height: 34px;
    user-select: none;
}
.mark-palette__tag {
    color: color-mix(in srgb, currentColor 70%, transparent);
    font-family: var(--font-ui);
    font-size: 11px;
}
.mark-palette__narration,
.mark-palette__speech { --nb-mark-focus: 1; }
.mark-palette__specimen p.mark-palette__rest { margin-top: 12px; }
.mark-palette__hint {
    margin-top: 16px;
    color: color-mix(in srgb, currentColor 70%, transparent);
    font-size: 11.5px;
    line-height: 17px;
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

.mark-palette__section { margin-top: 22px; }
.mark-palette__section h3 {
    min-height: 24px;
    margin: 0 0 9px;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 20px;
    user-select: none;
}
.mark-palette__card :deep(.settings-group__card) {
    padding: 4px 18px;
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent), 0 1px 2px color-mix(in srgb, var(--shadow-color) 5%, transparent);
}

.mark-palette__row {
    display: grid;
    grid-template-columns: 132px minmax(0, 1fr) 144px auto;
    column-gap: 14px;
    align-items: center;
    padding-block: 13px;
}
.mark-palette__row--kind {
    grid-template-columns: 132px minmax(0, 1fr) auto;
    padding-block: 10px;
}
.mark-palette__row--kind + .mark-palette__row--kind { border-top: var(--border-w) solid var(--divider); }
.mark-palette__name-cell,
.mark-palette__demo {
    display: grid;
    min-width: 0;
    gap: 2px;
}
.mark-palette__name-cell > span {
    display: flex;
    min-width: 0;
    gap: 6px;
}
.mark-palette__name-cell b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 20px;
}
.mark-palette__name-cell small,
.mark-palette__demo small {
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 17px;
}
.mark-palette__demo small { color: var(--status-warning); }
/* 看的是另一种明暗的纸时，这一截也铺上那种纸。 */
.mark-palette__line {
    --nb-mark-focus: 1;
    overflow: hidden;
    justify-self: start;
    max-width: 100%;
    margin-inline-start: -8px;
    padding: 2px 8px;
    border-radius: 7px;
    background: var(--mark-paper);
    color: var(--mark-paper-text);
    font-family: var(--font-prose);
    font-size: 14.5px;
    line-height: 24px;
    white-space: nowrap;
}
.mark-palette__strength { display: grid; }
.mark-palette__slider { height: 20px; }
.mark-palette__strength-head {
    display: flex;
    justify-content: space-between;
    color: var(--text-secondary);
    font-size: 11.5px;
    line-height: 17px;
}
.mark-palette__strength output {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}
.mark-palette__ops {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
}
.mark-palette__restore {
    flex: none;
    height: 20px;
    padding-inline: 4px;
    border-radius: 5px;
    color: var(--accent-text);
    font-size: 12px;
    white-space: nowrap;
    cursor: pointer;
}
.mark-palette__restore:hover { background: color-mix(in srgb, var(--accent-main) 11%, transparent); }
.mark-palette__swatch {
    display: inline-flex;
    height: 28px;
    align-items: center;
    gap: 7px;
    padding: 0 9px 0 7px;
    border-radius: var(--radius-control);
    background: var(--bg-input);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 15%, transparent);
    color: var(--text-secondary);
    font-size: 12px;
    white-space: nowrap;
    cursor: pointer;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.mark-palette__swatch i {
    width: 15px;
    height: 15px;
    border-radius: 4px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 12%, transparent);
}
.mark-palette__swatch:hover:not(:disabled) { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 32%, transparent); }
.mark-palette__swatch:disabled { cursor: not-allowed; }
.mark-palette__swatch--none { visibility: hidden; }
.mark-palette__foot {
    margin: 10px 4px 0;
    color: var(--text-muted);
    font-size: 12px;
}
.mark-palette__foot button {
    border-radius: 4px;
    color: var(--accent-text);
    cursor: pointer;
}
.mark-palette__foot button:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
}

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

/* 这一页是尺寸容器：窄了先把样例收掉，再把名称与操作排成两行。 */
@container (max-width: 560px) {
    .mark-palette__row { grid-template-columns: minmax(0, 1fr) 132px auto; }
    .mark-palette__row--kind { grid-template-columns: minmax(0, 1fr) auto; }
    .mark-palette__line { display: none; }
    .mark-palette__demo { grid-column: 1 / -1; grid-row: 2; }
    .mark-palette__demo:not(:has(small)) { display: none; }
}
@container (max-width: 400px) {
    .mark-palette__row { grid-template-columns: minmax(0, 1fr) auto; }
    .mark-palette__row:not(.mark-palette__row--kind) { row-gap: 8px; }
    .mark-palette__strength { grid-column: 1 / -1; grid-row: 3; }
    .mark-palette__swatch--none { display: none; }
    .mark-palette__bar { flex-wrap: wrap; }
    .mark-palette__using { flex-basis: 100%; }
    .mark-palette__using + .mark-palette__tool:not(.mark-palette__tool--raised) { margin-inline-start: -10px; }
}
/* 标题区窄的时候先收掉“亮色、暗色”两个词，留图标：页名与“全部还原”要看得全。更窄时左栏挪到顶上，标题区又宽了。 */
@container settings-window (min-width: 601px) and (max-width: 800px) {
    .mark-palette__sides :deep(.nb-ui-bold-stable) { display: none; }
}
@media (prefers-reduced-motion: reduce) {
    .mark-palette__stage,
    .mark-palette__swatch,
    .mark-palette-kinds-enter-active,
    .mark-palette-kinds-leave-active { transition: none; }
}
</style>
