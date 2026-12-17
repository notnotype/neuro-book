<script setup lang="ts">
import {nextTick, onMounted, onUnmounted, ref, watch} from "vue";

import type {FeedCardItem} from "cosmos/plugins/workbench-shell/shared/contracts";
import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

import SafeHtmlBriefFrame from "./SafeHtmlBriefFrame.vue";

const props = withDefaults(defineProps<{
    item: FeedCardItem | null;
    appearance?: SafeHtmlAppearance;
}>(), {
    appearance: "light",
});

const emit = defineEmits<{
    close: [];
}>();

const closeBtnRef = ref<HTMLButtonElement | null>(null);

function onKeydown(event: KeyboardEvent): void {
    if (props.item !== null && event.key === "Escape") {
        event.preventDefault();
        emit("close");
    }
}

watch(
    () => props.item?.id ?? null,
    async (id) => {
        if (id !== null) {
            await nextTick();
            closeBtnRef.value?.focus();
        }
    },
);

onMounted(() => {
    window.addEventListener("keydown", onKeydown);
});

onUnmounted(() => {
    window.removeEventListener("keydown", onKeydown);
});

function signalBadgeStyle(level: FeedCardItem["signalLevel"]): Record<string, string> {
    if (level === "alert") {
        return {
            background: "var(--status-danger-bg)",
            color: "var(--status-danger)",
            borderColor: "var(--status-danger-border)",
        };
    }
    if (level === "watch") {
        return {
            background: "var(--status-warning-bg)",
            color: "var(--status-warning)",
            borderColor: "var(--status-warning-border)",
        };
    }
    return {
        background: "var(--bg-subtle)",
        color: "var(--text-secondary)",
        borderColor: "var(--border-color)",
    };
}

function signalLabel(level: FeedCardItem["signalLevel"]): string {
    if (level === "alert") return "异动预警";
    if (level === "watch") return "重点关注";
    return "常规情报";
}
</script>

<template>
    <div
        v-if="item !== null"
        class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
        style="background: var(--overlay-bg); backdrop-filter: blur(4px);"
        data-cosmos-detail-backdrop
        @click.self="emit('close')"
    >
        <article
            role="dialog"
            aria-modal="true"
            :aria-label="item.title"
            class="flex max-h-[90vh] w-[min(92vw,1320px)] flex-col overflow-hidden rounded-2xl border"
            style="background: var(--bg-panel); border-color: var(--border-strong); box-shadow: var(--shadow-panel);"
            data-cosmos-detail-sheet
        >
            <header
                class="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-6 py-4"
                style="background: var(--bg-sidebar); border-color: var(--border-color);"
            >
                <div class="flex min-w-0 flex-wrap items-center gap-2.5 text-xs">
                    <span
                        class="inline-flex items-center rounded-full border px-2.5 py-0.5 font-medium"
                        :style="signalBadgeStyle(item.signalLevel)"
                    >
                        {{ signalLabel(item.signalLevel) }}
                    </span>
                    <span class="font-medium" style="color: var(--text-main);">{{ item.sourceLabel }}</span>
                    <span style="color: var(--text-muted);">·</span>
                    <span style="color: var(--text-muted);">{{ item.publishedLabel }}</span>
                </div>
                <button
                    ref="closeBtnRef"
                    type="button"
                    class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
                    style="background: var(--bg-panel); border-color: var(--border-color); color: var(--text-main);"
                    data-cosmos-detail-close
                    @click="emit('close')"
                >
                    关闭精读 (Esc)
                </button>
            </header>

            <div class="min-h-0 flex-1 overflow-y-auto px-6 py-7 sm:px-12 sm:py-9">
                <div class="mx-auto max-w-4xl space-y-7">
                    <div class="space-y-3">
                        <h2
                            class="text-2xl font-semibold leading-snug tracking-tight sm:text-3xl"
                            style="color: var(--text-main); font-family: var(--font-display, serif);"
                        >
                            {{ item.title }}
                        </h2>
                        <div class="flex flex-wrap gap-2">
                            <span
                                v-for="tag in item.tags"
                                :key="tag"
                                class="rounded-full border px-2.5 py-0.5 text-xs"
                                style="background: var(--bg-subtle); border-color: var(--border-color); color: var(--text-secondary);"
                            >
                                # {{ tag }}
                            </span>
                        </div>
                    </div>

                    <!-- R6 第一层：导读 -->
                    <section
                        class="rounded-xl border-l-4 border px-5 py-4"
                        style="background: var(--bg-subtle); border-color: var(--border-color); border-left-color: var(--accent-main);"
                        data-cosmos-detail-guide
                    >
                        <div class="mb-1.5 text-xs font-semibold uppercase tracking-wider" style="color: var(--accent-text);">
                            导读 · Editorial Guide
                        </div>
                        <p class="text-sm leading-relaxed" style="color: var(--text-main);">
                            {{ item.guide }}
                        </p>
                    </section>

                    <!-- R6 第二层：纯原文（与可选安全 HTML 简报） -->
                    <section class="space-y-4" data-cosmos-detail-original>
                        <div class="border-b pb-2 text-xs font-semibold uppercase tracking-wider" style="border-color: var(--border-color); color: var(--text-muted);">
                            纯原文 · Original Source
                        </div>
                        <div class="space-y-4 text-[15px] leading-8" style="color: var(--text-main);">
                            <p v-for="(paragraph, index) in item.originalParagraphs" :key="index">
                                {{ paragraph }}
                            </p>
                        </div>

                        <SafeHtmlBriefFrame
                            v-if="item.safeHtml !== undefined"
                            :headline="item.safeHtml.headline"
                            :summary="item.safeHtml.summary"
                            :html="item.safeHtml.html"
                            :html-sha256="item.safeHtml.htmlSha256"
                            :evidence="item.safeHtml.evidence"
                            :appearance="appearance"
                        />
                    </section>
                </div>
            </div>
        </article>
    </div>
</template>
