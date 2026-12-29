<script setup lang="ts">
/**
 * 历法、第 1 天与模糊词表的编辑（同名 .md，docs/specs/plot/timeline-worldlines-ui.md 输出 21 到 30）：时间轴与设置窗口用的是同一份。
 * 草稿只在这里；三项一起存，存之前看得到会弄坏哪几句。
 */
import {computed, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import type {PreviewTime, TimePendingItem} from "@notnotype/nb-canon/schema";
import {dateOfDayNumber, dateRange, formatRange} from "@notnotype/nb-time";
import type {CompiledCalendar, DayOne, Statement} from "@notnotype/nb-time";
import {Button, DropdownMenu, Textarea, ViewSwitch} from "@notnotype/nb-ui/components";

import type {SettingsService} from "nbook/shared/settings";

import type {CalendarDraftSlot} from "../../../shared/reads";
import {canonSettings} from "../../../shared/settings";
import {applyTemplate, checkDraft, checkStored, draftOf, lookOf, marksOf, monthInYear, storedOf, usesOf, yearOfDayOne} from "../../calendar-draft";
import type {CalendarDraft, CheckedTime, DraftProblem, StoredTime, UsedDate} from "../../calendar-draft";
import {CALENDAR_TEMPLATES, TEMPLATE_CALENDARS} from "../../calendar-templates";
import type {CalendarTemplate} from "../../calendar-templates";
import type {CalendarWorld} from "../../calendar-world";
import {useCanonText} from "../../text";
import CalendarMonths from "./CalendarMonths.vue";
import CalendarRules from "./CalendarRules.vue";

const props = withDefaults(defineProps<{
    settings: SettingsService;
    /** 没有世界（没开作品）时不算影响，其余照旧。 */
    world: CalendarWorld | null;
    /** 不能改的原因；null 是能改。 */
    blocked?: string | null;
    /** 左上角返回键上的字；不给就不画返回键（放在窗口里时窗口自己有关闭）。 */
    back?: string | null;
    /** 最上面一行左边让出多少像素，给浮在上面的页签。 */
    lead?: number;
    /** 没存的草稿放在这里，卸载以后再打开还在；不给时草稿随组件丢掉。 */
    keep?: CalendarDraftSlot | null;
}>(), {blocked: null, back: null, lead: 12, keep: null});
const emit = defineEmits<{
    (event: "close"): void;
    /** 存好了；`undo` 把原来的三项再存回去，没存成时交回原因。 */
    (event: "saved", undo: () => Promise<string | null>): void;
    (event: "update:dirty", dirty: boolean): void;
}>();
const text = useCanonText();
const {calendar: calendarSetting, dayOne: dayOneSetting, fuzzyWords: wordsSetting} = canonSettings.settings;

/* ---------- 存着的与草稿 ---------- */
const stored = computed<StoredTime>(() => ({
    calendar: props.settings.get(calendarSetting) ?? null,
    dayOne: props.settings.get(dayOneSetting) ?? null,
    fuzzy: props.settings.get(wordsSetting) ?? null,
}));
const keyOf = (value: StoredTime): string => JSON.stringify([value.calendar, value.dayOne, value.fuzzy]);
const sourceOf = (value: StoredTime): string => JSON.stringify({calendar: value.calendar, dayOne: value.dayOne, fuzzyWords: value.fuzzy}, null, 2);
const newDraft = () => ({
    /** 草稿是照着哪一份改的；存的时候按它查别处有没有先改过。 */
    base: shallowRef(stored.value),
    draft: ref<CalendarDraft | null>(null),
    source: ref(""),
    mode: ref<"form" | "source">("form"),
    opened: ref(""),
});
/** 上次卸载时没存的那一份原样接着用（同一组 ref），没有才新建。 */
const kept = props.keep?.draft as ReturnType<typeof newDraft> | null | undefined;
const working = kept ?? newDraft();
const {base, draft, source, mode, opened} = working;
const load = (value: StoredTime): void => {
    base.value = value;
    draft.value = draftOf(value);
    source.value = sourceOf(value);
    if (draft.value === null) mode.value = "source";
    opened.value = draft.value === null ? source.value : keyOf(storedOf(draft.value));
};
if (kept == null) load(stored.value);

const parsed = computed<{readonly ok: true; readonly value: StoredTime} | {readonly ok: false; readonly message: string}>(() => {
    try {
        const value = JSON.parse(source.value) as unknown;
        if (value === null || typeof value !== "object" || Array.isArray(value)) return {ok: false, message: "expected {…}"};
        const {calendar = null, dayOne = null, fuzzyWords = null} = value as Record<string, unknown>;
        return {ok: true, value: {calendar, dayOne, fuzzy: fuzzyWords}};
    } catch (error) {
        return {ok: false, message: error instanceof Error ? error.message : String(error)};
    }
});
/** 现在要存的三项；源文字读不出时为 null。 */
const next = computed<StoredTime | null>(() => (mode.value === "form" && draft.value !== null ? storedOf(draft.value) : parsed.value.ok ? parsed.value.value : null));
const checked = computed<CheckedTime | null>(() => (mode.value === "form" && draft.value !== null ? checkDraft(draft.value) : next.value === null ? null : checkStored(next.value)));
const dirty = computed(() => (mode.value === "source" && draftOf(base.value) === null ? source.value !== opened.value : next.value === null || keyOf(next.value) !== opened.value));
watch(dirty, (value) => emit("update:dirty", value));
/** 改了没存的才留着；别处另开的编辑器放进去的不清掉。 */
const holdDraft = (value: boolean): void => {
    const {keep} = props;
    if (keep === null) return;
    if (value) keep.draft = working;
    else if (keep.draft === working) keep.draft = null;
};
watch(dirty, holdDraft, {immediate: true, flush: "sync"});

const setMode = (value: "form" | "source"): void => {
    if (value === mode.value) return;
    if (value === "source") source.value = sourceOf(next.value!);
    else {
        // 读不出就换不过去，留在源文字里接着改
        const read = parsed.value.ok ? draftOf(parsed.value.value) : null;
        if (read === null) return;
        draft.value = read;
    }
    mode.value = value;
};
const canForm = computed(() => mode.value === "form" || (parsed.value.ok && draftOf(parsed.value.value) !== null));

/** 别处先改了设置：没动过的草稿跟着换，动过的留着、让作者选（输出 27）。 */
const conflict = computed(() => keyOf(stored.value) !== keyOf(base.value));
watch(stored, (value) => {
    if (!saving.value && !dirty.value && keyOf(value) !== keyOf(base.value)) load(value);
});

/* ---------- 哪里不对 ---------- */
const problems = computed<readonly DraftProblem[]>(() => (checked.value === null || checked.value.ok ? [] : checked.value.problems));
const problemText = (problem: DraftProblem): string => {
    if (problem.kind === "other") return text("storyTime.wrong", {problem: problem.path === "" ? problem.message : `${problem.path}: ${problem.message}`});
    return problem.kind === "hour" ? text("storyTime.problem.hour", {max: Math.max(0, Number(draft.value?.hours ?? 24) - 1)}) : text(`storyTime.problem.${problem.kind}`);
};
const why = (prefix: string): string | null => {
    const found = problems.value.find((problem) => problem.path === prefix || problem.path.startsWith(`${prefix}/`));
    return found === undefined ? null : problemText(found);
};

/* ---------- 写着的日子 ---------- */
const used = shallowRef<readonly UsedDate[]>([]);
const readDates = async (): Promise<void> => {
    used.value = (await props.world?.dates()) ?? [];
};
onMounted(readDates);
/** 历法不合法的时候留着上一份算得出的，月格不一下子空掉。 */
const lastGood = shallowRef<Extract<CheckedTime, {ok: true}> | null>(null);
watch(checked, (value) => {
    if (value?.ok === true) lastGood.value = value;
}, {immediate: true});
const marks = computed(() => (lastGood.value === null ? [] : marksOf(lastGood.value.calendar, lastGood.value.compiled, used.value)));
const uses = (list: "month" | "era" | "period", id: string): number => usesOf(used.value, list, id);

/* ---------- 看得到样子 ---------- */
/** 界面里数字两边留空，和时间轴的写法一致。 */
const spaced = (written: string): string => written.replace(/\d+/gu, " $& ").trim();
const dayText = (compiled: CompiledCalendar, date: DayOne): string => {
    const range = dateRange(compiled, date);
    return "invalid" in range ? "" : spaced(formatRange(compiled, range.lo, range.hi).text);
};
const yearText = (compiled: CompiledCalendar, year: number): string => {
    const lo = compiled.daysBefore(year) * compiled.ticksPerDay;
    return spaced(formatRange(compiled, lo, compiled.daysBefore(year + 1) * compiled.ticksPerDay - 1).text);
};
const facts = computed(() => {
    const now = lastGood.value;
    if (now === null) return [];
    const dayOne = (next.value?.dayOne ?? null) as DayOne | null;
    const valid = checked.value?.ok === true ? dayOne : null;
    const look = lookOf(now.compiled, yearOfDayOne(now.compiled, valid));
    const comma = text("storyTime.edit.comma");
    const found = [{label: text("storyTime.edit.year1"), value: look.leap.length === 0 ? text("storyTime.edit.yearDays", {days: look.common}) : text("storyTime.edit.yearDaysLeap", {days: look.common, leap: look.leap.join(comma)})}];
    if (look.leapYears.length > 0) found.push({label: text("storyTime.edit.leapYears"), value: text("storyTime.edit.andSoOn", {years: look.leapYears.map((year) => yearText(now.compiled, year)).join(comma)})});
    if (valid !== null) for (const n of [1, 100]) {
        const date = dateOfDayNumber(now.compiled, valid, n);
        if (date !== null) found.push({label: text("storyTime.edit.dayN", {n}), value: dayText(now.compiled, date)});
    }
    return found;
});

/* ---------- 存了会怎样 ---------- */
const preview = shallowRef<PreviewTime | null>(null);
const asking = ref(false);
/** 没算出来（断线、读取失败）：说出来并给重试，不当成没有影响放过去。 */
const unknown = ref(false);
const again = ref(0);
let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
watch([() => (checked.value?.ok === true && dirty.value ? keyOf(next.value!) : null), again], ([key]) => {
    clearTimeout(timer);
    const mine = ++asked;
    preview.value = null;
    unknown.value = false;
    asking.value = key !== null && props.world !== null;
    if (!asking.value) return;
    timer = setTimeout(async () => {
        const result = await props.world!.preview(next.value!).catch(() => null);
        if (mine !== asked) return;
        preview.value = result?.ok === true && result.value.ok ? result.value : null;
        unknown.value = preview.value === null;
        asking.value = false;
    }, 220);
}, {immediate: true});
onBeforeUnmount(() => {
    clearTimeout(timer);
    asked += 1;
});
interface Hurt {
    readonly key: string;
    readonly beat: string;
    readonly quote: string | null;
    readonly reason: string;
}
const reasonText = (reason: string, statement: Statement | undefined): string => {
    switch (reason) {
        case "day-out-of-range": {
            const mark = statement?.kind !== "date" || statement.month === undefined || lastGood.value === null ? null : monthInYear(lastGood.value.calendar, lastGood.value.compiled, statement);
            return mark === null ? text("storyTime.hurt.day") : text("storyTime.hurt.dayInMonth", {month: mark.name, days: mark.days});
        }
        case "month-missing": return text("storyTime.hurt.month");
        case "era-missing": return text("storyTime.hurt.era");
        case "period-missing": return text("storyTime.hurt.period");
        case "word-missing": return text("storyTime.hurt.word");
        case "unit-too-fine": return text("storyTime.hurt.unit");
        case "hour-out-of-range":
        case "minute-out-of-range": return text("storyTime.hurt.clock");
        default: return text("storyTime.hurt.other");
    }
};
/** 会多出来的问题，几条线上同一处只写一次。 */
const hurts = computed<readonly Hurt[]>(() => {
    if (preview.value?.ok !== true) return [];
    const found = new Map<string, Hurt>();
    for (const {added} of preview.value.lines) for (const item of added.items as readonly TimePendingItem[]) {
        if (item.kind === "time-invalid") {
            const statement = added.statements[item.statement];
            found.set(item.statement, {key: item.statement, beat: statement?.title ?? "", quote: statement?.statement.quote ?? null, reason: reasonText(item.reason, statement?.statement as Statement | undefined)});
        } else {
            const key = `${item.kind}:${item.kind === "time-conflict" ? item.changes.join() : item.change}`;
            const first = Object.values(added.statements).find((statement) => statement.change === (item.kind === "time-conflict" ? item.changes[0] : item.change));
            found.set(key, {key, beat: first?.title ?? used.value.find((one) => one.change === (item.kind === "time-conflict" ? item.changes[0] : item.change))?.text ?? "", quote: null, reason: text(item.kind === "time-conflict" ? "storyTime.hurt.conflict" : item.kind === "fork-time-mismatch" ? "storyTime.hurt.fork" : "storyTime.hurt.order")});
        }
    }
    return [...found.values()];
});
const mended = computed(() => (preview.value?.ok === true ? new Set(preview.value.lines.flatMap(({removed}) => (removed.items as readonly TimePendingItem[]).map((item) => JSON.stringify(item)))).size : 0));
const showHurts = ref(false);
watch(() => hurts.value.length, (count) => {
    if (count === 0) showHurts.value = false;
});

/* ---------- 存 ---------- */
const saving = ref(false);
const failure = ref("");
const canSave = computed(() => props.blocked === null && dirty.value && checked.value?.ok === true && !asking.value && !unknown.value && !saving.value && !conflict.value);
async function write(value: StoredTime, over: StoredTime): Promise<string | null> {
    const expected = (before: unknown): {readonly value: unknown} => ({value: before === null ? undefined : before});
    const result = await props.settings.updateAll([
        {setting: calendarSetting, value: value.calendar ?? undefined, expect: expected(over.calendar)},
        {setting: dayOneSetting, value: value.dayOne ?? undefined, expect: expected(over.dayOne)},
        {setting: wordsSetting, value: value.fuzzy ?? undefined, expect: expected(over.fuzzy)},
    ], {layer: "project"});
    if (result.ok) return null;
    return result.code === "conflict" ? text("storyTime.edit.conflict") : text("storyTime.edit.failed", {detail: result.detail});
}
async function save(): Promise<void> {
    if (!canSave.value) return;
    const [before, value] = [base.value, next.value!];
    saving.value = true;
    failure.value = "";
    const failed = await write(value, before);
    saving.value = false;
    if (failed !== null) {
        failure.value = failed;
        return;
    }
    load(value);
    // 存的途中切走了标签：上面的 watch 已经停了，这里自己放掉
    holdDraft(false);
    emit("saved", () => write(before, value));
}
/** 在现在的上面重做：草稿不动，只换成照着现在的那一份存。 */
const rebase = (): void => {
    base.value = stored.value;
    failure.value = "";
};

const templates = CALENDAR_TEMPLATES.map((id) => ({id, label: text(`storyTime.template.${id}.title`), description: text(`storyTime.template.${id}.note`)}));
const useTemplate = (id: string): void => {
    const calendar = TEMPLATE_CALENDARS[id as CalendarTemplate];
    draft.value = applyTemplate(draft.value ?? draftOf({calendar: null, dayOne: null, fuzzy: null})!, calendar);
    mode.value = "form";
};
const leaving = ref(false);
const leave = (): void => {
    if (dirty.value) leaving.value = true;
    else emit("close");
};
watch(dirty, (value) => {
    if (!value) leaving.value = false;
});
watch(() => props.keep?.asking === true, (asked) => {
    if (!asked) return;
    props.keep!.asking = false;
    leaving.value = dirty.value;
}, {immediate: true});
const discard = (): void => {
    load(stored.value);
    emit("close");
};
</script>

<template>
    <section class="cal" :aria-label="text('storyTime.edit.title')" data-calendar-editor>
        <header class="cal-top" :style="{paddingInlineStart: `${lead}px`}">
            <Button v-if="back !== null" size="sm" variant="ghost" icon-class="i-lucide-arrow-left" data-cal-back @click="leave">{{ back }}</Button>
            <span class="cal-space" />
            <ViewSwitch :model-value="mode" :options="[{value: 'form', label: text('storyTime.edit.form'), iconClass: 'i-lucide-sliders-horizontal', disabled: !canForm}, {value: 'source', label: text('storyTime.edit.source'), iconClass: 'i-lucide-code', testId: 'cal-source'}]" :aria-label="text('storyTime.edit.mode')" size="sm" @update:model-value="(value) => setMode(value as 'form' | 'source')" />
            <DropdownMenu :items="templates" align="end" @select="useTemplate">
                <Button size="sm" variant="ghost" icon-class="i-lucide-layout-template" :disabled="blocked !== null || saving" data-cal-templates>{{ text("storyTime.edit.templates") }}</Button>
            </DropdownMenu>
        </header>

        <div class="cal-scroll">
            <div v-if="mode === 'form' && draft !== null" class="cal-form">
                <div class="cal-main">
                    <CalendarMonths :draft="draft" :marks="marks" :why="why" :uses="uses" :disabled="blocked !== null || saving" />
                    <dl v-if="facts.length > 0" class="cal-facts" data-cal-facts>
                        <template v-for="fact in facts" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></template>
                    </dl>
                </div>
                <CalendarRules :draft="draft" :why="why" :uses="uses" :disabled="blocked !== null || saving" />
            </div>
            <template v-else>
                <Textarea v-model="source" class="cal-source" :rows="22" spellcheck="false" :disabled="blocked !== null || saving" :invalid="checked === null || !checked.ok" :aria-label="text('storyTime.edit.source')" data-story-time-source />
                <ul v-if="problems.length > 0" class="cal-wrongs"><li v-for="problem in problems" :key="problem.path + problem.message">{{ problemText(problem) }}<code>{{ problem.path }}</code></li></ul>
            </template>
        </div>

        <Transition name="nb-ui-expand">
            <div v-if="showHurts && hurts.length > 0" class="nb-ui-expand">
                <ul class="cal-hurts" data-cal-hurts>
                    <li v-for="hurt in hurts" :key="hurt.key"><strong>{{ hurt.beat }}</strong><q v-if="hurt.quote !== null">{{ hurt.quote }}</q><span>{{ hurt.reason }}</span></li>
                </ul>
            </div>
        </Transition>
        <footer class="cal-foot">
            <div role="status" class="cal-status" data-cal-status>
                <template v-if="blocked !== null">{{ blocked }}</template>
                <template v-else-if="leaving">{{ text("storyTime.edit.unsaved") }}</template>
                <template v-else-if="conflict && dirty">
                    <span class="is-wrong">{{ text("storyTime.edit.conflict") }}</span>
                    <Button size="xs" variant="ghost" data-cal-reload @click="load(stored)">{{ text("storyTime.edit.reload") }}</Button>
                    <Button size="xs" variant="ghost" data-cal-rebase @click="rebase">{{ text("storyTime.edit.rebase") }}</Button>
                </template>
                <span v-else-if="failure !== ''" class="is-wrong">{{ failure }}</span>
                <span v-else-if="checked === null" class="is-wrong">{{ text("storyTime.wrong", {problem: parsed.ok ? "" : parsed.message}) }}</span>
                <span v-else-if="problems.length > 0" class="is-wrong">{{ text("storyTime.edit.problems", {count: problems.length}) }}</span>
                <template v-else-if="!dirty">{{ text("storyTime.edit.clean") }}</template>
                <template v-else-if="asking">{{ text("storyTime.edit.checking") }}</template>
                <template v-else-if="unknown">
                    <span class="is-wrong" data-cal-unknown>{{ text("storyTime.edit.unknown") }}</span>
                    <Button size="xs" variant="ghost" data-cal-retry @click="again += 1">{{ text("storyTime.edit.retry") }}</Button>
                </template>
                <button v-else-if="hurts.length > 0" type="button" class="cal-hurt nb-ui-focus-ring-offset" :aria-expanded="showHurts" data-cal-hurt @click="showHurts = !showHurts">
                    <span class="i-lucide-triangle-alert" aria-hidden="true" />{{ text("storyTime.edit.hurts", {count: hurts.length}) }}<span class="i-lucide-chevron-up" :class="{'is-open': showHurts}" aria-hidden="true" />
                </button>
                <template v-else>{{ mended > 0 ? text("storyTime.edit.mends", {count: mended}) : world === null || preview === null ? "" : text("storyTime.edit.harmless") }}</template>
            </div>
            <template v-if="leaving">
                <Button size="sm" variant="ghost" @click="leaving = false">{{ text("storyTime.edit.keepEditing") }}</Button>
                <Button size="sm" variant="secondary" data-cal-discard @click="discard">{{ text("storyTime.edit.discard") }}</Button>
            </template>
            <template v-else>
                <Button v-if="dirty" size="sm" variant="ghost" :disabled="saving" data-cal-reset @click="load(stored)">{{ text("storyTime.edit.reset") }}</Button>
                <Button size="sm" variant="primary" :disabled="!canSave" :loading="saving" data-cal-save @click="save">{{ hurts.length > 0 ? text("storyTime.edit.saveAnyway") : text("storyTime.save") }}</Button>
            </template>
        </footer>
    </section>
</template>

<style scoped>
.cal {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    container: calendar / inline-size;
}

.cal-top {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 8px 24px 8px 16px;
    border-block-end: var(--border-w) solid var(--divider);
}

.cal-space {
    flex: 1 1 0;
}

.cal-scroll {
    flex: 1 1 auto;
    min-height: 0;
    padding: 20px 24px 36px;
    overflow: hidden auto;
}

.cal-form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(424px, 464px);
    align-items: start;
    gap: 36px;
    max-width: 1240px;
    margin-inline: auto;
}

.cal-main {
    min-width: 0;
}

.cal-facts {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 6px 24px;
    margin: 20px 0 0;
    padding: 14px 16px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
}

.cal-facts dt {
    color: var(--text-secondary);
}

.cal-facts dd {
    margin: 0;
    color: var(--text-main);
}

.cal-source :deep(textarea) {
    font-family: var(--font-mono);
}

.cal-wrongs {
    margin: 8px 0 0;
    padding: 0;
    color: var(--status-danger);
    font-size: var(--text-sm);
    line-height: 22px;
    list-style: none;
}

.cal-wrongs code {
    margin-inline-start: 8px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.cal-hurts {
    display: grid;
    gap: 6px;
    max-height: 180px;
    margin: 0;
    padding: 10px 24px;
    border-block-start: var(--border-w) solid var(--divider);
    overflow-y: auto;
    list-style: none;
}

.cal-hurts li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.cal-hurts strong {
    color: var(--text-main);
    font-weight: 500;
}

.cal-hurts q {
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    quotes: "「" "」";
}

.cal-foot {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    min-height: 52px;
    /* 场景里收着的写作搭子占着窗口右下角：保存按钮让开它 */
    padding: 8px max(16px, var(--workbench-corner-reserve, 0px)) 8px 24px;
    border-block-start: var(--border-w) solid var(--divider);
    background: var(--bg-subtle);
}

.cal-status {
    display: flex;
    flex: 1 1 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.cal-status .is-wrong {
    color: var(--status-danger);
}

.cal-hurt {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    margin: 0 0 0 -8px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--status-warning);
    font: 500 var(--text-sm) / 20px var(--font-ui);
    cursor: pointer;
}

.cal-hurt:hover {
    background: var(--bg-hover);
}

.cal-hurt > span {
    width: 14px;
    height: 14px;
}

.cal-hurt > .i-lucide-chevron-up {
    transition: rotate var(--motion-fast);
}

.cal-hurt > .is-open {
    rotate: 180deg;
}

@container calendar (max-width: 940px) {
    .cal-form {
        grid-template-columns: minmax(0, 1fr);
        gap: 28px;
    }
}

@container calendar (max-width: 560px) {
    .cal-top {
        padding-inline: 14px;
    }

    .cal-scroll {
        padding: 16px 14px 28px;
    }

    .cal-foot {
        padding-inline-start: 14px;
    }
}
</style>
