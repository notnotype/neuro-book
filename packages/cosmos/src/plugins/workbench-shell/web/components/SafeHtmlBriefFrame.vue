<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref, watch} from "vue";

import {
    buildSafeHtmlSrcDoc,
    generateSafeHtmlMountToken,
    isSafeHtmlEscapeMessage,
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
    evidence: ReadonlyArray<SafeHtmlEvidenceItem>;
    appearance?: SafeHtmlAppearance;
}>(), {
    appearance: "light",
});

const emit = defineEmits<{
    heightChange: [height: number];
    /** 沙箱内按了 Escape；焦点在 iframe 里时宿主页面收不到按键，由这里转发。 */
    escape: [];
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

// 沙箱里的脚本可以把 iframe 自己导航到别的页面（sandbox 只拦顶层导航）：srcdoc 的首次加载之后
// 再出现 load 就说明已离开简报，此时撤掉 iframe，不让外框继续把别的页面当作这份简报展示。
const loadCount = ref(0);
const navigatedAway = computed(() => loadCount.value > 1);

// 换外观会重写 srcdoc 并触发新的首次加载，不是被导航走，先清零。
watch(srcDoc, () => {
    loadCount.value = 0;
});

function onFrameLoad(): void {
    loadCount.value += 1;
}

function onWindowMessage(event: MessageEvent): void {
    const expectedSource = iframeRef.value?.contentWindow ?? null;
    const message = {origin: event.origin, data: event.data, source: event.source};
    if (isSafeHtmlEscapeMessage(message, expectedSource, mountToken)) {
        emit("escape");
        return;
    }
    const parsed = parseSafeHtmlHeightMessage(
        message,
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
                        简报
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
        <p
            v-if="navigatedAway"
            role="status"
            class="rounded-lg border px-4 py-6 text-center text-sm"
            style="border-color: var(--border-color); background: var(--bg-panel); color: var(--text-secondary);"
            data-cosmos-sandbox-navigated
        >
            这份简报已离开原页面，已停止显示。
        </p>
        <iframe
            v-else
            ref="iframeRef"
            :title="headline"
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            :srcdoc="srcDoc"
            :style="{height: `${frameHeight}px`, borderColor: 'var(--border-color)', background: 'var(--bg-panel)', transitionDuration: 'var(--motion-fast)'}"
            class="block w-full rounded-lg border transition-[height]"
            data-cosmos-sandbox-iframe
            @load="onFrameLoad"
        />

        <footer v-if="evidence.length > 0" class="mt-3 space-y-2 border-t pt-3" style="border-color: var(--border-color);">
            <div class="text-xs font-medium" style="color: var(--text-muted);">
                溯源证据（{{ evidence.length }} 条）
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
