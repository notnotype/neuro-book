<script setup lang="ts">
/** 对账（同名 .md）：一处对不上占住画布，把同一段日子按两边的说法各量一遍，再逐句给能解开的改法。 */
import {computed, ref, watch} from "vue";

import type {TimeRepairRow} from "@notnotype/nb-canon/schema";
import type {Statement} from "@notnotype/nb-time";
import {Button, IconButton} from "@notnotype/nb-ui/components";

import type {TimelineDesk} from "../../timeline/desk";
import {chainOf, firstFixable, ledgerOf, suggestion} from "../../timeline/ledger";
import {lateOf} from "../../timeline/order";
import {problemKey} from "../../timeline/read";
import {quoteOnly, sameStatement} from "../../timeline/when-edit";
import type {WhenEdit} from "../../timeline/when-edit";
import ReadFailure from "../ReadFailure.vue";
import TimelineWhen from "./TimelineWhen.vue";

const props = defineProps<{desk: TimelineDesk}>();
const {desk} = props;
const t = desk.text;
const frame = computed(() => desk.frame.value!);
const words = computed(() => frame.value.words);
const item = computed(() => desk.problem.value);

/** 要列出来的几句：打架列一圈，不成立列它与它牵涉的。 */
const keys = computed<readonly string[]>(() => {
    const now = item.value;
    if (now?.kind === "time-conflict") return now.statements;
    return now?.kind === "time-invalid" ? [now.statement, ...(now.involves ?? []).filter((key) => key !== now.statement)] : [];
});
const repairs = desk.reads.useExternal<{readonly statements: string[]; readonly line: string; readonly mode: "planned"}, {readonly items: readonly TimeRepairRow[]}>(
    "timeRepairs",
    () => (item.value?.kind === "time-conflict" && !desk.settled.value ? {statements: [...keys.value], line: frame.value.line, mode: "planned"} : null),
    ({statements, line, mode}) => desk.input.client.canonRead("timeRepairs", {statements, line, mode}),
);
const rows = computed(() => (repairs.value?.data === undefined ? [] : chainOf(repairs.value.data.items)));
const chosen = ref<string | null>(null);
// 世界一变问题就是新对象：换到另一项才从头看，重读到同一项时量着的那句不动
watch(() => (item.value === null ? null : problemKey(item.value)), () => (chosen.value = null));
const row = computed(() => rows.value.find((one) => one.key === chosen.value) ?? firstFixable(rows.value));
const ruler = computed(() => (row.value === null ? null : ledgerOf(row.value, frame.value.compiled, frame.value.snapshot.fuzzy)));
const suggested = (one: TimeRepairRow): Statement | null => suggestion(one, frame.value.compiled, frame.value.snapshot.fuzzy);
/** 改法写在按钮上的那几个字：间隔与年龄只写数，日期写整句。 */
const brief = (statement: Statement): string => {
    if (statement.kind === "lasts") return words.value.gap(statement.lasts);
    if ((statement.kind === "after" || statement.kind === "before") && statement.gap !== undefined) return words.value.gap(statement.gap);
    return statement.kind === "age" ? words.value.age({kind: "years", ...statement.years}) : words.value.statement(statement);
};
const feasible = (one: TimeRepairRow): string => {
    const {repair} = one;
    switch (repair.kind) {
        case "none": return t("time.ledger.alone");
        case "gap": return t("time.ledger.feasible", {range: words.value.span(repair.min, repair.max, repair.unit)});
        case "age": return t("time.ledger.feasible", {range: repair.max === null ? t("time.yearsAtLeast", {n: repair.min}) : words.value.age({kind: "years", min: repair.min, max: repair.max})});
        case "date": return t("time.ledger.feasible", {range: words.value.range(repair.lo ?? Number.NEGATIVE_INFINITY, repair.hi ?? Number.POSITIVE_INFINITY, desk.naming.value)});
    }
};

const lateness = computed(() => (item.value?.kind === "time-placement-mismatch" ? lateOf(frame.value, item.value) : null));
const title = computed(() => {
    const now = item.value;
    if (now === null) return "";
    if (desk.settled.value) return t("time.ledger.settled");
    if (now.kind === "time-conflict") {
        const count = keys.value.length;
        const tear = ruler.value?.tear ?? null;
        return tear === null ? t("time.ledger.conflict", {count}) : t("time.ledger.conflictBy", {count, late: words.value.duration(tear.hi - tear.lo, tear.hi - tear.lo)});
    }
    if (now.kind === "time-placement-mismatch" && lateness.value !== null) return t("time.ledger.orderBy", {late: words.value.duration(lateness.value.lo, lateness.value.hi)});
    return t(`time.ledger.title.${now.kind}`);
});

/* ---------- 两把尺 ---------- */
const percent = (tick: number): number => {
    const {from, to} = ruler.value!;
    return Math.min(100, Math.max(0, ((tick - from) / (to - from)) * 100));
};
const place = (span: {readonly lo: number; readonly hi: number | null}) => {
    const [left, right] = [percent(span.lo), span.hi === null ? 100 : percent(span.hi)];
    return {insetInlineStart: `${left}%`, width: `max(3px, ${right - left}%)`};
};
const spanText = (span: {readonly lo: number; readonly hi: number | null}): string => (ruler.value?.kind === "date" ? words.value.range(span.lo, span.hi ?? Number.POSITIVE_INFINITY, desk.naming.value) : words.value.duration(span.lo, span.hi ?? Number.POSITIVE_INFINITY));
/** 尺上的刻度：四到七道整数的天。 */
const marks = computed(() => {
    const now = ruler.value;
    if (now === null) return [];
    const one = frame.value.compiled.ticksPerDay;
    const days = (now.to - now.from) / one;
    const rough = Math.max(1, days / 5);
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = Math.max(1, Math.round([1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? rough));
    const found = [];
    for (let day = Math.ceil(now.from / one / step) * step; day * one <= now.to; day += step) found.push({at: percent(day * one), text: now.kind === "date" ? words.value.day(day, desk.naming.value, true) : String(day)});
    return found;
});

/* ---------- 改 ---------- */
const busy = ref(false);
async function fix(beat: string, edits: readonly WhenEdit[]): Promise<void> {
    if (busy.value || desk.blocked.value !== null) return;
    busy.value = true;
    await desk.editWhen(beat, edits);
    busy.value = false;
}
async function move(): Promise<void> {
    if (lateness.value === null || busy.value || desk.blocked.value !== null) return;
    busy.value = true;
    await desk.reorder(lateness.value.early, "before", lateness.value.after);
    busy.value = false;
}
const quoted = (statement: Statement): Statement | null => quoteOnly(statement);

/** 每一句要画的：打架的带改法，不成立的带原因。 */
const found = computed(() => {
    if (desk.settled.value) return [];
    if (item.value?.kind === "time-conflict") return rows.value.map((one) => ({key: one.key, beat: one.change, statement: one.statement, fix: suggested(one), note: feasible(one)}));
    if (item.value?.kind === "time-invalid") {
        const now = item.value;
        const all = frame.value.model.problems.statements;
        return keys.value.flatMap((key) => (all[key] === undefined ? [] : [{key, beat: all[key].change, statement: all[key].statement, fix: null, note: key === now.statement ? words.value.invalid(now.reason, all[key].statement) : null}]));
    }
    return [];
});
/**
 * 正在改的那一句换成编辑框，键固定：重读、重算的时候别的句子来来去去，它不重建，打过的字还在。重算出来的里面没有它时（算到一半、
 * 被别处改掉、这一处已经解开）仍留在原来的位置。
 */
const lines = computed(() => {
    const draft = desk.ledgerDraft.value;
    const listed = found.value.map((line, index) => ({...line, index, editing: false, gone: false}));
    if (draft === null) return listed;
    const same = (beat: string, statement: Statement): boolean => beat === draft.beat && sameStatement(statement, draft.from);
    const at = listed.findIndex((line) => same(line.beat, line.statement));
    const gone = !desk.whenOf(draft.beat).some((statement) => same(draft.beat, statement));
    const own = {key: "writing", beat: draft.beat, statement: draft.from, fix: null, note: null, index: draft.at, editing: true, gone};
    return at >= 0 ? listed.with(at, own) : listed.toSpliced(Math.min(draft.at, listed.length), 0, own);
});
const aboutCalendar = computed(() => !desk.settled.value && item.value?.kind === "time-invalid" && ["day-out-of-range", "month-missing", "era-missing", "period-missing", "word-missing", "hour-out-of-range", "minute-out-of-range", "unit-too-fine"].includes(item.value.reason));
const pair = computed(() => {
    const now = item.value;
    if (now?.kind !== "time-placement-mismatch" || desk.settled.value) return [];
    const ids = lateness.value === null ? [now.change, now.partner] : [lateness.value.after, lateness.value.early];
    return ids.map((id) => ({id, when: words.value.bound(frame.value.read.lines[frame.value.line]?.rows.find((one) => one.change === id)?.start, desk.naming.value)}));
});
const fork = computed(() => (item.value?.kind === "fork-time-mismatch" ? desk.summaryOf(item.value.line) : null));
const forkText = computed(() => (item.value?.kind === "fork-time-mismatch" ? words.value.problem(item.value, frame.value.model.problems, {line: desk.lineName(item.value.line)}) : ""));

/** 逐条走（输出 40）。 */
const at = computed(() => (item.value === null ? -1 : desk.problems.value.indexOf(item.value)));
const walk = (by: 1 | -1): void => {
    const next = desk.problems.value[at.value + by];
    if (next !== undefined) desk.showProblem(next);
};
</script>

<template>
    <section v-if="item !== null" class="tll" :aria-label="title" :data-tl-ledger="item.kind" @keydown.esc="desk.showProblem(null)">
        <header>
            <Button size="sm" variant="ghost" icon-class="i-lucide-arrow-left" data-tl-ledger-back @click="desk.showProblem(null)">{{ t("time.ledger.back") }}</Button>
            <span v-if="desk.problems.value.length > 1 && !desk.settled.value" class="tll-walk">
                <IconButton size="sm" icon-class="i-lucide-chevron-up" :disabled="at <= 0" :title="t('time.ledger.previous')" :aria-label="t('time.ledger.previous')" @click="walk(-1)" />
                <span>{{ t("time.ledger.position", {at: at + 1, total: desk.problems.value.length}) }}</span>
                <IconButton size="sm" icon-class="i-lucide-chevron-down" :disabled="at >= desk.problems.value.length - 1" :title="t('time.ledger.next')" :aria-label="t('time.ledger.next')" @click="walk(1)" />
            </span>
        </header>

        <h2 data-tl-ledger-title>{{ title }}</h2>

        <template v-if="item.kind === 'time-conflict' && !desk.settled.value">
            <ReadFailure v-if="repairs?.error != null" :failure="repairs.error" @retry="desk.reads.retry()" />
            <p v-else-if="rows.length === 0" class="tll-wait" role="status" aria-busy="true">{{ t("time.ledger.loading") }}</p>
            <figure v-else-if="ruler !== null" class="tll-rulers" :aria-label="t('time.ledger.rulers')">
                <div class="tll-ruler is-said">
                    <span>{{ t("time.ledger.said", {time: spanText(ruler.said)}) }}</span>
                    <div><i :style="place(ruler.said)" /></div>
                </div>
                <div class="tll-tear" aria-hidden="true"><i v-if="ruler.tear !== null" :style="place(ruler.tear)" data-tl-tear /></div>
                <div class="tll-ruler">
                    <div><i :style="place(ruler.allowed)" /></div>
                    <span>{{ t("time.ledger.allowed", {time: spanText(ruler.allowed)}) }}</span>
                </div>
                <div class="tll-scale" aria-hidden="true"><small v-for="mark in marks" :key="mark.at" :style="{insetInlineStart: `${mark.at}%`}">{{ mark.text }}</small></div>
            </figure>
        </template>

        <ol v-if="lines.length > 0" class="tll-lines">
            <li v-for="line in lines" :key="line.key" :class="{'is-chosen': item.kind === 'time-conflict' && line.key === row?.key}" :data-tl-line="line.beat">
                <TimelineWhen v-if="line.editing" :desk="desk" :beat="line.beat" :from="line.statement" :gone="line.gone" @close="desk.ledgerDraft.value = null" />
                <template v-else>
                    <button type="button" class="tll-line nb-ui-focus-ring-offset" :aria-pressed="item.kind === 'time-conflict' ? line.key === row?.key : undefined" @click="chosen = line.key">
                        <strong>{{ words.beatName(line.beat, 30) }}</strong>
                        <q v-if="line.statement.quote !== undefined">{{ line.statement.quote }}</q>
                        <span>{{ words.statement(line.statement) }}</span>
                        <small v-if="line.note !== null">{{ line.note }}</small>
                    </button>
                    <div class="tll-acts">
                        <Button v-if="line.fix !== null" size="sm" :variant="line.key === row?.key ? 'primary' : 'secondary'" :disabled="busy || desk.blocked.value !== null" :title="desk.blocked.value ?? undefined" data-tl-fix @click="fix(line.beat, [{kind: 'replace', from: line.statement, to: line.fix}])">{{ t("time.ledger.changeTo", {value: brief(line.fix)}) }}</Button>
                        <span>
                            <Button size="xs" variant="ghost" :disabled="busy || desk.blocked.value !== null" data-tl-edit @click="desk.ledgerDraft.value = {beat: line.beat, from: line.statement, at: line.index}">{{ t("time.beat.change") }}</Button>
                            <Button v-if="quoted(line.statement) !== null" size="xs" variant="ghost" :disabled="busy || desk.blocked.value !== null" data-tl-quote-only @click="fix(line.beat, [{kind: 'replace', from: line.statement, to: quoted(line.statement)!}])">{{ t("time.beat.quoteOnly") }}</Button>
                            <Button size="xs" variant="ghost" :disabled="busy || desk.blocked.value !== null" data-tl-remove @click="fix(line.beat, [{kind: 'remove', from: line.statement}])">{{ t("time.beat.remove") }}</Button>
                        </span>
                    </div>
                </template>
            </li>
        </ol>
        <Button v-if="aboutCalendar" class="tll-lone" size="sm" variant="secondary" icon-class="i-lucide-calendar-cog" data-tl-ledger-calendar @click="desk.calendarOpen.value = true">{{ t("time.calendar.open") }}</Button>

        <template v-if="pair.length > 0">
            <ol class="tll-pair" :aria-label="t('time.ledger.order')">
                <li v-for="one in pair" :key="one.id">
                    <button type="button" class="tll-line nb-ui-focus-ring-offset" @click="desk.select(one.id)">
                        <strong>{{ words.beatName(one.id, 30) }}</strong>
                        <span>{{ one.when }}</span>
                    </button>
                </li>
            </ol>
            <Button v-if="lateness !== null" class="tll-lone" size="sm" variant="primary" :disabled="busy || desk.blocked.value !== null" :title="desk.blocked.value ?? undefined" data-tl-reorder @click="move">{{ t("time.ledger.move", {beat: words.beatName(lateness.early, 12), other: words.beatName(lateness.after, 12)}) }}</Button>
        </template>

        <template v-if="item.kind === 'fork-time-mismatch'">
            <p class="tll-fork">{{ forkText }}</p>
            <Button v-if="fork !== null" class="tll-lone" size="sm" variant="primary" :disabled="desk.blocked.value !== null" :title="desk.blocked.value ?? undefined" data-tl-ledger-fork @click="desk.fork.value = {kind: 'edit', line: fork.id, focus: 'back'}">{{ t("time.ledger.editFork") }}</Button>
        </template>
    </section>
</template>

<style scoped>
.tll {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 20px;
    height: 100%;
    min-height: 0;
    padding: 12px clamp(16px, 5cqi, 56px) 40px;
    overflow: hidden auto;
}

.tll > * {
    width: 100%;
    max-width: 860px;
    margin-inline: auto;
}

.tll header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-inline-start: -10px;
}

.tll-walk {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.tll h2 {
    margin-block: 0;
    color: var(--text-main);
    font: 600 var(--text-xl) / 1.35 var(--font-display, var(--font-ui));
    text-wrap: balance;
}

.tll-wait,
.tll-fork {
    margin-block: 0;
    color: var(--text-secondary);
    font-size: var(--text-md);
    line-height: 1.6;
}

.tll-rulers {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin-block: 0;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.tll-ruler {
    display: grid;
    gap: 6px;
    color: var(--text-secondary);
}

.tll-ruler.is-said {
    color: var(--status-danger);
}

.tll-ruler > div,
.tll-tear,
.tll-scale {
    position: relative;
}

.tll-ruler > div {
    height: 14px;
    border-block: var(--border-w) solid var(--tl-line);
}

.tll-ruler i,
.tll-tear i {
    position: absolute;
    inset-block: 0;
    background: var(--tl-ink);
}

.tll-ruler.is-said i {
    background: var(--status-danger);
}

.tll-tear {
    height: 36px;
}

.tll-tear i {
    background: repeating-linear-gradient(135deg, var(--status-danger-border) 0 1px, transparent 1px 7px);
}

.tll-scale {
    height: 18px;
    margin-block-start: 6px;
    color: var(--text-muted);
}

.tll-scale small {
    position: absolute;
    font-size: var(--text-xs);
    white-space: nowrap;
    transform: translateX(-50%);
}

.tll-scale small:first-child {
    transform: none;
}

.tll-lines,
.tll-pair {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin-block: 0;
    padding: 0;
    list-style: none;
}

.tll-lines > li {
    display: flex;
    align-items: center;
    gap: 16px;
    padding-block: 8px;
    border-block-start: var(--border-w) solid var(--divider);
}

.tll-lines > li:last-child {
    border-block-end: var(--border-w) solid var(--divider);
}

.tll-lines .tlw {
    flex: 1 1 0;
    max-width: 480px;
}

.tll-line {
    display: grid;
    flex: 1 1 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    min-width: 0;
    margin: 0 0 0 -10px;
    padding: 6px 10px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-main);
    font: 400 var(--text-sm) / 20px var(--font-ui);
    text-align: start;
    overflow-wrap: anywhere;
    cursor: pointer;
    transition: background-color var(--motion-fast);
}

.tll-line:hover {
    background: var(--bg-hover);
}

.is-chosen .tll-line {
    background: color-mix(in srgb, var(--accent-main) 10%, var(--tl-paper));
}

.tll-line strong {
    font-weight: 500;
}

.tll-line q {
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    font-size: var(--text-md);
    line-height: 24px;
    quotes: "「" "」";
}

.tll-line span {
    color: var(--text-secondary);
}

.tll-line small {
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.tll-acts {
    display: grid;
    flex: none;
    justify-items: end;
    gap: 4px;
}

.tll-acts > span {
    display: flex;
}

.tll-pair {
    gap: 4px;
}

.tll-lone {
    justify-self: start;
    width: auto;
    margin-inline: 0;
}

@container timeline (max-width: 640px) {
    .tll-lines > li {
        flex-direction: column;
        align-items: stretch;
        gap: 4px;
    }

    .tll-acts {
        justify-items: start;
    }
}
</style>
