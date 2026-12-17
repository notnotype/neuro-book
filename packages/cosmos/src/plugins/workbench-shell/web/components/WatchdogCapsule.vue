<script setup lang="ts">
import {computed, onUnmounted, ref, watch} from "vue";

import type {WatchdogStatus} from "cosmos/plugins/workbench-shell/shared/contracts";

const props = defineProps<{
    status: WatchdogStatus;
    connectionState: "online" | "offline";
}>();

const open = ref(false);
const rootRef = ref<HTMLElement | null>(null);

function onDocumentPointerDown(event: PointerEvent): void {
    if (rootRef.value !== null && event.target instanceof Node && !rootRef.value.contains(event.target)) {
        open.value = false;
    }
}

function onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") open.value = false;
}

// 面板只在打开期间监听文档：点面板外或按 Escape 收起。
watch(open, (isOpen) => {
    if (isOpen) {
        document.addEventListener("pointerdown", onDocumentPointerDown);
        document.addEventListener("keydown", onDocumentKeydown);
    } else {
        document.removeEventListener("pointerdown", onDocumentPointerDown);
        document.removeEventListener("keydown", onDocumentKeydown);
    }
});

onUnmounted(() => {
    document.removeEventListener("pointerdown", onDocumentPointerDown);
    document.removeEventListener("keydown", onDocumentKeydown);
});

const indicatorColor = computed(() => {
    if (props.connectionState === "offline" || props.status.state === "degraded") {
        return "var(--status-danger)";
    }
    if (props.status.state === "watching") {
        return "var(--status-success)";
    }
    return "var(--status-info)";
});

const formattedBeat = computed(() => {
    const date = new Date(props.status.lastBeatIso);
    if (Number.isNaN(date.getTime())) return props.status.lastBeatIso;
    return date.toLocaleTimeString("zh-CN", {hour12: false});
});

function channelDotColor(channelStatus: "healthy" | "standby" | "degraded"): string {
    if (channelStatus === "healthy") return "var(--status-success)";
    if (channelStatus === "standby") return "var(--status-info)";
    return "var(--status-danger)";
}
</script>

<template>
    <div ref="rootRef" class="relative" data-cosmos-watchdog>
        <button
            type="button"
            class="inline-flex max-w-[260px] items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
            style="background: var(--bg-panel); border-color: var(--border-color); color: var(--text-main);"
            :aria-expanded="open"
            data-cosmos-watchdog-trigger
            @click="open = !open"
        >
            <span
                class="h-2 w-2 shrink-0 rounded-full"
                :style="{background: indicatorColor}"
            />
            <span class="truncate">{{ status.summary }}</span>
            <span class="text-[10px]" style="color: var(--text-muted);">{{ open ? "▲" : "▼" }}</span>
        </button>

        <div
            v-if="open"
            class="absolute right-0 top-full z-40 mt-2 w-[min(340px,90vw)] rounded-xl border p-4"
            style="background: var(--bg-panel); border-color: var(--border-strong); box-shadow: var(--shadow-panel);"
            data-cosmos-watchdog-panel
        >
            <div class="flex items-center justify-between border-b pb-2.5" style="border-color: var(--border-color);">
                <div>
                    <div class="text-xs font-semibold" style="color: var(--text-main);">Watchdog 值守</div>
                    <div class="mt-0.5 text-[11px]" style="color: var(--text-muted);">
                        最近心跳 {{ formattedBeat }} · 下次巡检 {{ status.nextCheckSeconds }}s
                    </div>
                </div>
                <span
                    class="rounded-full px-2 py-0.5 text-[11px] font-medium"
                    :style="connectionState === 'online'
                        ? {background: 'var(--status-success-bg)', color: 'var(--status-success)'}
                        : {background: 'var(--status-danger-bg)', color: 'var(--status-danger)'}"
                >
                    {{ connectionState === "online" ? "RPC 在线" : "RPC 离线" }}
                </span>
            </div>

            <ul class="mt-3 space-y-2">
                <li
                    v-for="channel in status.channels"
                    :key="channel.id"
                    class="rounded-lg border px-3 py-2"
                    style="background: var(--bg-subtle); border-color: var(--border-color);"
                >
                    <div class="flex items-center gap-2 text-xs font-medium" style="color: var(--text-main);">
                        <span class="h-1.5 w-1.5 shrink-0 rounded-full" :style="{background: channelDotColor(channel.status)}" />
                        <span>{{ channel.name }}</span>
                    </div>
                    <p class="mt-1 text-[11px] leading-relaxed" style="color: var(--text-secondary);">
                        {{ channel.detail }}
                    </p>
                </li>
            </ul>
        </div>
    </div>
</template>
