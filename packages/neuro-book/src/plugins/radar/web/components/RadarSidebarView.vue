<script setup lang="ts">
import {computed} from "vue";

import type {RadarPlatformStatusItem} from "@notnotype/nb-radar/contracts";
import {Button} from "@notnotype/nb-ui/components";

import {formatShortMonthDay, isExtensionPlatform} from "../formatters";
import {useRadarText} from "../text";

defineOptions({name: "RadarSidebarView"});

const props = defineProps<{
    platforms: readonly RadarPlatformStatusItem[];
    activePlatform: string;
    watchlistCount: number;
}>();

const emit = defineEmits<{
    (event: "open-dashboard", payload?: {platform?: string; watchlistOnly?: boolean}): void;
    (event: "open-channel-status"): void;
}>();

const t = useRadarText();

const activeList = computed(() => props.platforms.filter((p) => p.active));
const inactiveWithHistory = computed(() =>
    props.platforms.filter((p) => !p.active && (p.snapshotDayCount > 0 || p.storedWorkCount > 0)),
);
</script>

<template>
    <div
        data-testid="radar-sidebar-view"
        class="flex h-full w-full flex-col bg-[var(--sidebar-surface)] text-[length:var(--text-xs)] text-[var(--text-main)] select-none"
    >
        <div class="flex shrink-0 flex-col gap-1.5 border-b border-[var(--divider)] p-3">
            <Button
                size="sm"
                variant="primary"
                block
                icon-class="i-lucide-radar"
                data-testid="radar-sidebar-open-btn"
                @click="emit('open-dashboard')"
            >
                {{ t("sidebar.openDashboard") }}
            </Button>
            <Button
                size="xs"
                variant="secondary"
                block
                icon-class="i-lucide-activity"
                data-testid="radar-sidebar-status-btn"
                @click="emit('open-channel-status')"
            >
                {{ t("sidebar.openChannelStatus") }}
            </Button>
        </div>

        <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 nb-ui-scrollbar-thin">
            <!-- 个人盯盘池快捷入口 -->
            <button
                type="button"
                data-testid="radar-sidebar-watchlist-btn"
                class="nb-focus-ring flex w-full items-center justify-between rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 py-2 text-left hover:border-[var(--border-strong)]"
                style="transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);"
                @click="emit('open-dashboard', {watchlistOnly: true})"
            >
                <span class="inline-flex items-center gap-1.5 font-medium text-[var(--text-main)]">
                    <span class="i-lucide-star h-3.5 w-3.5 text-[var(--status-warning)]" aria-hidden="true" />
                    <span>{{ t("sidebar.watchlistQuick") }}</span>
                </span>
                <span class="tabular-nums text-[length:var(--text-2xs)] text-[var(--text-secondary)]">
                    {{ t("sidebar.watchlistCount", {count: watchlistCount}) }}
                </span>
            </button>

            <!-- 活动市场数据源列表 -->
            <div class="space-y-1">
                <div class="px-1 text-[length:var(--text-2xs)] font-medium text-[var(--text-muted)]">
                    {{ t("sidebar.platformsHeading") }}
                </div>
                <button
                    v-for="plat in activeList"
                    :key="plat.platform"
                    type="button"
                    :data-testid="`radar-sidebar-plat-${plat.platform}`"
                    class="nb-focus-ring flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2.5 py-1.5 text-left"
                    :class="activePlatform === plat.platform
                        ? 'bg-[var(--accent-bg)] font-medium text-[var(--accent-text)]'
                        : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'"
                    style="transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);"
                    @click="emit('open-dashboard', {platform: plat.platform})"
                >
                    <span class="flex min-w-0 items-center gap-1.5">
                        <span class="truncate">{{ plat.displayName || plat.platform }}</span>
                        <span
                            v-if="isExtensionPlatform(plat)"
                            class="shrink-0 rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1 text-[length:var(--text-2xs)] text-[var(--text-secondary)]"
                        >
                            {{ t("sidebar.pluginBadge") }}
                        </span>
                    </span>
                    <span class="shrink-0 tabular-nums text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                        {{
                            plat.latestSnapshotDate
                                ? t("sidebar.latestDate", {date: formatShortMonthDay(plat.latestSnapshotDate)})
                                : t("sidebar.noSnapshotYet")
                        }}
                    </span>
                </button>
            </div>

            <!-- 历史已停用只读源列表 -->
            <div v-if="inactiveWithHistory.length > 0" class="space-y-1 border-t border-[var(--divider)] pt-2.5">
                <div class="px-1 text-[length:var(--text-2xs)] font-medium text-[var(--text-muted)]">
                    {{ t("sidebar.inactiveGroup") }}
                </div>
                <button
                    v-for="plat in inactiveWithHistory"
                    :key="plat.platform"
                    type="button"
                    class="nb-focus-ring flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-2.5 py-1.5 text-left text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    @click="emit('open-dashboard', {platform: plat.platform})"
                >
                    <span class="truncate">{{ plat.displayName || plat.platform }}</span>
                    <span class="shrink-0 tabular-nums text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                        {{ plat.latestSnapshotDate ? formatShortMonthDay(plat.latestSnapshotDate) : "" }}
                    </span>
                </button>
            </div>
        </div>
    </div>
</template>
