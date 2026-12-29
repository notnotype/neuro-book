<script setup lang="ts">
/**
 * 原地的双章对比（同名 .md，docs/specs/canon/author-ui.md 输出 65）：同一张两栏的档案，每一项写成“旧值 → 新值”。受控、只读，行在
 * `entry-compare.ts` 里写好。
 */
import {computed, useTemplateRef, watch} from "vue";

import {Button, Select, Switch} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {CompareAnchors, CompareGroup, CompareRow} from "../../entry-compare";
import {INITIAL_POSITION} from "../../positions";
import {useCanonText} from "../../text";
import "../../sheet-tone.css";
import {addressKey} from "../text/entry-text";
import {overviewSides} from "./overview-columns";

const props = defineProps<{
    entry: string;
    anchors: CompareAnchors;
    places: readonly {readonly value: string; readonly label: string}[];
    /** “最近一次变动”的基准；与现在的对照之间没有变动过时为 null。 */
    latestBase: string | null;
    result: {readonly groups: readonly CompareGroup[]; readonly changed: number; readonly total: number; readonly textChanged: boolean} | null;
    onlyChanged: boolean;
    failed: boolean;
}>();
const emit = defineEmits<{
    (event: "choose", next: Partial<CompareAnchors>): void;
    (event: "update:onlyChanged", value: boolean): void;
    (event: "value", address: string): void;
    (event: "retry"): void;
    /** 退出对比。 */
    (event: "exit"): void;
}>();

const text = useCanonText();
const options = computed(() => props.places.map((place) => ({...place})));
const groups = computed(() => (props.result?.groups ?? []).map((group) => ({...group, rows: props.onlyChanged ? group.rows.filter((row) => row.changed) : group.rows})).filter((group) => group.rows.length > 0));
const columns = computed(() => overviewSides(groups.value));
/** 模块名的头一个字，同总览的方印。 */
const seal = (label: string): string => [...label][0] ?? "";
/** 能追来历的格：模块里的字段，并且对照那一侧有这个字段。 */
const traceable = (row: CompareRow, namespace: string): boolean => namespace !== "" && !row.after.empty;
const address = (row: CompareRow): string => addressKey({entry: props.entry, path: row.path});

const table = useTemplateRef<HTMLElement>("table");
watch(() => [props.anchors.base, props.anchors.target, props.onlyChanged].join("|"), () => {
    if (table.value !== null) playContentEnter(table.value);
}, {flush: "post"});
</script>

<template>
    <div class="entry-compare" data-entry-compare>
        <div class="entry-compare__bar">
            <div class="entry-compare__anchors">
                <label class="entry-compare__anchor">
                    <span class="entry-compare__dot" aria-hidden="true"></span><span class="entry-compare__side">{{ text("compare.base") }}</span>
                    <Select size="sm" width="10rem" :aria-label="text('compare.base')" :options="options" :model-value="props.anchors.base" data-compare-base @update:model-value="(value: string) => emit('choose', {base: value})" />
                </label>
                <span class="i-lucide-arrow-right size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true"></span>
                <label class="entry-compare__anchor">
                    <span class="entry-compare__dot entry-compare__dot--target" aria-hidden="true"></span><span class="entry-compare__side">{{ text("compare.target") }}</span>
                    <Select size="sm" width="10rem" :aria-label="text('compare.target')" :options="options" :model-value="props.anchors.target" data-compare-target @update:model-value="(value: string) => emit('choose', {target: value})" />
                </label>
            </div>
            <div class="entry-compare__tools">
                <Button size="sm" variant="ghost" :disabled="props.anchors.base === INITIAL_POSITION" data-compare-from-start @click="emit('choose', {base: INITIAL_POSITION})">{{ text("compare.fromStart") }}</Button>
                <Button size="sm" variant="ghost" :disabled="props.latestBase === null || props.latestBase === props.anchors.base" data-compare-latest @click="props.latestBase !== null && emit('choose', {base: props.latestBase})">{{ text("compare.latest") }}</Button>
                <Button size="sm" variant="ghost" data-compare-exit @click="emit('exit')">{{ text("compare.exit") }}</Button>
            </div>
            <div class="entry-compare__status">
                <p v-if="props.result !== null" class="entry-compare__sum" role="status" data-compare-sum>{{ text("compare.sum", {changed: props.result.changed, total: props.result.total}) }}<template v-if="props.result.textChanged"> · {{ text("compare.textChanged") }}</template></p>
                <Switch size="sm" label-position="start" label-tone="secondary" :label="text('compare.onlyChanged')" :model-value="props.onlyChanged" data-compare-only @update:model-value="(value: boolean) => emit('update:onlyChanged', value)" />
            </div>
        </div>

        <div v-if="props.failed" class="entry-compare__state" role="alert">
            <p class="m-0">{{ text("world.failed") }}</p>
            <Button size="sm" variant="secondary" @click="emit('retry')">{{ text("world.retry") }}</Button>
        </div>
        <p v-else-if="props.result === null" class="entry-compare__state" role="status" aria-busy="true">{{ text("entries.loading") }}</p>
        <template v-else>
            <div ref="table">
                <div v-if="groups.length === 0" class="entry-compare__state" data-compare-none>
                    <p class="m-0">{{ text("compare.none") }}</p>
                    <Button size="sm" variant="secondary" @click="emit('update:onlyChanged', false)">{{ text("compare.showAll") }}</Button>
                </div>
                <div v-else class="entry-compare__sheet" :data-columns="columns.length">
                    <div v-for="(column, index) in columns" :key="index" class="entry-compare__column">
                        <section v-for="group in column" :key="group.namespace" class="entry-compare__group" :aria-label="group.label" :data-compare-group="group.namespace">
                            <header class="entry-compare__group-head">
                                <span class="entry-compare__seal" aria-hidden="true">{{ seal(group.label) }}</span>
                                <h2 class="entry-compare__group-name">{{ group.label }}</h2>
                                <span v-if="group.changed > 0" class="entry-compare__group-count">{{ text("compare.groupChanged", {count: group.changed}) }}</span>
                            </header>
                            <dl class="entry-compare__rows">
                                <div v-for="row in group.rows" :key="row.path" class="entry-compare__row" :data-changed="row.changed ? '' : undefined" :data-compare-row="row.path">
                                    <dt>{{ row.label }}<span v-if="row.note !== ''" class="entry-compare__note" :data-trend="row.trend">{{ row.note }}</span></dt>
                                    <dd class="entry-compare__pair">
                                        <!-- 没变的只写一次；变了的先写旧值（划掉），再写新值。 -->
                                        <template v-if="row.changed">
                                            <span class="entry-compare__before" :data-empty="row.before.empty ? '' : undefined">
                                                <span class="sr-only">{{ text("compare.base") }}</span>
                                                <span v-if="row.before.items" class="entry-compare__items">
                                                    <span v-for="(item, at) in row.before.items" :key="at" :data-mark="item.mark"><del v-if="item.mark === 'gone'">{{ item.text }}</del><template v-else>{{ item.text }}</template></span>
                                                </span>
                                                <del v-else>{{ row.before.text }}</del>
                                            </span>
                                            <span class="i-lucide-arrow-right entry-compare__arrow" aria-hidden="true" />
                                        </template>
                                        <span class="entry-compare__after" :data-empty="row.after.empty ? '' : undefined">
                                            <span v-if="row.changed" class="sr-only">{{ text("compare.target") }}</span>
                                            <component :is="traceable(row, group.namespace) ? 'button' : 'span'" :type="traceable(row, group.namespace) ? 'button' : undefined" :class="traceable(row, group.namespace) ? 'entry-compare__value nb-ui-focus-ring' : ''" :title="traceable(row, group.namespace) ? text('compare.trace', {label: row.label}) : undefined" :data-value="traceable(row, group.namespace) ? address(row) : undefined" @click="traceable(row, group.namespace) && emit('value', address(row))">
                                                <span v-if="row.after.items" class="entry-compare__items">
                                                    <span v-for="(item, at) in row.after.items" :key="at" :data-mark="item.mark"><ins v-if="item.mark === 'added'">{{ item.text }}</ins><template v-else>{{ item.text }}</template></span>
                                                </span>
                                                <template v-else>{{ row.after.text }}</template>
                                            </component>
                                        </span>
                                    </dd>
                                </div>
                            </dl>
                        </section>
                    </div>
                </div>
            </div>
        </template>
    </div>
</template>

<style scoped>
.entry-compare {
    container-type: inline-size;
    color: var(--text-main);
}
.entry-compare__bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    border: var(--border-w) solid var(--border-accent);
    border-radius: var(--radius-panel);
    background: var(--accent-bg);
    padding: 10px 14px;
}
.entry-compare__anchors,
.entry-compare__tools,
.entry-compare__anchor {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
}
.entry-compare__anchor {
    flex-wrap: nowrap;
    font-size: var(--text-xs);
}
.entry-compare__side {
    color: var(--text-secondary);
    white-space: nowrap;
}
.entry-compare__dot {
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: var(--radius-pill);
    background: var(--text-main);
}
.entry-compare__dot--target {
    background: var(--accent-main);
}
.entry-compare__status {
    display: flex;
    flex: 1 0 100%;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 16px;
}
.entry-compare__sum {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}
.entry-compare__state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-4);
    margin: 18px 0 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
}
/* 与“全部模块”同一张两栏活页档案：同样的分栏、宣纸活页卡、方印与节头。 */
.entry-compare__sheet {
    display: grid;
    align-items: start;
    gap: 20px;
    margin-top: 18px;
}
.entry-compare__column {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 20px;
}
@container (min-width: 50rem) {
    .entry-compare__sheet[data-columns="2"] {
        grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
    }
}
.entry-compare__group {
    min-width: 0;
    border: var(--border-w) solid var(--canon-folio-border);
    border-radius: calc(var(--radius-panel) + 2px);
    background: var(--canon-folio-bg);
    box-shadow: var(--canon-folio-shadow);
    padding: 14px 20px 18px;
}
.entry-compare__group-head {
    display: flex;
    min-height: 36px;
    align-items: center;
    gap: 9px;
    border-bottom: var(--border-w) solid var(--divider);
    padding-bottom: 10px;
}
.entry-compare__seal {
    display: inline-flex;
    width: 24px;
    height: 24px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border: var(--border-w) solid var(--border-accent);
    border-radius: 6px;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
}
.entry-compare__group-name {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 700;
}
.entry-compare__group-count {
    color: var(--text-muted);
    font-size: var(--text-xs);
}
.entry-compare__rows {
    margin: 0;
}
.entry-compare__row {
    display: grid;
    align-items: baseline;
    border-bottom: var(--border-w) solid var(--divider);
    grid-template-columns: 7.5rem minmax(0, 1fr);
    gap: 4px 12px;
    padding-block: 8px;
    font-size: var(--text-sm);
    line-height: 1.6;
}
.entry-compare__row dt {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    color: var(--text-secondary);
}
.entry-compare__pair {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    margin: 0;
    overflow-wrap: anywhere;
}
.entry-compare__before,
.entry-compare__after {
    min-width: 0;
    max-width: 100%;
}
/* 变了的：旧值朱红划掉，新值苔绿；各是一块浅底，长的一段折行也认得出哪边是哪边。 */
.entry-compare__row[data-changed] .entry-compare__before {
    border-radius: 5px;
    background: var(--status-danger-bg);
    padding: 0 7px;
    color: var(--status-danger);
}
.entry-compare__row[data-changed] .entry-compare__before[data-empty] {
    background: transparent;
    padding: 0;
    color: var(--text-muted);
}
.entry-compare__before[data-empty] del {
    text-decoration: none;
}
.entry-compare__arrow {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    align-self: center;
    color: var(--text-muted);
}
.entry-compare__row[data-changed] .entry-compare__after {
    border-radius: 5px;
    background: var(--status-success-bg);
    color: var(--status-success);
    font-weight: var(--weight-medium);
}
.entry-compare__row[data-changed] .entry-compare__after > :not(.sr-only) {
    display: block;
    padding: 0 7px;
}
.entry-compare__after[data-empty],
.entry-compare__row[data-changed] .entry-compare__after[data-empty] {
    background: transparent;
    color: var(--text-muted);
}
.entry-compare__note {
    border-radius: 5px;
    background: var(--status-success-bg);
    padding: 0 6px;
    color: var(--status-success);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.entry-compare__note[data-trend="down"] {
    background: var(--status-danger-bg);
    color: var(--status-danger);
}
.entry-compare__note[data-trend="none"] {
    background: transparent;
    padding: 0;
    color: var(--text-muted);
}
.entry-compare__value {
    border-radius: 5px;
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
.entry-compare__value:hover {
    background: color-mix(in srgb, currentColor 9%, transparent);
}
.entry-compare__items {
    display: flex;
    flex-direction: column;
}
.entry-compare__items > [data-mark="same"] {
    color: var(--text-secondary);
    font-weight: var(--weight-normal);
}
.entry-compare__items ins {
    text-decoration: none;
}
.entry-compare__items > [data-mark="added"]::before {
    content: "+ ";
}
@container (max-width: 30rem) {
    .entry-compare__row {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
