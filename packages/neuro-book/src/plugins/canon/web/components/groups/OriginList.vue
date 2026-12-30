<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {nextTick, useTemplateRef, watch} from "vue";

import type {OriginRow} from "../../rows";
import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    rows: readonly OriginRow[];
    /** 列表上方的一句，例如“存款是怎么来的”；不写时没有。 */
    caption?: string;
    /** 还有几步没读；大于 0 时末尾有“再显示更早的”。 */
    remaining?: number;
    loading?: boolean;
    failed?: boolean;
    /** 失败时服务给的说明；没有时不写。 */
    reason?: string;
}>(), {caption: "", remaining: 0, loading: false, failed: false, reason: ""});

const emit = defineEmits<{
    (event: "more"): void;
    (event: "retry"): void;
    (event: "change", id: string): void;
}>();

const text = useCanonText();

/**
 * 点“再显示更早的”以后焦点留在列表里（输出 11）：还有更早的时按钮还在，焦点留在它上面；读完最后一页按钮卸掉，焦点交给列表自己，
 * 不掉到 body（浮层里焦点没了，键盘用户就出不去也回不来）。
 */
const root = useTemplateRef<HTMLElement>("root");
let askedMore = false;
const more = (): void => {
    askedMore = true;
    emit("more");
};
watch(() => [props.remaining, props.loading] as const, ([remaining, loading]) => {
    if (!askedMore || loading) return;
    askedMore = false;
    // 等按钮真的卸掉以后再看焦点在哪（这里还在更新之前）。
    if (remaining === 0) void nextTick(() => {
        if (root.value?.contains(document.activeElement) !== true) root.value?.focus({preventScroll: true});
    });
});
</script>

<template>
    <div ref="root" class="min-w-0 text-[length:var(--text-sm)] outline-none" tabindex="-1" data-origin-list>
        <p v-if="props.caption !== ''" class="mb-1 font-semibold text-[var(--text-main)]">{{ props.caption }}</p>
        <p v-if="props.failed" role="alert" class="flex flex-wrap items-center gap-2 py-1 text-[var(--status-danger)]">
            {{ text("origin.failed") }}<span v-if="props.reason !== ''">{{ props.reason }}</span>
            <Button size="sm" variant="ghost" @click="emit('retry')">{{ text("world.retry") }}</Button>
        </p>
        <p v-if="props.loading && props.rows.length === 0" class="py-1 text-[var(--text-muted)]">{{ text("entries.loading") }}</p>
        <!--
            一步一段，左边一根竖轴、一步一颗珠子：第一行是位置、变化与结果，下面是发生了什么、原文、依据与“改这一笔”。初值没有位置：
            第一行左边写“最初”这一句。
        -->
        <ol v-else-if="props.rows.length > 0" class="origin-list__rows m-0 list-none p-0">
            <li v-for="row in props.rows" :key="row.key" class="origin-list__row" :data-first-step="row.where === '' ? '' : undefined" data-origin-row>
                <span class="origin-list__bead" aria-hidden="true" />
                <span class="origin-list__where" :class="row.where === '' ? 'text-[var(--text-main)]' : 'font-semibold text-[var(--text-main)]'">{{ row.where === "" ? row.what : row.where }}</span>
                <span class="origin-list__delta" :data-trend="row.delta === undefined ? undefined : row.delta.startsWith('−') ? 'down' : 'up'"><span v-if="row.delta !== undefined" class="sr-only">{{ text("origin.delta") }}</span>{{ row.delta ?? "" }}</span>
                <span class="origin-list__result" :class="row.check === 'mismatch' ? 'text-[var(--status-danger)]' : 'text-[var(--text-main)]'">
                    <span v-if="row.delta !== undefined" class="i-lucide-arrow-right mr-1 size-3 align-[-1px] text-[var(--text-muted)]" aria-hidden="true" />
                    <span v-if="row.result !== ''" class="sr-only">{{ text("origin.result") }}</span>{{ row.result }}
                </span>
                <span v-if="row.where !== '' || row.basis !== undefined" class="origin-list__what">
                    <span v-if="row.where !== ''" class="text-[var(--text-secondary)]">{{ row.what }}</span>
                    <span v-if="row.basis?.quote !== undefined" class="origin-list__quote">{{ row.basis.quote }}</span>
                    <span v-else-if="row.basis?.note !== undefined && row.basis.note !== ''" class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ row.basis.note }}</span>
                    <span v-if="row.basis !== undefined || row.change !== undefined" class="origin-list__tags">
                        <span v-if="row.basis !== undefined" class="origin-list__basis" :data-basis="row.basis.kind">{{ row.basis.label }}</span>
                        <Button v-if="row.change !== undefined" class="-ml-1" size="sm" variant="ghost" @click="emit('change', row.change)">{{ text("origin.editStep") }}</Button>
                    </span>
                </span>
            </li>
        </ol>
        <Button v-if="props.remaining > 0" class="mt-1" size="sm" variant="ghost" @click="more">{{ text("origin.more", {count: props.remaining}) }}</Button>
    </div>
</template>

<style scoped>
/* 列定在整张表上，每行用 subgrid 接过去：变化与结果按所有行里最宽的那格定宽，各行的数上下对齐；第一列是竖轴。 */
.origin-list__rows {
    display: grid;
    grid-template-columns: 11px minmax(4em, 1fr) auto auto;
    column-gap: 10px;
}
.origin-list__row {
    position: relative;
    display: grid;
    align-items: baseline;
    padding-block: 9px;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    row-gap: 3px;
}
.origin-list__row + .origin-list__row::after {
    content: "";
    position: absolute;
    top: 0;
    right: 0;
    left: 21px;
    height: 1px;
    background: var(--divider);
}
/*
 * 竖轴都用整数像素，缩放时不糊：珠子宽 11、中心在这一步第一行字的中线上（行距 20、上边距 9，珠顶 9 + 4 = 13）；连线宽 1、在珠子正中（左 5），
 * 从这颗珠子的下缘接到下一颗的上缘（下一步的珠顶同样是 13）。最后一步不画连线，两头不出头。
 */
.origin-list__bead {
    position: absolute;
    top: 13px;
    left: 0;
    width: 11px;
    height: 11px;
    border: 2px solid var(--accent-main);
    border-radius: var(--radius-pill);
    background: var(--panel-surface);
}
.origin-list__row:first-child:not([data-first-step]) .origin-list__bead {
    background: var(--accent-main);
    box-shadow: 0 0 0 3px var(--accent-bg);
}
.origin-list__row[data-first-step] .origin-list__bead {
    border-color: var(--border-strong);
}
.origin-list__row:not(:last-child)::before {
    content: "";
    position: absolute;
    top: 24px;
    bottom: -13px;
    left: 5px;
    width: 1px;
    background: var(--border-strong);
}
.origin-list__where {
    min-width: 0;
    grid-area: 1 / 2;
    line-height: 20px;
}
.origin-list__delta,
.origin-list__result {
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    text-align: right;
}
.origin-list__delta {
    grid-area: 1 / 3;
    font-weight: var(--weight-strong);
}
.origin-list__delta[data-trend] {
    justify-self: end;
    border-radius: var(--radius-pill);
    padding: 0 7px;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 19px;
}
.origin-list__delta[data-trend="up"] {
    background: var(--status-success-bg);
    color: var(--status-success);
}
.origin-list__delta[data-trend="down"] {
    background: var(--status-danger-bg);
    color: var(--status-danger);
}
.origin-list__result {
    min-width: 0;
    grid-area: 1 / 4;
    overflow-wrap: anywhere;
}
.origin-list__what {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 3px;
    grid-area: 2 / 2 / 3 / 5;
}
/* 原文是引文：楷体，不用斜体。 */
.origin-list__quote {
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: 15px;
    line-height: 1.6;
}
.origin-list__tags {
    display: flex;
    min-height: 28px;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}
.origin-list__basis {
    border-radius: 5px;
    background: var(--bg-subtle);
    padding: 2px 7px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}
.origin-list__basis[data-basis="estimate"] {
    background: var(--status-warning-bg);
    color: var(--status-warning);
}
</style>
