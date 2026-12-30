<script setup lang="ts">
/** 用量明细（同名 .md）：一条构成条加几格数字。轮末的抽屉与状态栏的浮层共用。 */
import {computed} from "vue";

import {formatTokens} from "../../process-summary";
import {useAgentText} from "../host";

defineOptions({name: "AgentUsageCard"});

const props = withDefaults(defineProps<{
    title: string;
    /** `input` 只含没命中缓存的部分。 */
    usage: {readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number};
    cost: number | null;
    currency: "USD" | "CNY";
    /** 不要外框与底色：已经在浮层里。 */
    bare?: boolean;
}>(), {bare: false});

const {t, locale} = useAgentText();

const input = computed(() => props.usage.input + props.usage.cacheRead + props.usage.cacheWrite);
const total = computed(() => input.value + props.usage.output);
/** 命中率按全部输入算，与状态栏的“缓存 62%”同一个口径。 */
const hit = computed(() => (input.value === 0 ? null : `${String(Math.round((props.usage.cacheRead / input.value) * 100))}%`));
const cells = computed(() => [
    {id: "cacheRead", label: t("usage.cacheRead"), value: props.usage.cacheRead},
    {id: "input", label: t("usage.input"), value: props.usage.input},
    ...(props.usage.cacheWrite > 0 ? [{id: "cacheWrite", label: t("usage.cacheWrite"), value: props.usage.cacheWrite}] : []),
    {id: "output", label: t("usage.output"), value: props.usage.output},
]);
const segments = computed(() => cells.value.filter((cell) => cell.value > 0).map((cell) => ({id: cell.id, grow: cell.value})));
/** 折叠时写约数，这里写到小数点后六位：一次几厘的请求也看得出差别。 */
const exactCost = computed(() => (props.cost === null ? t("usage.unpriced") : `${props.currency === "CNY" ? "¥" : "$"}${props.cost === 0 ? "0" : props.cost.toFixed(6).replace(/0+$/u, "").replace(/\.$/u, "")}`));
const full = (value: number): string => new Intl.NumberFormat(locale.value).format(value);
</script>

<template>
    <div class="acv-usage-card" :class="{'is-bare': props.bare}" data-usage-card>
        <p class="acv-usage-card__top">
            <span class="acv-usage-card__title">{{ props.title }}</span>
            <span v-if="hit !== null" class="acv-usage-card__hit" data-usage-hit>{{ t("usage.hit", {percent: hit}) }}</span>
            <span class="acv-usage-card__total">{{ t("usage.total", {value: formatTokens(total)}) }}</span>
        </p>
        <div class="acv-usage-card__bar" aria-hidden="true">
            <span v-for="segment in segments" :key="segment.id" :data-part="segment.id" :style="{flexGrow: segment.grow}" />
        </div>
        <dl class="acv-usage-card__grid">
            <div v-for="cell in cells" :key="cell.id" :data-usage-cell="cell.id">
                <dt><span class="acv-usage-card__dot" :data-part="cell.id" aria-hidden="true" />{{ cell.label }}</dt>
                <dd :title="full(cell.value)">{{ formatTokens(cell.value) }}</dd>
            </div>
            <div data-usage-cell="cost">
                <dt>{{ t("usage.cost") }}</dt>
                <dd>{{ exactCost }}</dd>
            </div>
        </dl>
    </div>
</template>

<style scoped>
.acv-usage-card {
    container-type: inline-size;
    padding: 9px 11px 10px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--border-color) 88%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 58%, var(--panel-surface));
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.acv-usage-card.is-bare {
    padding: 0;
    border: 0;
    background: transparent;
}

.acv-usage-card__top {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 7px;
    white-space: nowrap;
}

.acv-usage-card__title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.acv-usage-card__hit {
    padding: 1px 5px;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    color: var(--accent-text);
}

.acv-usage-card__total {
    margin-left: auto;
    color: var(--text-muted);
}

.acv-usage-card__bar {
    display: flex;
    height: 4px;
    gap: 2px;
    margin-bottom: 9px;
}

.acv-usage-card__bar > span {
    min-width: 3px;
    flex: 0 1 0;
    border-radius: var(--radius-pill);
}

.acv-usage-card__dot {
    display: inline-block;
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
}

.acv-usage-card [data-part="cacheRead"] {
    background: var(--accent-main);
}

.acv-usage-card [data-part="input"] {
    background: color-mix(in srgb, var(--text-secondary) 55%, transparent);
}

.acv-usage-card [data-part="cacheWrite"] {
    background: color-mix(in srgb, var(--accent-main) 42%, var(--panel-surface));
}

.acv-usage-card [data-part="output"] {
    background: var(--status-warning);
}

.acv-usage-card__grid {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 7px 10px;
    margin: 0;
}

.acv-usage-card dt {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--text-muted);
    white-space: nowrap;
}

.acv-usage-card dd {
    margin: 2px 0 0;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

@container (max-width: 330px) {
    .acv-usage-card__grid {
        grid-auto-flow: row;
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
</style>
