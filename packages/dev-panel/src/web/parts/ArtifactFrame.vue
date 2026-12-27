<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import type {BridgePin} from "../bridge/protocol.js";
import {ARTIFACT_VIEWPORTS, pinPopoverPosition, stageClickPercent, stageFrameStyle, type ArtifactViewport} from "../host/artifact-stage.js";

export type {ArtifactViewport};

/**
 * 产物的原页画布（t15 抽出，t25 升级舞台工具条与全屏预览层，t27 支持贴边无框与受控顶栏）：
 * - 产物页传 `toolbar=false`、`framed=false`，由单条顶栏受控驱动 `viewport`、`fullscreen`；
 * - 速览面板（TaskPage）可保留内置轻量工具条；
 * - 主沙箱 iframe 保持原地挂载，全屏切换不重载；
 * - 响应宿主传入的 `fullscreenSubpage`，弹出同产物子页全屏交互预览层。
 * 契约见同名 .md。
 */
const props = withDefaults(
    defineProps<{
        src: string;
        title: string;
        note?: string | null;
        toolbar?: boolean;
        framed?: boolean;
        pinnable?: boolean;
        pins?: readonly BridgePin[];
        fullscreenSubpage?: {url: string; title: string} | null;
    }>(),
    {
        note: null,
        toolbar: true,
        framed: true,
        pinnable: false,
        pins: () => [],
        fullscreenSubpage: null,
    },
);

const viewport = defineModel<ArtifactViewport>("viewport", {default: "auto"});
const fullscreen = defineModel<boolean>("fullscreen", {default: false});
const pinMode = defineModel<boolean>("pinMode", {default: false});

const emit = defineEmits<{
    "add-pin": [pin: {xPct: number; yPct: number; label: string; note: string}];
    "remove-pin": [id: string];
    "close-fullscreen-subpage": [];
}>();

const frame = ref<HTMLIFrameElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const pinNoteInput = ref<HTMLInputElement | null>(null);

const subpageViewport = ref<ArtifactViewport>("auto");
const pendingPin = ref<{xPct: number; yPct: number} | null>(null);
const pinLabel = ref("");
const pinNote = ref("");
const selectedPinId = ref<string | null>(null);

const VIEWPORTS = ARTIFACT_VIEWPORTS;

const selectedPin = computed(() => props.pins.find((pin) => pin.id === selectedPinId.value) ?? null);
const showBar = computed(() => props.toolbar || Boolean(props.note));

watch(() => props.pinnable, (allowed) => {
    if (!allowed) {
        pinMode.value = false;
        pendingPin.value = null;
        selectedPinId.value = null;
    }
});

watch(pinMode, (active) => {
    if (!active) {
        pendingPin.value = null;
        selectedPinId.value = null;
    }
});

watch(() => props.fullscreenSubpage, (subpage) => {
    if (subpage) subpageViewport.value = "auto";
});

function togglePinMode(): void {
    pinMode.value = !pinMode.value;
    pendingPin.value = null;
    selectedPinId.value = null;
}

function onStageClick(event: MouseEvent): void {
    if (!pinMode.value) return;
    const host = stageEl.value;
    if (!host) return;
    const pos = stageClickPercent(event, host.getBoundingClientRect());
    if (!pos) return;
    selectedPinId.value = null;
    pendingPin.value = pos;
    pinLabel.value = "";
    pinNote.value = "";
    void nextTick(() => pinNoteInput.value?.focus());
}

function submitPin(): void {
    const pos = pendingPin.value;
    const note = pinNote.value.trim();
    if (!pos || note === "") return;
    emit("add-pin", {xPct: pos.xPct, yPct: pos.yPct, label: pinLabel.value.trim(), note});
    pendingPin.value = null;
    pinLabel.value = "";
    pinNote.value = "";
}

function cancelPin(): void {
    pendingPin.value = null;
    pinLabel.value = "";
    pinNote.value = "";
}

function removePin(id: string): void {
    emit("remove-pin", id);
    if (selectedPinId.value === id) selectedPinId.value = null;
}

function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (props.fullscreenSubpage) {
        event.preventDefault();
        emit("close-fullscreen-subpage");
        return;
    }
    if (pendingPin.value) {
        event.preventDefault();
        cancelPin();
        return;
    }
    if (selectedPinId.value !== null) {
        event.preventDefault();
        selectedPinId.value = null;
        return;
    }
    if (pinMode.value) {
        event.preventDefault();
        pinMode.value = false;
        return;
    }
    if (fullscreen.value) {
        event.preventDefault();
        fullscreen.value = false;
    }
}

onMounted(() => window.addEventListener("keydown", onWindowKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onWindowKeydown));

const frameStyle = stageFrameStyle;
const popoverPosition = pinPopoverPosition;

/** iframe 的窗口：产物页拿它和页面里的答题控件与 `window.nbdev` SDK 对话（t23、t25），只收它发来的消息。 */
defineExpose({contentWindow: (): Window | null => frame.value?.contentWindow ?? null});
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
                <span v-if="pinMode" class="nbdev-note nbdev-accent flex items-center gap-1">
                    <span class="i-lucide-crosshair size-3.5" aria-hidden="true" />点击画布插图钉 · Esc 退出
                </span>
                <span v-else-if="pins.length > 0" class="nbdev-note nbdev-num flex items-center gap-1">
                    <span class="i-lucide-map-pin size-3.5" aria-hidden="true" />{{ pins.length }} 条图钉
                </span>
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
                    v-if="pinnable"
                    type="button"
                    class="nbdev-stage-btn inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] px-2 py-1 text-[var(--text-xs)]"
                    :class="pinMode ? 'nbdev-stage-btn-active' : undefined"
                    :aria-pressed="pinMode"
                    data-stage-action="pin"
                    @click="togglePinMode"
                >
                    <span class="i-lucide-map-pin size-3.5" aria-hidden="true" />
                    <span>图钉批注<template v-if="pins.length > 0"> ({{ pins.length }})</template></span>
                </button>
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
                ref="stageEl"
                class="relative flex min-h-0 flex-col"
                :class="viewport === 'auto' ? 'w-full flex-1' : 'h-full shrink-0'"
                :style="viewport === 'auto' ? undefined : {width: `${viewport}px`}"
            >
                <!-- 产物页按亮色画、多半没有自己的底色：iframe 定死亮色并垫白底，理由见同名 .md。 -->
                <iframe
                    ref="frame"
                    :src="src"
                    sandbox="allow-scripts allow-forms allow-popups"
                    referrerpolicy="no-referrer"
                    class="min-h-0 flex-1 border-0"
                    :class="viewport === 'auto' ? 'w-full' : 'rounded-[var(--radius-control)] shadow-sm'"
                    :style="frameStyle(viewport)"
                    :title="title"
                />

                <!-- 图钉批注层：只在开启图钉模式时拦截点击，关闭时完全不挡原型交互。 -->
                <div
                    v-if="pinMode"
                    class="absolute inset-0 z-10 cursor-crosshair"
                    data-stage-pin-layer="true"
                    @click.self="onStageClick"
                >
                    <button
                        v-for="(pin, index) in pins"
                        :key="pin.id"
                        type="button"
                        class="nbdev-pin-marker absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-semibold shadow-sm"
                        :style="{left: `${pin.xPct}%`, top: `${pin.yPct}%`}"
                        :title="`${pin.label || `#${index + 1}`}：${pin.note}`"
                        :aria-label="`图钉 ${index + 1}：${pin.note}`"
                        @click.stop="selectedPinId = selectedPinId === pin.id ? null : pin.id; pendingPin = null"
                    >
                        {{ index + 1 }}
                    </button>

                    <div
                        v-if="selectedPin"
                        class="nbdev-surface absolute z-20 flex w-64 flex-col gap-2 p-3 shadow-lg"
                        :style="popoverPosition(selectedPin.xPct, selectedPin.yPct)"
                        @click.stop
                    >
                        <div class="flex items-center justify-between gap-2">
                            <span class="nbdev-card-title truncate">{{ selectedPin.label || "图钉批注" }}</span>
                            <span class="nbdev-caption nbdev-num">{{ selectedPin.xPct }}%, {{ selectedPin.yPct }}%</span>
                        </div>
                        <p class="nbdev-body break-words">{{ selectedPin.note }}</p>
                        <div class="flex items-center justify-end gap-1.5">
                            <Button size="sm" variant="ghost" @click="selectedPinId = null">关闭</Button>
                            <Button size="sm" variant="ghost" icon-class="i-lucide-trash-2" @click="removePin(selectedPin.id)">删除</Button>
                        </div>
                    </div>

                    <form
                        v-if="pendingPin"
                        class="nbdev-surface absolute z-20 flex w-72 flex-col gap-2 p-3 shadow-lg"
                        :style="popoverPosition(pendingPin.xPct, pendingPin.yPct)"
                        @click.stop
                        @submit.prevent="submitPin"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <span class="nbdev-card-title">新增图钉批注</span>
                            <span class="nbdev-caption nbdev-num">{{ pendingPin.xPct }}%, {{ pendingPin.yPct }}%</span>
                        </div>
                        <input
                            v-model="pinLabel"
                            type="text"
                            maxlength="80"
                            placeholder="位置标签（可选，如 顶栏）"
                            class="nbdev-pin-input w-full rounded-[var(--radius-control)] border border-[var(--control-outline)] px-2 py-1 text-[var(--text-xs)]"
                        >
                        <input
                            ref="pinNoteInput"
                            v-model="pinNote"
                            type="text"
                            maxlength="500"
                            required
                            placeholder="写一句批注"
                            class="nbdev-pin-input w-full rounded-[var(--radius-control)] border border-[var(--control-outline)] px-2 py-1 text-[var(--text-xs)]"
                        >
                        <div class="flex items-center justify-end gap-1.5">
                            <Button size="sm" variant="ghost" type="button" @click="cancelPin">取消</Button>
                            <Button size="sm" variant="primary" type="submit" :disabled="pinNote.trim() === ''">添加</Button>
                        </div>
                    </form>
                </div>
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
                    <div class="nbdev-stage-group inline-flex items-center rounded-[var(--radius-control)] border border-[var(--divider)] p-0.5" role="group" aria-label="预览视口">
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
                    :src="fullscreenSubpage.url"
                    sandbox="allow-scripts allow-forms allow-popups"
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
.nbdev-pin-marker {
    background: var(--accent-main);
    color: var(--text-inverse, #fff);
    border: 2px solid var(--bg-panel);
    cursor: pointer;
}
.nbdev-pin-input {
    background: var(--control-surface, var(--bg-input));
    color: var(--text-main);
}
</style>
