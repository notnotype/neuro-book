<script setup lang="ts">
/** 禅模式顶上那一条（同名 .md）：平时不在，指针移到窗口顶边、焦点走进来时浮现。只显示与发事件，做什么由外壳接到命令。 */
import {Popover, Switch, ViewSwitch} from "@notnotype/nb-ui/components";
import {NB_Z_INDEX} from "@notnotype/nb-ui/theme";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import type {Component, FunctionalComponent} from "vue";

import type {ZenPaper} from "../../shared/contracts";
import type {ShownSceneAction} from "../titlebar/titlebar-source";
import {useWorkbenchText} from "../text";
import "nbook/shared/zen-popover.css";

defineOptions({name: "WorkbenchZenBar"});

/** 指针在离窗口顶这么近的地方就浮现。 */
const TOP_ZONE = 44;
/** 指针离开后再停一会儿才收：手抖一下不闪。 */
const LEAVE_MS = 700;
/** 刚进来时自己亮相这么久，让人知道它在这里。 */
const INTRO_MS = 2600;
/** 打字停下这么久之后，顶边那道暗标才再出现。 */
const QUIET_MS = 1800;

export interface ZenBarCounts {
    /** 这一章多少字；还没读到时为 null。 */
    readonly chapter: number | null;
    /** 进禅模式以来净增多少字；写过才显示。 */
    readonly session: number;
    /** 今日多少字；没有统计时为 null。 */
    readonly today: number | null;
}

export interface ZenBarCommand {
    /** 悬停提示，已带上快捷键。 */
    readonly title: string;
    readonly disabled: boolean;
}

const props = withDefaults(defineProps<{
    /** 当前章的号与名字（“第 2 章 · 用钱说话”）；没有时为 null。 */
    chapter: string | null;
    directoryOpen: boolean;
    /** 命令没有登记时为 null，那一枚不画。 */
    previous: ZenBarCommand | null;
    next: ZenBarCommand | null;
    find: ZenBarCommand | null;
    counts: ZenBarCounts;
    /** 场景里按需打开的视图（本章剧情）。 */
    actions: ReadonlyArray<ShownSceneAction>;
    /** 写作助手开着没有；这里没有它时为 null。 */
    companion: boolean | null;
    marksHidden: boolean;
    /** 稿纸自己的标记弹层（`EditorAreaParts.titleTool`）；没有时“标记”只管一键收起与恢复。 */
    marksTool?: {readonly component: Component; readonly panelId: string} | null;
    marksTitle: string;
    exitTitle: string;
    /** 在稿纸上拖过之后是 null：三档都不亮。 */
    paper: ZenPaper | null;
    focusParagraph: boolean;
    centerLine: boolean;
    appearance: "light" | "dark";
    /** 亮相、停留与暗标的计时；测试换成手动的。 */
    clock?: RuntimeClock;
}>(), {clock: () => systemClock, marksTool: null});

const emit = defineEmits<{
    (event: "toggle-directory"): void;
    (event: "previous"): void;
    (event: "next"): void;
    (event: "find"): void;
    (event: "run-action", id: string): void;
    (event: "toggle-companion"): void;
    (event: "toggle-marks"): void;
    (event: "exit"): void;
    (event: "update:paper", value: ZenPaper): void;
    (event: "update:focusParagraph", value: boolean): void;
    (event: "update:centerLine", value: boolean): void;
    (event: "set-appearance", value: "light" | "dark"): void;
    /** 版面或标记弹层关了：焦点该回正文，不然它停在按钮上，顶条就一直不收。 */
    (event: "layout-closed"): void;
}>();

const text = useWorkbenchText();
const bar = ref<HTMLElement | null>(null);
const layoutButton = ref<HTMLButtonElement | null>(null);
const layoutOpen = ref(false);
const marksOpen = ref(false);
/** 没有弹层可借时只画按钮。 */
const MarksButtonOnly: FunctionalComponent = (_props, {slots}) => slots.trigger?.({menu: false});
/** 指针在顶边或条上、焦点在条里。 */
const near = ref(true);
const typing = ref(false);
/** 目录开着时它的开关一直看得见；弹层开着时锚点不能走。 */
const shown = computed(() => near.value || layoutOpen.value || marksOpen.value || props.directoryOpen);

/** 指针此刻就在顶边或条上：焦点走开、弹层关掉时也不收，手还在上面。 */
let pointed = false;
let hideTimer: (() => void) | null = null;
let quietTimer: (() => void) | null = null;
function hold(): void {
    hideTimer?.();
    hideTimer = null;
}
function hideAfter(ms: number): void {
    hold();
    hideTimer = props.clock.schedule(() => {
        hideTimer = null;
        if (!pointed && bar.value?.contains(document.activeElement) !== true) near.value = false;
    }, ms);
}

function onPointer(event: PointerEvent): void {
    // 拖着选字划过顶边不算要它。
    if (event.type === "pointermove" && event.buttons !== 0) return;
    const inside = event.clientY < TOP_ZONE || (event.target instanceof Node && bar.value?.contains(event.target) === true);
    pointed = inside && event.pointerType !== "touch";
    if (inside) {
        hold();
        near.value = true;
    } else if (near.value && hideTimer === null) {
        hideAfter(LEAVE_MS);
    }
}
/** 在稿纸上打字：马上让开。条里没有输入框，弹层开着时不动它。 */
function onInput(event: Event): void {
    if (!(event.target instanceof HTMLElement) || !event.target.isContentEditable) return;
    hold();
    near.value = false;
    typing.value = true;
    quietTimer?.();
    quietTimer = props.clock.schedule(() => {
        typing.value = false;
    }, QUIET_MS);
}
function onFocusOut(event: FocusEvent): void {
    if (!(event.relatedTarget instanceof Node) || bar.value?.contains(event.relatedTarget) !== true) hideAfter(LEAVE_MS);
}

onMounted(() => {
    window.addEventListener("pointermove", onPointer, {passive: true});
    // 触屏没有悬停：点一下顶边。
    window.addEventListener("pointerdown", onPointer, {passive: true});
    window.addEventListener("input", onInput, true);
    hideAfter(INTRO_MS);
});
onBeforeUnmount(() => {
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("pointerdown", onPointer);
    window.removeEventListener("input", onInput, true);
    hold();
    quietTimer?.();
});
/** 关掉的当下就请外壳接回正文，不等弹层退场：那时焦点已经丢了，弹层会把它还给条上的按钮。接着打开的窗口（标记的“设置…”）自己再拿焦点。 */
watch([layoutOpen, marksOpen], (now, before) => {
    if (!now.some((open, index) => before[index] === true && !open)) return;
    hideAfter(LEAVE_MS);
    emit("layout-closed");
});

/** 这次删得比写得多就写负数。 */
const signed = (count: number): string => (count > 0 ? `+${String(count)}` : `−${String(-count)}`);

const papers = computed(() => (["narrow", "standard", "wide"] as const).map((value) => ({value, label: text(`settings.zenPaper.choices.${value}.title`)})));
const tones = computed(() => [
    {value: "light", label: text("shell.zen.light"), iconClass: "i-lucide-sun"},
    {value: "dark", label: text("shell.zen.dark"), iconClass: "i-lucide-moon"},
]);
</script>

<template>
    <!-- 比抽屉、剧情浮窗与写作助手高一档：它们拖到顶上时退出按钮仍点得到。 -->
    <div class="zen-bar-layer" :style="{'--zen-bar-z': NB_Z_INDEX.sidePanel + 1}" data-zen-bar-layer>
        <span class="zen-bar-tick" :data-hidden="shown || typing ? '' : undefined" :data-notice="actions.some((action) => action.dot && action.pressed !== true) ? '' : undefined" aria-hidden="true"></span>
        <div
            ref="bar"
            class="zen-bar"
            role="toolbar"
            :aria-label="text('shell.zen.label')"
            data-zen-bar
            :data-shown="shown ? '' : undefined"
            @focusin="hold(); near = true"
            @focusout="onFocusOut"
        >
            <button type="button" class="zen-bar__button zen-bar__chapter nb-ui-focus-ring" :aria-expanded="directoryOpen" :title="chapter === null ? text('shell.zen.directory') : `${text('shell.zen.directory')} · ${chapter}`" data-zen-directory-toggle @click="emit('toggle-directory')">
                <span class="i-lucide-panel-left zen-bar__icon" aria-hidden="true"></span>
                <span class="zen-bar__name">{{ chapter ?? text("shell.zen.noChapter") }}</span>
                <span class="i-lucide-chevron-down zen-bar__chevron" aria-hidden="true"></span>
            </button>
            <button v-if="previous !== null" type="button" class="zen-bar__button zen-bar__button--icon nb-ui-focus-ring" :disabled="previous.disabled" :title="previous.title" :aria-label="previous.title" data-zen-previous @click="emit('previous')">
                <span class="i-lucide-chevron-left zen-bar__icon" aria-hidden="true"></span>
            </button>
            <button v-if="next !== null" type="button" class="zen-bar__button zen-bar__button--icon nb-ui-focus-ring" :disabled="next.disabled" :title="next.title" :aria-label="next.title" data-zen-next @click="emit('next')">
                <span class="i-lucide-chevron-right zen-bar__icon" aria-hidden="true"></span>
            </button>
            <span v-if="counts.chapter !== null || counts.today !== null" class="zen-bar__status" data-zen-status>
                <template v-if="counts.chapter !== null">{{ text("shell.zen.chapterWords", {count: counts.chapter}) }}<b v-if="counts.session !== 0" class="zen-bar__session" data-zen-session>{{ text("shell.zen.sessionWords", {count: signed(counts.session)}) }}</b></template>
                <template v-if="counts.chapter !== null && counts.today !== null"> · </template>
                <template v-if="counts.today !== null">{{ text("shell.zen.todayWords", {count: counts.today}) }}</template>
            </span>
            <span class="zen-bar__gap" aria-hidden="true"></span>
            <component
                :is="marksTool?.component ?? MarksButtonOnly"
                v-bind="marksTool === null ? {} : {panelId: marksTool.panelId, hidden: marksHidden}"
                @update:hidden="(hidden: boolean) => hidden !== marksHidden && emit('toggle-marks')"
                @update:open="(open: boolean) => (marksOpen = open)"
            >
                <template #trigger="{menu}">
                    <button type="button" class="zen-bar__button nb-ui-focus-ring" :aria-pressed="menu ? undefined : marksHidden" :title="marksTitle" :aria-label="menu ? text(marksHidden ? 'shell.zen.marksHidden' : 'shell.zen.marks') : text(marksHidden ? 'shell.zen.marksHidden' : 'shell.zen.marksShown')" data-zen-marks @click="menu || emit('toggle-marks')">
                        <span class="zen-bar__icon" :class="marksHidden ? 'i-lucide-eye-off' : 'i-lucide-highlighter'" aria-hidden="true"></span>
                        <span class="zen-bar__label">{{ marksHidden ? text("shell.zen.marksHidden") : text("shell.zen.marks") }}</span>
                        <span v-if="marksHidden" class="zen-bar__dot" aria-hidden="true"></span>
                    </button>
                </template>
            </component>
            <!-- 弹层开着时焦点在弹层里，查找暂时不可用；点下去弹层先关、焦点回正文，这时又能用了，所以不画灰。 -->
            <button v-if="find !== null" type="button" class="zen-bar__button nb-ui-focus-ring" :disabled="find.disabled && !marksOpen && !layoutOpen" :title="find.title" :aria-label="text('shell.zen.find')" data-zen-find @click="emit('find')">
                <span class="i-lucide-search zen-bar__icon" aria-hidden="true"></span>
            </button>
            <button v-for="action in actions" :key="action.id" type="button" class="zen-bar__button nb-ui-focus-ring" :aria-pressed="action.pressed ?? undefined" :disabled="action.disabledReason !== null" :title="action.disabledReason ?? action.title" :aria-label="action.title" :data-zen-action="action.id" @click="emit('run-action', action.id)">
                <span class="zen-bar__icon" :class="action.icon" aria-hidden="true"></span>
                <span class="zen-bar__label">{{ action.title }}</span>
                <span v-if="action.dot && action.pressed !== true" class="zen-bar__dot zen-bar__dot--notice" data-zen-action-dot aria-hidden="true"></span>
            </button>
            <button v-if="companion !== null" type="button" class="zen-bar__button nb-ui-focus-ring" :aria-pressed="companion" :title="text('shell.zen.companion')" :aria-label="text('shell.zen.companion')" data-zen-companion @click="emit('toggle-companion')">
                <span class="i-lucide-message-square zen-bar__icon" aria-hidden="true"></span>
                <span class="zen-bar__label">{{ text("shell.zen.companion") }}</span>
            </button>
            <button ref="layoutButton" type="button" class="zen-bar__button nb-ui-focus-ring" aria-haspopup="dialog" :aria-expanded="layoutOpen" :title="text('shell.zen.layout')" :aria-label="text('shell.zen.layout')" data-zen-layout @click="layoutOpen = !layoutOpen">
                <span class="i-lucide-sliders-horizontal zen-bar__icon" aria-hidden="true"></span>
                <span class="zen-bar__label">{{ text("shell.zen.layout") }}</span>
            </button>
            <span class="zen-bar__gap" aria-hidden="true"></span>
            <button type="button" class="zen-bar__button zen-bar__button--exit nb-ui-focus-ring" :title="exitTitle" :aria-label="text('shell.zen.exitTitle')" data-zen-exit @click="emit('exit')">
                <span class="i-lucide-x zen-bar__icon" aria-hidden="true"></span>
                <span class="zen-bar__label">{{ text("shell.zen.exit") }}</span>
            </button>
        </div>
        <Popover :open="layoutOpen && layoutButton !== null" :anchor="layoutButton" side="bottom" align="end" :side-offset="8" :label="text('shell.zen.layout')" content-class="zen-popover" data-zen-layout-panel @update:open="(open: boolean) => (layoutOpen = open)">
            <h3 class="zen-popover__title">{{ text("shell.zen.paper") }}</h3>
            <ViewSwitch class="zen-popover__choices" full-width :model-value="paper ?? ''" :options="papers" :aria-label="text('shell.zen.paper')" data-zen-paper @update:model-value="(value) => emit('update:paper', value as ZenPaper)" />
            <h3 class="zen-popover__title">{{ text("shell.zen.tone") }}</h3>
            <ViewSwitch class="zen-popover__choices" full-width :model-value="appearance" :options="tones" :aria-label="text('shell.zen.tone')" data-zen-tone @update:model-value="(value) => emit('set-appearance', value as 'light' | 'dark')" />
            <div class="zen-popover__gap"></div>
            <h3 class="zen-popover__title">{{ text("shell.zen.assist") }}</h3>
            <Switch class="zen-popover__switch" size="compact" label-position="start" :model-value="focusParagraph" :label="text('shell.zen.focusParagraph')" :description="text('shell.zen.focusParagraphHint')" data-zen-focus-paragraph @update:model-value="(value) => emit('update:focusParagraph', value)" />
            <Switch class="zen-popover__switch" size="compact" label-position="start" :model-value="centerLine" :label="text('shell.zen.centerLine')" :description="text('shell.zen.centerLineHint')" data-zen-center-line @update:model-value="(value) => emit('update:centerLine', value)" />
        </Popover>
    </div>
</template>

<style scoped>
/* 藏着时不用 `visibility`：Tab 要走得进来，走进来就浮现。 */
.zen-bar {
    position: fixed;
    top: 10px;
    left: 50%;
    z-index: var(--zen-bar-z);
    display: flex;
    align-items: center;
    gap: 2px;
    box-sizing: border-box;
    height: 36px;
    max-width: calc(100vw - 24px);
    padding: 0 5px 0 6px;
    border-radius: 11px;
    background: color-mix(in srgb, var(--panel-surface) 93%, transparent);
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--text-main) var(--zen-bar-line, 10%), transparent),
        0 4px 14px -4px color-mix(in srgb, var(--shadow-color) 16%, transparent),
        0 14px 32px -10px color-mix(in srgb, var(--shadow-color) 18%, transparent);
    font-family: var(--font-ui);
    opacity: 0;
    pointer-events: none;
    transform: translate(-50%, -10px);
    transition:
        opacity var(--motion-base) var(--ease-layout),
        transform var(--motion-base) var(--ease-layout);
    backdrop-filter: blur(12px) saturate(135%);
}

.zen-bar[data-shown] {
    opacity: 1;
    pointer-events: auto;
    transform: translate(-50%, 0);
}

.zen-bar__button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 28px;
    padding: 0 9px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.zen-bar__button:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.zen-bar__button[aria-pressed="true"],
.zen-bar__button[aria-expanded="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.zen-bar__button:disabled {
    opacity: 0.32;
    pointer-events: none;
}

.zen-bar__button--icon {
    width: 26px;
    height: 26px;
    padding: 0;
    border-radius: 7px;
}

.zen-bar__button--exit {
    color: var(--text-main);
}

.zen-bar__chapter {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 190px;
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-ui));
    font-size: 13.5px;
    font-weight: 600;
}

.zen-bar__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.zen-bar__icon {
    flex: none;
    width: 14px;
    height: 14px;
}

.zen-bar__chevron {
    flex: none;
    width: 11px;
    height: 11px;
    color: var(--text-muted);
}

.zen-bar__status {
    flex: none;
    padding: 0 8px;
    color: var(--text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    user-select: none;
}

.zen-bar__session {
    margin-left: 5px;
    color: var(--accent-text);
    font-weight: 500;
}

.zen-bar__gap {
    flex: none;
    width: 6px;
}

.zen-bar__dot {
    width: 5px;
    height: 5px;
    margin-left: -1px;
    border-radius: 50%;
    background: var(--status-warning);
}

/* 提醒，不是警告：同顶栏动作上的那个点。 */
.zen-bar__dot--notice {
    background: var(--accent-main);
}

/* 顶边那道暗标：说明上面有东西。 */
.zen-bar-tick {
    position: fixed;
    top: 8px;
    left: 50%;
    z-index: var(--zen-bar-z);
    width: 28px;
    height: 3px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--text-main) 18%, transparent);
    opacity: 0.65;
    pointer-events: none;
    transform: translateX(-50%);
    transition: background-color var(--motion-base), opacity var(--motion-base) var(--ease-layout);
}

/* 顶条藏着时那个点看不见：暗标自己换成提醒的颜色。 */
.zen-bar-tick[data-notice] {
    background: var(--accent-main);
    opacity: 0.9;
}

.zen-bar-tick[data-hidden] {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .zen-bar {
        transform: translate(-50%, 0);
    }
}

/* 放不下时先收字数，再收按钮上的字；图标都留着，每一件事始终点得到。 */
@media (max-width: 860px) {
    .zen-bar__status {
        display: none;
    }
}

@media (max-width: 680px) {
    .zen-bar__label {
        display: none;
    }

    .zen-bar__button:not(.zen-bar__chapter) {
        width: 28px;
        padding: 0;
    }
}

@media (max-width: 420px) {
    .zen-bar__gap {
        display: none;
    }

    .zen-bar {
        gap: 0;
    }
}
</style>
