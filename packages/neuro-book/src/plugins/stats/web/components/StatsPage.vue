<script setup lang="ts">
/**
 * 统计视图（同名 .md）：受控页面。读数与范围由宿主（`web/plugin.ts` 的编辑页）传入，这里只按 `web/dashboard.ts` 算好的结果排版。
 */
import {Button, SegmentedControl, Table, Tooltip} from "@notnotype/nb-ui/components";
import type {TableColumn} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import {OVERFLOW_LABEL} from "../../shared/contracts";
import {barSeries, dayWords, earliestDay, formatCompact, formatCost, formatInteger, formatSigned, NO_VALUE, rangeFrom, STATS_RANGES, sumAdded, summarize, usageCost, usageRows} from "../dashboard";
import type {BarSeries, DayWords, StatsRange, UsageRow} from "../dashboard";
import type {DashboardRead} from "../dashboard-store";
import {useStatsText} from "../text";
import StatsBars from "./StatsBars.vue";
import StatsHeatmap from "./StatsHeatmap.vue";

const props = defineProps<{
    year: DashboardRead;
    all: DashboardRead | null;
    range: StatsRange;
}>();

const emit = defineEmits<{
    "update:range": [range: StatsRange];
    retry: [];
}>();

const text = useStatsText();
const port = useText();
const locale = computed(() => port.locale.value);

const RANGE_KEYS = {"7d": "range.7d", "30d": "range.30d", "1y": "range.1y", all: "range.all"} as const;
const TOTAL_KEYS = {"7d": "range.total.7d", "30d": "range.total.30d", "1y": "range.total.1y", all: "range.total.all"} as const;
const rangeOptions = computed(() => STATS_RANGES.map((value) => ({value, label: text(RANGE_KEYS[value])})));

function pick(value: unknown): void {
    if (STATS_RANGES.includes(value as StatsRange)) emit("update:range", value as StatsRange);
}

const year = computed(() => (props.year.status === "ready" ? props.year : null));
const yearWords = computed(() => dayWords(year.value?.days ?? []));

const figures = computed(() => {
    if (year.value === null) return [];
    const summary = summarize(yearWords.value, year.value.today);
    return [
        {key: "today", label: text("page.summary.today"), value: formatSigned(summary.today, locale.value)},
        {key: "week", label: text("page.summary.week"), value: formatSigned(summary.week, locale.value)},
        {key: "year", label: text("page.summary.year"), value: formatSigned(summary.year, locale.value)},
    ] as const;
});

/** 下面两块的读数：“全部”用另一份，其余用近一年那份。还没选过“全部”时按读取中画。 */
const lower = computed<DashboardRead>(() => (props.range === "all" ? props.all ?? {status: "loading"} : props.year));
/** 下面两块自己写读取中、读不到：只在“全部”另读、而上面那份读到了时；不然整页的那一句已经写了。 */
const lowerOwnState = computed(() => props.range === "all" && props.year.status === "ready");

const lowerView = computed(() => {
    const read = lower.value;
    if (read.status !== "ready") return null;
    const words = props.range === "all" ? dayWords(read.days) : yearWords.value;
    const earliest = props.range === "all" ? earliestDay(read.days) : null;
    const from = rangeFrom(props.range, read.today, earliest);
    return {
        total: formatSigned(sumAdded(words, from, read.today), locale.value),
        series: barSeries(props.range, words, read.today, earliest),
        usage: usageRows(read.days, from, read.today),
    };
});

interface UsageCells {
    readonly model: string;
    readonly label: string;
    readonly requests: string;
    readonly failures: string;
    readonly input: string;
    readonly inputHint: ReadonlyArray<string>;
    readonly output: string;
    readonly cost: string;
    readonly costHint: string;
    readonly partial: boolean;
}

function usageCell(row: UsageRow): UsageCells {
    const cost = usageCost(row);
    return {
        model: row.model,
        label: row.model === OVERFLOW_LABEL ? text("usage.overflow") : row.model,
        requests: formatInteger(row.requests, locale.value),
        failures: row.failures === 0 ? "" : formatInteger(row.failures, locale.value),
        input: formatCompact(row.input, locale.value),
        inputHint: [formatInteger(row.input, locale.value), text("usage.cache", {read: formatInteger(row.cacheRead, locale.value), write: formatInteger(row.cacheWrite, locale.value)})],
        output: formatCompact(row.output, locale.value),
        cost: formatCost(cost, locale.value),
        costHint: cost.kind === "none" ? text("usage.noPrice") : cost.partial ? text("usage.unpriced", {count: row.unpriced}) : "",
        partial: cost.kind === "priced" && cost.partial,
    };
}

const usageCells = computed(() => (lowerView.value?.usage ?? []).map(usageCell));

/**
 * 占位：没读到时各块照读完的版式画一份看不见的（`inert`、读屏读不到），读取中、读不到写在它上面，读到了换上真的，块的高度不跳。
 * 热力图的占位用一个固定的日子画：格子数与行数同真的，只是看不见。“全部”第一次读时，用量表的占位用近一年的那几行：
 * “全部”的模型不少于近一年的，读到之后表只会变长。
 */
const PLACEHOLDER_DAY = "2000-01-03";
const placeholderFigures = computed(() => [
    {key: "today", label: text("page.summary.today")},
    {key: "week", label: text("page.summary.week")},
    {key: "year", label: text("page.summary.year")},
]);
const placeholderSeries = computed<BarSeries>(() => ({unit: props.range === "7d" || props.range === "30d" ? "day" : props.range === "1y" ? "week" : "month", bars: []}));
const placeholderCells = computed(() => {
    if (year.value === null) return [];
    return usageRows(year.value.days, rangeFrom("1y", year.value.today, null), year.value.today).map(usageCell);
});
const EMPTY_WORDS: ReadonlyMap<string, DayWords> = new Map();

const usageColumns = computed<TableColumn<UsageCells>[]>(() => [
    {key: "label", label: text("usage.columns.model")},
    {key: "requests", label: text("usage.columns.requests"), align: "right", width: "72px"},
    {key: "failures", label: text("usage.columns.failures"), align: "right", width: "56px"},
    {key: "input", label: text("usage.columns.input"), align: "right", width: "80px"},
    {key: "output", label: text("usage.columns.output"), align: "right", width: "80px"},
    {key: "cost", label: text("usage.columns.cost"), align: "right", width: "96px"},
]);
</script>

<template>
    <div class="stats-page" data-stats-page :data-stats-state="props.year.status">
        <section class="stats-page__top" :aria-label="text('page.calendar')">
            <Transition name="nb-ui-switch" mode="out-in">
                <div v-if="year !== null" key="ready" class="stats-page__top-body">
                    <dl class="stats-page__summary">
                        <div v-for="figure in figures" :key="figure.key" class="stats-page__figure">
                            <dt>{{ figure.label }}</dt>
                            <dd :data-stats-figure="figure.key">{{ figure.value }}</dd>
                        </div>
                    </dl>
                    <StatsHeatmap :words="yearWords" :today="year.today" />
                </div>
                <div v-else :key="props.year.status" class="stats-page__placeholder">
                    <div class="stats-page__ghost stats-page__top-body" inert aria-hidden="true" data-stats-placeholder>
                        <dl class="stats-page__summary">
                            <div v-for="figure in placeholderFigures" :key="figure.key" class="stats-page__figure">
                                <dt>{{ figure.label }}</dt>
                                <dd>{{ NO_VALUE }}</dd>
                            </div>
                        </dl>
                        <StatsHeatmap :words="EMPTY_WORDS" :today="PLACEHOLDER_DAY" />
                    </div>
                    <p v-if="props.year.status === 'loading'" class="stats-page__message" role="status">{{ text("page.loading") }}</p>
                    <div v-else class="stats-page__message" role="alert">
                        <span>{{ text("page.failed") }}</span>
                        <Button size="sm" data-stats-retry @click="emit('retry')">{{ text("page.retry") }}</Button>
                    </div>
                </div>
            </Transition>
        </section>

        <div class="stats-page__range">
            <p class="stats-page__range-total">
                <span>{{ text(TOTAL_KEYS[props.range]) }}</span>
                <!-- 只在换范围时换：重读后数变了直接换，不再播一遍。 -->
                <Transition name="nb-ui-switch" mode="out-in">
                    <span :key="props.range" class="stats-page__range-value">
                        <strong>{{ lowerView?.total ?? NO_VALUE }}</strong>
                        <span v-if="lowerView !== null && lowerView.total !== NO_VALUE">{{ text("range.unit") }}</span>
                    </span>
                </Transition>
            </p>
            <SegmentedControl :model-value="props.range" :options="rangeOptions" size="sm" :aria-label="text('range.label')" data-stats-range @update:model-value="pick" />
        </div>

        <Transition name="nb-ui-switch" mode="out-in">
            <div v-if="lowerView !== null" key="ready" class="stats-page__lower">
                <StatsBars :series="lowerView.series" />
                <section class="stats-page__usage" aria-labelledby="stats-page-usage-title">
                    <h3 id="stats-page-usage-title" class="stats-page__title">{{ text("usage.title") }}</h3>
                    <!-- 换范围时整张表淡出淡入。 -->
                    <Transition name="nb-ui-switch" mode="out-in">
                        <Table :key="props.range" :columns="usageColumns" :rows="usageCells" row-key="model" density="compact" nowrap :hoverable="false">
                            <template #empty>
                                <p class="stats-page__empty">{{ text("usage.empty") }}</p>
                            </template>
                            <template #cell-label="{row}">
                                <span class="stats-page__model" :data-stats-model="row.model">{{ row.label }}</span>
                            </template>
                            <template #cell-input="{row}">
                                <Tooltip>
                                    <span class="stats-page__hinted" tabindex="0">{{ row.input }}</span>
                                    <template #content>
                                        <span v-for="(line, index) in row.inputHint" :key="index" class="stats-page__hint-line">{{ line }}</span>
                                    </template>
                                </Tooltip>
                            </template>
                            <template #cell-cost="{row}">
                                <Tooltip v-if="row.costHint !== ''" :text="row.costHint">
                                    <span class="stats-page__hinted" :class="{'stats-page__partial': row.partial}" tabindex="0">{{ row.cost }}</span>
                                </Tooltip>
                                <span v-else>{{ row.cost }}</span>
                            </template>
                        </Table>
                    </Transition>
                </section>
            </div>
            <div v-else :key="`placeholder:${lower.status}`" class="stats-page__placeholder stats-page__lower">
                <div class="stats-page__ghost" inert aria-hidden="true" data-stats-placeholder>
                    <StatsBars :series="placeholderSeries" />
                    <section class="stats-page__usage">
                        <h3 class="stats-page__title">{{ text("usage.title") }}</h3>
                        <Table :columns="usageColumns" :rows="placeholderCells" row-key="model" density="compact" nowrap :hoverable="false">
                            <template #empty>
                                <p class="stats-page__empty">{{ text("usage.empty") }}</p>
                            </template>
                        </Table>
                    </section>
                </div>
                <template v-if="lowerOwnState">
                    <p v-if="lower.status === 'loading'" class="stats-page__message" role="status">{{ text("page.loading") }}</p>
                    <div v-else class="stats-page__message" role="alert">
                        <span>{{ text("page.failed") }}</span>
                        <Button size="sm" data-stats-retry @click="emit('retry')">{{ text("page.retry") }}</Button>
                    </div>
                </template>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.stats-page {
    box-sizing: border-box;
    width: 100%;
    max-width: 880px;
    margin: 0 auto;
    padding: var(--space-8) var(--space-7);
    color: var(--text-main);
    font-variant-numeric: tabular-nums;
}

.stats-page__top-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.stats-page__summary {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-5) var(--space-8);
    margin: 0;
}

.stats-page__figure dt {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.stats-page__figure dd {
    margin: var(--space-2) 0 0;
    font-size: var(--text-xl);
    font-weight: var(--weight-medium);
    line-height: 1.2;
}

.stats-page__range {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4) var(--space-6);
    margin: var(--space-8) 0 var(--space-5);
    padding-top: var(--space-6);
    border-top: var(--border-w) solid var(--divider);
}

.stats-page__range-total {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.stats-page__range-value {
    display: inline-flex;
    align-items: baseline;
    gap: var(--space-3);
}

.stats-page__range-value strong {
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.stats-page__usage {
    margin-top: var(--space-8);
}

.stats-page__title {
    margin: 0 0 var(--space-5);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.stats-page__empty {
    margin: 0;
    padding: var(--space-8) 0;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.stats-page__model {
    color: var(--text-main);
}

.stats-page__hinted {
    border-radius: 2px;
    outline: none;
}

.stats-page__hinted:focus-visible {
    box-shadow: var(--focus-ring);
}

.stats-page__partial {
    text-decoration: underline dotted var(--text-muted);
    text-underline-offset: 3px;
}

.stats-page__hint-line {
    display: block;
}

.stats-page__placeholder {
    position: relative;
}

.stats-page__ghost {
    visibility: hidden;
}

/* 读取中、读不到写在占位的正中，占位的高度同读完的版式。 */
.stats-page__message {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}
</style>
