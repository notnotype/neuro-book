<script setup lang="ts">
import {computed, ref} from "vue";

import type {
    FeedCardItem,
    FeedLayoutRegistration,
    WatchdogStatus,
} from "cosmos/plugins/workbench-shell/shared/contracts";
import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

import CosmosDetailSheet from "./CosmosDetailSheet.vue";
import WatchdogCapsule from "./WatchdogCapsule.vue";

const props = defineProps<{
    layouts: ReadonlyArray<FeedLayoutRegistration>;
    watchdog: WatchdogStatus;
    items: ReadonlyArray<FeedCardItem>;
    mode: "sample" | "empty";
    appearance: SafeHtmlAppearance;
    connectionState: "online" | "offline";
}>();

const emit = defineEmits<{
    toggleAppearance: [];
    changeMode: [mode: "sample" | "empty"];
}>();

/** 默认收起的极窄左侧导航轨（56px） */
const railExpanded = ref(false);
const activeNav = ref<"feed" | "briefs" | "sources">("feed");
const activeLayoutId = ref<string | null>(null);
// 只存 id、条目由 items 派生：切到空态或条目被撤掉时精读弹层随之关闭，不会留着旧对象。
const selectedId = ref<string | null>(null);
const selectedItem = computed<FeedCardItem | null>(() =>
    selectedId.value === null ? null : props.items.find((item) => item.id === selectedId.value) ?? null,
);

const navItems: ReadonlyArray<{readonly id: "feed" | "briefs" | "sources"; readonly icon: string; readonly label: string}> = [
    {id: "feed", icon: "◈", label: "情报流"},
    {id: "briefs", icon: "▤", label: "简报库"},
    {id: "sources", icon: "◎", label: "信源状态"},
];

const activeLayout = computed<FeedLayoutRegistration | null>(() =>
    props.layouts.find((layout) => layout.id === activeLayoutId.value) ?? props.layouts[0] ?? null,
);

const visibleItems = computed(() => {
    if (activeNav.value === "briefs") {
        return props.items.filter((item) => item.safeHtml !== undefined || item.cardKind === "interactive_brief");
    }
    return props.items;
});
</script>

<template>
    <div
        class="flex min-h-screen w-full overflow-x-hidden"
        style="background: var(--bg-main); color: var(--text-main);"
        data-cosmos-workbench-shell
    >
        <!-- 默认收起的极窄左侧导航轨（56px / 展开 216px） -->
        <aside
            class="flex shrink-0 flex-col justify-between border-r transition-[width]"
            :style="{
                width: railExpanded ? '216px' : '56px',
                transitionDuration: 'var(--motion-base)',
                background: 'var(--bg-sidebar)',
                borderColor: 'var(--border-color)',
            }"
            :data-cosmos-rail-expanded="String(railExpanded)"
            data-cosmos-left-rail
        >
            <div class="flex flex-col gap-1 p-2">
                <button
                    type="button"
                    class="flex h-10 items-center justify-center rounded-lg border text-sm font-semibold transition-colors"
                    style="background: var(--bg-panel); border-color: var(--border-color); color: var(--text-main);"
                    :title="railExpanded ? '收起导航轨' : '展开导航轨'"
                    data-cosmos-rail-toggle
                    @click="railExpanded = !railExpanded"
                >
                    <span aria-hidden="true">{{ railExpanded ? "◂" : "▸" }}</span>
                    <span v-if="railExpanded" class="ml-2 truncate text-xs">收起侧栏</span>
                </button>

                <nav class="mt-3 flex flex-col gap-1" aria-label="主导航">
                    <button
                        v-for="nav in navItems"
                        :key="nav.id"
                        type="button"
                        class="flex h-10 items-center rounded-lg px-3 text-xs font-medium transition-colors"
                        :class="railExpanded ? 'justify-start gap-2.5' : 'justify-center'"
                        :style="activeNav === nav.id
                            ? {background: 'var(--accent-bg)', color: 'var(--accent-text)'}
                            : {color: 'var(--text-secondary)'}"
                        :title="nav.label"
                        :aria-current="activeNav === nav.id ? 'page' : undefined"
                        @click="activeNav = nav.id"
                    >
                        <span class="text-sm" aria-hidden="true">{{ nav.icon }}</span>
                        <span v-if="railExpanded" class="truncate">{{ nav.label }}</span>
                    </button>
                </nav>
            </div>

            <div class="border-t p-2 text-center" style="border-color: var(--border-color);">
                <div
                    class="flex h-9 items-center rounded-lg px-2 text-[11px]"
                    :class="railExpanded ? 'justify-between' : 'justify-center'"
                    style="color: var(--text-muted);"
                    :title="connectionState === 'online' ? '宿主 RPC 在线' : '宿主 RPC 离线'"
                >
                    <span
                        class="h-2 w-2 shrink-0 rounded-full"
                        :style="{background: connectionState === 'online' ? 'var(--status-success)' : 'var(--status-danger)'}"
                    />
                    <span v-if="railExpanded" class="truncate">
                        {{ connectionState === "online" ? "宿主已连接" : "连接中断" }}
                    </span>
                </div>
            </div>
        </aside>

        <!-- 主工作区 -->
        <div class="flex min-w-0 flex-1 flex-col">
            <header
                class="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4 sm:px-6"
                style="background: var(--bg-sidebar); border-color: var(--border-color);"
                data-cosmos-topbar
            >
                <div class="flex min-w-0 items-center gap-3">
                    <span
                        class="text-base font-semibold tracking-tight"
                        style="color: var(--text-main); font-family: var(--font-display, serif);"
                    >
                        Cosmos
                    </span>
                    <span
                        class="hidden rounded-full border px-2 py-0.5 text-[11px] sm:inline-flex"
                        style="background: var(--bg-panel); border-color: var(--border-color); color: var(--text-muted);"
                    >
                        纸墨情报工作台
                    </span>
                    <div v-if="layouts.length > 1" class="hidden items-center gap-1 md:flex">
                        <button
                            v-for="layout in layouts"
                            :key="layout.id"
                            type="button"
                            class="rounded-md px-2 py-1 text-xs"
                            :style="activeLayout?.id === layout.id
                                ? {background: 'var(--accent-bg)', color: 'var(--accent-text)'}
                                : {color: 'var(--text-secondary)'}"
                            @click="activeLayoutId = layout.id"
                        >
                            {{ layout.label }}
                        </button>
                    </div>
                </div>

                <div class="flex items-center gap-2 sm:gap-3">
                    <WatchdogCapsule :status="watchdog" :connection-state="connectionState" />

                    <button
                        type="button"
                        class="hidden rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors sm:inline-flex"
                        style="background: var(--bg-panel); border-color: var(--border-color); color: var(--text-secondary);"
                        data-cosmos-mode-toggle
                        @click="emit('changeMode', mode === 'sample' ? 'empty' : 'sample')"
                    >
                        {{ mode === "sample" ? "切至空态" : "载入示例" }}
                    </button>

                    <button
                        type="button"
                        class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors"
                        style="background: var(--bg-panel); border-color: var(--border-color); color: var(--text-main);"
                        data-cosmos-theme-toggle
                        @click="emit('toggleAppearance')"
                    >
                        <span>{{ appearance === "light" ? "昼 · 切夜" : "夜 · 切昼" }}</span>
                    </button>
                </div>
            </header>

            <main class="min-w-0 flex-1 px-4 py-6 sm:px-8">
                <div class="mx-auto max-w-[1360px]">
                    <section
                        v-if="activeNav === 'sources'"
                        class="rounded-2xl border p-6"
                        style="background: var(--bg-panel); border-color: var(--border-color);"
                    >
                        <h2 class="text-lg font-semibold" style="color: var(--text-main);">
                            底座通道与信源状态
                        </h2>
                        <div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                            <div
                                v-for="channel in watchdog.channels"
                                :key="channel.id"
                                class="rounded-xl border p-4"
                                style="background: var(--bg-subtle); border-color: var(--border-color);"
                            >
                                <div class="text-sm font-medium" style="color: var(--text-main);">{{ channel.name }}</div>
                                <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-secondary);">{{ channel.detail }}</p>
                            </div>
                        </div>
                    </section>

                    <component
                        :is="activeLayout.component"
                        v-else-if="activeLayout !== null"
                        :items="visibleItems"
                        :selected-id="selectedItem?.id ?? null"
                        @select="(item: FeedCardItem) => { selectedId = item.id; }"
                        @request-sample="emit('changeMode', 'sample')"
                    />
                </div>
            </main>
        </div>

        <CosmosDetailSheet
            :item="selectedItem"
            :appearance="appearance"
            @close="selectedId = null"
        />
    </div>
</template>
