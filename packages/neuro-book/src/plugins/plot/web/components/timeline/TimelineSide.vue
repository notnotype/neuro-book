<script setup lang="ts">
/** 时间轴的右栏（同名 .md）：这一拍、没落格的拍、对不上的地方，三段换着看。 */
import {computed} from "vue";

import type {TimePendingItem} from "@notnotype/nb-canon/schema";
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";

import type {TimelineSide} from "../../pages";
import type {TimelineDesk} from "../../timeline/desk";
import type {TimelineJumps} from "../../timeline/jumps";
import {problemKey} from "../../timeline/read";
import type {LooseBeat, LooseReason} from "../../timeline/read";
import {lateOf} from "../../timeline/order";
import TimelineBeatPanel from "./TimelineBeatPanel.vue";

const props = defineProps<{desk: TimelineDesk; jumps: TimelineJumps}>();
const {desk} = props;
const t = desk.text;
const words = computed(() => desk.frame.value!.words);

const ORDER: readonly LooseReason[] = ["conflict", "invalid", "relative", "quote", "none", "unplaced", "idea"];
const loose = computed(() => desk.frame.value?.model.loose ?? []);
const groups = computed(() => ORDER.map((reason) => ({reason, beats: loose.value.filter((beat) => beat.reason === reason)})).filter((group) => group.beats.length > 0));
const options = computed(() => [
    {value: "beat", label: t("time.side.beat"), testId: "tl-side-beat"},
    {value: "loose", label: t("time.side.loose"), count: loose.value.length, testId: "tl-side-loose"},
    {value: "problems", label: t("time.side.problems"), count: desk.problems.value.length, testId: "tl-side-problems"},
]);
const noteOf = (beat: LooseBeat): string | null => {
    switch (beat.reason) {
        case "relative": return words.value.bound(beat.row?.start, desk.naming.value, beat.id);
        case "none": {
            const [before, after] = beat.between;
            return before === null && after === null ? null : before === null ? t("time.between.first", {after: words.value.beatName(after!.id, 12)}) : after === null ? t("time.between.last", {before: words.value.beatName(before.id, 12)}) : t("time.between.both", {before: words.value.beatName(before.id, 12), after: words.value.beatName(after.id, 12)});
        }
        case "invalid": {
            const statement = desk.whenOf(beat.id).find((item) => item.kind !== "quote");
            return statement === undefined ? null : words.value.statement(statement);
        }
        default: return null;
    }
};
const quoteOf = (beat: LooseBeat): string | null => (beat.reason === "quote" ? (desk.whenOf(beat.id).find((statement) => statement.quote !== undefined)?.quote ?? null) : null);
const write = (beat: LooseBeat): void => {
    desk.select(beat.id);
    desk.writing.value = {beat: beat.id, from: beat.reason === "invalid" ? (desk.whenOf(beat.id).find((item) => item.kind !== "quote") ?? null) : null};
};
const problemText = (item: TimePendingItem): string => {
    const frame = desk.frame.value!;
    const late = item.kind === "time-placement-mismatch" ? lateOf(frame, item) : null;
    return words.value.problem(item, frame.model.problems, {...(late === null ? {} : {late: words.value.duration(late.lo, late.hi)}), ...(item.kind === "fork-time-mismatch" ? {line: desk.lineName(item.line)} : {})});
};
</script>

<template>
    <aside class="tls" :aria-label="t('time.side.label')" data-tl-side>
        <div class="tls-tabs"><SegmentedControl :model-value="desk.state.side" :options="options" :aria-label="t('time.side.label')" full-width @update:model-value="(value) => (desk.state.side = value as TimelineSide)" /></div>
        <div class="tls-body">
            <TimelineBeatPanel v-if="desk.state.side === 'beat'" :desk="desk" :jumps="jumps" />

            <template v-else-if="desk.state.side === 'loose'">
                <p v-if="groups.length === 0" class="tls-none" data-tl-loose-none>{{ t("time.side.allPlaced") }}</p>
                <section v-for="group in groups" :key="group.reason" :data-tl-loose="group.reason">
                    <h3>{{ t(`time.loose.${group.reason}`) }}<small>{{ group.beats.length }}</small></h3>
                    <ul>
                        <li v-for="beat in group.beats" :key="beat.id">
                            <button type="button" class="tls-beat nb-ui-focus-ring-offset" :class="{'is-unwritten': !beat.written}" :aria-pressed="beat.id === desk.selected.value" :data-tl-loose-beat="beat.id" @click="desk.select(beat.id)">
                                <span>{{ beat.text }}</span>
                                <q v-if="quoteOf(beat) !== null">{{ quoteOf(beat) }}</q>
                                <small v-if="noteOf(beat) !== null">{{ noteOf(beat) }}</small>
                            </button>
                            <Button v-if="beat.reason !== 'conflict' && beat.reason !== 'idea' && beat.reason !== 'unplaced'" size="xs" variant="ghost" :disabled="desk.blocked.value !== null" :title="desk.blocked.value ?? undefined" @click="write(beat)">{{ t("time.beat.write") }}</Button>
                        </li>
                    </ul>
                </section>
            </template>

            <template v-else>
                <p v-if="desk.problems.value.length === 0" class="tls-none" data-tl-problems-none>{{ t("time.side.noProblems") }}</p>
                <ul v-else>
                    <li v-for="item in desk.problems.value" :key="problemKey(item)">
                        <button type="button" class="tls-problem nb-ui-focus-ring-offset" :aria-pressed="desk.problem.value === item" :data-tl-problem="item.kind" @click="desk.showProblem(item)">
                            <strong>{{ t(`time.problemKind.${item.kind}`) }}</strong>
                            <span>{{ problemText(item) }}</span>
                        </button>
                    </li>
                </ul>
            </template>
        </div>
    </aside>
</template>

<style scoped>
.tls {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--bg-subtle);
}

.tls-tabs {
    flex: none;
    padding: 10px 12px 0;
}

.tls-body {
    display: grid;
    flex: 1 1 0;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 20px;
    min-height: 0;
    padding: 16px 16px max(24px, var(--workbench-corner-reserve, 0px));
    overflow: hidden auto;
}

.tls-none {
    margin: 0;
    padding: 24px 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: center;
}

.tls h3 {
    display: flex;
    gap: 8px;
    margin: 0 0 4px;
    color: var(--text-secondary);
    font: 500 var(--text-xs) / 18px var(--font-ui);
    font-variant-numeric: tabular-nums;
}

.tls h3 small {
    color: var(--text-muted);
    font-size: inherit;
}

.tls ul {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    margin: 0 -8px;
    padding: 0;
    list-style: none;
}

.tls li {
    display: flex;
    align-items: center;
    gap: 4px;
}

.tls-beat,
.tls-problem {
    display: grid;
    flex: 1 1 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    min-width: 0;
    margin: 0;
    padding: 5px 8px;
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

.tls-beat small {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.tls-beat q {
    color: var(--text-secondary);
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    quotes: "「" "」";
}

.tls-beat.is-unwritten {
    color: var(--text-secondary);
}

.tls-beat:hover,
.tls-problem:hover {
    background: var(--bg-hover);
}

.tls-beat[aria-pressed="true"],
.tls-problem[aria-pressed="true"] {
    background: color-mix(in srgb, var(--accent-main) 12%, var(--bg-subtle));
}

.tls-problem {
    gap: 2px;
    padding: 8px;
}

.tls-problem strong {
    color: var(--status-warning);
    font-weight: 500;
}
</style>
