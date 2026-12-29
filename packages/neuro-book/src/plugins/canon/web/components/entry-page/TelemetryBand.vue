<script setup lang="ts">
/** 页头下沿的仪带（同名 .md，docs/specs/canon/author-ui.md 输出 6、65）：几格由 `telemetry.ts` 从模块数据里挑好；对比时叠上基准那一侧。 */
import {computed} from "vue";

import type {TelemetryCell, TelemetryChange} from "../../telemetry";
import {useCanonText} from "../../text";
import "../../sheet-tone.css";

const props = withDefaults(defineProps<{
    cells: readonly TelemetryCell[];
    /** 双章对比时各格与基准的差别，按格的 `key`；不在对比时为空。 */
    changes?: Readonly<Record<string, TelemetryChange>>;
    /** 抽屉里开着的字段（完整路径）；那一格描出来。 */
    open?: string | null;
}>(), {changes: () => ({}), open: null});
const emit = defineEmits<{
    /** 点了一格：`path` 是它的字段。 */
    (event: "pick", path: string): void;
}>();

const text = useCanonText();
/** 一个次数点：现在亮着的里，超出基准的是新得的；现在暗着、基准亮着的是用掉的。 */
const pipState = (cell: TelemetryCell, change: TelemetryChange | undefined, index: number): "filled" | "gained" | "lost" | "empty" => {
    if (index < cell.filled) return change !== undefined && index >= change.filled ? "gained" : "filled";
    return change !== undefined && index < change.filled ? "lost" : "empty";
};
const items = computed(() => props.cells.map((cell) => ({cell, change: props.changes[cell.key]})));
const percent = (ratio: number | null): string => `${String((ratio ?? 0) * 100)}%`;
const spoken = (cell: TelemetryCell, change: TelemetryChange | undefined): string => [cell.label, [cell.value, cell.suffix].filter((part) => part !== "").join(" "), change === undefined ? "" : text("telemetry.was", {value: change.before}), cell.sub].filter((part) => part !== "").join("，");
</script>

<template>
    <div class="telemetry">
        <div class="telemetry__grid" :style="{'--telemetry-columns': String(Math.max(1, items.length))}" role="group" :aria-label="text('telemetry.label')" data-telemetry>
            <component
                :is="cell.path === null ? 'div' : 'button'"
                v-for="{cell, change} in items"
                :key="cell.key"
                :type="cell.path === null ? undefined : 'button'"
                class="telemetry__cell"
                :class="cell.path === null ? '' : 'telemetry__cell--active nb-ui-focus-ring-inset'"
                :role="cell.path === null ? 'group' : undefined"
                :aria-label="spoken(cell, change)"
                :title="cell.kind === 'text' ? cell.value : undefined"
                :data-telemetry-cell="cell.path ?? cell.key"
                :data-telemetry-kind="cell.kind"
                :data-open="cell.path !== null && cell.path === props.open ? '' : undefined"
                :data-changed="change === undefined ? undefined : ''"
                @click="cell.path !== null && emit('pick', cell.path)"
            >
                <span class="telemetry__head">
                    <span class="truncate">{{ cell.label }}</span>
                    <span v-if="change !== undefined && change.delta !== ''" class="telemetry__delta" :data-trend="change.trend">{{ change.delta }}</span>
                </span>
                <span v-if="cell.kind === 'text'" class="telemetry__sentence"><del v-if="change !== undefined" class="telemetry__was">{{ change.before }}</del><span class="telemetry__words">{{ cell.value }}</span></span>
                <span v-else class="telemetry__figure">
                    <template v-if="change !== undefined"><del class="telemetry__was">{{ change.before }}</del><span class="i-lucide-arrow-right size-3 shrink-0 self-center text-[var(--text-muted)]" aria-hidden="true" /></template>
                    <span class="telemetry__number">{{ cell.value }}</span><span v-if="cell.suffix !== ''" class="telemetry__suffix">{{ cell.suffix }}</span>
                </span>
                <span v-if="cell.kind === 'gauge'" class="telemetry__foot" aria-hidden="true">
                    <span class="telemetry__bar" data-stat-bar>
                        <span v-if="change !== undefined && change.ratio !== null" class="telemetry__ghost" :style="{width: percent(change.ratio)}" data-ghost />
                        <span class="telemetry__fill" :style="{width: percent(cell.ratio)}" />
                        <span class="telemetry__ticks"><i /><i /><i /><i /></span>
                    </span>
                </span>
                <span v-else-if="cell.kind === 'pips'" class="telemetry__foot telemetry__pips" aria-hidden="true">
                    <span v-for="index in cell.total" :key="index" class="telemetry__pip" :data-pip="pipState(cell, change, index - 1)" />
                </span>
                <span v-else class="telemetry__foot telemetry__sub" :title="cell.sub === '' ? undefined : cell.sub">{{ cell.sub }}</span>
            </component>
        </div>
    </div>
</template>

<style scoped>
.telemetry {
    container-type: inline-size;
}
.telemetry__grid {
    display: grid;
    grid-template-columns: repeat(var(--telemetry-columns), minmax(0, 1fr));
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 78%, transparent);
    border-radius: var(--radius-panel);
    background: var(--canon-inset-bg);
    padding: 8px 4px;
}
.telemetry__cell {
    position: relative;
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 3px;
    border-radius: 8px;
    padding: 4px 14px;
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
.telemetry__cell--active:hover {
    background: var(--canon-folio-bg);
}
.telemetry__cell[data-open] {
    background: var(--canon-folio-bg);
    box-shadow: inset 0 0 0 1px var(--border-accent);
}
/* 格与格之间一条竖发丝线，上下留边，不顶到外框。 */
.telemetry__cell + .telemetry__cell::before {
    content: "";
    position: absolute;
    top: 6px;
    bottom: 6px;
    left: 0;
    width: 1px;
    background: var(--divider);
}
.telemetry__head {
    display: flex;
    min-height: 17px;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 17px;
}
.telemetry__delta {
    flex-shrink: 0;
    border-radius: 5px;
    background: var(--status-success-bg);
    padding: 0 6px;
    color: var(--status-success);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
}
.telemetry__delta[data-trend="down"] {
    background: var(--status-danger-bg);
    color: var(--status-danger);
}
.telemetry__figure {
    display: flex;
    min-height: 28px;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 5px;
}
.telemetry__number {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    font-variant-numeric: tabular-nums lining-nums;
    line-height: 28px;
}
.telemetry__suffix {
    color: var(--text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}
.telemetry__was {
    color: var(--status-danger);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    text-decoration-color: color-mix(in srgb, var(--status-danger) 55%, transparent);
}
.telemetry__sentence {
    display: flex;
    min-height: 28px;
    flex-direction: column;
    justify-content: center;
    color: var(--text-main);
    font-size: 14px;
    font-weight: var(--weight-strong);
    line-height: 20px;
}
.telemetry__sentence .telemetry__was {
    overflow: hidden;
    font-weight: var(--weight-normal);
    text-overflow: ellipsis;
    white-space: nowrap;
}
.telemetry__words {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}
.telemetry__foot {
    display: flex;
    min-height: 17px;
    align-items: center;
}
.telemetry__sub {
    display: block;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 17px;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.telemetry__bar {
    position: relative;
    width: 100%;
    height: 7px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 12%, transparent);
}
.telemetry__ghost,
.telemetry__fill {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: var(--radius-pill);
    transition: width var(--motion-base) var(--ease-layout);
}
/* 幽灵条在实条下面：变小时露出用掉的那一段，变大时被实条盖住。 */
.telemetry__ghost {
    background: color-mix(in srgb, var(--status-danger) 34%, transparent);
}
.telemetry__fill {
    background: var(--status-warning);
}
.telemetry__ticks {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
}
.telemetry__ticks > i + i {
    box-shadow: -1px 0 0 var(--canon-inset-bg);
}
.telemetry__pips {
    gap: 7px;
    padding-left: 2px;
}
.telemetry__pip {
    width: 9px;
    height: 9px;
    flex-shrink: 0;
    border: 1.5px solid var(--status-warning-border);
    border-radius: 2px;
    transform: rotate(45deg);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}
.telemetry__pip[data-pip="filled"] {
    border-color: var(--status-warning);
    background: var(--status-warning);
}
.telemetry__pip[data-pip="gained"] {
    border-color: var(--status-success);
    background: var(--status-success);
}
.telemetry__pip[data-pip="lost"] {
    border-color: var(--status-danger);
}
/* 窄：两列排开，行间一条横发丝线，两端留边、不拐弯；单数格时最后一格占满一行。 */
@container (max-width: 520px) {
    .telemetry__grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        row-gap: 13px;
        padding-block: 10px;
    }
    .telemetry__cell:nth-child(odd)::before {
        display: none;
    }
    .telemetry__cell:last-child:nth-child(odd) {
        grid-column: 1 / -1;
    }
    .telemetry__cell:nth-child(n + 3)::after {
        content: "";
        position: absolute;
        top: -7px;
        right: 11px;
        left: 11px;
        height: 1px;
        background: var(--divider);
    }
}
@media (prefers-reduced-motion: reduce) {
    .telemetry__ghost,
    .telemetry__fill {
        transition: none;
    }
}
</style>
