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
import type {StatsRange} from "../dashboard";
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

const RANGE_KEYS = {"30d": "range.30d", "1y": "range.1y", all: "range.all"} as const;
const TOTAL_KEYS = {"30d": "range.total.30d", "1y": "range.total.1y", all: "range.total.all"} as const;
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

const usageCells = computed<UsageCells[]>(() => (lowerView.value?.usage ?? []).map((row) => {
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
}));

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
        <Transition name="nb-ui-switch" mode="out-in">
            <p v-if="props.year.status === 'loading'" key="loading" class="stats-page__message" role="status">{{ text("page.loading") }}</p>
            <div v-else-if="props.year.status === 'failed'" key="failed" class="stats-page__message" role="alert">
                <span>{{ text("page.failed") }}</span>
                <Button size="sm" data-stats-retry @click="emit('retry')">{{ text("page.retry") }}</Button>
            </div>
            <div v-else key="ready" class="stats-page__body">
                <section class="stats-page__top" :aria-label="text('page.calendar')">
                    <dl class="stats-page__summary">
                        <div v-for="figure in figures" :key="figure.key" class="stats-page__figure">
                            <dt>{{ figure.label }}</dt>
                            <dd :data-stats-figure="figure.key">{{ figure.value }}</dd>
                        </div>
                    </dl>
                    <StatsHeatmap :words="yearWords" :today="year!.today" />
                </section>

                <div class="stats-page__range">
                    <p class="stats-page__range-total">
                        <span>{{ text(TOTAL_KEYS[props.range]) }}</span>
                        <Transition name="nb-ui-switch" mode="out-in">
                            <span :key="`${props.range}:${lowerView?.total ?? ''}`" class="stats-page__range-value">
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
                            <!-- 换范围时整张表淡出淡入。键挂在外面这层 div 上：Table 的模板在根元素前有注释，开发构建里是多根，
                                 直接放进 out-in 的 Transition 时新表插不进来（生产构建去掉注释，看不出）。 -->
                            <Transition name="nb-ui-switch" mode="out-in">
                                <div :key="props.range">
                                    <Table :columns="usageColumns" :rows="usageCells" row-key="model" density="compact" nowrap :hoverable="false">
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
                                </div>
                            </Transition>
                        </section>
                    </div>
                    <p v-else-if="lower.status === 'loading'" key="loading" class="stats-page__message stats-page__message--lower" role="status">{{ text("page.loading") }}</p>
                    <div v-else key="failed" class="stats-page__message stats-page__message--lower" role="alert">
                        <span>{{ text("page.failed") }}</span>
                        <Button size="sm" data-stats-retry @click="emit('retry')">{{ text("page.retry") }}</Button>
                    </div>
                </Transition>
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

.stats-page__top {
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

.stats-page__message {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    margin: 0;
    padding: var(--space-8) 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.stats-page__message--lower {
    min-height: 200px;
}
</style>
