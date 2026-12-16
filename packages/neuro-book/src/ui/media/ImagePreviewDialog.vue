<script setup lang="ts">
/**
 * 应用内部的大图预览对话框（原 nb-ui `ImagePreviewDialog` 下沉至此，供 MarkdownControl 与 StickerPickerPanel 共用）。
 */
import {computed, nextTick, onBeforeUnmount, ref, watch} from "vue";
import {Button, CopyButton, ModalDialog, Spinner} from "@notnotype/nb-ui/components";
import {useUiText} from "@notnotype/nb-ui/text-port";

const props = withDefaults(defineProps<{
    open: boolean;
    src: string;
    alt: string;
    downloadName?: string;
    minSize?: number;
    copyText?: string;
    copyLabel?: string;
    teleportTarget?: string | false;
}>(), {
    downloadName: "",
    minSize: 0,
    copyText: undefined,
    copyLabel: undefined,
    teleportTarget: undefined,
});

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
}>();

const text = useUiText();
const loadState = ref<"loading" | "loaded" | "error">("loading");
const retryNonce = ref(0);
const requestUrl = computed(() => retryNonce.value === 0 || /^(?:blob|data):/u.test(props.src)
    ? props.src
    : `${props.src}${props.src.includes("?") ? "&" : "?"}previewRetry=${String(retryNonce.value)}`);

const PLACEHOLDER = {width: 320, height: 200};
const HOST_GAP = 16;
const MIN_STAGE_WIDTH = 240;

const stageRef = ref<HTMLElement | null>(null);
const natural = ref<{width: number; height: number} | null>(null);
const displaySize = ref({...PLACEHOLDER});
const sizeStyle = computed(() => ({width: `${displaySize.value.width}px`, height: `${displaySize.value.height}px`}));
const minStageWidth = ref(MIN_STAGE_WIDTH);
const stageStyle = computed(() => ({
    minWidth: `${minStageWidth.value}px`,
    ...(loadState.value === "loaded" ? {} : sizeStyle.value),
}));
let hostObserver: ResizeObserver | null = null;

function previewImageSize(raw: {width: number; height: number}, available: {width: number; height: number}, minSize: number) {
    const enlarge = Math.max(1, minSize / Math.max(raw.width, raw.height));
    const scale = Math.min(enlarge, available.width / raw.width, available.height / raw.height);
    return {width: Math.max(1, Math.floor(raw.width * scale)), height: Math.max(1, Math.floor(raw.height * scale))};
}

watch(() => [props.open, props.src], () => {
    loadState.value = "loading";
    retryNonce.value = 0;
    natural.value = null;
});

function measure(): void {
    const stage = stageRef.value;
    const panel = stage?.closest<HTMLElement>("[role='dialog']");
    const host = panel?.parentElement;
    if (!stage || !panel || !host) return;
    const panelStyle = getComputedStyle(panel);
    const chromeWidth = Number.parseFloat(panelStyle.paddingLeft) + Number.parseFloat(panelStyle.paddingRight)
        + Number.parseFloat(panelStyle.borderLeftWidth) + Number.parseFloat(panelStyle.borderRightWidth);
    const chromeHeight = panel.offsetHeight - stage.offsetHeight;
    const availableWidth = Math.max(1, host.clientWidth - HOST_GAP * 2 - chromeWidth);
    const availableHeight = Math.max(1, host.clientHeight - HOST_GAP * 2 - chromeHeight);
    minStageWidth.value = Math.min(MIN_STAGE_WIDTH, availableWidth);
    displaySize.value = previewImageSize(natural.value ?? PLACEHOLDER, {width: availableWidth, height: availableHeight}, natural.value === null ? 0 : props.minSize);
    if (!hostObserver && typeof ResizeObserver !== "undefined") {
        hostObserver = new ResizeObserver(() => measure());
        hostObserver.observe(host);
    }
}

function stopObserving(): void {
    hostObserver?.disconnect();
    hostObserver = null;
}

watch(() => props.open, async (open) => {
    stopObserving();
    if (open) {
        await nextTick();
        measure();
    }
}, {immediate: true});

onBeforeUnmount(stopObserving);

function onLoad(event: Event): void {
    const image = event.target as HTMLImageElement;
    natural.value = image.naturalWidth > 0 && image.naturalHeight > 0 ? {width: image.naturalWidth, height: image.naturalHeight} : null;
    loadState.value = "loaded";
    measure();
}

function onError(): void {
    loadState.value = "error";
    natural.value = null;
    measure();
}

function retry(): void {
    loadState.value = "loading";
    retryNonce.value += 1;
}
</script>

<template>
    <!-- 挡页面：只看，大图预览单张图片并提供下载与复制 -->
    <ModalDialog
        :open="props.open"
        :title="props.alt"
        closable
        :close-label="text('imagePreviewDialog.close')"
        width="fit-content"
        height="auto"
        max-height="100%"
        :show-footer="false"
        body-class="!overflow-hidden"
        header-class="nb-image-preview__header"
        :teleport-target="props.teleportTarget"
        @update:open="emit('update:open', $event)"
    >
        <template #header-extra>
            <CopyButton v-if="props.copyText !== undefined" :text="props.copyText" :label="props.copyLabel" icon-only data-image-preview-copy />
            <a :href="props.src" :download="props.downloadName" class="nb-image-preview__download nb-ui-focus-ring" :title="text('imagePreviewDialog.downloadOriginal')" :aria-label="text('imagePreviewDialog.downloadOriginal')">
                <span class="i-lucide-download h-4 w-4" aria-hidden="true"></span>
            </a>
        </template>
        <div ref="stageRef" class="nb-image-preview__stage" :style="stageStyle">
            <Spinner v-if="loadState === 'loading'" size="lg" :label="text('imagePreviewDialog.loading')" />
            <img v-if="props.open && props.src && loadState !== 'error'" :key="retryNonce" :src="requestUrl" :alt="props.alt" class="nb-image-preview__image" :class="{'is-loading': loadState === 'loading'}" :style="loadState === 'loaded' ? sizeStyle : undefined" @load="onLoad" @error="onError">
            <div v-if="loadState === 'error'" class="nb-image-preview__error" role="alert">
                <span class="i-lucide-image-off h-7 w-7" aria-hidden="true"></span>
                <span>{{ text("imagePreviewDialog.loadFailed") }}</span>
                <Button size="sm" variant="secondary" icon-class="i-lucide-refresh-cw" @click="retry">
                    {{ text("imagePreviewDialog.retry") }}
                </Button>
            </div>
        </div>
    </ModalDialog>
</template>

<style scoped>
:global(.nb-image-preview__header) {
    width: 0;
    min-width: 100%;
}

.nb-image-preview__stage {
    position: relative;
    display: flex;
    min-height: 120px;
    max-width: 100%;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

.nb-image-preview__image {
    display: block;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
}

.nb-image-preview__image.is-loading {
    position: absolute;
    opacity: 0;
}

.nb-image-preview__error {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-6);
    color: var(--status-danger);
    font-size: var(--text-sm);
    text-align: center;
}

.nb-image-preview__download {
    display: inline-flex;
    flex: none;
    width: 32px;
    height: 32px;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.nb-image-preview__download:hover {
    background: color-mix(in srgb, var(--text-main) 15%, transparent);
    color: var(--text-main);
}
</style>
