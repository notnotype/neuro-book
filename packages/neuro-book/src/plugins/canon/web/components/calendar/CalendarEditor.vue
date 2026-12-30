<script lang="ts">
/** 开着的几份历法编辑，最后碰过的排在最后：焦点不在任何一份里时，撤销键归它。 */
const openEditors: symbol[] = [];
</script>

<script setup lang="ts">
/**
 * 历法、第 1 天与模糊词表的编辑（同名 .md，docs/specs/plot/timeline-worldlines-ui.md 输出 21 到 30）：时间轴与设置窗口用的是同一份。
 * 草稿只在这里；三项一起存，存之前看得到会弄坏哪几句。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";

import type {PreviewTime, TimePendingItem} from "@notnotype/nb-canon/schema";
import type {Statement} from "@notnotype/nb-time";
import {Button, IconButton, Textarea, ViewSwitch} from "@notnotype/nb-ui/components";

import type {SettingsService} from "nbook/shared/settings";

import type {CalendarDraftSlot} from "../../../shared/reads";
import {canonSettings} from "../../../shared/settings";
import {applyTemplate, checkDraft, checkStored, draftOf, lookOf, marksOf, MAX_DAYS, monthInYear, shapeOf, storedOf, usesOf} from "../../calendar-draft";
import type {CalendarDraft, CalendarShape, CheckedTime, DraftProblem, StoredTime, UsedDate} from "../../calendar-draft";
import {TEMPLATE_CALENDARS} from "../../calendar-templates";
import type {CalendarTemplate} from "../../calendar-templates";
import {homeOf, monthPage, viewOf, yearText} from "../../calendar-view";
import type {CalendarView} from "../../calendar-view";
import type {CalendarWorld} from "../../calendar-world";
import {useDraftHistory} from "../../draft-history";
import {useCanonText} from "../../text";
import CalendarAlmanac from "./CalendarAlmanac.vue";
import CalendarMonthSheet from "./CalendarMonthSheet.vue";
import CalendarRules from "./CalendarRules.vue";
import CalendarStarter from "./CalendarStarter.vue";
import CalendarYearBar from "./CalendarYearBar.vue";
import "./calendar-paper.css";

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

const saving = ref(false);
const locked = computed(() => props.blocked !== null || saving.value);

/* ---------- 存着的与草稿 ---------- */
const stored = computed<StoredTime>(() => ({
    calendar: props.settings.get(calendarSetting) ?? null,
    dayOne: props.settings.get(dayOneSetting) ?? null,
    fuzzy: props.settings.get(wordsSetting) ?? null,
}));
const keyOf = (value: StoredTime): string => JSON.stringify([value.calendar, value.dayOne, value.fuzzy]);
const sourceOf = (value: StoredTime): string => JSON.stringify({calendar: value.calendar, dayOne: value.dayOne, fuzzyWords: value.fuzzy}, null, 2);
type Mode = "month" | "year" | "source";
const newDraft = () => ({
    /** 草稿是照着哪一份改的；存的时候按它查别处有没有先改过。 */
    base: shallowRef(stored.value),
    draft: ref<CalendarDraft | null>(null),
    source: ref(""),
    /** 换到源文字时写出来的那一份：一字没动就不读回来。 */
    clean: ref(""),
    /** 见过的纪年叫什么：去掉以后还说得出第 1 天原来写的是哪一纪。 */
    eraNames: new Map<string, string>(),
    mode: ref<Mode>("month"),
    /** 正看着的那一天；还没定过为 null，按 `homeOf` 找。 */
    looking: shallowRef<CalendarView | null>(null),
    opened: ref(""),
});
/** 上次卸载时没存的那一份原样接着用（同一组 ref），没有才新建。 */
const kept = props.keep?.draft as ReturnType<typeof newDraft> | null | undefined;
const working = kept ?? newDraft();
const {base, draft, source, clean, eraNames, mode, looking, opened} = working;
const history = useDraftHistory(draft, () => document.activeElement instanceof HTMLInputElement);
/** 换成照着 `value` 的草稿。`steps` 是留着撤销那几步：作者自己按“不改了”时还能退回来。 */
const load = (value: StoredTime, steps: "keep" | "forget" = "forget"): void => {
    base.value = value;
    draft.value = draftOf(value);
    source.value = sourceOf(value);
    clean.value = source.value;
    if (draft.value === null) mode.value = "source";
    opened.value = draft.value === null ? source.value : keyOf(storedOf(draft.value));
    if (steps === "forget") history.reset();
};
if (kept == null) load(stored.value);

const SOURCE_KEYS = ["calendar", "dayOne", "fuzzyWords"];
const parsed = computed<{readonly ok: true; readonly value: StoredTime} | {readonly ok: false; readonly message: string}>(() => {
    try {
        const value = JSON.parse(source.value) as unknown;
        if (value === null || typeof value !== "object" || Array.isArray(value)) return {ok: false, message: "expected {…}"};
        // 拼错的键、直接贴进来的一份历法：不说出来的话，存下去就把原来的换成了“没设”
        const unknown = Object.keys(value).filter((key) => !SOURCE_KEYS.includes(key));
        if (unknown.length > 0) return {ok: false, message: text("storyTime.edit.sourceKeys", {keys: unknown.join(text("storyTime.edit.comma")), known: SOURCE_KEYS.join(text("storyTime.edit.comma"))})};
        const {calendar = null, dayOne = null, fuzzyWords = null} = value as Record<string, unknown>;
        return {ok: true, value: {calendar, dayOne, fuzzy: fuzzyWords}};
    } catch (error) {
        return {ok: false, message: error instanceof Error ? error.message : String(error)};
    }
});
/** 现在要存的三项；源文字读不出时为 null。 */
const next = computed<StoredTime | null>(() => (mode.value !== "source" && draft.value !== null ? storedOf(draft.value) : parsed.value.ok ? parsed.value.value : null));
const checked = computed<CheckedTime | null>(() => (mode.value !== "source" && draft.value !== null ? checkDraft(draft.value) : next.value === null ? null : checkStored(next.value)));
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

const setMode = (value: Mode): void => {
    if (value === mode.value) return;
    if (value === "source") {
        source.value = sourceOf(next.value!);
        clean.value = source.value;
    } else if (mode.value === "source" && (source.value !== clean.value || draft.value === null)) {
        // 没动过时不读回来：源文字里没有收起来的那几格，读回来就丢了，重做的步子也没了
        // 读不出就换不过去，留在源文字里接着改
        const read = parsed.value.ok ? draftOf(parsed.value.value) : null;
        if (read === null) return;
        draft.value = read;
    }
    mode.value = value;
};
const canForm = computed(() => mode.value !== "source" || (parsed.value.ok && draftOf(parsed.value.value) !== null));
const modes = computed(() => [
    {value: "month", label: text("storyTime.edit.viewMonth"), iconClass: "i-lucide-calendar-days", disabled: !canForm.value, testId: "cal-month"},
    {value: "year", label: text("storyTime.edit.viewYear"), iconClass: "i-lucide-layout-grid", disabled: !canForm.value, testId: "cal-year"},
    {value: "source", label: text("storyTime.edit.source"), iconClass: "i-lucide-code", testId: "cal-source"},
]);

/** 别处先改了设置：没动过的草稿跟着换，动过的留着、让作者选（输出 27）。 */
const conflict = computed(() => keyOf(stored.value) !== keyOf(base.value));
watch(stored, (value) => {
    if (!saving.value && !dirty.value && keyOf(value) !== keyOf(base.value)) load(value);
});

/* ---------- 哪里不对 ---------- */
const problems = computed<readonly DraftProblem[]>(() => (checked.value === null || checked.value.ok ? [] : checked.value.problems));
const problemText = (problem: DraftProblem): string => {
    if (problem.kind === "other") return text("storyTime.wrong", {problem: problem.path === "" ? problem.message : `${problem.path}: ${problem.message}`});
    if (problem.kind === "tooLong") return text("storyTime.problem.tooLong", {max: MAX_DAYS});
    return problem.kind === "hour" ? text("storyTime.problem.hour", {max: Math.max(0, Number(draft.value?.hours ?? 24) - 1)}) : text(`storyTime.problem.${problem.kind}`);
};
const why = (prefix: string): string | null => {
    const found = problems.value.find((problem) => problem.path === prefix || problem.path.startsWith(`${prefix}/`));
    return found === undefined ? null : problemText(found);
};

/** 哪一格都认领不了的（一年太长、版本号不对）：写在最上面，不然只看得到“1 处要改”。 */
const OWNED = /^\/(?:months|leap|eras|periods|hoursPerDay|minutesPerHour|words|approx|dayOne)(?:\/|$)/u;
const loose = computed(() => problems.value.filter((problem) => !OWNED.test(problem.path)));

/* ---------- 写着的日子 ---------- */
const used = shallowRef<readonly UsedDate[]>([]);
const readDates = async (): Promise<void> => {
    used.value = (await props.world?.dates()) ?? [];
};
/** 历法不合法的时候留着上一份算得出的，月格不一下子空掉。 */
const lastGood = shallowRef<CalendarShape | null>(null);
const shape = computed(() => shapeOf(checked.value));
watch(shape, (value) => {
    if (value !== null) lastGood.value = value;
}, {immediate: true});
const compiled = computed(() => lastGood.value?.compiled ?? null);
const marks = computed(() => (lastGood.value === null ? [] : marksOf(lastGood.value.calendar, lastGood.value.compiled, used.value)));
const uses = (list: "month" | "era" | "period", id: string): number => usesOf(used.value, list, id);

/** 什么都没定、也没写过日子的作品，打开就摆出几份能直接用的历法；别的时候按“换模板”才出来。 */
const untouched = kept == null && !locked.value && draft.value !== null && keyOf(stored.value) === keyOf({calendar: null, dayOne: null, fuzzy: null});
const starting = ref(false);

/* ---------- 正看着哪一天 ---------- */
watch(() => draft.value?.eras.map((era) => [era.id, era.name] as const) ?? [], (eras) => {
    for (const [id, name] of eras) if (name.trim() !== "") eraNames.set(id, name);
}, {immediate: true});
const goneEra = computed(() => {
    const id = draft.value?.dayOne?.era ?? "";
    return id === "" || draft.value!.eras.some((era) => era.id === id) ? null : (eraNames.get(id) ?? "");
});
/** 第 1 天；没填全、写着的纪年没了为 null，那个月放不下它时仍指得出来。 */
const origin = computed<CalendarView | null>(() => {
    const day = draft.value?.dayOne ?? null;
    if (day === null || compiled.value === null || (day.era !== "" && compiled.value.era(day.era) === undefined) || day.year.trim() === "" || day.day.trim() === "") return null;
    return viewOf(compiled.value, {...(day.era === "" ? {} : {era: day.era}), year: Number(day.year), month: day.month, day: Number(day.day)});
});
/** 看着的月可能刚被去掉、日子可能刚被减掉：收回到还在的那一天。 */
const view = computed<CalendarView>(() => {
    const now = draft.value;
    if (now === null) return {year: 1, month: "", day: 1};
    const wanted = looking.value ?? (compiled.value === null ? {year: 1, month: "", day: 1} : homeOf(now, compiled.value, origin.value, used.value, new Date().getFullYear()));
    const month = now.months.some((item) => item.id === wanted.month) ? wanted.month : (now.months[0]?.id ?? "");
    const {cells, days} = monthPage(now, shape.value === null ? null : compiled.value, {...wanted, month}, marks.value, origin.value);
    return {year: wanted.year, month, day: cells.some((cell) => cell.day === wanted.day) ? wanted.day : Math.max(1, Math.min(wanted.day, days))};
});
const look = (value: CalendarView): void => {
    looking.value = value;
};
/** 打开时有放不下的日子，就先停在那里。 */
const stopAtOut = watch(marks, (value) => {
    const out = value.find((mark) => mark.out);
    if (looking.value === null && out !== undefined && compiled.value !== null) look(viewOf(compiled.value, out.used.statement)!);
});
onMounted(async () => {
    await readDates();
    await nextTick();
    stopAtOut();
    if (untouched && used.value.length === 0 && !dirty.value) starting.value = true;
});
// 改了第 1 天就翻过去：作者要看见它落在哪
watch(() => JSON.stringify(draft.value?.dayOne ?? null), () => {
    if (origin.value !== null && !stepping) look(origin.value);
});
const leapYears = computed(() => (compiled.value === null ? [] : lookOf(compiled.value, view.value.year).leapYears.map((year) => ({year, text: yearText(compiled.value!, year)}))));

/* ---------- 撤销 ---------- */
const root = useTemplateRef("root");
/** 撤销里换回来的第 1 天不翻页：作者正看着要退回的那一处。 */
let stepping = false;
const step = async (go: () => void): Promise<void> => {
    stepping = true;
    go();
    await nextTick();
    stepping = false;
};
const onKey = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing || mode.value === "source" || locked.value) return;
    const {target} = event;
    // 输入框里的撤销归浏览器
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)) return;
    const inside = target instanceof Node && root.value?.contains(target) === true;
    // 按完就消失或变灰的按钮会把焦点丢到外层（页面或装着它的窗口）：那时也算在编辑器里，几份都开着时归最后碰过的
    const outer = !(target instanceof Node) || target.contains(root.value);
    if (!inside && !(outer && openEditors.at(-1) === self)) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    void step(key === "y" || event.shiftKey ? history.redo : history.undo);
};

const self = Symbol("历法编辑");
const leaveEditors = (): void => {
    const at = openEditors.indexOf(self);
    if (at >= 0) openEditors.splice(at, 1);
};
const touch = (): void => {
    leaveEditors();
    openEditors.push(self);
};
onMounted(() => {
    touch();
    window.addEventListener("keydown", onKey);
});
onBeforeUnmount(() => {
    leaveEditors();
    window.removeEventListener("keydown", onKey);
});

/* ---------- 哪里要改，带过去 ---------- */
const rules = useTemplateRef("rules");
const showProblem = async (): Promise<void> => {
    const at = problems.value.map((problem) => /^\/months\/(\d+)/u.exec(problem.path)?.[1]).find((index) => index !== undefined);
    if (at !== undefined) look({...view.value, month: draft.value!.months[Number(at)]!.id, day: 1});
    // 其余的都写在右栏里，年历上没有；谁也认领不了的写在最上面，哪种看法都看得到
    if (problems.value.length > loose.value.length) mode.value = "month";
    await nextTick();
    rules.value?.showWrong();
    await nextTick();
    const wrong = root.value?.querySelector<HTMLElement>(".cal-scroll [aria-invalid='true'], .cal-scroll .cal-problem");
    wrong?.scrollIntoView({block: "center"});
    wrong?.focus({preventScroll: true});
};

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
    /** 写着哪一天，指得出来才有。 */
    readonly at: CalendarView | null;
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
const whereOf = (statement: Statement | undefined): CalendarView | null => (statement?.kind !== "date" || compiled.value === null || (statement.era !== undefined && compiled.value.era(statement.era) === undefined) ? null : viewOf(compiled.value, statement));
/** 会多出来的问题，几条线上同一处只写一次。 */
const hurts = computed<readonly Hurt[]>(() => {
    if (preview.value?.ok !== true) return [];
    const found = new Map<string, Hurt>();
    for (const {added} of preview.value.lines) for (const item of added.items as readonly TimePendingItem[]) {
        if (item.kind === "time-invalid") {
            const statement = added.statements[item.statement];
            found.set(item.statement, {key: item.statement, beat: statement?.title ?? "", quote: statement?.statement.quote ?? null, reason: reasonText(item.reason, statement?.statement as Statement | undefined), at: whereOf(statement?.statement as Statement | undefined)});
        } else {
            const key = `${item.kind}:${item.kind === "time-conflict" ? item.changes.join() : item.change}`;
            const first = Object.values(added.statements).find((statement) => statement.change === (item.kind === "time-conflict" ? item.changes[0] : item.change));
            found.set(key, {key, beat: first?.title ?? used.value.find((one) => one.change === (item.kind === "time-conflict" ? item.changes[0] : item.change))?.text ?? "", quote: null, reason: text(item.kind === "time-conflict" ? "storyTime.hurt.conflict" : item.kind === "fork-time-mismatch" ? "storyTime.hurt.fork" : "storyTime.hurt.order"), at: null});
        }
    }
    return [...found.values()];
});
const mended = computed(() => (preview.value?.ok === true ? new Set(preview.value.lines.flatMap(({removed}) => (removed.items as readonly TimePendingItem[]).map((item) => JSON.stringify(item)))).size : 0));
const showHurts = ref(false);
const seeHurt = (at: CalendarView): void => {
    look(at);
    mode.value = "month";
};
watch(() => hurts.value.length, (count) => {
    if (count === 0) showHurts.value = false;
});

/* ---------- 存 ---------- */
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
async function save(): Promise<boolean> {
    if (!canSave.value) return false;
    const [before, value] = [base.value, next.value!];
    saving.value = true;
    failure.value = "";
    const failed = await write(value, before);
    saving.value = false;
    if (failed !== null) {
        failure.value = failed;
        return false;
    }
    load(value);
    starting.value = false;
    // 存的途中切走了标签：上面的 watch 已经停了，这里自己放掉
    holdDraft(false);
    emit("saved", () => write(before, value));
    return true;
}
/** 外层要离开时替作者存（书籍信息窗口的“保存并离开”）；此刻存不了返回 false，原因写在页脚。 */
defineExpose({save});
/** 在现在的上面重做：草稿不动，只换成照着现在的那一份存。 */
const rebase = (): void => {
    base.value = stored.value;
    failure.value = "";
};

const useTemplate = (id: CalendarTemplate): void => {
    // 源文字里刚改过、读得成的，换模板时也带上
    const read = mode.value === "source" && source.value !== clean.value && parsed.value.ok ? draftOf(parsed.value.value) : null;
    draft.value = applyTemplate(read ?? draft.value ?? draftOf({calendar: null, dayOne: null, fuzzy: null})!, TEMPLATE_CALENDARS[id]);
    if (mode.value === "source") mode.value = "month";
    looking.value = null;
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
    <section ref="root" class="cal" :aria-label="text('storyTime.edit.title')" data-calendar-editor @pointerdown.capture="touch" @focusin="touch">
        <header class="cal-top" :style="{paddingInlineStart: `${lead}px`}">
            <Button v-if="back !== null" size="sm" variant="ghost" icon-class="i-lucide-arrow-left" data-cal-back @click="leave">{{ back }}</Button>
            <span class="cal-space" />
            <ViewSwitch :model-value="mode" :options="modes" :aria-label="text('storyTime.edit.mode')" size="sm" class="cal-views" @update:model-value="(value) => setMode(value as Mode)" />
            <span class="cal-space" />
            <div class="cal-steps" :class="{'is-away': mode === 'source'}">
                <IconButton size="sm" icon-class="i-lucide-undo-2" :disabled="locked || !history.canUndo.value" :title="text('storyTime.edit.undo')" :aria-label="text('storyTime.edit.undo')" data-cal-undo @click="step(history.undo)" />
                <IconButton size="sm" icon-class="i-lucide-redo-2" :disabled="locked || !history.canRedo.value" :title="text('storyTime.edit.redo')" :aria-label="text('storyTime.edit.redo')" data-cal-redo @click="step(history.redo)" />
            </div>
            <Button size="sm" variant="ghost" icon-class="i-lucide-layout-template" class="cal-pick" :disabled="locked" :title="text('storyTime.edit.templates')" :aria-label="text('storyTime.edit.templates')" :aria-expanded="starting" data-cal-templates @click="starting = !starting"><span>{{ text("storyTime.edit.templates") }}</span></Button>
        </header>

        <div class="cal-scroll">
            <div class="cal-form">
                <Transition name="nb-ui-expand">
                    <div v-if="starting" class="nb-ui-expand">
                        <CalendarStarter :draft="mode === 'source' ? null : draft" :disabled="locked" @pick="useTemplate" @close="starting = false" />
                    </div>
                </Transition>
                <template v-if="mode !== 'source' && draft !== null">
                    <p v-for="problem in loose" :key="problem.path + problem.message" class="cal-problem cal-loose" role="status" data-cal-loose><span class="i-lucide-triangle-alert" aria-hidden="true" /><span>{{ problemText(problem) }}</span></p>
                    <CalendarYearBar :draft="draft" :compiled="compiled" :view="view" :marks="marks" :origin="origin" :why="why" :disabled="locked" :tiles="mode === 'month'" @update:view="look" />
                    <div v-if="mode === 'month'" class="cal-spread">
                        <CalendarMonthSheet v-if="draft.months.length > 0" :draft="draft" :compiled="compiled" :live="shape !== null" :view="view" :marks="marks" :origin="origin" :why="why" :uses="uses" :disabled="locked" @update:view="look" />
                        <CalendarRules ref="rules" :draft="draft" :compiled="compiled" :view="view" :leap-years="leapYears" :gone-era="goneEra" :why="why" :uses="uses" :disabled="locked" @update:view="look" />
                    </div>
                    <CalendarAlmanac v-else class="cal-year-page" :draft="draft" :compiled="compiled" :live="shape !== null" :view="view" :marks="marks" :origin="origin" :why="why" :disabled="locked" @open="(value) => { look(value); mode = 'month'; }" />
                </template>
                <div v-else class="cal-source-card cal-card">
                    <header class="cal-source-card__head">
                        <span class="i-lucide-braces cal-source-card__icon" aria-hidden="true" />
                        <strong>{{ text("storyTime.edit.source") }}</strong>
                        <code>calendar · dayOne · fuzzyWords</code>
                    </header>
                    <Textarea v-model="source" class="cal-source" :rows="20" spellcheck="false" :disabled="locked" :invalid="checked === null || !checked.ok" :aria-label="text('storyTime.edit.source')" data-story-time-source />
                    <ul v-if="problems.length > 0" class="cal-wrongs"><li v-for="problem in problems" :key="problem.path + problem.message">{{ problemText(problem) }}<code>{{ problem.path }}</code></li></ul>
                </div>
            </div>
        </div>

        <Transition name="nb-ui-expand">
            <div v-if="showHurts && hurts.length > 0" class="nb-ui-expand">
                <ul class="cal-hurts" data-cal-hurts>
                    <li v-for="hurt in hurts" :key="hurt.key"><strong>{{ hurt.beat }}</strong><q v-if="hurt.quote !== null">{{ hurt.quote }}</q><span>{{ hurt.reason }}</span><Button v-if="hurt.at !== null && mode !== 'source'" size="xs" variant="ghost" data-cal-hurt-see @click="seeHurt(hurt.at)">{{ text("storyTime.edit.goSee") }}</Button></li>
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
                <template v-else-if="problems.length > 0">
                    <span class="is-wrong">{{ text("storyTime.edit.problems", {count: problems.length}) }}</span>
                    <Button v-if="mode !== 'source'" size="xs" variant="ghost" data-cal-see-problem @click="showProblem">{{ text("storyTime.edit.goSee") }}</Button>
                </template>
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
                <Button v-if="dirty" size="sm" variant="ghost" :disabled="saving" data-cal-reset @click="load(stored, 'keep')">{{ text("storyTime.edit.reset") }}</Button>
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
    background-color: var(--panel-surface);
    color: var(--text-main);
    container: calendar / inline-size;
}

.cal-top {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    min-height: 46px;
    padding: 6px 20px 6px 16px;
    border-block-end: var(--border-w) solid color-mix(in srgb, var(--divider) 86%, transparent);
    background-color: var(--panel-surface);
}

.cal-space {
    flex: 1 1 0;
}

.cal-pick[aria-expanded="true"] {
    background-color: var(--accent-bg);
    color: var(--accent-text);
}

.cal-scroll {
    flex: 1 1 auto;
    min-height: 0;
    padding: 12px 22px 14px;
    overflow: hidden auto;
}

.cal-form {
    max-width: 1220px;
    margin-inline: auto;
}

.cal-loose {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-block-end: 10px;
    padding: 8px 14px;
    border: var(--border-w) solid var(--status-danger-border);
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--status-danger-bg) 56%, var(--paper-surface));
}

.cal-loose > .i-lucide-triangle-alert {
    flex: none;
    width: 14px;
    height: 14px;
}

.cal-spread {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 396px;
    align-items: start;
    gap: 14px;
    margin-block-start: 10px;
}

.cal-year-page {
    margin-block-start: 10px;
}

.cal-steps {
    display: flex;
    gap: 2px;
}

/* 源文字用浏览器自己的撤销：这两颗收起来，位置留着，三种看法不左右挪 */
.cal-steps.is-away {
    visibility: hidden;
}

.cal-source-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-width: 920px;
    margin-inline: auto;
    padding: 12px 16px 14px;
}

.cal-source-card__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding-block-end: 8px;
    border-block-end: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.cal-source-card__icon {
    width: 15px;
    height: 15px;
    color: var(--accent-main);
}

.cal-source-card__head strong {
    color: var(--text-main);
    font: 600 var(--text-sm) / 20px var(--font-ui);
}

.cal-source-card__head code {
    margin-inline-start: auto;
    color: var(--text-muted);
    font: 400 var(--text-2xs) / 18px var(--font-mono);
}

.cal-source,
.cal-source :deep(textarea) {
    background-color: color-mix(in srgb, var(--bg-subtle) 45%, var(--paper-surface));
    font-family: var(--font-mono) !important;
    font-size: var(--text-xs);
    line-height: 1.6;
}

:root[data-nb-appearance="dark"] .cal-source :deep(textarea) {
    background-color: color-mix(in srgb, var(--bg-sidebar) 65%, var(--paper-surface));
}

.cal-wrongs {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 10px 0 0;
    padding: 0;
    color: var(--status-danger);
    font-size: var(--text-sm);
    line-height: 20px;
    list-style: none;
}

.cal-wrongs code {
    margin-inline-start: 8px;
    padding: 1px 6px;
    border-radius: var(--radius-inline);
    background-color: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.cal-hurts {
    display: grid;
    gap: 6px;
    max-height: 180px;
    margin: 0;
    padding: 10px 22px;
    border-block-start: var(--border-w) solid var(--divider);
    background-color: var(--paper-surface);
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
    font-style: normal;
    quotes: "「" "」";
}

.cal-foot {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    /* 场景里收着的写作搭子占着窗口右下角：保存按钮让开它 */
    padding: 7px max(18px, var(--workbench-corner-reserve, 0px)) 7px 22px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 86%, transparent);
    background-color: var(--panel-surface);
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
    font-weight: 500;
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
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.cal-hurt:hover {
    background-color: var(--bg-hover);
}

.cal-hurt > span {
    width: 14px;
    height: 14px;
}

.cal-hurt > .i-lucide-chevron-up {
    transition: rotate var(--motion-fast) var(--ease-layout);
}

.cal-hurt > .is-open {
    rotate: 180deg;
}

@container calendar (max-width: 1020px) {
    .cal-spread {
        grid-template-columns: minmax(0, 1fr);
        gap: 14px;
    }
}

@container calendar (max-width: 560px) {
    .cal-top {
        flex-wrap: wrap;
        gap: 6px 4px;
        padding-inline-end: 12px;
    }

    /* 一行放不下：三种看法自己占第二行 */
    .cal-views {
        order: 1;
        margin-inline: auto;
    }

    .cal-space + .cal-steps,
    .cal-space + .cal-pick {
        margin-inline-start: auto;
    }

    .cal-space {
        display: none;
    }

    .cal-scroll {
        padding: 12px 12px 24px;
    }

    .cal-source-card {
        padding: 12px;
    }

    .cal-foot {
        padding-inline-start: 12px;
    }
}
</style>
