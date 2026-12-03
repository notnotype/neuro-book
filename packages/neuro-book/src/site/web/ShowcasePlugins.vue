<script setup lang="ts">
/**
 * 第 31 轮 · 04 一切皆插件：《Apple 滚动驱动四态活页舞台》。
 *
 * 两种驱动模式无缝兼容：
 * - 滚动演示模式（传入 `progress` 0..1 且非 compact）：随滚轮连续穿越四幕——
 *   0.00–0.24「纯净内核」→ 0.24–0.49「关掉皮肤」→ 0.49–0.75「完整书房」（金线下划线描出 + 人物卡柔现）→ 0.75–1.00「+ 你的插件」（书房退景深 + 中环引线从 0→100% 描向插槽卡）；
 *   点击任意胶囊发出 `select-state`，由首页平滑滚动至该幕对应轨道位置。
 * - 独立交互模式（Lab 单组件预览或移动端 compact）：未传 `progress` 时直接点击胶囊即时切换，四态全程同宽高、正文同坐标（Zero CLS）。
 */
import {computed, ref, watch} from "vue";

import LIBRARY from "./assets/library.webp";
import PARCHMENT from "./assets/parchment.webp";
import WALNUT_DUSK from "./assets/walnut-dusk.webp";

export type PluginStageState = "core" | "bare" | "studio" | "plugin";

interface StageTab {
    readonly id: PluginStageState;
    readonly label: string;
    readonly caption: string;
}

const TABS: readonly StageTab[] = [
    {id: "core", label: "纯净内核", caption: "剥去一切，只剩纸、字与光标。"},
    {id: "bare", label: "关掉皮肤", caption: "连你此刻看到的书房，也是插件。"},
    {id: "studio", label: "完整书房", caption: "装上皮肤与设定，书房立刻就位。"},
    {id: "plugin", label: "+ 你的插件", caption: "缺什么功能，自己插一页进来。"},
] as const;

const props = withDefaults(defineProps<{
    /** 滚动驱动进度（0..1）；不传时使用 `initialState` + 胶囊点击本地切换。 */
    progress?: number;
    initialState?: PluginStageState;
    day?: boolean;
    compact?: boolean;
    framed?: boolean;
}>(), {initialState: "studio", day: false, compact: false, framed: true});

const emit = defineEmits<{
    (event: "select-state", state: PluginStageState): void;
}>();

const manualState = ref<PluginStageState>(props.initialState);
watch(() => props.initialState, (next) => {
    manualState.value = next;
});

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number): number => {
    const t = clamp01((x - a) / Math.max(0.0001, b - a));
    return t * t * (3 - 2 * t);
};

const scrollDriven = computed(() => props.progress !== undefined && !props.compact);
const clampedP = computed(() => clamp01(props.progress ?? 0));

const state = computed<PluginStageState>(() => {
    if (!scrollDriven.value) return manualState.value;
    const p = clampedP.value;
    if (p < 0.24) return "core";
    if (p < 0.49) return "bare";
    if (p < 0.75) return "studio";
    return "plugin";
});

const activeTab = computed(() => TABS.find((item) => item.id === state.value) ?? TABS[2]!);
const showStudioLook = computed(() => state.value === "studio" || state.value === "plugin");

/** 滚动驱动时的细微连续插值（独立预览态下直接满值落定）：金线描出、景深退后、中环金线伸展、插槽卡浮现 */
const studioReveal = computed(() => {
    if (!scrollDriven.value) return showStudioLook.value ? 1 : 0;
    return smooth(0.49, 0.62, clampedP.value);
});

const pluginReveal = computed(() => {
    if (!scrollDriven.value) return state.value === "plugin" ? 1 : 0;
    return smooth(0.75, 0.9, clampedP.value);
});

const wireReveal = computed(() => {
    if (!scrollDriven.value) return state.value === "plugin" ? 1 : 0;
    return smooth(0.76, 0.88, clampedP.value);
});

const contentRecedeStyle = computed(() => {
    if (pluginReveal.value <= 0.002) return undefined;
    const t = pluginReveal.value;
    const opacity = 1 - 0.76 * t;
    const blur = 2.2 * t;
    return {
        opacity: opacity.toFixed(3),
        filter: blur > 0.1 ? `blur(${blur.toFixed(2)}px)` : "none",
    };
});

const cardSlotStyle = computed(() => {
    if (!scrollDriven.value) return undefined;
    const t = studioReveal.value;
    return {
        opacity: t.toFixed(3),
        transform: `translate3d(${((1 - t) * 10).toFixed(1)}px, 0, 0)`,
    };
});

const wireStyle = computed(() => ({
    transform: `scaleX(${wireReveal.value.toFixed(3)})`,
    opacity: wireReveal.value > 0.01 ? "1" : "0",
}));

const pluginCardStyle = computed(() => {
    const t = pluginReveal.value;
    return {
        opacity: t.toFixed(3),
        transform: `translate3d(0, ${((1 - t) * 14).toFixed(1)}px, 0) scale(${(0.95 + 0.05 * t).toFixed(3)})`,
    };
});

const userAnnounce = ref("");

function pickState(next: PluginStageState, announce = true): void {
    if (announce) {
        const tab = TABS.find((item) => item.id === next);
        if (tab !== undefined) userAnnounce.value = `${tab.label}：${tab.caption}`;
    }
    if (scrollDriven.value) {
        emit("select-state", next);
        return;
    }
    manualState.value = next;
    emit("select-state", next);
}

function onTabKeydown(event: KeyboardEvent, currentId: PluginStageState): void {
    const idx = TABS.findIndex((item) => item.id === currentId);
    if (idx === -1) return;
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = TABS.length - 1;
    if (nextIdx === -1) return;
    event.preventDefault();
    const nextTab = TABS[nextIdx]!;
    pickState(nextTab.id, true);
    const list = (event.currentTarget as HTMLElement | null)?.closest("[role='tablist']");
    list?.querySelector<HTMLButtonElement>(`[data-plugin-tab='${nextTab.id}']`)?.focus();
}
</script>

<template>
    <section
        class="ap-sec"
        :class="{
            'ap-sec--day': day,
            'ap-sec--unframed': !framed,
            'ap-sec--compact': compact,
            'ap-sec--scroll': scrollDriven,
        }"
        :style="{
            '--ap-walnut': `url(${WALNUT_DUSK})`,
            '--ap-library': `url(${LIBRARY})`,
            '--ap-parchment': `url(${PARCHMENT})`,
            '--ap-studio-p': studioReveal.toFixed(3),
        }"
        :data-plugins-state="state"
        aria-label="一切皆插件"
    >
        <div class="ap-inner">
            <header class="ap-head">
                <span class="ap-kicker">04 · 一切皆插件</span>
                <h2 class="ap-title">连书房本身，都是插件。</h2>
            </header>

            <!-- 单一焦点：居中纯净 16:10 大画框（左缘恒定 3 枚黄铜活页环，4 态零重排） -->
            <div class="ap-frame-wrap">
                <div class="ap-rings" aria-hidden="true">
                    <span class="ap-ring"></span>
                    <span class="ap-ring" :class="{'is-lit': state === 'plugin'}"></span>
                    <span class="ap-ring"></span>
                </div>

                <div class="ap-frame" :class="`is-${state}`">
                    <!-- 材质层 1：纯净内核硫酸纸极淡微网格 -->
                    <div class="ap-bg ap-bg--vellum" :class="{'is-on': state === 'core'}" aria-hidden="true"></div>

                    <!-- 材质层 2：完整书房深胡桃木 / 暖羊皮纸 -->
                    <div class="ap-bg ap-bg--studio" :class="{'is-on': showStudioLook}" aria-hidden="true"></div>

                    <!-- 书房主体内容（正文坐标四态完全锁定零位移） -->
                    <div class="ap-content" :class="{'is-receded': !scrollDriven && state === 'plugin'}" :style="scrollDriven ? contentRecedeStyle : undefined">
                        <span class="ap-ch-mark" :class="{'is-hidden': state === 'bare'}">第一章</span>

                        <article class="ap-manuscript">
                            <p>霜港的钟敲到第七下时，<span class="ap-name" :class="{'is-lit': showStudioLook}">艾莉丝</span>把那把没有齿的银钥匙藏进了袖口。</p>
                            <p>楼下有人敲门，三下，停一停，再一下。这是师傅的敲法，可师傅失踪已经四十天了。<i class="ap-cursor" :class="{'is-on': state === 'core'}" aria-hidden="true"></i></p>
                        </article>

                        <aside class="ap-card-slot" :class="{'is-on': showStudioLook}" :style="cardSlotStyle" aria-hidden="true">
                            <span class="ap-card-rule"></span>
                            <div class="ap-char-card">
                                <span class="ap-char-seal">艾</span>
                                <strong class="ap-char-name">艾莉丝</strong>
                                <span class="ap-char-rel">灰塔制图师 · 银钥匙已坠井</span>
                            </div>
                        </aside>
                    </div>

                    <!-- 「+ 你的插件」：中枚活页环引出的细金线（随滚描出）+ 虚线鎏金插槽卡 -->
                    <div class="ap-plugin-overlay" :class="{'is-on': pluginReveal > 0.01}">
                        <span class="ap-plugin-wire" :style="wireStyle" aria-hidden="true"></span>
                        <div class="ap-plugin-card" :style="pluginCardStyle">
                            <span class="ap-plugin-plus" aria-hidden="true">+</span>
                            <code class="ap-plugin-file">my-plugin.ts</code>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 单行 Apple 切换胶囊 + 滚动微进度细丝 + ≤16 字短注 -->
            <div class="ap-controls">
                <div class="ap-pills-wrap">
                    <div class="ap-pills" role="tablist" aria-label="切换书房插件状态">
                        <button
                            v-for="tab in TABS"
                            :key="tab.id"
                            type="button"
                            role="tab"
                            class="ap-pill"
                            :class="{'is-on': state === tab.id}"
                            :aria-selected="state === tab.id"
                            :tabindex="state === tab.id ? 0 : -1"
                            :data-plugin-tab="tab.id"
                            @click="pickState(tab.id)"
                            @keydown="onTabKeydown($event, tab.id)"
                        >
                            {{ tab.label }}
                        </button>
                    </div>
                    <div v-if="scrollDriven" class="ap-progress" aria-hidden="true">
                        <span class="ap-progress__fill" :style="{transform: `scaleX(${clampedP.toFixed(3)})`}"></span>
                    </div>
                </div>
                <p class="ap-caption">{{ activeTab.caption }}</p>
                <span class="ap-sr" role="status" aria-live="polite">{{ userAnnounce }}</span>
            </div>
        </div>
    </section>
</template>

<style scoped>
.ap-sec {
    --ap-bg: #120f0d;
    --ap-ink: rgb(245 239 230 / 0.96);
    --ap-muted: rgb(142 131 119 / 0.9);
    --ap-gold: #c8a46b;
    --ap-gold-line: rgb(200 164 107 / 0.24);
    --ap-elev: #1b1613;
    --ap-ring-grad: linear-gradient(180deg, #f3d79e 0%, #c8a46b 52%, #6d5022 100%);
    --ap-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    --ap-sans: system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
    --ap-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

    container-type: inline-size;
    box-sizing: border-box;
    position: relative;
    width: 100%;
    min-height: 100%;
    padding: 66px 32px 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: clip;
    background: var(--ap-bg);
    color: var(--ap-ink);
}

.ap-sec--unframed {
    background: transparent;
}

.ap-sec--day {
    --ap-bg: #f5efe4;
    --ap-ink: rgb(31 25 20 / 0.95);
    --ap-muted: rgb(110 98 86 / 0.9);
    --ap-gold: #9a6b3b;
    --ap-gold-line: rgb(154 107 59 / 0.26);
    --ap-elev: #ece3d3;
    --ap-ring-grad: linear-gradient(180deg, #cba269 0%, #9a6b3b 52%, #593b1a 100%);
}

.ap-sec--day.ap-sec--unframed {
    background: transparent;
}

.ap-inner {
    width: min(940px, 100%);
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
}

.ap-head {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    margin-bottom: 36px;
}

.ap-kicker {
    font-family: var(--ap-mono);
    font-size: 13px;
    letter-spacing: 0.16em;
    color: var(--ap-gold);
}

.ap-title {
    margin: 0;
    font-family: var(--ap-serif);
    font-size: clamp(32px, 3.8vw, 52px);
    font-weight: 600;
    letter-spacing: 0.03em;
    line-height: 1.12;
    color: var(--ap-ink);
}

/* ── 居中单一焦点画框（严格定高，Zero CLS） ── */
.ap-frame-wrap {
    position: relative;
    width: 100%;
    max-width: 880px;
    padding-left: 14px;
    box-sizing: border-box;
}

.ap-rings {
    position: absolute;
    left: 0;
    top: 22%;
    bottom: 22%;
    width: 28px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    z-index: 6;
    pointer-events: none;
}

.ap-ring {
    width: 28px;
    height: 9px;
    border-radius: 999px;
    background: var(--ap-ring-grad);
    box-shadow:
        0 3px 8px rgb(0 0 0 / 0.45),
        inset 0 1px 0 rgb(255 248 224 / 0.55);
    transition: box-shadow 260ms ease;
}

.ap-ring.is-lit {
    box-shadow:
        0 0 16px rgb(200 164 107 / 0.58),
        0 3px 8px rgb(0 0 0 / 0.45),
        inset 0 1px 0 rgb(255 248 224 / 0.72);
}

.ap-sec--day .ap-ring {
    box-shadow:
        0 2px 6px rgb(42 30 16 / 0.22),
        inset 0 1px 0 rgb(255 250 236 / 0.55);
}

.ap-frame {
    position: relative;
    width: 100%;
    height: clamp(320px, calc(var(--hs-vh, 900px) - 360px), 446px);
    border-radius: 4px;
    border: 1px solid var(--ap-gold-line);
    background: var(--ap-elev);
    box-shadow: 0 32px 80px rgb(0 0 0 / 0.42);
    overflow: hidden;
    transition: background 280ms ease, border-color 280ms ease, box-shadow 280ms ease;
}

.ap-sec--day .ap-frame {
    box-shadow: 0 24px 60px rgb(68 48 24 / 0.12);
}

.ap-frame.is-bare {
    background: #0b0c0f;
    border-color: rgb(255 255 255 / 0.18);
    box-shadow: none;
}

.ap-sec--day .ap-frame.is-bare {
    background: #ffffff;
    border-color: rgb(0 0 0 / 0.16);
    box-shadow: none;
}

.ap-bg {
    position: absolute;
    inset: 0;
    opacity: 0;
    pointer-events: none;
    transition: opacity 280ms ease;
}

.ap-bg.is-on {
    opacity: 1;
}

.ap-bg--vellum {
    background-image:
        linear-gradient(rgb(200 164 107 / 0.065) 1px, transparent 1px),
        linear-gradient(90deg, rgb(200 164 107 / 0.065) 1px, transparent 1px);
    background-size: 32px 32px;
}

.ap-bg--vellum::after {
    content: "";
    position: absolute;
    inset: 14px;
    border: 1px solid var(--ap-gold-line);
    opacity: 0.55;
}

.ap-sec--day .ap-bg--vellum {
    background-color: #faf7f0;
    background-image:
        linear-gradient(rgb(120 92 58 / 0.08) 1px, transparent 1px),
        linear-gradient(90deg, rgb(120 92 58 / 0.08) 1px, transparent 1px);
}

.ap-bg--studio {
    background:
        radial-gradient(64% 78% at 28% 8%, rgb(236 192 118 / 0.16), transparent 72%),
        linear-gradient(155deg, rgb(27 20 17 / 0.84), rgb(18 13 11 / 0.9)),
        var(--ap-walnut) center / cover no-repeat;
}

.ap-sec--day .ap-bg--studio {
    background:
        radial-gradient(62% 74% at 24% 6%, rgb(255 250 236 / 0.72), transparent 72%),
        linear-gradient(155deg, rgb(251 247 238 / 0.84), rgb(243 235 220 / 0.88)),
        var(--ap-parchment) center / cover no-repeat;
}

.ap-content {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    padding: 40px 44px 40px 64px;
    box-sizing: border-box;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 220px;
    align-items: center;
    gap: 32px;
    transition: opacity 280ms ease, filter 280ms ease;
}

.ap-sec--scroll .ap-content {
    transition: none;
}

.ap-content.is-receded {
    opacity: 0.24;
    filter: blur(2px);
}

.ap-ch-mark {
    position: absolute;
    top: 28px;
    left: 64px;
    font-family: var(--ap-serif);
    font-size: 13px;
    letter-spacing: 0.18em;
    color: var(--ap-ink);
    opacity: 0.42;
    transition: opacity 240ms ease;
}

.ap-ch-mark.is-hidden {
    opacity: 0;
}

.ap-manuscript {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 470px;
}

.ap-manuscript p {
    margin: 0;
    font-family: var(--ap-serif);
    font-size: 18px;
    line-height: 2;
    letter-spacing: 0.03em;
    color: var(--ap-ink);
    transition: color 240ms ease;
}

/* 「关掉皮肤」时正文切为朴素系统无衬线，同字号同行高保证坐标 0px 位移 */
.ap-frame.is-bare .ap-manuscript p {
    font-family: var(--ap-sans);
    font-size: 18px;
    line-height: 2;
    letter-spacing: 0.03em;
    color: #e6eaf0;
}

.ap-sec--day .ap-frame.is-bare .ap-manuscript p {
    color: #17191c;
}

.ap-name {
    position: relative;
    display: inline-block;
    padding-bottom: 2px;
}

.ap-name::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1.5px;
    background: var(--ap-gold);
    transform-origin: left center;
    transform: scaleX(var(--ap-studio-p, 0));
    transition: transform 280ms ease;
}

.ap-sec--scroll .ap-name::after {
    transition: none;
}

.ap-cursor {
    display: inline-block;
    width: 2px;
    height: 19px;
    margin-left: 4px;
    vertical-align: -3px;
    background: var(--ap-gold);
    opacity: 0;
    transition: opacity 200ms ease;
}

.ap-cursor.is-on {
    opacity: 1;
    animation: ap-blink 1.05s steps(1) infinite;
}

@keyframes ap-blink {
    0%, 49% { opacity: 1; }
    50%, 100% { opacity: 0; }
}

.ap-card-slot {
    position: relative;
    height: 230px;
    display: flex;
    align-items: center;
    padding-left: 28px;
    opacity: 0;
    transform: translate3d(8px, 0, 0);
    transition: opacity 280ms ease, transform 280ms ease;
    pointer-events: none;
}

.ap-sec--scroll .ap-card-slot {
    transition: none;
}

.ap-card-slot.is-on {
    opacity: 1;
    transform: none;
}

.ap-card-rule {
    position: absolute;
    left: 0;
    top: 12%;
    bottom: 12%;
    width: 1px;
    background: linear-gradient(180deg, transparent, var(--ap-gold-line) 22%, var(--ap-gold-line) 78%, transparent);
}

.ap-char-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
}

.ap-char-seal {
    width: 30px;
    height: 30px;
    border: 1px solid var(--ap-gold);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--ap-serif);
    font-size: 14px;
    color: var(--ap-gold);
}

.ap-char-name {
    font-family: var(--ap-serif);
    font-size: 19px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: var(--ap-ink);
}

.ap-char-rel {
    font-family: var(--ap-serif);
    font-size: 13px;
    line-height: 1.65;
    color: var(--ap-muted);
}

.ap-plugin-overlay {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity 240ms ease;
}

.ap-plugin-overlay.is-on {
    opacity: 1;
}

.ap-plugin-wire {
    position: absolute;
    left: 0;
    top: 50%;
    width: calc(50% - 148px);
    height: 1.5px;
    transform-origin: left center;
    background: linear-gradient(90deg, var(--ap-gold), rgb(200 164 107 / 0.6));
    transition: transform 280ms ease, opacity 240ms ease;
}

.ap-sec--scroll .ap-plugin-wire,
.ap-sec--scroll .ap-plugin-card {
    transition: none;
}

.ap-plugin-card {
    width: 296px;
    height: 148px;
    border-radius: 4px;
    border: 1.5px dashed var(--ap-gold);
    background: rgb(22 17 14 / 0.88);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    box-shadow: 0 24px 56px rgb(0 0 0 / 0.48);
    transition: opacity 260ms ease, transform 260ms ease;
}

.ap-sec--day .ap-plugin-card {
    background: rgb(251 248 242 / 0.94);
    box-shadow: 0 20px 44px rgb(68 48 24 / 0.14);
}

.ap-plugin-plus {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    border: 1px solid var(--ap-gold);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--ap-mono);
    font-size: 18px;
    color: var(--ap-gold);
}

.ap-plugin-file {
    font-family: var(--ap-mono);
    font-size: 14px;
    letter-spacing: 0.04em;
    color: var(--ap-ink);
}

/* ── 正下方单行 Apple 切换胶囊 + 微进度细丝 + 短注 ── */
.ap-controls {
    margin-top: 28px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}

.ap-pills-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}

.ap-pills {
    display: inline-flex;
    flex-wrap: nowrap;
    justify-content: center;
    gap: 6px;
    padding: 4px;
    border-radius: 999px;
    border: 1px solid var(--ap-gold-line);
    background: rgb(27 22 19 / 0.72);
}

.ap-sec--day .ap-pills {
    background: rgb(236 227 211 / 0.78);
}

.ap-pill {
    height: 36px;
    padding: 0 18px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--ap-muted);
    font-family: var(--ap-serif);
    font-size: 14px;
    letter-spacing: 0.04em;
    white-space: nowrap;
    cursor: pointer;
    transition: color 200ms ease, border-color 200ms ease, background 200ms ease;
}

.ap-pill:hover {
    color: var(--ap-ink);
}

.ap-pill.is-on {
    border-color: var(--ap-gold);
    background: rgb(200 164 107 / 0.14);
    color: var(--ap-ink);
}

.ap-sec--day .ap-pill.is-on {
    background: #fbf8f2;
}

.ap-pill:focus-visible {
    outline: 2px solid var(--ap-gold);
    outline-offset: 2px;
}

.ap-progress {
    width: 180px;
    height: 1.5px;
    border-radius: 999px;
    background: var(--ap-gold-line);
    overflow: hidden;
}

.ap-progress__fill {
    display: block;
    width: 100%;
    height: 100%;
    background: var(--ap-gold);
    transform-origin: left center;
}

.ap-caption {
    margin: 0;
    min-height: 24px;
    line-height: 24px;
    font-family: var(--ap-serif);
    font-size: 15px;
    letter-spacing: 0.04em;
    color: var(--ap-muted);
    text-align: center;
}

@container (max-width: 900px) {
    .ap-sec {
        min-height: 0;
        padding: 72px 18px 64px;
    }

    .ap-head {
        margin-bottom: 26px;
    }

    .ap-title {
        font-size: clamp(24px, 7cqi, 34px);
    }

    .ap-frame-wrap {
        padding-left: 10px;
    }

    .ap-rings {
        width: 20px;
    }

    .ap-ring {
        width: 20px;
        height: 7px;
    }

    .ap-frame {
        height: 330px;
    }

    .ap-content {
        padding: 36px 22px 26px 28px;
        grid-template-columns: minmax(0, 1fr);
        align-content: center;
        gap: 18px;
    }

    .ap-ch-mark {
        top: 18px;
        left: 28px;
    }

    .ap-manuscript p {
        font-size: 14.5px;
        line-height: 1.85;
    }

    .ap-frame.is-bare .ap-manuscript p {
        font-size: 14.5px;
        line-height: 1.85;
    }

    .ap-card-slot {
        height: auto;
        padding-left: 14px;
    }

    .ap-char-seal {
        display: none;
    }

    .ap-char-name {
        font-size: 15px;
    }

    .ap-plugin-wire {
        display: none;
    }

    .ap-plugin-card {
        width: min(240px, 80%);
        height: 120px;
    }

    .ap-pills {
        border-radius: 999px;
        gap: 2px;
        max-width: 100%;
    }

    .ap-pill {
        height: 32px;
        padding: 0 10px;
        font-size: 12px;
    }
}

.ap-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
</style>
