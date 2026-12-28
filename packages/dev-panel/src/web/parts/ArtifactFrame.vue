<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {ARTIFACT_VIEWPORTS, stageFrameStyle, type ArtifactViewport} from "../host/artifact-stage.js";
import {useBackLayer} from "../host/back-layers.js";

export type {ArtifactViewport};

/**
 * 产物的原页画布（t15 抽出，t25 升级舞台工具条与全屏预览层，t27 升级贴边无框与全屏子页标注）：
 * - 产物页传 `toolbar=false`、`framed=false`，由单条顶栏受控驱动 `viewport`、`fullscreen`；
 * - 速览面板（TaskPage）保留内置轻量工具条；
 * - 主沙箱 iframe 保持原地挂载，全屏切换不重载；
 * - 响应宿主传入的 `fullscreenSubpage`，弹出同产物子页全屏交互预览层，并允许在子页内直接标注。
 * 契约见同名 .md。
 */
const props = withDefaults(
    defineProps<{
        src: string;
        title: string;
        note?: string | null;
        toolbar?: boolean;
        framed?: boolean;
        annotateMode?: boolean;
        canAnnotate?: boolean;
        annotationCount?: number;
        fullscreenSubpage?: {url: string; title: string; page: string; kind?: "subpage" | "lab"; openExternalUrl?: string} | null;
    }>(),
    {
        note: null,
        toolbar: true,
        framed: true,
        annotateMode: false,
        canAnnotate: false,
        annotationCount: 0,
        fullscreenSubpage: null,
    },
);

const viewport = defineModel<ArtifactViewport>("viewport", {default: "auto"});
const fullscreen = defineModel<boolean>("fullscreen", {default: false});

const emit = defineEmits<{
    "toggle-annotate": [viaKeyboard: boolean];
    "close-fullscreen-subpage": [];
}>();

const frame = ref<HTMLIFrameElement | null>(null);
const subpageFrame = ref<HTMLIFrameElement | null>(null);
const subpageViewport = ref<ArtifactViewport>("auto");

const VIEWPORTS = ARTIFACT_VIEWPORTS;
const showBar = computed(() => props.toolbar || Boolean(props.note));

watch(() => props.fullscreenSubpage, (subpage) => {
    if (subpage) subpageViewport.value = "auto";
});

// 自带工具条的全屏（速览面板）在这里登记返回键；受控用法的全屏与子页预览由宿主登记。
useBackLayer(() => fullscreen.value, () => (fullscreen.value = false));

function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (props.fullscreenSubpage) {
        if (props.annotateMode) return;
        event.preventDefault();
        emit("close-fullscreen-subpage");
        return;
    }
    if (props.annotateMode) return;
    if (fullscreen.value) {
        event.preventDefault();
        fullscreen.value = false;
    }
}

function onWindowMessage(event: MessageEvent): void {
    if (!props.fullscreenSubpage || props.fullscreenSubpage.kind !== "lab") return;
    if (event.source !== subpageFrame.value?.contentWindow) return;
    const data = event.data as {type?: unknown} | null;
    if (data && typeof data === "object" && data.type === "nb-lab:escape") {
        emit("close-fullscreen-subpage");
    }
}

onMounted(() => {
    window.addEventListener("keydown", onWindowKeydown);
    window.addEventListener("message", onWindowMessage);
});
onBeforeUnmount(() => {
    window.removeEventListener("keydown", onWindowKeydown);
    window.removeEventListener("message", onWindowMessage);
});

const frameStyle = stageFrameStyle;

/** iframe 的窗口：产物页拿它和页面里的答题控件、标注层与 `window.nbdev` SDK 对话，只收它发来的消息。 */
defineExpose({
    contentWindow: (): Window | null => frame.value?.contentWindow ?? null,
    subpageContentWindow: (): Window | null => subpageFrame.value?.contentWindow ?? null,
    focusFrame: (): void => {
        if (props.fullscreenSubpage && subpageFrame.value) subpageFrame.value.focus();
        else frame.value?.focus();
    },
});
</script>

<template>
    <section
        class="flex min-h-0 min-w-0 flex-1 flex-col"
        :class="[
            showBar ? 'gap-1' : undefined,
            fullscreen ? 'nbdev-stage-fullscreen fixed inset-0 z-40' : undefined,
            fullscreen && framed ? 'p-3' : undefined,
        ]"
        :data-stage-fullscreen="fullscreen ? 'true' : undefined"
    >
        <div
            v-if="showBar"
            class="nbdev-stage-bar flex shrink-0 flex-wrap items-center justify-between gap-2 border-[var(--divider)] px-2.5 py-1"
            :class="framed ? 'rounded-[var(--radius-control)] border' : 'border-b'"
        >
            <div class="flex min-w-0 flex-wrap items-center gap-2">
                <p v-if="note" class="nbdev-note flex items-center gap-1.5">
                    <span class="i-lucide-info size-3.5 shrink-0" aria-hidden="true" />{{ note }}
                </p>
            </div>
            <div v-if="toolbar" class="ml-auto flex flex-wrap items-center gap-1.5">
                <div class="nbdev-stage-group inline-flex items-center rounded-[var(--radius-control)] border border-[var(--divider)] p-0.5" role="group" aria-label="视口模拟">
                    <button
                        v-for="item in VIEWPORTS"
                        :key="item.id"
                        type="button"
                        class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 text-[var(--text-xs)]"
                        :class="viewport === item.id ? 'nbdev-stage-btn-active' : undefined"
                        :aria-pressed="viewport === item.id"
                        :data-stage-viewport="item.id"
                        @click="viewport = item.id"
                    >
                        <span :class="[item.icon, 'size-3.5']" aria-hidden="true" />
                        <span>{{ item.label }}</span>
                    </button>
                </div>
                <button
                    type="button"
                    class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] px-2 py-1 text-[var(--text-xs)]"
                    :class="fullscreen ? 'nbdev-stage-btn-active' : undefined"
                    :aria-pressed="fullscreen"
                    data-stage-action="fullscreen"
                    @click="fullscreen = !fullscreen"
                >
                    <span :class="[fullscreen ? 'i-lucide-minimize-2' : 'i-lucide-expand', 'size-3.5']" aria-hidden="true" />
                    <span>{{ fullscreen ? "退出全屏" : "全屏画布" }}</span>
                </button>
            </div>
        </div>

        <div
            class="relative flex min-h-0 flex-1 overflow-x-auto"
            :class="[
                framed ? 'rounded-[var(--radius-panel)] border border-[var(--divider)]' : undefined,
                viewport === 'auto' ? undefined : 'nbdev-stage-tray justify-center p-3',
            ]"
            :data-stage-viewport-current="viewport"
        >
            <div
                class="relative flex min-h-0 flex-col"
                :class="viewport === 'auto' ? 'w-full flex-1' : 'h-full shrink-0'"
                :style="viewport === 'auto' ? undefined : {width: `${viewport}px`}"
            >
                <!-- 产物页按亮色画、多半没有自己的底色：iframe 定死亮色并垫白底，理由见同名 .md。 -->
                <!-- 换产物时换一个 iframe 元素：改原元素的 `src` 会在浏览器历史里记一条，返回键先退回上一块板子。 -->
                <iframe
                    :key="src"
                    ref="frame"
                    :src="src"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                    referrerpolicy="no-referrer"
                    class="min-h-0 flex-1 border-0"
                    :class="viewport === 'auto' ? 'w-full' : 'rounded-[var(--radius-control)] shadow-sm'"
                    :style="frameStyle(viewport)"
                    :title="title"
                />
            </div>
        </div>

        <!-- `window.nbdev.stage.openFullscreen` 触发的同产物子页全屏预览层。 -->
        <div
            v-if="fullscreenSubpage"
            class="nbdev-stage-fullscreen fixed inset-0 z-40 flex flex-col"
            role="dialog"
            aria-modal="true"
            :aria-label="fullscreenSubpage.title"
            data-stage-subpage-modal="true"
        >
            <header class="nbdev-stage-bar flex h-11 shrink-0 items-center justify-between gap-2 border-b border-[var(--divider)] px-3">
                <h2 class="nbdev-card-title min-w-0 flex-1 truncate">{{ fullscreenSubpage.title }}</h2>
                <div class="flex shrink-0 items-center gap-1.5">
                    <Button
                        v-if="canAnnotate && fullscreenSubpage.kind !== 'lab'"
                        size="sm"
                        :variant="annotateMode ? 'primary' : 'ghost'"
                        icon-class="i-lucide-highlighter"
                        :aria-pressed="annotateMode"
                        data-stage-action="subpage-annotate"
                        @click="(e: MouseEvent) => emit('toggle-annotate', e.detail === 0)"
                    >
                        标注<template v-if="annotationCount > 0"> <span class="nbdev-num">{{ annotationCount }}</span></template>
                    </Button>
                    <a
                        v-if="fullscreenSubpage.kind === 'lab' && fullscreenSubpage.openExternalUrl"
                        :href="fullscreenSubpage.openExternalUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] px-2 py-1 text-[var(--text-xs)] no-underline"
                        data-stage-action="open-lab-external"
                    >
                        <span>在 Lab 打开</span>
                        <span class="i-lucide-external-link size-3.5" aria-hidden="true" />
                    </a>
                    <div class="nbdev-stage-group hidden items-center rounded-[var(--radius-control)] border border-[var(--divider)] p-0.5 sm:inline-flex" role="group" aria-label="预览视口">
                        <button
                            v-for="item in VIEWPORTS"
                            :key="item.id"
                            type="button"
                            class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 text-[var(--text-xs)]"
                            :class="subpageViewport === item.id ? 'nbdev-stage-btn-active' : undefined"
                            :aria-pressed="subpageViewport === item.id"
                            @click="subpageViewport = item.id"
                        >
                            <span :class="[item.icon, 'size-3.5']" aria-hidden="true" />
                            <span>{{ item.label }}</span>
                        </button>
                    </div>
                    <Button size="sm" variant="ghost" icon-class="i-lucide-x" data-stage-action="close-subpage" @click="emit('close-fullscreen-subpage')">关闭 (Esc)</Button>
                </div>
            </header>
            <div
                class="relative flex min-h-0 flex-1 overflow-x-auto"
                :class="subpageViewport === 'auto' ? undefined : 'nbdev-stage-tray justify-center p-3'"
            >
                <iframe
                    :key="fullscreenSubpage.url"
                    ref="subpageFrame"
                    :src="fullscreenSubpage.url"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                    referrerpolicy="no-referrer"
                    class="min-h-0 border-0"
                    :class="subpageViewport === 'auto' ? 'w-full flex-1' : 'h-full shrink-0 rounded-[var(--radius-control)] shadow-sm'"
                    :style="frameStyle(subpageViewport)"
                    :title="fullscreenSubpage.title"
                />
            </div>
        </div>
    </section>
</template>

<style scoped>
.nbdev-stage-fullscreen {
    background: var(--bg-main);
}
.nbdev-stage-bar {
    background: var(--toolbar-surface, var(--bg-main));
}
.nbdev-stage-group {
    background: var(--bg-panel);
}
.nbdev-stage-btn {
    color: var(--text-secondary);
    cursor: pointer;
    transition: background-color var(--motion-fast) ease, color var(--motion-fast) ease;
}
.nbdev-stage-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.nbdev-stage-btn-active {
    background: var(--accent-bg);
    color: var(--accent-text, var(--accent-main));
    font-weight: 500;
}
.nbdev-stage-tray {
    background: var(--bg-subtle);
}
</style>
