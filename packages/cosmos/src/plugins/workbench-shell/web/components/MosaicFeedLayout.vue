<script setup lang="ts">
import {computed, ref} from "vue";

import type {FeedCardItem} from "cosmos/plugins/workbench-shell/shared/contracts";

const props = withDefaults(defineProps<{
    items: ReadonlyArray<FeedCardItem>;
    selectedId?: string | null;
}>(), {
    selectedId: null,
});

const emit = defineEmits<{
    select: [item: FeedCardItem];
    requestSample: [];
}>();

type FilterMode = "all" | "alert" | "watch" | "interactive_brief";

const activeFilter = ref<FilterMode>("all");

const filterTabs: ReadonlyArray<{readonly id: FilterMode; readonly label: string}> = [
    {id: "all", label: "全部情报"},
    {id: "alert", label: "异动预警"},
    {id: "watch", label: "重点关注"},
    {id: "interactive_brief", label: "安全 HTML 简报"},
];

/** 多态卡片渲染描述表：按 cardKind 决定网格跨度与卡片视觉角色。 */
interface CardPresentation {
    readonly badge: string;
    readonly gridClass: string;
    readonly accentBorder: boolean;
}

const CARD_RENDERERS: Readonly<Record<FeedCardItem["cardKind"], CardPresentation>> = {
    headline_note: {
        badge: "跨列头条便签",
        gridClass: "lg:col-span-2",
        accentBorder: true,
    },
    interactive_brief: {
        badge: "互动微简报",
        gridClass: "lg:col-span-1",
        accentBorder: false,
    },
    deep_article: {
        badge: "深度文章",
        gridClass: "lg:col-span-1",
        accentBorder: false,
    },
};

const filteredItems = computed(() => {
    if (activeFilter.value === "all") return props.items;
    if (activeFilter.value === "interactive_brief") {
        return props.items.filter((item) => item.cardKind === "interactive_brief" || item.safeHtml !== undefined);
    }
    return props.items.filter((item) => item.signalLevel === activeFilter.value);
});

function presentationOf(kind: FeedCardItem["cardKind"]): CardPresentation {
    return CARD_RENDERERS[kind];
}

function signalTagStyle(level: FeedCardItem["signalLevel"]): Record<string, string> {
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
</script>

<template>
    <div class="space-y-5" data-cosmos-mosaic-layout>
        <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2" role="group" aria-label="情报筛选">
                <button
                    v-for="tab in filterTabs"
                    :key="tab.id"
                    type="button"
                    :aria-pressed="activeFilter === tab.id"
                    class="rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                    :style="activeFilter === tab.id
                        ? {background: 'var(--accent-bg)', borderColor: 'var(--border-accent)', color: 'var(--accent-text)'}
                        : {background: 'var(--bg-panel)', borderColor: 'var(--border-color)', color: 'var(--text-secondary)'}"
                    @click="activeFilter = tab.id"
                >
                    {{ tab.label }}
                </button>
            </div>
            <div class="text-xs" style="color: var(--text-muted);">
                共 {{ filteredItems.length }} 条
            </div>
        </div>

        <div
            v-if="filteredItems.length === 0"
            class="flex flex-col items-center justify-center rounded-2xl border px-6 py-16 text-center"
            style="background: var(--bg-panel); border-color: var(--border-color);"
            data-cosmos-feed-empty
        >
            <div class="text-base font-semibold" style="color: var(--text-main);">
                当前信息流为空
            </div>
            <p class="mt-2 max-w-md text-xs leading-relaxed" style="color: var(--text-secondary);">
                还没有采集到情报，可以先载入示例情报看看版式。
            </p>
            <button
                v-if="items.length === 0"
                type="button"
                class="mt-4 rounded-lg border px-4 py-2 text-xs font-medium transition-colors"
                style="background: var(--accent-main); border-color: var(--accent-main); color: var(--text-inverse);"
                @click="emit('requestSample')"
            >
                载入示例情报
            </button>
        </div>

        <div
            v-else
            class="grid grid-cols-1 gap-4 lg:grid-cols-3"
            data-cosmos-mosaic-grid
        >
            <article
                v-for="item in filteredItems"
                :key="item.id"
                :class="[
                    presentationOf(item.cardKind).gridClass,
                    'group flex min-w-0 cursor-pointer flex-col justify-between rounded-2xl border p-5 transition-colors',
                ]"
                :style="{
                    transitionDuration: 'var(--motion-fast)',
                    background: 'var(--bg-panel)',
                    borderColor: selectedId === item.id ? 'var(--accent-main)' : 'var(--border-color)',
                    borderTopWidth: presentationOf(item.cardKind).accentBorder ? '3px' : '1px',
                    borderTopColor: presentationOf(item.cardKind).accentBorder ? 'var(--accent-main)' : undefined,
                }"
                :data-cosmos-card="item.id"
                :data-cosmos-card-kind="item.cardKind"
                tabindex="0"
                @click="emit('select', item)"
                @keydown.enter.prevent="emit('select', item)"
                @keydown.space.prevent="emit('select', item)"
            >
                <div class="space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span
                                class="rounded-full border px-2 py-0.5 text-[11px] font-medium"
                                :style="signalTagStyle(item.signalLevel)"
                            >
                                {{ presentationOf(item.cardKind).badge }}
                            </span>
                            <span style="color: var(--text-secondary);">{{ item.sourceLabel }}</span>
                        </div>
                        <span style="color: var(--text-muted);">{{ item.publishedLabel }}</span>
                    </div>

                    <h3
                        class="text-base font-semibold leading-snug"
                        :class="item.cardKind === 'headline_note' ? 'sm:text-xl' : 'text-base'"
                        style="color: var(--text-main); font-family: var(--font-display, serif);"
                    >
                        {{ item.title }}
                    </h3>

                    <p class="line-clamp-3 text-sm leading-relaxed" style="color: var(--text-secondary);">
                        {{ item.excerpt }}
                    </p>
                </div>

                <footer class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3" style="border-color: var(--border-color);">
                    <div class="flex flex-wrap gap-1.5">
                        <span
                            v-for="tag in item.tags"
                            :key="tag"
                            class="rounded-md px-2 py-0.5 text-[11px]"
                            style="background: var(--bg-subtle); color: var(--text-secondary);"
                        >
                            {{ tag }}
                        </span>
                    </div>
                    <span class="text-xs font-medium" style="color: var(--accent-text);">
                        {{ item.safeHtml ? "打开沙箱简报 →" : "精读导读与原文 →" }}
                    </span>
                </footer>
            </article>
        </div>
    </div>
</template>
