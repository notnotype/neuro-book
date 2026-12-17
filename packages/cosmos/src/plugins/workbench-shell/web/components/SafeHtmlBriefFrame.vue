<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref} from "vue";

import {
    buildSafeHtmlSrcDoc,
    generateSafeHtmlMountToken,
    parseSafeHtmlHeightMessage,
    SAFE_HTML_HEIGHT_DEFAULT,
} from "cosmos/shared/safe-html/sandbox";
import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

export interface SafeHtmlEvidenceItem {
    readonly itemId: string;
    readonly sourceName: string;
    readonly quote: string;
}

const props = withDefaults(defineProps<{
    headline: string;
    summary: string;
    html: string;
    htmlSha256: string;
    evidence: ReadonlyArray<SafeHtmlEvidenceItem>;
    appearance?: SafeHtmlAppearance;
}>(), {
    appearance: "light",
});

const emit = defineEmits<{
    heightChange: [height: number];
}>();

const iframeRef = ref<HTMLIFrameElement | null>(null);
const frameHeight = ref<number>(SAFE_HTML_HEIGHT_DEFAULT);
const mountToken = generateSafeHtmlMountToken();

const srcDoc = computed(() =>
    buildSafeHtmlSrcDoc({
        html: props.html,
        token: mountToken,
        appearance: props.appearance,
    }),
);

const shortHash = computed(() => props.htmlSha256.slice(0, 12));

function onWindowMessage(event: MessageEvent): void {
    const expectedSource = iframeRef.value?.contentWindow ?? null;
    const parsed = parseSafeHtmlHeightMessage(
        {origin: event.origin, data: event.data, source: event.source},
        expectedSource,
        mountToken,
    );
    if (parsed !== null && parsed !== frameHeight.value) {
        frameHeight.value = parsed;
        emit("heightChange", parsed);
    }
}

onMounted(() => {
    window.addEventListener("message", onWindowMessage);
});

onUnmounted(() => {
    window.removeEventListener("message", onWindowMessage);
});
</script>

<template>
    <section
        class="cosmos-safe-frame rounded-xl border p-4"
        style="background: var(--bg-subtle); border-color: var(--border-color);"
        data-cosmos-safe-html-frame
    >
        <header class="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3" style="border-color: var(--border-color);">
            <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                    <span
                        class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
                        style="background: var(--status-info-bg); color: var(--status-info); border: 1px solid var(--status-info-border);"
                    >
                        隔离沙箱视图
                    </span>
                    <span class="font-mono text-xs" style="color: var(--text-muted);">
                        SHA-256 {{ shortHash }}
                    </span>
                </div>
                <h4 class="mt-1.5 text-sm font-semibold" style="color: var(--text-main);">
                    {{ headline }}
                </h4>
                <p class="mt-0.5 text-xs leading-relaxed" style="color: var(--text-secondary);">
                    {{ summary }}
                </p>
            </div>
        </header>

        <!-- 严格锁定 sandbox="allow-scripts"（绝不加 allow-same-origin），确保 opaque origin="null" -->
        <iframe
            ref="iframeRef"
            :title="headline"
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            :srcdoc="srcDoc"
            :style="{height: `${frameHeight}px`, borderColor: 'var(--border-color)', background: 'var(--bg-panel)'}"
            class="block w-full rounded-lg border transition-[height] duration-150"
            data-cosmos-sandbox-iframe
        />

        <footer v-if="evidence.length > 0" class="mt-3 space-y-2 border-t pt-3" style="border-color: var(--border-color);">
            <div class="text-xs font-medium" style="color: var(--text-muted);">
                宿主侧溯源证据（{{ evidence.length }} 条 · 沙箱脚本不可篡改）
            </div>
            <ul class="space-y-1.5">
                <li
                    v-for="item in evidence"
                    :key="item.itemId"
                    class="rounded-lg border px-3 py-2 text-xs"
                    style="background: var(--bg-panel); border-color: var(--border-color);"
                >
                    <span class="font-semibold" style="color: var(--text-main);">{{ item.sourceName }}</span>
                    <span class="mx-1.5" style="color: var(--text-muted);">·</span>
                    <span style="color: var(--text-secondary);">{{ item.quote }}</span>
                </li>
            </ul>
        </footer>
    </section>
</template>
