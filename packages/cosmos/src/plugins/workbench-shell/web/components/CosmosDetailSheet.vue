<script setup lang="ts">
import {ModalDialog} from "@notnotype/nb-ui/components";

import type {FeedCardItem} from "cosmos/plugins/workbench-shell/shared/contracts";
import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

import SafeHtmlBriefFrame from "./SafeHtmlBriefFrame.vue";

defineProps<{
    item: FeedCardItem | null;
    appearance?: SafeHtmlAppearance;
}>();

const emit = defineEmits<{
    close: [];
}>();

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
    <!-- 挡页面：只看，精读一条情报的导读与原文；没有输入，关闭后焦点回到打开它的卡片 -->
    <ModalDialog
        :open="item !== null"
        :title="item?.title ?? ''"
        size="xl"
        closable
        :show-footer="false"
        :dirty="false"
        width="min(1320px, calc(100cqw - 32px))"
        height="min(920px, calc(100cqh - 32px))"
        data-cosmos-detail-sheet
        @update:open="(open: boolean) => { if (!open) emit('close'); }"
    >
        <template v-if="item !== null" #header-extra>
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
        </template>

        <div v-if="item !== null" class="mx-auto max-w-4xl space-y-7 px-2 py-2 sm:px-6">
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

            <!-- 第一层：导读 -->
            <section
                class="rounded-xl border border-l-4 px-5 py-4"
                style="background: var(--bg-subtle); border-color: var(--border-color); border-left-color: var(--accent-main);"
                data-cosmos-detail-guide
            >
                <div class="mb-1.5 text-xs font-semibold tracking-wider" style="color: var(--accent-text);">
                    导读
                </div>
                <p class="text-sm leading-relaxed" style="color: var(--text-main);">
                    {{ item.guide }}
                </p>
            </section>

            <!-- 第二层：纯原文（与可选安全 HTML 简报） -->
            <section class="space-y-4" data-cosmos-detail-original>
                <div class="border-b pb-2 text-xs font-semibold tracking-wider" style="border-color: var(--border-color); color: var(--text-muted);">
                    原文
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
                    :evidence="item.safeHtml.evidence"
                    :appearance="appearance ?? 'light'"
                    @escape="emit('close')"
                />
            </section>
        </div>
    </ModalDialog>
</template>
