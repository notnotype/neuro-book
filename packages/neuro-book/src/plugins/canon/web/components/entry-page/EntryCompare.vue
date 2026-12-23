<script setup lang="ts">
/** 双章对比的表（同名 .md，docs/specs/canon/author-ui.md 的“双章对比”）：受控、只读，行在 `entry-compare.ts` 里写好。 */
import {computed, useTemplateRef, watch} from "vue";

import {Button, Select, Switch} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {CompareAnchors, CompareGroup, CompareRow} from "../../entry-compare";
import {INITIAL_POSITION} from "../../positions";
import {useCanonText} from "../../text";
import {addressKey} from "../text/entry-text";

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
}>();

const text = useCanonText();
const options = computed(() => props.places.map((place) => ({...place})));
const labelOf = (value: string): string => props.places.find((place) => place.value === value)?.label ?? "";
const groups = computed(() => (props.result?.groups ?? []).map((group) => ({...group, rows: props.onlyChanged ? group.rows.filter((row) => row.changed) : group.rows})).filter((group) => group.rows.length > 0));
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
                    <Select size="sm" width="11rem" :aria-label="text('compare.base')" :options="options" :model-value="props.anchors.base" data-compare-base @update:model-value="(value: string) => emit('choose', {base: value})" />
                </label>
                <span class="i-lucide-arrow-right size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true"></span>
                <label class="entry-compare__anchor">
                    <span class="entry-compare__dot entry-compare__dot--target" aria-hidden="true"></span><span class="entry-compare__side">{{ text("compare.target") }}</span>
                    <Select size="sm" width="11rem" :aria-label="text('compare.target')" :options="options" :model-value="props.anchors.target" data-compare-target @update:model-value="(value: string) => emit('choose', {target: value})" />
                </label>
            </div>
            <div class="entry-compare__tools">
                <Button size="sm" variant="ghost" :disabled="props.anchors.base === INITIAL_POSITION" data-compare-from-start @click="emit('choose', {base: INITIAL_POSITION})">{{ text("compare.fromStart") }}</Button>
                <Button size="sm" variant="ghost" :disabled="props.latestBase === null || props.latestBase === props.anchors.base" data-compare-latest @click="props.latestBase !== null && emit('choose', {base: props.latestBase})">{{ text("compare.latest") }}</Button>
                <Switch size="sm" label-position="start" label-tone="secondary" :label="text('compare.onlyChanged')" :model-value="props.onlyChanged" data-compare-only @update:model-value="(value: boolean) => emit('update:onlyChanged', value)" />
            </div>
        </div>

        <div v-if="props.failed" class="entry-compare__state" role="alert">
            <p class="m-0">{{ text("world.failed") }}</p>
            <Button size="sm" variant="secondary" @click="emit('retry')">{{ text("world.retry") }}</Button>
        </div>
        <p v-else-if="props.result === null" class="entry-compare__state" role="status" aria-busy="true">{{ text("entries.loading") }}</p>
        <template v-else>
            <p class="entry-compare__sum" role="status" data-compare-sum>{{ text("compare.sum", {changed: props.result.changed, total: props.result.total}) }}<template v-if="props.result.textChanged"> · {{ text("compare.textChanged") }}</template></p>
            <div ref="table">
                <div v-if="groups.length === 0" class="entry-compare__state" data-compare-none>
                    <p class="m-0">{{ text("compare.none") }}</p>
                    <Button size="sm" variant="secondary" @click="emit('update:onlyChanged', false)">{{ text("compare.showAll") }}</Button>
                </div>
                <table v-else class="entry-compare__table">
                    <thead>
                        <tr>
                            <th scope="col">{{ text("compare.item") }}</th>
                            <th scope="col"><span class="entry-compare__dot" aria-hidden="true"></span>{{ labelOf(props.anchors.base) }}</th>
                            <th scope="col"><span class="entry-compare__dot entry-compare__dot--target" aria-hidden="true"></span>{{ labelOf(props.anchors.target) }}</th>
                            <th scope="col" class="entry-compare__note">{{ text("compare.difference") }}</th>
                        </tr>
                    </thead>
                    <tbody v-for="group in groups" :key="group.namespace" :data-compare-group="group.namespace">
                        <tr class="entry-compare__group">
                            <th scope="rowgroup" colspan="4"><span class="entry-compare__group-name">{{ group.label }}</span><span v-if="group.changed > 0" class="entry-compare__group-count">{{ text("compare.groupChanged", {count: group.changed}) }}</span></th>
                        </tr>
                        <tr v-for="row in group.rows" :key="row.path" class="entry-compare__row" :data-changed="row.changed ? '' : undefined" :data-compare-row="row.path">
                            <th scope="row">{{ row.label }}</th>
                            <td class="entry-compare__before" :data-empty="row.before.empty ? '' : undefined">
                                <ul v-if="row.before.items" class="entry-compare__items">
                                    <li v-for="(item, index) in row.before.items" :key="index" :data-mark="item.mark"><del v-if="item.mark === 'gone'">{{ item.text }}</del><template v-else>{{ item.text }}</template></li>
                                </ul>
                                <template v-else>{{ row.before.text }}</template>
                            </td>
                            <td class="entry-compare__after" :data-empty="row.after.empty ? '' : undefined">
                                <component :is="traceable(row, group.namespace) ? 'button' : 'div'" :type="traceable(row, group.namespace) ? 'button' : undefined" :class="traceable(row, group.namespace) ? 'entry-compare__value nb-ui-focus-ring' : ''" :title="traceable(row, group.namespace) ? text('compare.trace', {label: row.label}) : undefined" :data-value="traceable(row, group.namespace) ? address(row) : undefined" @click="traceable(row, group.namespace) && emit('value', address(row))">
                                    <span v-if="row.after.items" class="entry-compare__items">
                                        <span v-for="(item, index) in row.after.items" :key="index" :data-mark="item.mark"><ins v-if="item.mark === 'added'">{{ item.text }}</ins><template v-else>{{ item.text }}</template></span>
                                    </span>
                                    <template v-else>{{ row.after.text }}</template>
                                </component>
                            </td>
                            <td class="entry-compare__note" :data-trend="row.trend">{{ row.note }}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </template>
    </div>
</template>

<style scoped>
.entry-compare {
    container-type: inline-size;
    color: var(--text-main);
}

.entry-compare__bar,
.entry-compare__anchors,
.entry-compare__tools,
.entry-compare__anchor {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.entry-compare__bar {
    justify-content: space-between;
    gap: var(--space-3) var(--space-5);
}

.entry-compare__anchor {
    flex-wrap: nowrap;
    font-size: var(--text-xs);
}

.entry-compare__side {
    color: var(--text-secondary);
}

.entry-compare__dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    flex: none;
    border-radius: var(--radius-pill);
    background: var(--text-main);
}

.entry-compare__dot--target {
    background: var(--accent-main);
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

.entry-compare__sum {
    margin: 16px 0 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.entry-compare__table {
    width: 100%;
    margin-top: var(--space-4);
    border-collapse: collapse;
    font-size: var(--text-sm);
    line-height: 1.6;
    table-layout: fixed;
}

.entry-compare__table th,
.entry-compare__table td {
    padding: 9px 12px 9px 0;
    font-weight: inherit;
    overflow-wrap: anywhere;
    text-align: left;
    vertical-align: top;
}

.entry-compare__table th:first-child {
    width: 19%;
}

.entry-compare__table thead th {
    padding-block: 7px;
    border-bottom: var(--border-w) solid var(--border-strong);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.entry-compare__table thead .entry-compare__dot {
    margin-right: 6px;
}

.entry-compare__table .entry-compare__note {
    width: 17%;
    padding-right: 0;
    text-align: right;
}

.entry-compare__group th {
    padding-top: 20px;
    padding-bottom: 5px;
}

.entry-compare__group-name {
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: var(--weight-strong);
}

.entry-compare__group-count {
    margin-left: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.entry-compare__row {
    border-top: var(--border-w) solid var(--divider);
}

.entry-compare__row > th {
    color: var(--text-secondary);
}

.entry-compare__before {
    color: var(--text-muted);
}

.entry-compare__row td[data-empty] {
    color: var(--text-muted);
}

.entry-compare__row td.entry-compare__note {
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: calc(var(--text-sm) * 1.6);
}

.entry-compare__row td.entry-compare__note[data-trend="down"] {
    color: var(--status-danger);
}

/* 值就是按钮：浅底用负外边距，悬停不挪字。 */
.entry-compare__value {
    margin: -3px -7px;
    padding: 3px 7px;
    border-radius: var(--radius-control);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.entry-compare__value:hover {
    background: var(--bg-hover);
}

.entry-compare__items {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}

.entry-compare__items > [data-mark="added"],
.entry-compare__items > [data-mark="changed"] {
    position: relative;
    padding-left: 14px;
}

.entry-compare__items > [data-mark="added"]::before {
    content: "+";
    position: absolute;
    left: 1px;
    color: var(--accent-text);
}

.entry-compare__items > [data-mark="changed"]::before {
    content: "";
    position: absolute;
    left: 2px;
    top: calc(0.8em - 2.5px);
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
}

.entry-compare__items ins {
    text-decoration: none;
}

/* 放不下四列：一行排成上下两段，项目与差别在上，两侧的值各占一行。表格的语义由 `display` 改掉以后仍靠 th、td 的内容读得懂。 */
@container (max-width: 620px) {
    .entry-compare__table thead {
        display: none;
    }

    .entry-compare__row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 2px 12px;
        padding-block: 9px;
    }

    .entry-compare__group,
    .entry-compare__table .entry-compare__group th {
        display: block;
        width: auto;
    }

    .entry-compare__table .entry-compare__row > th,
    .entry-compare__table .entry-compare__row > td {
        width: auto;
        padding: 0;
    }

    .entry-compare__table .entry-compare__row > .entry-compare__note {
        grid-column: 2;
        grid-row: 1;
    }

    .entry-compare__before,
    .entry-compare__after {
        position: relative;
        grid-column: 1 / -1;
    }

    .entry-compare__table .entry-compare__row > .entry-compare__before,
    .entry-compare__table .entry-compare__row > .entry-compare__after {
        padding-left: 24px;
    }

    .entry-compare__before::before,
    .entry-compare__after::before {
        content: "";
        position: absolute;
        left: 2px;
        top: calc(0.8em - 4px);
        width: 8px;
        height: 8px;
        border-radius: var(--radius-pill);
        background: var(--text-main);
    }

    .entry-compare__after::before {
        background: var(--accent-main);
    }
}
</style>
