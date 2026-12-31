<script setup lang="ts">
/**
 * 书籍信息窗口的“故事时间”（同名 .md）：历法、故事起始日与正文时间词，都是这一本书自己的。历法换模板与改词各进一个二级页，要逐项改月份、
 * 纪年时再进完整的历法编辑（`CalendarEditor`）。存的是设置的本作品层，与设置窗口的“故事时间”同一份。
 */
import {DEFAULT_FUZZY} from "@notnotype/nb-time";
import type {GapUnit} from "@notnotype/nb-time";
import {Button, Input} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref, shallowRef, useId, watch} from "vue";

import type {BookPageHost} from "nbook/plugins/projects/shared/contracts";
import type {SettingsService} from "nbook/shared/settings";
import BookGroup from "nbook/ui/book-dialog/BookGroup.vue";
import BookRow from "nbook/ui/book-dialog/BookRow.vue";

import {canonSettings} from "../../../shared/settings";
import {applyTemplate, checkDraft, draftOf, sameCalendar, storedOf} from "../../calendar-draft";
import type {CalendarDraft, StoredTime} from "../../calendar-draft";
import {CALENDAR_TEMPLATES, TEMPLATE_CALENDARS} from "../../calendar-templates";
import type {CalendarTemplate} from "../../calendar-templates";
import type {CalendarWorld} from "../../calendar-world";
import {dayOneText, ownWords, readDayOne, storyCalendar} from "../../story-time";
import {useCanonText} from "../../text";
import CalendarEditor from "../calendar/CalendarEditor.vue";

defineOptions({name: "BookTimePage"});

const props = defineProps<{
    host: BookPageHost;
    settings: SettingsService;
    /** 算改历法会影响哪几句；没有时照样能改。 */
    world: CalendarWorld | null;
}>();

const {host, settings} = props;
const text = useCanonText();
const uid = useId();
const {calendar: calendarSetting, dayOne: dayOneSetting, fuzzyWords: wordsSetting} = canonSettings.settings;

const stored = computed<StoredTime>(() => ({calendar: settings.get(calendarSetting) ?? null, dayOne: settings.get(dayOneSetting) ?? null, fuzzy: settings.get(wordsSetting) ?? null}));
const calendar = computed(() => storyCalendar(stored.value.calendar));
const calendarLabel = computed(() => {
    const shown = calendar.value;
    if (shown.kind === "broken") return text("storyTime.calendarBroken");
    return shown.kind === "gregorian" ? text("storyTime.gregorian") : text("storyTime.ownCalendar", {months: shown.calendar.months.length});
});
const wordsCount = computed(() => ownWords(stored.value.fuzzy));
/** 这本书的设置文件写不进去（格式有误、没连上）。 */
const blocked = computed(() => settings.inspect(calendarSetting).project.status !== "ok");

/** 三项一起写，别处先改过就不盖掉。 */
async function write(value: StoredTime, over: StoredTime): Promise<string | null> {
    const expected = (before: unknown): {readonly value: unknown} => ({value: before === null ? undefined : before});
    const result = await settings.updateAll([
        {setting: calendarSetting, value: value.calendar ?? undefined, expect: expected(over.calendar)},
        {setting: dayOneSetting, value: value.dayOne ?? undefined, expect: expected(over.dayOne)},
        {setting: wordsSetting, value: value.fuzzy ?? undefined, expect: expected(over.fuzzy)},
    ], {layer: "project"});
    if (result.ok) return null;
    return result.code === "conflict" ? text("storyTime.edit.conflict") : text("storyTime.edit.failed", {detail: result.detail});
}

// ── 故事起始日：离开输入框时读得出才存 ──

const day = ref("");
const dayState = ref<"idle" | "wrong" | "saved" | "failed">("idle");
const dayFailure = ref("");
const storedDay = computed(() => dayOneText(stored.value.dayOne, calendar.value.calendar));
watch([() => JSON.stringify(stored.value.dayOne), calendar], () => {
    day.value = storedDay.value;
    // 换了历法以后，原来那一天可能已经不在历法里。
    if (stored.value.dayOne !== null && storedDay.value === "") dayState.value = "wrong";
    else if (dayState.value === "wrong") dayState.value = "idle";
}, {immediate: true});
const dayEdited = computed(() => day.value.trim() !== storedDay.value);

let committing: Promise<boolean> | null = null;
/** 正在存的那一次没完就跟着等它：离开输入框与离开这一页常常是同一下点击。 */
function commitDay(): Promise<boolean> {
    return (committing ??= commitDayOnce().finally(() => {
        committing = null;
    }));
}
async function commitDayOnce(): Promise<boolean> {
    if (!dayEdited.value) return true;
    const read = readDayOne(day.value, calendar.value.calendar);
    if (read === undefined) {
        dayState.value = "wrong";
        return false;
    }
    const failed = await write({...stored.value, dayOne: read}, stored.value);
    dayState.value = failed === null ? "saved" : "failed";
    dayFailure.value = failed ?? "";
    if (failed === null) host.saved();
    return failed === null;
}
const dayHint = computed(() => {
    switch (dayState.value) {
        case "wrong": return text("storyTime.dayWrong");
        case "saved": return text("bookTime.dayOneSaved");
        case "failed": return text("bookTime.dayOneFailed", {reason: dayFailure.value});
        case "idle": return text("bookTime.dayOneHint");
    }
});
const dayTone = computed(() => (dayState.value === "wrong" || dayState.value === "failed" ? "danger" : dayState.value === "saved" ? "success" : "muted"));
function onDayInput(value: string): void {
    day.value = value;
    dayState.value = "idle";
}

// ── 二级页：历法模板与时间词共用一份草稿，进去时照着存着的写 ──

const base = shallowRef<StoredTime | null>(null);
/** `own` 是现在这份自定义历法，不动它。 */
const picked = ref<CalendarTemplate | "own">("own");
const words = ref<CalendarDraft["words"]>([]);
const saving = ref(false);
const failure = ref("");
const editor = ref<InstanceType<typeof CalendarEditor> | null>(null);
const editorDirty = ref(false);

const emptyDraft = (): CalendarDraft => draftOf({calendar: null, dayOne: null, fuzzy: null})!;
/** 存着的形状差得太远、一格一格放不下时（只能在源文字里改），从空的一份起。 */
const baseDraft = computed(() => (base.value === null ? null : draftOf(base.value)) ?? emptyDraft());
/** 现在用的正是哪份模板；都不是为 null。 */
const matching = computed(() => (calendar.value.kind === "broken" ? null : CALENDAR_TEMPLATES.find((id) => sameCalendar(baseDraft.value, TEMPLATE_CALENDARS[id])) ?? null));

watch(() => host.sub.value, () => {
    base.value = stored.value;
    picked.value = matching.value ?? "own";
    words.value = baseDraft.value.words.map((word) => ({...word}));
    failure.value = "";
    editorDirty.value = false;
}, {immediate: true});

const daysIn = (id: CalendarTemplate): string => {
    const {months} = TEMPLATE_CALENDARS[id];
    return text("bookTime.ownNote", {months: months.length, days: months.reduce((sum, month) => sum + month.days, 0)});
};
const ownNote = computed(() => (calendar.value.kind === "broken" ? calendar.value.problem : text("bookTime.ownNote", {months: calendar.value.calendar.months.length, days: calendar.value.calendar.months.reduce((sum, month) => sum + month.days, 0)})));
const calendarChoices = computed(() => [
    ...(matching.value === null ? [{id: "own" as const, title: text("bookTime.own"), note: ownNote.value}] : []),
    ...CALENDAR_TEMPLATES.map((id) => ({id, title: text(`storyTime.template.${id}.title`), note: `${text(`storyTime.template.${id}.note`)}（${daysIn(id)}）`})),
]);
const calendarDirty = computed(() => host.sub.value === "calendar" && picked.value !== (matching.value ?? "own"));
const wordsKey = (list: CalendarDraft["words"]): string => JSON.stringify(list.map(({word, min, max, unit}) => [word, min.trim(), max.trim(), unit]));
const wordsDirty = computed(() => host.sub.value === "words" && wordsKey(words.value) !== wordsKey(baseDraft.value.words));

const nextDraft = computed<CalendarDraft>(() => {
    if (host.sub.value === "words") return {...baseDraft.value, words: words.value};
    return picked.value === "own" ? baseDraft.value : applyTemplate(baseDraft.value, TEMPLATE_CALENDARS[picked.value]);
});
const checked = computed(() => checkDraft(nextDraft.value));
const wrongWords = computed(() => new Set(checked.value.ok ? [] : checked.value.problems.flatMap(({path}) => /^\/words\/([^/]+)/u.exec(path)?.[1] ?? [])));

/** 换历法会让几处剧情时间失效；没算完、算不出或没有影响时为 0。 */
const hurts = ref(0);
let asked = 0;
watch(() => (calendarDirty.value && checked.value.ok ? picked.value : null), async (wanted) => {
    const mine = ++asked;
    hurts.value = 0;
    if (wanted === null || props.world === null) return;
    const result = await props.world.preview(storedOf(nextDraft.value)).catch(() => null);
    if (mine !== asked || result?.ok !== true || !result.value.ok) return;
    hurts.value = new Set(result.value.lines.flatMap(({added}) => (added.items as readonly unknown[]).map((item) => JSON.stringify(item)))).size;
});

async function save(): Promise<boolean> {
    if (base.value === null || !checked.value.ok || saving.value) return false;
    saving.value = true;
    const failed = await write(storedOf(nextDraft.value), base.value);
    saving.value = false;
    failure.value = failed ?? "";
    if (failed !== null) return false;
    base.value = stored.value;
    host.saved();
    return true;
}
async function saveAndBack(): Promise<void> {
    if (!await save()) return;
    host.draft(null);
    host.closeSub();
}
function cancel(): void {
    host.draft(null);
    host.closeSub();
}
function resetWords(): void {
    words.value = Object.entries(DEFAULT_FUZZY.words).map(([word, gap]) => ({word, min: String(gap.min ?? 0), max: gap.max === undefined ? "" : String(gap.max), unit: gap.unit, builtin: true}));
}
function onEditorSaved(): void {
    editorDirty.value = false;
    host.draft(null);
    host.saved();
    host.closeSub();
}

watch([dayEdited, calendarDirty, wordsDirty, editorDirty], () => {
    if (editorDirty.value) host.draft({label: text("bookTime.calendar"), save: async () => await editor.value?.save() ?? false, discard: () => undefined});
    else if (calendarDirty.value) host.draft({label: text("bookTime.calendar"), save, discard: () => undefined});
    else if (wordsDirty.value) host.draft({label: text("bookTime.words"), save, discard: () => undefined});
    else if (dayEdited.value) host.draft({label: text("bookTime.dayOne"), auto: true, save: commitDay, discard: () => {
        day.value = storedDay.value;
        dayState.value = "idle";
    }});
    else host.draft(null);
}, {flush: "sync"});
onBeforeUnmount(() => {
    asked += 1;
    host.draft(null);
});

const unitText = (unit: GapUnit): string => text(`storyTime.edit.gap.${unit}`);
const foot = computed(() => host.foot.value);

/** 单选组里的方向键：换选中的并把焦点带过去。 */
function onChoiceKey(event: KeyboardEvent): void {
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const ids = calendarChoices.value.map((choice) => choice.id);
    const next = (ids.indexOf(picked.value) + step + ids.length) % ids.length;
    picked.value = ids[next]!;
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role='radio']")[next]?.focus();
}
</script>

<template>
    <div class="book-time" :data-book-time="host.sub.value ?? 'overview'">
        <p v-if="blocked" class="book-time__blocked" role="alert">{{ text('bookTime.blocked') }}</p>
        <template v-if="host.sub.value === null">
            <BookGroup :title="text('bookTime.calendarGroup')">
                <BookRow link :title="text('bookTime.calendar')" :description="text('bookTime.calendarNote')" :value="calendarLabel" data-book-time-calendar @open="host.openSub('calendar', text('bookTime.calendarPage'))" />
                <BookRow :title="text('bookTime.dayOne')" :description="dayHint" :tone="dayTone" :for="`${uid}-day`">
                    <Input :id="`${uid}-day`" class="book-time__day" :model-value="day" :placeholder="text('storyTime.dayPlaceholder')" :disabled="blocked" :invalid="dayState === 'wrong'" data-book-time-day @update:model-value="onDayInput" @blur="commitDay" @keydown.enter="(event: KeyboardEvent) => { if (!event.isComposing) void commitDay(); }" />
                </BookRow>
            </BookGroup>
            <BookGroup :title="text('bookTime.wordsGroup')">
                <BookRow link :title="text('bookTime.words')" :description="text('bookTime.wordsNote')" :value="wordsCount === 0 ? text('storyTime.builtinWords') : text('storyTime.ownWords', {words: wordsCount})" :accent="wordsCount > 0" data-book-time-words @open="host.openSub('words', text('bookTime.words'))" />
            </BookGroup>
        </template>

        <template v-else-if="host.sub.value === 'calendar'">
            <BookGroup :title="text('bookTime.pick')" :note="text('bookTime.onlyBook', {title: host.title.value})">
                <div role="radiogroup" :aria-label="text('bookTime.pick')" @keydown="onChoiceKey">
                    <button v-for="choice in calendarChoices" :key="choice.id" type="button" role="radio" class="book-time__choice nb-ui-focus-ring-inset" :aria-checked="picked === choice.id" :tabindex="picked === choice.id ? 0 : -1" :disabled="blocked || saving" :data-book-time-template="choice.id" @click="picked = choice.id">
                        <span class="book-time__choice-text"><span class="book-time__choice-title">{{ choice.title }}</span><span class="book-time__choice-note">{{ choice.note }}</span></span>
                        <span class="book-time__dot" aria-hidden="true"></span>
                    </button>
                </div>
            </BookGroup>
            <BookGroup>
                <BookRow link :title="text('bookTime.detail')" :description="text('bookTime.detailNote')" data-book-time-detail @open="host.openSub('editor', text('bookTime.detail'))" />
            </BookGroup>
        </template>

        <template v-else-if="host.sub.value === 'words'">
            <BookGroup :title="text('bookTime.spans')" :note="text('bookTime.spansNote')">
                <BookRow v-for="item in words" :key="item.word" :title="item.word">
                    <Input v-model="item.min" size="sm" class="book-time__span" :disabled="blocked || saving" :invalid="wrongWords.has(item.word)" :aria-label="text('storyTime.edit.wordMin', {word: item.word})" />
                    <span class="book-time__to">{{ text('storyTime.edit.to') }}</span>
                    <Input v-model="item.max" size="sm" class="book-time__span" :placeholder="text('storyTime.edit.open')" :disabled="blocked || saving" :invalid="wrongWords.has(item.word)" :aria-label="text('storyTime.edit.wordMax', {word: item.word})" />
                    <span class="book-time__unit">{{ unitText(item.unit) }}</span>
                </BookRow>
            </BookGroup>
            <BookGroup>
                <BookRow link :title="text('bookTime.detail')" :description="text('bookTime.moreWords')" data-book-time-detail @open="host.openSub('editor', text('bookTime.detail'))" />
            </BookGroup>
        </template>

        <div v-else class="book-time__editor" data-book-page-fill>
            <CalendarEditor ref="editor" :settings="settings" :world="world" :blocked="blocked ? text('bookTime.blocked') : null" @close="host.closeSub()" @saved="onEditorSaved" @update:dirty="(value: boolean) => (editorDirty = value)" />
        </div>

        <Teleport v-if="foot !== null && (host.sub.value === 'calendar' || host.sub.value === 'words')" :to="foot">
            <Button v-if="host.sub.value === 'words'" size="sm" variant="ghost" :disabled="blocked || saving" data-book-time-reset @click="resetWords">{{ text('bookTime.resetWords') }}</Button>
            <span class="book-time__status" role="status" :data-wrong="failure !== '' || !checked.ok || hurts > 0 ? '' : undefined">{{ failure !== '' ? failure : !checked.ok ? text('storyTime.edit.problems', {count: checked.problems.length}) : hurts > 0 ? text('storyTime.edit.hurts', {count: hurts}) : calendarDirty || wordsDirty ? text('bookTime.saveHint') : text('bookTime.unchanged') }}</span>
            <Button size="sm" variant="ghost" :disabled="saving" @click="cancel">{{ text('bookTime.cancel') }}</Button>
            <Button size="sm" variant="primary" :disabled="blocked || !checked.ok || !(calendarDirty || wordsDirty)" :loading="saving" data-book-time-save @click="saveAndBack">{{ host.sub.value === 'words' ? text('bookTime.saveWords') : text('bookTime.saveCalendar') }}</Button>
        </Teleport>
    </div>
</template>

<style scoped>
.book-time__blocked {
    margin: 0;
    padding: 2px 4px 12px;
    color: var(--status-danger);
    font-size: 12.5px;
}

.book-time__day {
    width: 168px;
}

.book-time__span {
    width: 66px;
}

.book-time__to,
.book-time__unit {
    color: var(--text-muted);
    font-size: 12.5px;
}

.book-time__unit {
    width: 28px;
}

.book-time__choice {
    position: relative;
    display: flex;
    width: 100%;
    align-items: center;
    gap: 14px;
    padding: 13px 16px;
    border: 0;
    background: none;
    color: var(--text-main);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.book-time__choice + .book-time__choice::before {
    position: absolute;
    inset: 0 16px auto;
    height: 1px;
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    content: "";
}

.book-time__choice:first-child {
    border-radius: 11px 11px 0 0;
}

.book-time__choice:last-child {
    border-radius: 0 0 11px 11px;
}

.book-time__choice:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.book-time__choice-text {
    min-width: 0;
    flex: 1;
}

.book-time__choice-title,
.book-time__choice-note {
    display: block;
}

.book-time__choice-title {
    font-size: 13.5px;
    font-weight: 450;
    line-height: 1.4;
}

.book-time__choice-note {
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.45;
}

.book-time__dot {
    width: 18px;
    height: 18px;
    flex: none;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px var(--border-strong);
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.book-time__choice[aria-checked="true"] .book-time__dot {
    box-shadow: inset 0 0 0 5px var(--accent-main);
}

.book-time__status {
    min-width: 0;
    margin-inline-end: auto;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-time__status[data-wrong] {
    color: var(--status-danger);
}

/* 编辑器自己滚动、自己有页脚：铺满窗口的正文区。 */
.book-time__editor {
    position: absolute;
    inset: 0;
}
</style>
