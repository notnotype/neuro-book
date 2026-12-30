<script setup lang="ts">
/** 时间轴的右栏（同名 .md）：主层聚焦“这一拍”，页头轻数字入口钻入“没落格（N）”或“问题（N）”子层并可一键退回。 */
import {computed, nextTick, useTemplateRef} from "vue";

import type {TimePendingItem} from "@notnotype/nb-canon/schema";
import {Button} from "@notnotype/nb-ui/components";

import type {TimelineDesk} from "../../timeline/desk";
import type {TimelineJumps} from "../../timeline/jumps";
import {problemKey} from "../../timeline/read";
import type {LooseBeat, LooseReason} from "../../timeline/read";
import {lateOf} from "../../timeline/order";
import TimelineBeatPanel from "./TimelineBeatPanel.vue";

const props = defineProps<{desk: TimelineDesk; jumps: TimelineJumps}>();
const {desk} = props;
const t = desk.text;
const root = useTemplateRef<HTMLElement>("root");
const goSide = (next: "beat" | "loose" | "problems"): void => {
    const prev = desk.state.side;
    if (prev === next) return;
    desk.state.side = next;
    void nextTick(() => {
        const selector = next === "beat" ? `[data-tl-side-enter="${prev}"]` : "[data-tl-side-back]";
        root.value?.querySelector<HTMLElement>(selector)?.focus({preventScroll: true});
    });
};
const words = computed(() => desk.frame.value!.words);

const ORDER: readonly LooseReason[] = ["conflict", "invalid", "relative", "quote", "none", "unplaced", "idea"];
const loose = computed(() => desk.frame.value?.model.loose ?? []);
const groups = computed(() => ORDER.map((reason) => ({reason, beats: loose.value.filter((beat) => beat.reason === reason)})).filter((group) => group.beats.length > 0));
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
    <aside ref="root" class="tls" :aria-label="t('time.side.label')" data-tl-side>
        <header v-if="desk.state.side === 'beat'" class="tls-head" data-tl-side-head>
            <span class="tls-title">{{ t("time.side.beat") }}</span>
            <div class="tls-entries">
                <button
                    type="button"
                    class="tls-entry nb-ui-focus-ring-offset"
                    data-testid="tl-side-loose"
                    data-tl-side-enter="loose"
                    @click="goSide('loose')"
                >
                    <span>{{ t("time.side.loose") }}</span>
                    <span class="tls-count tabular-nums">{{ loose.length }}</span>
                    <span class="i-lucide-chevron-right size-3 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    class="tls-entry nb-ui-focus-ring-offset"
                    :class="{'is-warn': desk.problems.value.length > 0}"
                    data-testid="tl-side-problems"
                    data-tl-side-enter="problems"
                    @click="goSide('problems')"
                >
                    <span>{{ t("time.side.problems") }}</span>
                    <span class="tls-count tabular-nums">{{ desk.problems.value.length }}</span>
                    <span class="i-lucide-chevron-right size-3 shrink-0 opacity-70" aria-hidden="true" />
                </button>
            </div>
        </header>
        <header v-else class="tls-head is-sub" data-tl-side-head>
            <div class="tls-nav">
                <button
                    type="button"
                    class="tls-back nb-ui-focus-ring-offset"
                    data-testid="tl-side-beat"
                    data-tl-side-back
                    @click="goSide('beat')"
                >
                    <span class="i-lucide-arrow-left size-3.5 shrink-0" aria-hidden="true" />
                    <span>{{ t("time.side.beat") }}</span>
                </button>
                <span class="tls-sep" aria-hidden="true">/</span>
                <span class="tls-sub-title">{{ desk.state.side === "loose" ? t("time.side.loose") : t("time.side.problems") }}</span>
                <span
                    class="tls-count tabular-nums"
                    :class="{'is-warn': desk.state.side === 'problems' && desk.problems.value.length > 0}"
                >{{ desk.state.side === "loose" ? loose.length : desk.problems.value.length }}</span>
            </div>
            <button
                v-if="desk.state.side === 'loose'"
                type="button"
                class="tls-entry nb-ui-focus-ring-offset"
                :class="{'is-warn': desk.problems.value.length > 0}"
                data-testid="tl-side-problems"
                data-tl-side-enter="problems"
                @click="goSide('problems')"
            >
                <span>{{ t("time.side.problems") }}</span>
                <span class="tls-count tabular-nums">{{ desk.problems.value.length }}</span>
                <span class="i-lucide-chevron-right size-3 shrink-0 opacity-70" aria-hidden="true" />
            </button>
            <button
                v-else
                type="button"
                class="tls-entry nb-ui-focus-ring-offset"
                data-testid="tl-side-loose"
                data-tl-side-enter="loose"
                @click="goSide('loose')"
            >
                <span>{{ t("time.side.loose") }}</span>
                <span class="tls-count tabular-nums">{{ loose.length }}</span>
                <span class="i-lucide-chevron-right size-3 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            </button>
        </header>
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
    background: color-mix(in srgb, var(--bg-subtle) 42%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .tls {
    background: color-mix(in srgb, var(--bg-sidebar) 50%, var(--panel-surface));
}

.tls-head {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    min-height: 44px;
    align-items: center;
    justify-content: space-between;
    gap: 6px 8px;
    padding: 8px 14px;
    border-bottom: var(--border-w) solid var(--divider);
}

.tls-title,
.tls-sub-title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    white-space: nowrap;
}

.tls-nav {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 5px;
}

.tls-back {
    display: inline-flex;
    min-height: 26px;
    flex: none;
    align-items: center;
    gap: 4px;
    margin-left: -6px;
    padding: 2px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        outline-color var(--motion-fast) var(--ease-layout);
}

.tls-back:hover,
.tls-back:focus-visible {
    background: var(--bg-hover);
    color: var(--text-main);
}

.tls-sep {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.tls-entries {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.tls-entry {
    display: inline-flex;
    height: 26px;
    align-items: center;
    gap: 4px;
    padding: 0 7px 0 8px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        outline-color var(--motion-fast) var(--ease-layout);
}

.tls-entry:hover,
.tls-entry:focus-visible {
    border-color: var(--border-color);
    background: var(--bg-hover);
    color: var(--text-main);
}

.tls-entry.is-warn {
    border-color: var(--status-warning-border);
    background: var(--status-warning-bg);
    color: var(--status-warning);
}

.tls-count {
    display: inline-flex;
    min-width: 16px;
    height: 16px;
    align-items: center;
    justify-content: center;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
}

.tls-entry.is-warn .tls-count,
.tls-count.is-warn {
    background: var(--status-warning-bg);
    color: var(--status-warning);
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
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        outline-color var(--motion-fast) var(--ease-layout);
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
