<script setup lang="ts">
/**
 * 模式 2 SVG 节点连线画布（docs/specs/plot/author-ui.md 输出 9）。
 * 展示主因果实线、多因虚线与 `--status-danger` 倒置连线 + 菱形 `!` 标记（点击打开非阻断修正浮层）。
 * 全部颜色通过设计 Token 引用，不写死字面色值。
 */
import {computed} from "vue";

import type {PlotLineSummary} from "../../../core/author/lines";
import type {WorkshopBeat} from "../../../core/author/workshop";
import {chapterLabel} from "../../labels";
import type {ChapterIndex} from "../../labels";
import {usePlotText} from "../../text";
import {buildCausalCanvas, shortBeatTitle} from "./workshop-model";

const props = defineProps<{
    beats: readonly WorkshopBeat[];
    allBeatsById: ReadonlyMap<string, WorkshopBeat>;
    plotLinesById: ReadonlyMap<string, PlotLineSummary>;
    chapters: ChapterIndex;
    selectedId: string | null;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "edit", beat: WorkshopBeat, anchor: HTMLElement | null): void;
    (event: "fix-inversion", beat: WorkshopBeat, causeId: string, anchor: HTMLElement | null): void;
}>();

const text = usePlotText();
const layout = computed(() => buildCausalCanvas(props.beats));

const anchorOf = (event: Event): HTMLElement | null => {
    const target = event.currentTarget;
    if (target instanceof HTMLElement) return target;
    if (target instanceof SVGElement) return target.closest("div");
    return null;
};

const edgePath = (x1: number, y1: number, x2: number, y2: number): string => {
    const dx = Math.max(28, Math.abs(x2 - x1) * 0.45);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
};

const placeText = (beat: WorkshopBeat): string => {
    if (beat.orphaned && beat.at.kind === "chapter") return text("workshop.orphanedChapter", {id: beat.at.chapter});
    if (beat.at.kind === "prehistory") return text("workshop.prehistory");
    if (beat.at.kind === "unscheduled") return text("chapter.unscheduled");
    return chapterLabel(beat.at.chapter, props.chapters, text);
};

const isMainLine = (beat: WorkshopBeat): boolean =>
    beat.lines.length > 0 && props.plotLinesById.get(beat.lines[0]!)?.tier === "main";

const onEdgeFix = (fromId: string, toId: string, event: Event): void => {
    const beat = props.allBeatsById.get(toId);
    if (beat === undefined) return;
    emit("fix-inversion", beat, fromId, anchorOf(event));
};
</script>

<template>
    <div class="w-full overflow-x-auto rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--surface-secondary)]" data-causal-canvas>
        <p v-if="layout.nodes.length === 0" class="py-12 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]">
            {{ text("workshop.canvasEmpty") }}
        </p>
        <svg
            v-else
            :viewBox="`0 0 ${layout.width} ${layout.height}`"
            :width="layout.width"
            :height="layout.height"
            class="block min-w-full"
            role="img"
            :aria-label="text('workshop.viewCanvas')"
        >
            <g>
                <g v-for="edge in layout.edges" :key="edge.key" :data-canvas-edge="edge.key" :data-edge-inverted="edge.inverted ? 'true' : 'false'">
                    <path
                        :d="edgePath(edge.x1, edge.y1, edge.x2, edge.y2)"
                        fill="none"
                        :stroke="edge.inverted ? 'var(--status-danger)' : 'var(--border-strong, var(--divider))'"
                        :stroke-width="edge.inverted ? 2 : edge.primary ? 1.5 : 1.25"
                        :stroke-dasharray="edge.primary && !edge.inverted ? undefined : '5 4'"
                    />
                    <!-- 时间倒置菱形 `!` 标记，点击打开非阻断修正浮层 -->
                    <g
                        v-if="edge.inverted"
                        class="cursor-pointer"
                        role="button"
                        tabindex="0"
                        :aria-label="text('workshop.fixInversion')"
                        :data-inversion-badge="`${edge.toId}:${edge.fromId}`"
                        @click.stop="onEdgeFix(edge.fromId, edge.toId, $event)"
                        @keydown.enter.prevent="onEdgeFix(edge.fromId, edge.toId, $event)"
                    >
                        <polygon
                            :points="`${edge.mx},${edge.my - 10} ${edge.mx + 10},${edge.my} ${edge.mx},${edge.my + 10} ${edge.mx - 10},${edge.my}`"
                            fill="var(--surface-primary, var(--bg-base))"
                            stroke="var(--status-danger)"
                            stroke-width="1.5"
                        />
                        <text
                            :x="edge.mx"
                            :y="edge.my + 4"
                            text-anchor="middle"
                            font-size="11"
                            font-weight="700"
                            fill="var(--status-danger)"
                        >!</text>
                    </g>
                </g>
            </g>

            <g>
                <g
                    v-for="node in layout.nodes"
                    :key="node.beat.id"
                    class="cursor-pointer"
                    role="button"
                    tabindex="0"
                    :data-beat-id="node.beat.id"
                    :data-beat-inverted="node.beat.causal.inversions.length > 0 ? 'true' : 'false'"
                    :data-beat-unlinked="node.beat.causal.inbox === 'unlinked' ? 'true' : 'false'"
                    :data-beat-standalone="node.beat.standalone ? 'true' : 'false'"
                    @click="emit('select', node.beat.id)"
                    @dblclick="emit('edit', node.beat, anchorOf($event))"
                    @keydown.enter.prevent="emit('select', node.beat.id)"
                >
                    <rect
                        :x="node.x"
                        :y="node.y"
                        :width="node.width"
                        :height="node.height"
                        rx="6"
                        :fill="node.beat.id === props.selectedId ? 'var(--surface-selected)' : 'var(--surface-primary, var(--bg-base))'"
                        :stroke="node.beat.causal.inversions.length > 0 ? 'var(--status-danger)' : node.beat.id === props.selectedId ? 'var(--accent-main)' : 'var(--divider)'"
                        :stroke-width="node.beat.id === props.selectedId || node.beat.causal.inversions.length > 0 ? 1.5 : 1"
                        :stroke-dasharray="node.beat.causal.inbox === 'unlinked' ? '4 3' : undefined"
                    />
                    <circle
                        :cx="node.x + 14"
                        :cy="node.y + 18"
                        r="3.5"
                        :fill="node.beat.causal.inbox === 'unlinked' ? 'none' : isMainLine(node.beat) ? 'var(--accent-main)' : 'var(--text-muted)'"
                        :stroke="node.beat.causal.inbox === 'unlinked' ? 'var(--text-muted)' : 'none'"
                        :stroke-dasharray="node.beat.causal.inbox === 'unlinked' ? '2 2' : undefined"
                    />
                    <text
                        :x="node.x + 24"
                        :y="node.y + 21"
                        font-size="10"
                        fill="var(--text-muted)"
                    >{{ placeText(node.beat) }}</text>
                    <text
                        :x="node.x + 12"
                        :y="node.y + 41"
                        font-size="12"
                        :fill="node.beat.causal.inbox === 'unlinked' ? 'var(--text-secondary)' : 'var(--text-main)'"
                    >{{ shortBeatTitle(node.beat.text, 16) }}</text>
                </g>
            </g>
        </svg>
    </div>
</template>
