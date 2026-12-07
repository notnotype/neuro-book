<script setup lang="ts">
/**
 * 模式 2 左抽屉：互斥三类待收编（docs/specs/plot/author-ui.md 输出 9）。
 * 计数与归属严格由后端在完整有效图上计算，不随剧情线筛选跳变：
 * - `unlinked`（未接因）：中性虚线空心圈，可一键接因或标为 `standalone` 日常拍；
 * - `rootless`（无根拍）：链头，可补前因；
 * - `dangling`（悬尾未接）：已有前因的已写拍且无后果，提供“接后果”与“标完结”（不提供标日常，避免与非空 `causedBy` 互斥冲突）。
 */
import {computed, shallowRef} from "vue";

import {Button, SegmentedControl} from "@notnotype/nb-ui/components";

import type {CausalInboxKind} from "nbook/plugins/canon/shared/contracts";

import type {WorkshopBeat, WorkshopCounts} from "../../../core/author/workshop";
import {chapterLabel} from "../../labels";
import type {ChapterIndex} from "../../labels";
import {usePlotText} from "../../text";
import {shortBeatTitle} from "./workshop-model";

const props = defineProps<{
    beats: readonly WorkshopBeat[];
    counts: WorkshopCounts["causal"];
    selectedId: string | null;
    chapters: ChapterIndex;
    canWrite: boolean;
    blockedReason: string;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "mark-standalone", beat: WorkshopBeat): void;
    (event: "prompt-cause", beat: WorkshopBeat): void;
    (event: "prompt-effect", beat: WorkshopBeat): void;
    (event: "mark-concluded", beat: WorkshopBeat): void;
}>();

const text = usePlotText();
const activeBucket = shallowRef<CausalInboxKind>("unlinked");

const bucketOptions = computed(() => [
    {value: "unlinked", label: text("workshop.inboxUnlinked"), count: props.counts.unlinked},
    {value: "rootless", label: text("workshop.inboxRootless"), count: props.counts.rootless},
    {value: "dangling", label: text("workshop.inboxDangling"), count: props.counts.dangling},
]);

const items = computed(() => props.beats.filter((beat) => beat.causal.inbox === activeBucket.value));

const placeText = (beat: WorkshopBeat): string => {
    if (beat.orphaned && beat.at.kind === "chapter") return text("workshop.orphanedChapter", {id: beat.at.chapter});
    if (beat.at.kind === "prehistory") return text("workshop.prehistory");
    if (beat.at.kind === "unscheduled") return text("chapter.unscheduled");
    return chapterLabel(beat.at.chapter, props.chapters, text);
};
</script>

<template>
    <section class="flex flex-col gap-3 text-[length:var(--text-xs)]" :aria-label="text('workshop.inboxTitle')" data-causal-inbox>
        <div class="flex items-center justify-between">
            <h2 class="font-semibold text-[var(--text-main)]">{{ text("workshop.inboxTitle") }}</h2>
        </div>

        <SegmentedControl
            size="sm"
            wrap
            :aria-label="text('workshop.inboxTitle')"
            :options="bucketOptions"
            :model-value="activeBucket"
            data-inbox-tabs
            @update:model-value="(v) => (activeBucket = v as CausalInboxKind)"
        />

        <p v-if="items.length === 0" class="py-2 text-[var(--text-muted)]" :data-inbox-group="activeBucket">{{ text("workshop.inboxEmpty") }}</p>
        <ul v-else class="flex flex-col gap-1.5" :data-inbox-group="activeBucket" :data-inbox-bucket="activeBucket">
            <li
                v-for="beat in items"
                :key="beat.id"
                class="flex flex-col gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-2 transition-colors"
                :class="[
                    beat.id === props.selectedId ? 'border-[var(--accent-main)] bg-[var(--surface-selected)]' : 'border-[var(--divider)]',
                    activeBucket === 'unlinked' ? 'border-dashed' : '',
                ]"
                :data-inbox-item="beat.id"
            >
                <button type="button" class="flex cursor-pointer items-start gap-2 text-left nb-ui-focus-ring" @click="emit('select', beat.id)">
                    <span
                        v-if="activeBucket === 'unlinked'"
                        class="mt-1 size-2.5 shrink-0 rounded-full border border-dashed border-[var(--text-muted)]"
                        aria-hidden="true"
                    />
                    <span
                        v-else-if="activeBucket === 'rootless'"
                        class="i-lucide-corner-down-right mt-0.5 size-3 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                    />
                    <span
                        v-else
                        class="i-lucide-arrow-right-circle mt-0.5 size-3 shrink-0 text-[var(--status-warning)]"
                        aria-hidden="true"
                    />
                    <span class="min-w-0 flex-1">
                        <span class="block text-[11px] tabular-nums text-[var(--text-muted)]">{{ placeText(beat) }}</span>
                        <span class="block text-[var(--text-secondary)]" :class="activeBucket === 'unlinked' ? '' : 'text-[var(--text-main)]'">{{ shortBeatTitle(beat.text, 44) }}</span>
                    </span>
                </button>
                <div class="flex flex-wrap items-center gap-1">
                    <template v-if="activeBucket === 'unlinked'">
                        <Button size="sm" variant="ghost" :disabled="!props.canWrite" :title="props.blockedReason || undefined" :data-inbox-add-cause="beat.id" @click="emit('prompt-cause', beat)">{{ text("workshop.addCause") }}</Button>
                        <Button size="sm" variant="ghost" :disabled="!props.canWrite" :title="props.blockedReason || undefined" :data-inbox-standalone="beat.id" @click="emit('mark-standalone', beat)">{{ text("workshop.markStandalone") }}</Button>
                    </template>
                    <template v-else-if="activeBucket === 'rootless'">
                        <Button size="sm" variant="ghost" :disabled="!props.canWrite" :title="props.blockedReason || undefined" :data-inbox-add-cause="beat.id" @click="emit('prompt-cause', beat)">{{ text("workshop.addCause") }}</Button>
                    </template>
                    <template v-else>
                        <!-- 悬尾未接：已有前因，不提供标日常以避免与非空 causedBy 冲突。 -->
                        <Button size="sm" variant="ghost" :disabled="!props.canWrite" :title="props.blockedReason || undefined" :data-inbox-add-effect="beat.id" @click="emit('prompt-effect', beat)">{{ text("workshop.addEffect") }}</Button>
                        <Button size="sm" variant="ghost" :disabled="!props.canWrite" :title="props.blockedReason || undefined" :data-inbox-conclude="beat.id" @click="emit('mark-concluded', beat)">{{ text("workshop.markConcluded") }}</Button>
                    </template>
                </div>
            </li>
        </ul>
    </section>
</template>
