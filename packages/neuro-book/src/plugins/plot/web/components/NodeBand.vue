<script setup lang="ts">
/**
 * 伏笔账本的节点带（docs/specs/plot/author-ui.md 输出 10–11）：只画有节点的章，按章序；中间跳过的章收成一个省略格；每格写章号与一个字
 * （埋、应、误、部、收），写了的实心、打算写的虚线框；所选位置所在的章有标记。可选列出未排章计划节点与“+”按钮以触发锚定浮层编辑。
 */
import {computed} from "vue";

import type {AuthorLedgerNode, ScheduledLedgerNode, UnscheduledLedgerNode} from "../../core/author/ledger";
import type {Role} from "../../core/foreshadowing";
import type {ChapterIndex} from "../labels";
import {usePlotText} from "../text";

type SimpleNode = {readonly role: Role; readonly chapter: string; readonly written: boolean};

const props = withDefaults(defineProps<{
    nodes: readonly (ScheduledLedgerNode | SimpleNode)[];
    unscheduled?: readonly UnscheduledLedgerNode[];
    chapters: ChapterIndex;
    /** 所选位置所在章的序号（初值是 0）。 */
    now: number;
    /** 为真时节点与“+”按钮可点击，发 `select-node` / `add-node`。 */
    interactive?: boolean;
    /** 不可写原因提示（仅作用于“+”按钮提示；点击已有节点仍可查看/跳源）。 */
    addDisabled?: boolean;
    addTitle?: string;
}>(), {
    unscheduled: () => [],
    interactive: false,
    addDisabled: false,
    addTitle: undefined,
});

const emit = defineEmits<{
    (event: "select-node", node: AuthorLedgerNode, anchor: HTMLElement | null): void;
    (event: "add-node", anchor: HTMLElement | null): void;
}>();

const text = usePlotText();
const SHORT = {plant: "ledger.roleShort.plant", echo: "ledger.roleShort.echo", mislead: "ledger.roleShort.mislead", partial: "ledger.roleShort.partial", payoff: "ledger.roleShort.payoff"} as const;
const ROLE = {plant: "ledger.role.plant", echo: "ledger.role.echo", mislead: "ledger.role.mislead", partial: "ledger.role.partial", payoff: "ledger.role.payoff"} as const;
type Cell =
    | {readonly kind: "node"; readonly key: string; readonly index: number; readonly role: Role; readonly written: boolean; readonly raw: ScheduledLedgerNode | SimpleNode}
    | {readonly kind: "gap"; readonly key: string};

const isLedgerNode = (node: ScheduledLedgerNode | SimpleNode): node is ScheduledLedgerNode => "ownerId" in node;

const cells = computed<Cell[]>(() => {
    const nodes = props.nodes
        .flatMap((node) => {
            const index = props.chapters.get(node.chapter);
            return index === undefined ? [] : [{index, role: node.role, written: node.written, raw: node}];
        })
        .sort((a, b) => a.index - b.index || Number(b.written) - Number(a.written));
    const result: Cell[] = [];
    for (const [at, node] of nodes.entries()) {
        const before = nodes[at - 1];
        if (before !== undefined && node.index - before.index > 1) result.push({kind: "gap", key: `gap-${String(at)}`});
        result.push({kind: "node", key: `node-${String(at)}`, ...node});
    }
    return result;
});

const label = (cell: Extract<Cell, {kind: "node"}>): string =>
    text("ledger.nodeLabel", {chapter: text("chapter.of", {index: cell.index}), role: text(ROLE[cell.role]), state: text(cell.written ? "ledger.legendWritten" : "ledger.legendPlanned")});

const unscheduledLabel = (node: UnscheduledLedgerNode): string =>
    text("ledger.unscheduledNodeLabel", {role: text(ROLE[node.role])});
const anchorOf = (event: MouseEvent): HTMLElement | null => (event.currentTarget instanceof HTMLElement ? event.currentTarget : null);
const onNodeClick = (node: ScheduledLedgerNode | SimpleNode, event: MouseEvent): void => {
    if (!props.interactive || !isLedgerNode(node)) return;
    emit("select-node", node, anchorOf(event));
};
</script>

<template>
    <ol class="flex flex-wrap items-center gap-1 tabular-nums" :aria-label="text('ledger.columns.band')" data-node-band>
        <li v-for="cell in cells" :key="cell.key" class="flex items-center">
            <span v-if="cell.kind === 'gap'" class="px-0.5 text-[var(--text-muted)]" aria-hidden="true">…</span>
            <button
                v-else-if="props.interactive && isLedgerNode(cell.raw)"
                type="button"
                class="flex h-7 min-w-7 cursor-pointer flex-col items-center justify-center rounded-[var(--radius-control)] px-1 text-[length:var(--text-xs)] leading-none transition-opacity hover:opacity-85 nb-ui-focus-ring"
                :class="[cell.written ? 'bg-[var(--text-main)] text-[var(--panel-surface)]' : 'border border-dashed border-[var(--text-muted)] text-[var(--text-secondary)]', cell.index === props.now ? 'ring-2 ring-[var(--accent-main)]' : '']"
                :aria-label="label(cell)"
                :title="label(cell)"
                data-node
                :data-node-source="cell.raw.source"
                @click="onNodeClick(cell.raw, $event)"
            >
                <span>{{ text(SHORT[cell.role]) }}</span>
                <span class="opacity-70">{{ cell.index }}</span>
            </button>
            <span
                v-else
                class="flex h-7 min-w-7 flex-col items-center justify-center rounded-[var(--radius-control)] px-1 text-[length:var(--text-xs)] leading-none"
                :class="[cell.written ? 'bg-[var(--text-main)] text-[var(--panel-surface)]' : 'border border-dashed border-[var(--text-muted)] text-[var(--text-secondary)]', cell.index === props.now ? 'ring-2 ring-[var(--accent-main)]' : '']"
                :aria-label="label(cell)"
                :title="label(cell)"
                data-node
            >
                <span>{{ text(SHORT[cell.role]) }}</span>
                <span class="opacity-70">{{ cell.index }}</span>
            </span>
        </li>
        <li v-for="(node, idx) in props.unscheduled" :key="`unsched-${node.ownerId}-${node.tellingId}-${node.markIndex}-${idx}`" class="flex items-center">
            <button
                v-if="props.interactive"
                type="button"
                class="flex h-7 min-w-7 cursor-pointer flex-col items-center justify-center rounded-[var(--radius-control)] border border-dashed border-[var(--border-subtle)] px-1 text-[length:var(--text-xs)] leading-none text-[var(--text-muted)] transition-colors hover:border-[var(--text-secondary)] hover:text-[var(--text-main)] nb-ui-focus-ring"
                :aria-label="unscheduledLabel(node)"
                :title="unscheduledLabel(node)"
                data-unscheduled-node
                @click="emit('select-node', node, anchorOf($event))"
            >
                <span>{{ text(SHORT[node.role]) }}</span>
                <span class="text-[10px] opacity-80">{{ text("ledger.unscheduledShort") }}</span>
            </button>
            <span
                v-else
                class="flex h-7 min-w-7 flex-col items-center justify-center rounded-[var(--radius-control)] border border-dashed border-[var(--border-subtle)] px-1 text-[length:var(--text-xs)] leading-none text-[var(--text-muted)]"
                :aria-label="unscheduledLabel(node)"
                :title="unscheduledLabel(node)"
                data-unscheduled-node
            >
                <span>{{ text(SHORT[node.role]) }}</span>
                <span class="text-[10px] opacity-80">{{ text("ledger.unscheduledShort") }}</span>
            </span>
        </li>
        <li v-if="props.interactive" class="flex items-center">
            <button
                type="button"
                class="flex h-7 w-6 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-dashed border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--divider)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-main)] disabled:cursor-not-allowed disabled:opacity-45 nb-ui-focus-ring"
                :disabled="props.addDisabled"
                :aria-label="text('ledger.addNode')"
                :title="props.addTitle ?? text('ledger.addNode')"
                data-add-node
                @click="emit('add-node', anchorOf($event))"
            >
                <span class="i-lucide-plus size-3.5" aria-hidden="true" />
            </button>
        </li>
    </ol>
</template>
