<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref, watch} from "vue";

import type {CosmosThemeId} from "cosmos/shared/palette";
import {
    buildSafeHtmlSrcDoc,
    generateSafeHtmlMountToken,
    isSafeHtmlEscapeMessage,
    parseSafeHtmlHeightMessage,
    SAFE_HTML_HEIGHT_DEFAULT,
} from "cosmos/shared/safe-html/sandbox";
import type {SafeHtmlAppearance} from "cosmos/shared/safe-html/sandbox";

import {useCosmosText} from "../text";

const props = withDefaults(defineProps<{
    /** 简报标题，作 iframe 的无障碍名称。 */
    headline: string;
    html: string;
    appearance?: SafeHtmlAppearance;
    themeId?: CosmosThemeId;
}>(), {
    appearance: "light",
});

const emit = defineEmits<{
    heightChange: [height: number];
    /** 沙箱内按了 Escape；焦点在 iframe 里时宿主页面收不到按键，由这里转发。 */
    escape: [];
}>();

const text = useCosmosText();

const iframeRef = ref<HTMLIFrameElement | null>(null);
const frameHeight = ref<number>(SAFE_HTML_HEIGHT_DEFAULT);
const mountToken = generateSafeHtmlMountToken();

const srcDoc = computed(() =>
    buildSafeHtmlSrcDoc({
        html: props.html,
        token: mountToken,
        appearance: props.appearance,
        ...(props.themeId === undefined ? {} : {themeId: props.themeId}),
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
    <!-- 严格锁定 sandbox="allow-scripts"（绝不加 allow-same-origin），确保 opaque origin="null" -->
    <p
        v-if="navigatedAway"
        role="status"
        class="rounded-[var(--radius-panel)] px-4 py-6 text-center text-sm"
        style="background: var(--bg-subtle); color: var(--text-secondary);"
        data-cosmos-sandbox-navigated
    >
        {{ text.t("sheet.navigated") }}
    </p>
    <iframe
        v-else
        ref="iframeRef"
        :title="props.headline"
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        :srcdoc="srcDoc"
        :style="{height: `${frameHeight}px`}"
        class="block w-full rounded-[var(--radius-panel)] border-0 shadow-[0_0_0_1px_var(--cosmos-line)] transition-[height] duration-[var(--motion-fast)]"
        data-cosmos-sandbox-iframe
        @load="onFrameLoad"
    />
</template>
