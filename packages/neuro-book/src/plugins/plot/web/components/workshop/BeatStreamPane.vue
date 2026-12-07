<script setup lang="ts">
/**
 * 模式 1 中栏：章节拍流（docs/specs/plot/author-ui.md 输出 8）。
 * 展示当前承载节点下的全部事件与计划：主/支剧情线小圆点标签（主线 `--accent-main`，支线 `--text-muted`）、
 * 参与者、设定补丁摘要、伏笔/揭示标记、前因/后果摘要、中性未接因虚线空心圈与 `--status-danger` 倒置徽章。
 * 底部/顶部提供快速新建拍输入框，默认不强制填前因（自然处于中性 `未接因`），按 `Enter` 连续排入意图队列。
 */
import {shallowRef} from "vue";

import {Button, Input} from "@notnotype/nb-ui/components";

import type {AuthorName} from "../../../core/author/knowing";
import type {PlotLineSummary} from "../../../core/author/lines";
import type {WorkshopBeat} from "../../../core/author/workshop";
import {chapterLabel} from "../../labels";
import type {ChapterIndex} from "../../labels";
import {usePlotText} from "../../text";
import {shortBeatTitle} from "./workshop-model";

const props = defineProps<{
    beats: readonly WorkshopBeat[];
    allBeatsById: ReadonlyMap<string, WorkshopBeat>;
    plotLinesById: ReadonlyMap<string, PlotLineSummary>;
    names: Readonly<Record<string, AuthorName>>;
    chapters: ChapterIndex;
    selectedId: string | null;
    heading: string;
    canWrite: boolean;
    blockedReason: string;
    showPlaceBadge: boolean;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "edit", beat: WorkshopBeat, anchor: HTMLElement | null): void;
    (event: "quick-create", text: string): void;
    (event: "toggle-standalone", beat: WorkshopBeat): void;
    (event: "fix-inversion", beat: WorkshopBeat, causeId: string, anchor: HTMLElement | null): void;
    (event: "open-entry", id: string): void;
}>();

const text = usePlotText();
const quickText = shallowRef("");

const anchorOf = (event: Event): HTMLElement | null =>
    event.currentTarget instanceof HTMLElement ? event.currentTarget : null;

const submitQuick = (): void => {
    const value = quickText.value.trim();
    if (value === "" || !props.canWrite) return;
    quickText.value = "";
    emit("quick-create", value);
};

const entryName = (id: string): string => props.names[id]?.name ?? id;

const lineTier = (id: string): "main" | "side" =>
    props.plotLinesById.get(id)?.tier === "main" ? "main" : "side";

const lineName = (id: string): string =>
    props.plotLinesById.get(id)?.name ?? entryName(id);

const placeText = (beat: WorkshopBeat): string => {
    if (beat.orphaned && beat.at.kind === "chapter") return text("workshop.orphanedChapter", {id: beat.at.chapter});
    if (beat.at.kind === "prehistory") return text("workshop.prehistory");
    if (beat.at.kind === "unscheduled") return text("chapter.unscheduled");
    return chapterLabel(beat.at.chapter, props.chapters, text);
};

const beatOrderText = (beat: WorkshopBeat): string => {
    if (beat.at.kind === "prehistory") return `#${beat.at.order}`;
    if (beat.at.kind === "chapter") return `#${beat.at.key}`;
    return "·";
};
</script>

<template>
    <section class="flex min-w-0 flex-col gap-3" data-beat-stream>
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] pb-2">
            <h2 class="text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">{{ props.heading }}</h2>
            <span class="text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">{{ props.beats.length }}</span>
        </div>

        <form v-if="props.canWrite" class="flex items-center gap-2" @submit.prevent="submitQuick">
            <Input
                size="sm"
                class="min-w-0 flex-1"
                :model-value="quickText"
                :placeholder="text('workshop.quickAddPlaceholder')"
                data-quick-beat-input
                @update:model-value="(v: string) => (quickText = v)"
            />
            <Button size="sm" variant="secondary" type="submit" :disabled="quickText.trim() === ''" data-quick-beat-submit>
                + {{ text("workshop.newBeat") }}
            </Button>
        </form>

        <p v-if="props.beats.length === 0" class="py-6 text-center text-[length:var(--text-sm)] text-[var(--text-muted)]">
            {{ text("workshop.empty") }}
        </p>

        <ul v-else class="divide-y divide-[var(--divider)] border-y border-[var(--divider)]">
            <li
                v-for="beat in props.beats"
                :key="beat.id"
                class="flex flex-col gap-1.5 px-2.5 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                :class="beat.id === props.selectedId ? 'bg-[var(--accent-bg)]' : ''"
                :data-beat-id="beat.id"
                :data-workshop-beat="beat.id"
                :data-beat-inverted="beat.causal.inversions.length > 0 ? 'true' : 'false'"
                :data-beat-unlinked="beat.causal.inbox === 'unlinked' ? 'true' : 'false'"
                :data-beat-standalone="beat.standalone ? 'true' : 'false'"
                @click="emit('select', beat.id)"
            >
                <div class="flex flex-wrap items-start gap-x-2.5 gap-y-1.5">
                    <span
                        class="mt-1 flex min-w-11 shrink-0 items-center gap-1 text-[11px] tabular-nums text-[var(--text-muted)]"
                        :title="beat.causal.inbox === 'unlinked' ? text('workshop.unlinked') : undefined"
                    >
                        <span
                            v-if="beat.causal.inbox === 'unlinked'"
                            class="size-2.5 shrink-0 rounded-full border border-dashed border-[var(--text-muted)]"
                            aria-hidden="true"
                        />
                        <span
                            v-else-if="beat.causal.inversions.length > 0"
                            class="size-2.5 shrink-0 rounded-full bg-[var(--status-danger)]"
                            aria-hidden="true"
                        />
                        <span
                            v-else-if="beat.kind === 'plan'"
                            class="size-2 shrink-0 rounded-full border border-[var(--text-secondary)]"
                            aria-hidden="true"
                        />
                        <span
                            v-else
                            class="size-2 shrink-0 rounded-full bg-[var(--text-secondary)]"
                            aria-hidden="true"
                        />
                        <span>{{ beatOrderText(beat) }}</span>
                    </span>

                    <div class="min-w-[min(100%,10rem)] flex-1">
                        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span v-if="props.showPlaceBadge" class="text-[11px] tabular-nums text-[var(--text-muted)]">{{ placeText(beat) }}</span>
                            <span
                                class="rounded border px-1 text-[11px]"
                                :class="beat.kind === 'written' ? 'border-[var(--divider)] text-[var(--text-secondary)]' : 'border-dashed border-[var(--divider)] text-[var(--text-muted)]'"
                            >{{ beat.kind === "written" ? text("workshop.beatKindWritten") : text("workshop.beatKindPlan") }}</span>
                            <span
                                v-if="beat.standalone"
                                class="text-[11px] text-[var(--text-muted)]"
                            >{{ text("workshop.standalone") }}</span>
                            <span
                                v-else-if="beat.causal.inbox === 'unlinked'"
                                class="text-[11px] text-[var(--text-muted)]"
                            >{{ text("workshop.unlinked") }}</span>
                            <span
                                v-for="lineId in beat.lines"
                                :key="lineId"
                                class="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]"
                            >
                                <span
                                    class="size-1.5 rounded-full"
                                    :class="lineTier(lineId) === 'main' ? 'bg-[var(--accent-main)]' : 'bg-[var(--text-muted)]'"
                                    aria-hidden="true"
                                />
                                <span>{{ lineName(lineId) }}</span>
                            </span>
                        </div>

                        <p
                            class="mt-1 text-[length:var(--text-sm)] leading-snug"
                            :class="beat.causal.inbox === 'unlinked' ? 'text-[var(--text-secondary)]' : 'text-[var(--text-main)]'"
                        >{{ beat.text }}</p>

                        <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                            <span v-if="beat.cast.length > 0" class="inline-flex flex-wrap items-center gap-1">
                                <template v-for="(member, idx) in beat.cast" :key="`${beat.id}-c-${idx}`">
                                    <button
                                        v-if="member.who !== undefined"
                                        type="button"
                                        class="cursor-pointer underline decoration-transparent hover:text-[var(--text-main)] hover:decoration-current nb-ui-focus-ring"
                                        @click.stop="emit('open-entry', member.who)"
                                    >{{ entryName(member.who) }}</button>
                                    <span v-else-if="member.label !== undefined">{{ member.label }}</span>
                                    <span v-if="idx < beat.cast.length - 1">·</span>
                                </template>
                                <span v-if="beat.castTotal > beat.cast.length">+{{ beat.castTotal - beat.cast.length }}</span>
                            </span>
                            <span v-if="beat.patchCount > 0" class="tabular-nums">
                                {{ text("workshop.patchCount", {count: beat.patchCount}) }}
                            </span>
                            <span v-if="beat.causal.activeCauses.length > 0" class="tabular-nums">
                                ← {{ beat.causal.activeCauses.length }}
                            </span>
                            <span v-if="beat.causal.activeEffects.length > 0" class="tabular-nums">
                                → {{ beat.causal.activeEffects.length }}
                            </span>
                            <button
                                v-for="inv in beat.causal.inversions"
                                :key="inv.causeId"
                                type="button"
                                class="inline-flex cursor-pointer items-center gap-1 rounded px-1 text-[var(--status-danger)] hover:bg-[var(--bg-subtle)] nb-ui-focus-ring"
                                :data-inversion-badge="`${beat.id}:${inv.causeId}`"
                                @click.stop="emit('fix-inversion', beat, inv.causeId, anchorOf($event))"
                            >
                                <span class="i-lucide-alert-triangle size-3" aria-hidden="true" />
                                <span>{{ text("workshop.invertedWith", {cause: shortBeatTitle(props.allBeatsById.get(inv.causeId)?.text ?? inv.causeId, 16)}) }}</span>
                            </button>
                        </div>
                    </div>

                    <div class="ml-auto flex shrink-0 items-center gap-1">
                        <Button
                            v-if="beat.causedBy.length === 0"
                            size="sm"
                            variant="ghost"
                            :disabled="!props.canWrite"
                            :title="props.blockedReason || undefined"
                            :data-toggle-standalone="beat.id"
                            @click.stop="emit('toggle-standalone', beat)"
                        >{{ beat.standalone ? text("workshop.unmarkStandalone") : text("workshop.markStandalone") }}</Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            :disabled="!props.canWrite"
                            :title="props.blockedReason || undefined"
                            :data-edit-beat="beat.id"
                            @click.stop="emit('edit', beat, anchorOf($event))"
                        >{{ text("edit.edit") }}</Button>
                    </div>
                </div>
            </li>
        </ul>
    </section>
</template>
