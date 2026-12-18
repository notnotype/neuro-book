<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";

import type {FeedbackScope} from "cosmos/plugins/digest/shared/contracts";
import type {DeepArticleCard} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";

const props = defineProps<{
    card: DeepArticleCard;
    canRate: boolean;
}>();

const emit = defineEmits<{
    tune: [payload: {readonly signal: "more" | "less"; readonly scope: FeedbackScope; readonly targetValue?: string}];
    addProfileTopic: [topic: string];
}>();

const text = useCosmosText();
const rootEl = ref<HTMLElement | null>(null);
const triggerEl = ref<HTMLElement | null>(null);
const popoverEl = ref<HTMLElement | null>(null);
const open = ref(false);
const popoverStyle = ref<Record<string, string>>({});

const topics = computed(() => (props.card.topics ?? []).filter((entry) => entry.trim() !== ""));
const selectedTopic = ref("");

watch(
    topics,
    (list) => {
        if (list.length === 0) selectedTopic.value = "";
        else if (!list.includes(selectedTopic.value)) selectedTopic.value = list[0]!;
    },
    {immediate: true},
);

const primaryReason = computed(() => props.card.reasons[0] ?? text.t("rec.defaultReason"));
const authorLabel = computed(() => props.card.authorName || props.card.authorHandle || "");

const breakdownRows = computed(() => {
    const b = props.card.scoreBreakdown;
    if (b === undefined) return [];
    return [
        {key: "semantic", label: text.t("rec.factor.semantic"), value: b.semantic, max: 35},
        {key: "shortTerm", label: text.t("rec.factor.shortTerm"), value: b.shortTerm, max: 25},
        {key: "densityAndCluster", label: text.t("rec.factor.densityAndCluster"), value: b.densityAndCluster, max: 15},
        {key: "freshness", label: text.t("rec.factor.freshness"), value: b.freshness, max: 15},
        {key: "affinity", label: text.t("rec.factor.affinity"), value: b.affinity, max: 10},
        {key: "penalty", label: text.t("rec.factor.penalty"), value: b.penalty, max: 20},
    ];
});

function barPercent(value: number, max: number): string {
    const pct = Math.min(100, Math.max(0, (Math.abs(value) / max) * 100));
    return `${String(Math.round(pct))}%`;
}

function formatDelta(value: number): string {
    const rounded = Math.round(value * 10) / 10;
    return rounded > 0 ? `+${String(rounded)}` : String(rounded);
}

function updatePosition(): void {
    const rect = triggerEl.value?.getBoundingClientRect();
    if (rect === undefined) return;
    const width = Math.min(316, window.innerWidth - 24);
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = 320;
    const placeAbove = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    if (placeAbove) {
        popoverStyle.value = {
            position: "fixed",
            left: `${String(Math.round(left))}px`,
            bottom: `${String(Math.round(window.innerHeight - rect.top + 8))}px`,
            width: `${String(Math.round(width))}px`,
        };
    } else {
        popoverStyle.value = {
            position: "fixed",
            left: `${String(Math.round(left))}px`,
            top: `${String(Math.round(rect.bottom + 8))}px`,
            width: `${String(Math.round(width))}px`,
        };
    }
}

function close(): void {
    open.value = false;
}

function onGlobalPointerDown(event: PointerEvent): void {
    const target = event.target as Node | null;
    if (target !== null && (rootEl.value?.contains(target) || popoverEl.value?.contains(target))) return;
    close();
}

function onGlobalKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") close();
}

function onGlobalReposition(): void {
    if (open.value) updatePosition();
}

watch(open, (isOpen) => {
    if (isOpen) {
        updatePosition();
        window.addEventListener("pointerdown", onGlobalPointerDown, true);
        window.addEventListener("keydown", onGlobalKeydown);
        window.addEventListener("resize", onGlobalReposition);
        window.addEventListener("scroll", onGlobalReposition, true);
        void nextTick(() => updatePosition());
    } else {
        window.removeEventListener("pointerdown", onGlobalPointerDown, true);
        window.removeEventListener("keydown", onGlobalKeydown);
        window.removeEventListener("resize", onGlobalReposition);
        window.removeEventListener("scroll", onGlobalReposition, true);
    }
});

onBeforeUnmount(() => {
    window.removeEventListener("pointerdown", onGlobalPointerDown, true);
    window.removeEventListener("keydown", onGlobalKeydown);
    window.removeEventListener("resize", onGlobalReposition);
    window.removeEventListener("scroll", onGlobalReposition, true);
});

function toggle(): void {
    open.value = !open.value;
}

function runTune(signal: "more" | "less", scope: FeedbackScope, targetValue?: string): void {
    emit("tune", {signal, scope, ...(targetValue === undefined ? {} : {targetValue})});
    close();
}

function runAddProfile(): void {
    if (selectedTopic.value === "") return;
    emit("addProfileTopic", selectedTopic.value);
    close();
}
</script>

<template>
    <div ref="rootEl" class="relative inline-flex max-w-full flex-wrap items-center gap-1.5" @click.stop>
        <span
            v-if="props.card.isExploration"
            class="cosmos-pill cosmos-pill-explore font-medium"
            data-cosmos-exploration-badge
        >
            <span class="i-lucide-compass size-3 shrink-0" aria-hidden="true" />
            <span>{{ text.t("rec.explorationBadge") }}</span>
        </span>

        <button
            ref="triggerEl"
            type="button"
            class="cosmos-pill cosmos-reason-trigger max-w-full cursor-pointer text-left transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-hover)]"
            :aria-expanded="open"
            :title="text.t('rec.reasonTriggerHint')"
            data-cosmos-reason-trigger
            @click.stop="toggle"
        >
            <span class="i-lucide-sparkles size-3 shrink-0" style="color: var(--accent-text);" aria-hidden="true" />
            <span class="truncate">{{ primaryReason }}</span>
            <span class="i-lucide-chevron-down size-3 shrink-0 opacity-65 transition-transform duration-[var(--motion-fast)]" :class="open ? 'rotate-180' : ''" aria-hidden="true" />
        </button>

        <Teleport to="body">
            <div
                v-if="open"
                ref="popoverEl"
                role="dialog"
                :aria-label="text.t('rec.popoverTitle')"
                class="cosmos-reason-popover z-[70] rounded-[16px] p-4"
                :style="popoverStyle"
                data-cosmos-reason-popover
                @click.stop
            >
            <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5">
                    <span class="i-lucide-sliders-horizontal size-3.5" style="color: var(--accent-text);" aria-hidden="true" />
                    <span class="text-xs font-semibold" style="color: var(--text-main);">{{ text.t("rec.popoverTitle") }}</span>
                </div>
                <span class="cosmos-pill cosmos-pill-pine font-semibold tabular-nums">
                    {{ text.t("rec.totalScore", {score: Math.round(props.card.score * 10) / 10}) }}
                </span>
            </div>

            <div v-if="breakdownRows.length > 0" class="mt-3 flex flex-col gap-2 rounded-[12px] p-3" style="background: var(--bg-subtle);" data-cosmos-score-breakdown>
                <div v-for="row in breakdownRows" :key="row.key" class="flex items-center gap-2 text-[11.5px]">
                    <span class="w-[70px] shrink-0 truncate" style="color: var(--text-secondary);">{{ row.label }}</span>
                    <div class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full" style="background: var(--bg-panel);">
                        <div
                            class="h-full rounded-full transition-[width] duration-[var(--motion-fast)]"
                            :style="{
                                width: barPercent(row.value, row.max),
                                background: row.value < 0 ? 'var(--cosmos-clay)' : 'var(--accent-main)',
                            }"
                        />
                    </div>
                    <span
                        class="w-10 shrink-0 text-right font-[family-name:var(--font-mono)] text-[11px] tabular-nums"
                        :style="{color: row.value < 0 ? 'var(--cosmos-clay)' : 'var(--text-main)'}"
                    >{{ formatDelta(row.value) }}</span>
                </div>
            </div>

            <div v-if="topics.length > 0" class="mt-3 flex flex-col gap-1.5">
                <span class="text-[11px] font-medium" style="color: var(--text-muted);">{{ text.t("rec.topicsLabel") }}</span>
                <div class="flex flex-wrap gap-1.5">
                    <button
                        v-for="topic in topics"
                        :key="topic"
                        type="button"
                        class="cosmos-pill cursor-pointer transition-colors duration-[var(--motion-fast)]"
                        :class="selectedTopic === topic ? 'cosmos-pill-pine font-semibold' : ''"
                        :data-cosmos-popover-topic="topic"
                        @click.stop="selectedTopic = topic"
                    ># {{ topic }}</button>
                </div>
            </div>

            <div v-if="props.canRate" class="mt-3.5 flex flex-wrap gap-1.5">
                <button
                    v-if="selectedTopic !== ''"
                    type="button"
                    class="cosmos-tune-btn cosmos-tune-btn-pine"
                    data-cosmos-tune-more-topic
                    @click.stop="runTune('more', 'topic', selectedTopic)"
                >
                    <span class="i-lucide-thumbs-up size-3" aria-hidden="true" />
                    <span>{{ text.t("rec.action.moreTopic") }}</span>
                </button>
                <button
                    v-if="selectedTopic !== ''"
                    type="button"
                    class="cosmos-tune-btn"
                    data-cosmos-tune-less-topic
                    @click.stop="runTune('less', 'topic', selectedTopic)"
                >
                    <span class="i-lucide-eye-off size-3" aria-hidden="true" />
                    <span>{{ text.t("rec.action.lessTopic") }}</span>
                </button>
                <button
                    v-if="authorLabel !== ''"
                    type="button"
                    class="cosmos-tune-btn"
                    data-cosmos-tune-less-author
                    @click.stop="runTune('less', 'author', authorLabel)"
                >
                    <span class="i-lucide-user-x size-3" aria-hidden="true" />
                    <span>{{ text.t("rec.action.lessAuthor") }}</span>
                </button>
                <button
                    type="button"
                    class="cosmos-tune-btn"
                    data-cosmos-tune-less-source
                    @click.stop="runTune('less', 'source', props.card.sourceName)"
                >
                    <span class="i-lucide-ban size-3" aria-hidden="true" />
                    <span>{{ text.t("rec.action.lessSource") }}</span>
                </button>
                <button
                    v-if="selectedTopic !== ''"
                    type="button"
                    class="cosmos-tune-btn cosmos-tune-btn-accent"
                    data-cosmos-tune-add-profile
                    @click.stop="runAddProfile"
                >
                    <span class="i-lucide-bookmark-plus size-3" aria-hidden="true" />
                    <span>{{ text.t("rec.action.addToProfile") }}</span>
                </button>
            </div>
            </div>
        </Teleport>
    </div>
</template>
