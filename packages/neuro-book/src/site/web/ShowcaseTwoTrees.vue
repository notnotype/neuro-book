<script setup lang="ts">
/**
 * 第 22 轮精磨 · 02 两棵树（剧情树 × 承载树）：《三签穿丝》。
 *
 * - 书房真实制图案面背景：胡桃木/丝绒底 + 淡金制图经纬网格暗纹 + 顶灯暖光；
 * - 内容丰度升级而不增噪：左右竖排暗金题签明示「剧情树 · 发生顺序」与「承载树 · 章节顺序」，纸签左侧带穿丝铜孔，
 *   倒叙后自动浮出读者视角手写批注，滚至尾段于第三签外侧浮现「回溯支线 / 平行世界线」虚金微影；
 * - 1:1 滚轮洗牌倒叙起笔且完全可逆；轻点任意两张纸签互换顺序，因果金丝柔顺重绕不断线。
 */
import {computed, ref, watch} from "vue";

import FILIGREE from "./assets/filigree.webp";
import LIBRARY from "./assets/library.webp";
import PARCHMENT from "./assets/parchment.webp";
import VELVET from "./assets/velvet.webp";
import WALNUT_DUSK from "./assets/walnut-dusk.webp";

interface Slip {
    readonly id: number;
    readonly causeLabel: string;
    readonly title: string;
    readonly excerpt: string;
}

const SLIPS: readonly Slip[] = [
    {id: 0, causeLabel: "四十天前 · 前史", title: "师傅定暗号", excerpt: "“敲三下，停一停，再一下。”"},
    {id: 1, causeLabel: "第五夜 · 转折", title: "门外只敲三下", excerpt: "门外有人敲门，三下。她屏住气，等那第四下。"},
    {id: 2, causeLabel: "第十八章 · 终局", title: "夜入灰塔第八层", excerpt: "无齿银钥匙拧进石锁，烛火里见到了失踪的师傅。"},
] as const;

const CHAPTER_MARKS = ["第一章", "第五章", "第八章"] as const;
const props = withDefaults(defineProps<{
    progress?: number;
    day?: boolean;
    compact?: boolean;
    framed?: boolean;
}>(), {progress: 0.9, day: false, compact: false, framed: true});

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number): number => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

const manualOrder = ref<number[] | null>(null);
const manualAnchor = ref(0);
const pickedSlip = ref<number | null>(null);

const p = computed(() => (props.compact ? 0.9 : clamp01(props.progress)));

const shuffleT = computed(() => (manualOrder.value !== null ? 1 : smooth(0.2, 0.58, p.value)));
const forkGhost = computed(() => (props.compact ? 1 : smooth(0.8, 0.94, p.value)));

const leadSlip = computed(() => SLIPS[currentOrder.value[0] ?? 0] ?? SLIPS[0]!);
const openingTyped = computed(() => {
    const line = leadSlip.value.excerpt;
    if (manualOrder.value !== null || props.compact) return line;
    const ratio = clamp01((p.value - 0.62) / 0.22);
    return line.slice(0, Math.round(line.length * ratio));
});
const isOpeningTyping = computed(() => openingTyped.value.length > 0 && openingTyped.value.length < leadSlip.value.excerpt.length);
const ROW_STEP = 122;
const TOP_PAD = 16;
const CARD_H = 96;

const slipCoords = computed(() => {
    if (manualOrder.value !== null) {
        return SLIPS.map((slip) => {
            const slot = manualOrder.value!.indexOf(slip.id);
            return {id: slip.id, slot, y: TOP_PAD + slot * ROW_STEP, dx: 0};
        });
    }
    const t = shuffleT.value;
    const arc = Math.sin(t * Math.PI);
    return [
        {id: 0, slot: t, y: TOP_PAD + t * ROW_STEP, dx: -24 * arc},
        {id: 1, slot: 1 - t, y: TOP_PAD + (1 - t) * ROW_STEP, dx: 24 * arc},
        {id: 2, slot: 2, y: TOP_PAD + 2 * ROW_STEP, dx: 0},
    ];
});

const currentOrder = computed<readonly number[]>(() => {
    if (manualOrder.value !== null) return manualOrder.value;
    return shuffleT.value >= 0.5 ? [1, 0, 2] : [0, 1, 2];
});

function roleMetaOf(slipId: number): {readonly stamp: string; readonly note: string} {
    const order = currentOrder.value;
    const mySlot = order.indexOf(slipId);
    const hasLaterCause = SLIPS.some((other) => other.id < slipId && order.indexOf(other.id) > mySlot);
    const hasEarlierEffect = SLIPS.some((other) => other.id > slipId && order.indexOf(other.id) < mySlot);
    if (hasLaterCause) return {stamp: "悬念开篇", note: "读者先见后事，前因暂留后文揭晓"};
    if (hasEarlierEffect) return {stamp: "插叙回收", note: "此处补完前因，跨章因果线自然闭合"};
    return {stamp: "", note: ""};
}

const causalWirePath = computed(() => {
    const c = slipCoords.value;
    const y0 = c[0]!.y + CARD_H / 2;
    const y1 = c[1]!.y + CARD_H / 2;
    const y2 = c[2]!.y + CARD_H / 2;
    const xPin = 136;
    const loopBack = y1 < y0;
    const seg1 = loopBack
        ? `M ${xPin} ${y0} C ${xPin - 68} ${y0}, ${xPin - 68} ${y1}, ${xPin} ${y1}`
        : `M ${xPin} ${y0} C ${xPin - 24} ${(y0 + y1) / 2}, ${xPin - 24} ${(y0 + y1) / 2}, ${xPin} ${y1}`;
    const seg2 = loopBack
        ? `C ${xPin - 44} ${(y1 + y2) / 2 - 20}, ${xPin - 44} ${(y1 + y2) / 2 + 20}, ${xPin} ${y2}`
        : `C ${xPin - 24} ${(y1 + y2) / 2}, ${xPin - 24} ${(y1 + y2) / 2}, ${xPin} ${y2}`;
    return `${seg1} ${seg2}`;
});

const pulseIndex = computed(() => {
    if (p.value < 0.08) return 0;
    if (p.value < 0.16) return 1;
    return 2;
});

function onSlipClick(slipId: number): void {
    if (pickedSlip.value === null) {
        pickedSlip.value = slipId;
        return;
    }
    if (pickedSlip.value === slipId) {
        pickedSlip.value = null;
        return;
    }
    const next = [...currentOrder.value];
    const i = next.indexOf(pickedSlip.value);
    const j = next.indexOf(slipId);
    if (i !== -1 && j !== -1) {
        const tmp = next[i]!;
        next[i] = next[j]!;
        next[j] = tmp;
        manualAnchor.value = props.progress;
        manualOrder.value = next;
    }
    pickedSlip.value = null;
}

function resetOrder(): void {
    manualOrder.value = null;
    pickedSlip.value = null;
}
</script>

<template>
    <section
        class="pt-trees"
        :class="{'pt-trees--day': day, 'pt-trees--compact': compact, 'pt-trees--unframed': !framed}"
        :style="{
            '--pt-paper': `url(${PARCHMENT})`,
            '--pt-velvet': `url(${VELVET})`,
            '--pt-walnut': `url(${WALNUT_DUSK})`,
            '--pt-library': `url(${LIBRARY})`,
        }"
        :data-trees-order="currentOrder.join(',')"
        :data-trees-shuffle="shuffleT.toFixed(2)"
        :data-trees-opening="openingTyped.length"
        aria-label="两棵树：三张场景纸签与因果金丝模拟"
    >
        <!-- 独立预览时带书房底；嵌进单舞台时透明融入共享全景书案 -->
        <div v-if="framed" class="pt-env" aria-hidden="true">
            <div class="pt-env__surface"></div>
            <div class="pt-env__grid"></div>
            <div class="pt-env__beam"></div>
            <div class="pt-env__vignette"></div>
        </div>

        <div class="pt-trees__inner">
            <header class="pt-head">
                <span class="pt-head__k">剧情树 × 承载树 <em class="pt-head__pill">概念预览 · 双树界面开发中</em></span>
                <h2 class="pt-head__title">随便倒叙插叙，因果不断线。</h2>
                <p class="pt-head__sub">现版已交付秘密、伏笔与目标三张剧情表及世界线内核；双树交互视图持续开发中。</p>
                <img :src="FILIGREE" alt="" class="pt-head__filigree" aria-hidden="true" />
            </header>
            <!-- 制图案面主舞台 -->
            <div class="pt-desk">
                <!-- 左右双树暗金竖题签 -->
                <div class="pt-axis pt-axis--left" aria-hidden="true">剧情树 · 发生顺序</div>
                <div class="pt-axis pt-axis--right" aria-hidden="true">承载树 · 章节顺序</div>

                <!-- 1. 穿针引线：自始至终不断裂的因果暖金丝 + 尾段回溯支线微影 -->
                <svg class="pt-wire" viewBox="0 0 840 400" preserveAspectRatio="none" aria-hidden="true">
                    <path :d="causalWirePath" class="pt-wire__line" fill="none" />
                    <path
                        v-if="forkGhost > 0.05"
                        :d="`M 136 ${TOP_PAD + 2 * ROW_STEP + CARD_H / 2} C 92 ${TOP_PAD + 2 * ROW_STEP + CARD_H / 2 + 26}, 96 382, 174 382`"
                        class="pt-wire__fork"
                        :style="{opacity: forkGhost * 0.78}"
                        fill="none"
                    />
                    <circle
                        v-for="coord in slipCoords"
                        :key="coord.id"
                        cx="136"
                        :cy="coord.y + CARD_H / 2"
                        :r="pulseIndex === coord.id ? 5.5 : 4"
                        class="pt-wire__pin"
                        :class="{'is-lit': pulseIndex >= coord.id}"
                    />
                </svg>

                <!-- 3. 右侧三道淡金章节书签刻度 -->
                <div class="pt-marks" :style="{opacity: Math.max(0.32, shuffleT)}" aria-hidden="true">
                    <div
                        v-for="(ch, idx) in CHAPTER_MARKS"
                        :key="ch"
                        class="pt-mark"
                        :style="{top: `${TOP_PAD + idx * ROW_STEP + CARD_H / 2}px`}"
                    >
                        <span class="pt-mark__rule"></span>
                        <span class="pt-mark__text">{{ ch }}</span>
                    </div>
                </div>

                <!-- 2. 三张裁剪棉纸场景签 -->
                <div class="pt-slips">
                    <button
                        v-for="slip in SLIPS"
                        :key="slip.id"
                        type="button"
                        class="pt-slip"
                        :class="{'is-picked': pickedSlip === slip.id}"
                        :style="{transform: `translate3d(${slipCoords[slip.id]!.dx}px, ${slipCoords[slip.id]!.y}px, 0)`}"
                        :data-slip-id="slip.id"
                        @click="onSlipClick(slip.id)"
                    >
                        <span class="pt-slip__eyelet" aria-hidden="true"></span>
                        <span class="pt-slip__top">
                            <span class="pt-slip__cause">因果 {{ slip.id + 1 }} · {{ slip.causeLabel }}</span>
                            <span v-if="roleMetaOf(slip.id).stamp" class="pt-slip__stamp">{{ roleMetaOf(slip.id).stamp }}</span>
                        </span>
                        <strong class="pt-slip__title">{{ slip.title }}</strong>
                        <span v-if="currentOrder[0] === slip.id && openingTyped.length > 0" class="pt-slip__opening">
                            {{ openingTyped }}<span v-if="isOpeningTyping" class="pt-caret" aria-hidden="true"></span>
                        </span>
                        <span v-else class="pt-slip__excerpt">{{ slip.excerpt }}</span>
                        <span v-if="roleMetaOf(slip.id).note" class="pt-slip__reader-note">↳ {{ roleMetaOf(slip.id).note }}</span>
                    </button>
                </div>

                <!-- 尾段回溯支线纸角提示 -->
                <div class="pt-fork-note" :style="{opacity: forkGhost}">
                    ⎇ 规划视图：世界线分叉、回溯与 IF 支线独立折叠（内核已内置）
                </div>
            </div>

            <footer class="pt-foot">
                <span role="status" aria-live="polite">
                    {{ pickedSlip !== null ? "已选中一张纸签，再点另一张即可互换讲法顺序" : "轻点任意两张纸签模拟调换章节顺序 · 因果金丝永不断线" }}
                </span>
                <button v-if="manualOrder !== null" type="button" class="pt-foot__reset" data-trees-reset @click="resetOrder">恢复默认排法</button>
            </footer>
        </div>
    </section>
</template>

<style scoped>
.pt-trees {
    --pt-bg: #161013;
    --pt-ink: #f5ede1;
    --pt-muted: rgb(232 216 192 / 0.66);
    --pt-gold: #e6bf78;
    --pt-paper-bg: #f5ebd8;
    --pt-paper-ink: #2c2017;
    --pt-paper-muted: #7d664e;
    --pt-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    --pt-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

    container-type: inline-size;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 100%;
    padding: 32px 32px;
    overflow-x: clip;
    background: var(--pt-bg);
    color: var(--pt-ink);
}
.pt-trees--unframed {
    background: transparent;
}

.pt-trees--day {
    --pt-bg: #e5d9c6;
    --pt-ink: #2a1e15;
    --pt-muted: rgb(88 64 42 / 0.74);
    --pt-gold: #965d14;
    --pt-paper-bg: #fdfaf2;
}

.pt-trees--day.pt-trees--unframed {
    background: transparent;
}
/* 书房制图案面环境背景 */
.pt-env {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
}

.pt-env__surface {
    position: absolute;
    inset: 0;
    background:
        linear-gradient(180deg, rgb(22 14 18 / 0.74), rgb(16 11 14 / 0.56) 50%, rgb(13 8 11 / 0.8)),
        var(--pt-walnut) center / cover no-repeat;
}

.pt-env__surface::after {
    content: "";
    position: absolute;
    inset: 0;
    background-image: var(--pt-velvet);
    background-size: 460px 460px;
    opacity: 0.2;
    mix-blend-mode: soft-light;
}

.pt-trees--day .pt-env__surface {
    background:
        linear-gradient(180deg, rgb(236 226 208 / 0.8), rgb(228 216 196 / 0.74) 55%, rgb(218 202 178 / 0.88)),
        var(--pt-library) center / cover no-repeat;
}

.pt-trees--day .pt-env__surface::after {
    opacity: 0.08;
}

.pt-env__grid {
    position: absolute;
    inset: 0;
    background-image:
        linear-gradient(rgb(230 191 120 / 0.065) 1px, transparent 1px),
        linear-gradient(90deg, rgb(230 191 120 / 0.065) 1px, transparent 1px);
    background-size: 56px 56px;
    mask-image: radial-gradient(70% 68% at 50% 52%, #000 28%, transparent 86%);
}

.pt-trees--day .pt-env__grid {
    background-image:
        linear-gradient(rgb(150 102 36 / 0.09) 1px, transparent 1px),
        linear-gradient(90deg, rgb(150 102 36 / 0.09) 1px, transparent 1px);
}

.pt-env__beam {
    position: absolute;
    inset: -10% 12% 0;
    background: radial-gradient(48% 72% at 50% 10%, rgb(252 214 148 / 0.2), rgb(216 156 76 / 0.06) 54%, transparent 78%);
}

.pt-trees--day .pt-env__beam {
    background: radial-gradient(54% 68% at 28% 4%, rgb(255 247 224 / 0.64), rgb(246 218 168 / 0.2) 52%, transparent 78%);
}

.pt-env__frame {
    position: absolute;
    inset: 20px 28px;
    border: 1px solid rgb(230 191 120 / 0.14);
    border-radius: 6px;
}

.pt-trees--day .pt-env__frame {
    border-color: rgb(150 102 36 / 0.18);
}

.pt-env__vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(110% 96% at 50% 48%, transparent 54%, rgb(8 4 6 / 0.56) 100%);
}

.pt-trees--day .pt-env__vignette {
    background: radial-gradient(110% 96% at 50% 48%, transparent 60%, rgb(96 68 38 / 0.18) 100%);
}

.pt-trees__inner {
    position: relative;
    z-index: 1;
    width: min(880px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
}

.pt-head {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
}

.pt-head__k {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-family: var(--pt-mono);
    font-size: 11.5px;
    letter-spacing: 0.16em;
    color: var(--pt-gold);
}

.pt-head__pill {
    font-style: normal;
    font-family: var(--pt-serif);
    font-size: 11px;
    letter-spacing: 0.06em;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid rgb(230 191 120 / 0.42);
    background: rgb(230 191 120 / 0.12);
    color: var(--pt-ink);
}

.pt-trees--day .pt-head__pill {
    border-color: rgb(154 107 59 / 0.44);
    background: rgb(252 248 240 / 0.84);
    color: #5b3a16;
}

.pt-head__title {
    margin: 0;
    font-family: var(--pt-serif);
    font-size: clamp(26px, 3vw, 38px);
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1.2;
}

.pt-head__sub {
    margin: 2px 0 0;
    max-width: 620px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--pt-muted);
}

.pt-head__filigree {
    width: 148px;
    height: auto;
    margin-top: 2px;
    opacity: 0.52;
}

.pt-trees--day .pt-head__filigree {
    opacity: 0.42;
    filter: sepia(0.35) brightness(0.68);
}

.pt-desk {
    position: relative;
    width: min(840px, 100%);
    height: 412px;
}

.pt-axis {
    position: absolute;
    top: 20px;
    writing-mode: vertical-rl;
    font-family: var(--pt-serif);
    font-size: 12px;
    letter-spacing: 0.26em;
    color: var(--pt-gold);
    opacity: 0.66;
    user-select: none;
}

.pt-axis--left {
    left: 16px;
}

.pt-axis--right {
    right: 12px;
}

.pt-wire {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 1;
}

.pt-wire__line {
    stroke: var(--pt-gold);
    stroke-width: 2.2;
    stroke-linecap: round;
    filter: drop-shadow(0 0 8px rgb(230 191 120 / 0.45));
}

.pt-wire__fork {
    stroke: var(--pt-gold);
    stroke-width: 1.6;
    stroke-dasharray: 4 4;
    stroke-linecap: round;
}

.pt-wire__pin {
    fill: var(--pt-bg);
    stroke: var(--pt-gold);
    stroke-width: 2;
}

.pt-wire__pin.is-lit {
    fill: var(--pt-gold);
}

.pt-marks {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 1;
    transition: opacity 220ms ease;
}

.pt-mark {
    position: absolute;
    right: 48px;
    display: flex;
    align-items: center;
    gap: 10px;
    transform: translateY(-50%);
}

.pt-mark__rule {
    width: 30px;
    height: 1px;
    background: var(--pt-gold);
    opacity: 0.55;
}

.pt-mark__text {
    font-family: var(--pt-serif);
    font-size: 14px;
    letter-spacing: 0.14em;
    color: var(--pt-gold);
}

.pt-slips {
    position: absolute;
    inset: 0;
    z-index: 2;
}

.pt-slip {
    position: absolute;
    left: 150px;
    top: 0;
    width: 508px;
    min-height: 96px;
    padding: 13px 22px 13px 32px;
    border: none;
    border-radius: 4px;
    background-color: var(--pt-paper-bg);
    background-image: var(--pt-paper);
    background-size: cover;
    color: var(--pt-paper-ink);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 3px;
    cursor: pointer;
    box-shadow:
        inset 0 0 0 1px rgb(164 126 76 / 0.24),
        0 16px 34px rgb(0 0 0 / 0.36);
    will-change: transform;
    transition: box-shadow 180ms ease;
}

.pt-trees--day .pt-slip {
    box-shadow:
        inset 0 0 0 1px rgb(156 122 78 / 0.24),
        0 10px 24px rgb(72 50 24 / 0.14);
}

.pt-slip__eyelet {
    position: absolute;
    left: 11px;
    top: 50%;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1.5px solid #a8762f;
    background: rgb(42 28 18 / 0.32);
    transform: translateY(-50%);
}

.pt-slip:hover {
    box-shadow:
        inset 0 0 0 1.5px rgb(214 162 74 / 0.72),
        0 18px 36px rgb(0 0 0 / 0.42);
}

.pt-slip.is-picked {
    box-shadow:
        inset 0 0 0 2px #c88628,
        0 20px 42px rgb(198 136 42 / 0.28);
}

.pt-slip:focus-visible {
    outline: 2px solid var(--pt-gold);
    outline-offset: 3px;
}

.pt-slip__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.pt-slip__cause {
    font-family: var(--pt-mono);
    font-size: 11px;
    letter-spacing: 0.06em;
    color: var(--pt-paper-muted);
}

.pt-slip__stamp {
    font-family: var(--pt-serif);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.1em;
    color: #9e431c;
    padding: 0 6px;
    border: 1px solid rgb(158 67 28 / 0.45);
    border-radius: 3px;
}

.pt-slip__title {
    font-family: var(--pt-serif);
    font-size: 18px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--pt-paper-ink);
}

.pt-slip__excerpt {
    font-family: var(--pt-serif);
    font-size: 13px;
    color: var(--pt-paper-muted);
}

.pt-slip__opening {
    font-family: var(--pt-serif);
    font-size: 14px;
    color: #7c4912;
    font-weight: 500;
}

.pt-slip__reader-note {
    font-family: var(--pt-serif);
    font-size: 11.5px;
    color: #924c1b;
    opacity: 0.88;
}

.pt-caret {
    display: inline-block;
    width: 2px;
    height: 1em;
    margin-left: 2px;
    vertical-align: -0.14em;
    background: #8c5618;
}

.pt-fork-note {
    position: absolute;
    left: 180px;
    bottom: 6px;
    font-family: var(--pt-serif);
    font-size: 12px;
    letter-spacing: 0.06em;
    color: var(--pt-gold);
    transition: opacity 240ms ease;
}

.pt-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px 14px;
    font-size: 12.5px;
    color: var(--pt-muted);
    text-align: center;
}

.pt-foot__reset {
    padding: 2px 10px;
    border-radius: 999px;
    border: 1px solid rgb(230 191 120 / 0.38);
    background: transparent;
    color: var(--pt-gold);
    font-family: inherit;
    font-size: 12px;
    cursor: pointer;
}

.pt-foot__reset:hover {
    border-color: var(--pt-gold);
}

@container (max-width: 900px) {
    .pt-trees {
        padding: 28px 16px;
        align-items: flex-start;
    }

    .pt-env__frame {
        inset: 10px 10px;
    }

    .pt-desk {
        height: auto;
    }

    .pt-axis,
    .pt-wire,
    .pt-marks,
    .pt-fork-note {
        display: none;
    }

    .pt-slips {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 12px;
    }

    .pt-slip {
        position: relative;
        left: auto;
        top: auto;
        width: 100%;
        transform: none !important;
    }
}
</style>
