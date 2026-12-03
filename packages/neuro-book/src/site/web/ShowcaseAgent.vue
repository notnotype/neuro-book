<script setup lang="ts">
/**
 * 第 22 轮精磨 · 03 星璃 & 写作 Agent：《递笺落印》。
 *
 * - 书房真实环境背景：胡桃木/丝绒/藏书阁底图 + 顶灯暖光柱 + 鎏金卷草花饰 + 原稿叠纸影；
 * - 内容丰度升级而不增噪：原稿纸补入第五章氛围前文，左侧星璃便笺补入两行手写引据（翻查前文 + 塔钟考据），零软件进度条；
 * - 1:1 滚轮压印侧靠露「准批」且完全可逆；点击右下印章可亲手盖印落墨或揭印退回拟稿态。
 */
import {computed, ref} from "vue";

import FILIGREE from "./assets/filigree.webp";
import LIBRARY from "./assets/library.webp";
import LYRA_AVATAR from "./assets/lyra-avatar.webp";
import PARCHMENT from "./assets/parchment.webp";
import VELVET from "./assets/velvet.webp";
import WALNUT_DUSK from "./assets/walnut-dusk.webp";
import WAX_SEAL_DISK from "./assets/wax-seal-disk.webp";
import WAX_STAMP from "./assets/wax-stamp.webp";

const CTX_LINE = "雨下到后半夜才停，灰塔剖面图摊在案上，铜尺压着一角。";
const LINE_LEAD = "门外有人敲门，三下。";
const LINE_OLD = "她顺手推开了门。";
const LINE_NEW = "她没有推门。屏住气，等那第四下。";
const NOTE_TEXT = "第一章写过，师傅敲三下、停一停、再一下——门外不是他。";

const props = withDefaults(defineProps<{
    progress?: number;
    day?: boolean;
    compact?: boolean;
    framed?: boolean;
}>(), {progress: 0.94, day: false, compact: false, framed: true});

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number): number => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

const manualSealed = ref<boolean | null>(null);

const p = computed(() => (props.compact ? 0.94 : clamp01(props.progress)));

const fullDraft = LINE_LEAD + LINE_OLD;
const draftCount = computed(() => {
    if (props.compact) return fullDraft.length;
    return Math.round(fullDraft.length * clamp01((p.value - 0.02) / 0.24));
});
const leadShown = computed(() => fullDraft.slice(0, Math.min(draftCount.value, LINE_LEAD.length)));
const oldShown = computed(() => (draftCount.value > LINE_LEAD.length ? fullDraft.slice(LINE_LEAD.length, draftCount.value) : ""));
const isDraftTyping = computed(() => draftCount.value > 0 && draftCount.value < fullDraft.length);

const noteSlide = computed(() => smooth(0.28, 0.4, p.value));
const noteTyped = computed(() => {
    if (props.compact) return NOTE_TEXT;
    const ratio = clamp01((p.value - 0.34) / 0.22);
    return NOTE_TEXT.slice(0, Math.round(NOTE_TEXT.length * ratio));
});
const isNoteTyping = computed(() => noteTyped.value.length > 0 && noteTyped.value.length < NOTE_TEXT.length);
const refsOpacity = computed(() => (props.compact ? 1 : smooth(0.46, 0.56, p.value)));

const strikeProgress = computed(() => smooth(0.5, 0.57, p.value));
const draftProposalOpacity = computed(() => smooth(0.55, 0.64, p.value));

const stampPress = computed(() => {
    if (manualSealed.value === true) return 1;
    if (manualSealed.value === false) return 0;
    return smooth(0.64, 0.82, p.value);
});

const stampLiftOff = computed(() => {
    if (manualSealed.value === true) return 1;
    if (manualSealed.value === false) return 0;
    return smooth(0.84, 0.94, p.value);
});

const isSealed = computed(() => stampPress.value >= 0.82);
const inkSettle = computed(() => (manualSealed.value === true ? 1 : manualSealed.value === false ? 0 : smooth(0.78, 0.9, p.value)));

const stampStyle = computed(() => {
    const t = stampPress.value;
    const lift = stampLiftOff.value;
    const x = lift * (props.compact ? 10 : 52);
    const y = (1 - t) * -72 - lift * (props.compact ? 22 : 44);
    const rot = lift * (props.compact ? 10 : 14);
    const scale = 1.15 - t * 0.15 - lift * 0.1;
    const blur = (1 - t) * 2.2;
    const opacity = (0.22 + 0.78 * smooth(0.56, 0.74, manualSealed.value !== null ? 1 : p.value)) * (1 - lift * 0.12);
    return {
        transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`,
        filter: blur > 0.15 ? `blur(${blur.toFixed(2)}px) drop-shadow(0 28px 26px rgb(0 0 0 / 0.5))` : "drop-shadow(0 12px 16px rgb(0 0 0 / 0.42))",
        opacity: opacity.toFixed(3),
    };
});

function toggleStamp(): void {
    manualSealed.value = !isSealed.value;
}
</script>

<template>
    <section
        class="pa-agent"
        :class="{'pa-agent--day': day, 'pa-agent--compact': compact, 'pa-agent--unframed': !framed}"
        :style="{
            '--pa-paper': `url(${PARCHMENT})`,
            '--pa-velvet': `url(${VELVET})`,
            '--pa-walnut': `url(${WALNUT_DUSK})`,
            '--pa-library': `url(${LIBRARY})`,
        }"
        :data-agent-typed="draftCount"
        :data-agent-sealed="isSealed"
        aria-label="星璃与写作 Agent：递笺落印模拟"
    >
        <!-- 独立预览时带书房底；嵌进单舞台时透明融入共享全景书案 -->
        <div v-if="framed" class="pa-env" aria-hidden="true">
            <div class="pa-env__surface"></div>
            <div class="pa-env__beam"></div>
            <div class="pa-env__vignette"></div>
        </div>

        <div class="pa-agent__inner">
            <header class="pa-head">
                <span class="pa-head__k">星璃 · 写作搭档 <em class="pa-head__pill">互动演示 · 不调用在线模型</em></span>
                <h2 class="pa-head__title"><span class="pa-head__phrase">可先经你审批，</span><span class="pa-head__phrase">再落纸修改。</span></h2>
                <img :src="FILIGREE" alt="" class="pa-head__filigree" aria-hidden="true" />
            </header>
            <!-- 案面主舞台 -->
            <div class="pa-desk">
                <!-- 左侧斜抽星璃便笺 -->
                <aside
                    class="pa-note"
                    :style="{
                        opacity: noteSlide,
                        transform: `translate3d(${(1 - noteSlide) * 70}px, 0, 0) rotate(${-4.2 + noteSlide * 1.2}deg)`,
                    }"
                >
                    <div class="pa-note__head">
                        <img :src="LYRA_AVATAR" alt="" class="pa-note__avatar" />
                        <span class="pa-note__who">星璃便笺</span>
                    </div>
                    <p class="pa-note__body">
                        {{ noteTyped }}<span v-if="isNoteTyping" class="pa-caret" aria-hidden="true"></span>
                    </p>
                    <ul class="pa-note__refs" :style="{opacity: refsOpacity}">
                        <li>↳ 核过前文：第一章 #2 敲门暗号</li>
                        <li>↳ 查证考据：机械塔钟七响规制</li>
                    </ul>
                </aside>

                <!-- 居中原稿纸（带叠纸阴影与第五章前文氛围） -->
                <article class="pa-sheet-wrap">
                    <div class="pa-sheet__stack" aria-hidden="true"></div>
                    <div class="pa-sheet">
                        <div class="pa-sheet__top">
                            <span>灰塔制图师 · 第五章</span>
                            <span>第四下</span>
                        </div>
                        <div class="pa-sheet__lines">
                            <p class="pa-sheet__ctx">{{ CTX_LINE }}</p>
                            <p class="pa-sheet__prose">
                                <span>{{ leadShown }}</span>
                                <span v-if="oldShown" class="pa-old" :style="{opacity: 1 - inkSettle * 0.62}">
                                    {{ oldShown }}
                                    <span v-if="strikeProgress > 0.02" class="pa-old__bar" :style="{transform: `scaleX(${strikeProgress})`}"></span>
                                </span>
                                <span v-if="isDraftTyping || draftCount === 0" class="pa-caret" aria-hidden="true"></span>
                            </p>
                            <p
                                class="pa-proposal"
                                :class="{'is-settled': isSealed}"
                                :style="{
                                    opacity: draftProposalOpacity * (0.44 + 0.56 * inkSettle),
                                    transform: `translate3d(0, ${(1 - draftProposalOpacity) * 8}px, 0)`,
                                }"
                            >
                                {{ LINE_NEW }}
                            </p>
                        </div>
                    </div>
                </article>

                <!-- 右下实体红蜡与黄铜火漆印章 -->
                <button
                    type="button"
                    class="pa-seal-btn"
                    :class="{'is-sealed': isSealed}"
                    :aria-pressed="isSealed"
                    :aria-label="isSealed ? '已盖印落墨，点击揭印退回拟稿' : '点击盖下黄铜印章落墨定稿'"
                    data-agent-stamp
                    @click="toggleStamp"
                >
                    <span class="pa-wax" :style="{opacity: Math.max(0.28, stampPress)}">
                        <span class="pa-wax__glow" :style="{opacity: inkSettle}"></span>
                        <img :src="WAX_SEAL_DISK" alt="" class="pa-wax__img" />
                        <span class="pa-wax__word" :style="{opacity: inkSettle}">准批</span>
                    </span>
                    <img :src="WAX_STAMP" alt="" class="pa-stamp-img" :style="stampStyle" />
                </button>
            </div>

            <footer class="pa-foot">
                <span>支持翻查前文、设定工具与多路查证</span>
                <span class="pa-foot__dot" aria-hidden="true">·</span>
                <span role="status" aria-live="polite">{{ isSealed ? "已盖印落稿（示例）· 点击印章可退回拟稿" : "向下滚动或点击右下印章模拟批准修改" }}</span>
                <span class="pa-foot__dot" aria-hidden="true">·</span>
                <span>按模式与权限规则控制写入审批</span>
            </footer>
        </div>
    </section>
</template>

<style scoped>
.pa-agent {
    --pa-bg: #150e11;
    --pa-ink: #f5ede1;
    --pa-muted: rgb(232 216 192 / 0.66);
    --pa-gold: #e6bf78;
    --pa-paper-bg: #f4e9d6;
    --pa-paper-ink: #2a1e16;
    --pa-paper-muted: #7d664f;
    --pa-paper-rule: rgb(138 104 62 / 0.2);
    --pa-vermilion: #a82822;
    --pa-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    --pa-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

    container-type: inline-size;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 100%;
    padding: 58px 32px 32px;
    overflow-x: clip;
    background: var(--pa-bg);
    color: var(--pa-ink);
}
.pa-agent--unframed {
    background: transparent;
}

.pa-agent--day {
    --pa-bg: #e8ddcb;
    --pa-ink: #2a1e15;
    --pa-muted: rgb(88 64 42 / 0.74);
    --pa-gold: #965d14;
    --pa-paper-bg: #fcf8ef;
}

.pa-agent--day.pa-agent--unframed {
    background: transparent;
}
.pa-env {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
}

.pa-env__surface {
    position: absolute;
    inset: 0;
    background:
        linear-gradient(180deg, rgb(21 13 17 / 0.74), rgb(16 10 13 / 0.54) 50%, rgb(12 8 10 / 0.82)),
        var(--pa-walnut) center / cover no-repeat;
}

.pa-env__surface::after {
    content: "";
    position: absolute;
    inset: 0;
    background-image: var(--pa-velvet);
    background-size: 460px 460px;
    opacity: 0.22;
    mix-blend-mode: soft-light;
}

.pa-agent--day .pa-env__surface {
    background:
        linear-gradient(180deg, rgb(238 228 212 / 0.78), rgb(230 218 198 / 0.72) 55%, rgb(220 205 182 / 0.86)),
        var(--pa-library) center top / cover no-repeat;
}

.pa-agent--day .pa-env__surface::after {
    opacity: 0.08;
}

.pa-env__beam {
    position: absolute;
    inset: -12% 10% 0;
    background:
        radial-gradient(48% 76% at 54% 6%, rgb(252 214 148 / 0.22), rgb(224 166 86 / 0.07) 52%, transparent 78%),
        radial-gradient(48% 46% at 56% 62%, rgb(212 152 72 / 0.14), transparent 72%);
}

.pa-agent--day .pa-env__beam {
    background:
        radial-gradient(56% 70% at 26% 0%, rgb(255 247 224 / 0.66), rgb(246 218 168 / 0.22) 52%, transparent 78%),
        radial-gradient(48% 48% at 56% 60%, rgb(255 248 232 / 0.42), transparent 72%);
}

.pa-env__frame {
    position: absolute;
    inset: 20px 28px;
    border: 1px solid rgb(230 191 120 / 0.14);
    border-radius: 6px;
}

.pa-agent--day .pa-env__frame {
    border-color: rgb(150 102 36 / 0.18);
}

.pa-env__vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(110% 96% at 50% 48%, transparent 54%, rgb(8 4 6 / 0.56) 100%);
}

.pa-agent--day .pa-env__vignette {
    background: radial-gradient(110% 96% at 50% 48%, transparent 60%, rgb(96 68 38 / 0.18) 100%);
}

.pa-agent__inner {
    position: relative;
    z-index: 1;
    width: min(920px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
}

.pa-head {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
}

.pa-head__k {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-family: var(--pa-mono);
    font-size: 11.5px;
    letter-spacing: 0.16em;
    color: var(--pa-gold);
}

.pa-head__pill {
    font-style: normal;
    font-family: var(--pa-serif);
    font-size: 11px;
    letter-spacing: 0.06em;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid rgb(230 191 120 / 0.42);
    background: rgb(230 191 120 / 0.12);
    color: var(--pa-ink);
}

.pa-agent--day .pa-head__pill {
    border-color: rgb(154 107 59 / 0.44);
    background: rgb(252 248 240 / 0.84);
    color: #5b3a16;
}
.pa-head__title {
    margin: 0;
    font-family: var(--pa-serif);
    font-size: clamp(26px, 3vw, 38px);
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1.2;
}

.pa-head__phrase {
    display: inline-block;
}

.pa-head__sub {
    margin: 2px 0 0;
    max-width: 600px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--pa-muted);
}

.pa-head__filigree {
    width: 148px;
    height: auto;
    margin-top: 2px;
    opacity: 0.52;
}

.pa-agent--day .pa-head__filigree {
    opacity: 0.42;
    filter: sepia(0.35) brightness(0.68);
}

.pa-desk {
    position: relative;
    width: min(880px, 100%);
    height: 410px;
}

.pa-note {
    position: absolute;
    left: 0;
    top: 66px;
    width: 268px;
    padding: 18px 26px 18px 18px;
    border-radius: 3px;
    background: rgb(251 245 232 / 0.96);
    color: #352518;
    box-shadow:
        inset 0 0 0 1px rgb(174 138 86 / 0.28),
        0 16px 36px rgb(0 0 0 / 0.36);
    z-index: 2;
    will-change: transform, opacity;
}

.pa-agent--day .pa-note {
    background: rgb(255 253 247 / 0.96);
    box-shadow:
        inset 0 0 0 1px rgb(156 122 78 / 0.25),
        0 12px 26px rgb(72 50 24 / 0.14);
}

.pa-note__head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-bottom: 8px;
    margin-bottom: 10px;
    border-bottom: 1px dashed rgb(150 116 70 / 0.32);
}

.pa-note__avatar {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    object-fit: cover;
    filter: sepia(0.28) contrast(0.95);
    border: 1px solid rgb(164 120 62 / 0.5);
}

.pa-note__who {
    font-family: var(--pa-serif);
    font-size: 12.5px;
    letter-spacing: 0.12em;
    color: #825624;
}

.pa-note__body {
    margin: 0;
    font-family: var(--pa-serif);
    font-size: 14px;
    line-height: 1.72;
    min-height: 70px;
}

.pa-note__refs {
    list-style: none;
    margin: 10px 0 0;
    padding: 9px 0 0;
    border-top: 1px dotted rgb(150 116 70 / 0.3);
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-family: var(--pa-serif);
    font-size: 11.5px;
    color: #7c5c38;
    transition: opacity 220ms ease;
}

/* 居中原稿纸与叠纸 */
.pa-sheet-wrap {
    position: absolute;
    left: 254px;
    top: 14px;
    width: 556px;
    height: 368px;
    z-index: 3;
}

.pa-sheet__stack {
    position: absolute;
    inset: 0;
    border-radius: 4px;
    background: #dfd0b4;
    transform: translate(9px, 10px) rotate(1deg);
    box-shadow: 0 24px 56px rgb(0 0 0 / 0.46);
}

.pa-agent--day .pa-sheet__stack {
    background: #e5d8c0;
    box-shadow: 0 18px 40px rgb(68 46 22 / 0.16);
}

.pa-sheet {
    position: relative;
    width: 100%;
    height: 100%;
    padding: 32px 46px 30px;
    border-radius: 4px;
    background-color: var(--pa-paper-bg);
    background-image: var(--pa-paper);
    background-size: cover;
    color: var(--pa-paper-ink);
    box-shadow:
        inset 0 0 0 1px rgb(164 126 76 / 0.24),
        0 20px 48px rgb(0 0 0 / 0.38);
    display: flex;
    flex-direction: column;
}

.pa-agent--day .pa-sheet {
    box-shadow:
        inset 0 0 0 1px rgb(156 122 78 / 0.24),
        0 14px 34px rgb(72 50 24 / 0.15);
}

.pa-sheet__top {
    display: flex;
    justify-content: space-between;
    padding-bottom: 11px;
    border-bottom: 1px solid var(--pa-paper-rule);
    font-family: var(--pa-serif);
    font-size: 13px;
    letter-spacing: 0.16em;
    color: var(--pa-paper-muted);
}

.pa-sheet__lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    background-image: repeating-linear-gradient(
        180deg,
        transparent 0,
        transparent 45px,
        var(--pa-paper-rule) 45px,
        var(--pa-paper-rule) 46px
    );
    background-position: 0 14px;
}

.pa-sheet__ctx {
    margin: 0;
    font-family: var(--pa-serif);
    font-size: 15.5px;
    line-height: 36px;
    letter-spacing: 0.04em;
    color: rgb(92 70 48 / 0.56);
}

.pa-sheet__prose {
    margin: 0;
    font-family: var(--pa-serif);
    font-size: 23px;
    line-height: 46px;
    letter-spacing: 0.04em;
    min-height: 46px;
}

.pa-old {
    position: relative;
    display: inline-block;
    transition: opacity 220ms ease;
}

.pa-old__bar {
    position: absolute;
    left: -3px;
    right: -3px;
    top: 52%;
    height: 2.2px;
    background: var(--pa-vermilion);
    transform-origin: left center;
}

.pa-proposal {
    margin: 0;
    font-family: var(--pa-serif);
    font-size: 22.5px;
    line-height: 46px;
    letter-spacing: 0.04em;
    color: #7c4d18;
    font-style: italic;
    transition: color 240ms ease, font-style 240ms ease;
}

.pa-proposal.is-settled {
    color: #261910;
    font-style: normal;
    font-weight: 500;
}

.pa-caret {
    display: inline-block;
    width: 2px;
    height: 1.05em;
    margin-left: 2px;
    vertical-align: -0.16em;
    background: #8a561a;
}

/* 右下实体印章与红蜡按钮 */
.pa-seal-btn {
    position: absolute;
    right: 26px;
    bottom: 6px;
    width: 152px;
    height: 184px;
    padding: 0;
    border: none;
    border-radius: 16px;
    background: transparent;
    cursor: pointer;
    z-index: 5;
}

.pa-seal-btn:focus-visible {
    outline: 2px solid var(--pa-gold);
    outline-offset: 4px;
}

.pa-wax {
    position: absolute;
    left: 50%;
    bottom: 14px;
    width: 96px;
    height: 96px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    justify-content: center;
}

.pa-wax__glow {
    position: absolute;
    inset: -14px;
    border-radius: 50%;
    background: radial-gradient(circle, rgb(232 162 84 / 0.36), rgb(172 34 30 / 0.16) 52%, transparent 74%);
    transition: opacity 280ms ease;
}

.pa-wax__img {
    position: relative;
    width: 100%;
    height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 6px 12px rgb(68 12 10 / 0.45));
}

.pa-wax__word {
    position: absolute;
    font-family: var(--pa-serif);
    font-size: 19px;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: #f6dcb2;
    text-shadow: 0 1px 2px rgb(64 8 8 / 0.78);
    padding-left: 2px;
}

.pa-stamp-img {
    position: absolute;
    left: 50%;
    bottom: 42px;
    width: 112px;
    height: 158px;
    margin-left: -56px;
    object-fit: contain;
    pointer-events: none;
    will-change: transform, opacity;
}

.pa-foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px 12px;
    font-size: 12.5px;
    color: var(--pa-muted);
    text-align: center;
}

.pa-foot__dot {
    color: var(--pa-gold);
}

@container (max-width: 900px) {
    .pa-agent {
        padding: 58px 16px 36px;
        align-items: flex-start;
    }
    .pa-env__frame {
        inset: 10px 10px;
    }

    .pa-desk {
        height: auto;
        display: flex;
        flex-direction: column;
        gap: 16px;
    }

    .pa-note {
        position: relative;
        left: auto;
        top: auto;
        width: 100%;
        transform: none !important;
        opacity: 1 !important;
    }

    .pa-sheet-wrap {
        position: relative;
        left: auto;
        top: auto;
        width: 100%;
        height: auto;
    }

    .pa-sheet__stack {
        display: none;
    }

    .pa-sheet {
        padding: 22px 18px;
    }

    .pa-sheet__prose,
    .pa-proposal {
        font-size: 19px;
        line-height: 38px;
        min-height: 0;
    }

    .pa-seal-btn {
        position: relative;
        right: auto;
        bottom: auto;
        align-self: flex-end;
        margin-right: 12px;
        width: 124px;
        height: 140px;
    }

    .pa-stamp-img {
        width: 86px;
        height: 120px;
        margin-left: -43px;
        bottom: 30px;
    }
}
</style>
