<script setup lang="ts">
/**
 * 第 24 轮重构 · 01 活设定 CANON：《纯手绘世界手账》。
 *
 * 严格遵守两条铁律：
 * 1. 零 UI 元素：无圆角卡片框、无灰色条状列表、无高亮芯片按钮、无网页 Tab 栏；
 *    左页为整幅棕黑蘸水笔 SVG 手绘人物手账（无齿银钥匙、12 枚叠放银币、左腕绷带/细疤、焦黑灰塔密图残角、裂隙面具）与红褐朱笔划改批注；
 *    页右外缘探出 3 枚毛边手工纸折耳书签（一 / 五 / 十八）。
 * 2. 零布局重排（Zero CLS）：桌面端双页与全部手绘/文字槽位严格定宽定高，跨章切换与点击溯源仅变透明度、描边进度与变换，整本书宽高 0px 变化。
 */
import {computed, onBeforeUnmount, ref, watch} from "vue";

import FILIGREE from "./assets/filigree.webp";
import LIBRARY from "./assets/library.webp";
import PARCHMENT from "./assets/parchment.webp";
import VELVET from "./assets/velvet.webp";
import WALNUT_DUSK from "./assets/walnut-dusk.webp";

type SketchTopic = "coins" | "key" | "wrist" | "master" | null;

interface ChapterEntry {
    readonly id: number;
    readonly numeral: string;
    readonly chapter: string;
    readonly title: string;
    readonly prose: string;
    readonly highlight: string;
    readonly start: number;
    readonly end: number;
    readonly triggerAt: number;
    readonly marginNotes: readonly [string, string, string];
}

const CHAPTERS: readonly ChapterEntry[] = [
    {
        id: 0,
        numeral: "一",
        chapter: "第一章",
        title: "霜港的钟",
        prose: "钟敲七下，艾莉丝从码头石缝拾起那把无齿银钥匙，顺手用布条勒紧渗血的左腕，摸了摸袋里仅剩的十二枚银币。",
        highlight: "无齿银钥匙",
        start: 0,
        end: 0.34,
        triggerAt: 0.36,
        marginNotes: [
            "记：码头石缝拾得无齿银钥匙",
            "记：左腕渗血新伤，以布条包扎",
            "记：随身盘缠计十二枚银币",
        ],
    },
    {
        id: 1,
        numeral: "五",
        chapter: "第五章",
        title: "夜渡灰塔",
        prose: "她掏出五枚银币雇了夜渡船。登上灰塔第八层时铁链绷断，那把无齿银钥匙脱手坠入深井；腕上的伤已结成浅疤。",
        highlight: "脱手坠入深井",
        start: 0.34,
        end: 0.68,
        triggerAt: 0.36,
        marginNotes: [
            "记：雇夜渡船去五枚，余七枚银币",
            "记：银钥匙脱手坠入第八层深井",
            "记：左腕新伤愈合，淡成浅疤",
        ],
    },
    {
        id: 2,
        numeral: "十八",
        chapter: "第十八章",
        title: "钟停之夜",
        prose: "付给守夜人五枚银币后，她从暗格抽出半张焦黑的灰塔密图。烛火晃过，面具后站着的正是失踪四十天的师傅。",
        highlight: "焦黑的灰塔密图",
        start: 0.68,
        end: 1,
        triggerAt: 0.36,
        marginNotes: [
            "记：贿守夜人去五枚，仅余二枚",
            "记：暗格新得半张焦黑灰塔密图",
            "记：照见真容，守门人即失踪师傅",
        ],
    },
] as const;

/** 12 枚手绘银币在左页钱堆区的固定坐标（3 叠错落手绘椭圆，0..1 始终保留，2..6 第 18 章划去，7..11 第 5 章划去） */
const COINS: ReadonlyArray<{readonly id: number; readonly cx: number; readonly cy: number; readonly lostAt: 0 | 1 | 2}> = [
    // 左叠（最后仅余的 2 枚）
    {id: 0, cx: 292, cy: 170, lostAt: 0},
    {id: 1, cx: 294, cy: 160, lostAt: 0},
    // 中叠（第 18 章贿守夜人 -5）
    {id: 2, cx: 292, cy: 150, lostAt: 2},
    {id: 3, cx: 334, cy: 172, lostAt: 2},
    {id: 4, cx: 336, cy: 162, lostAt: 2},
    {id: 5, cx: 335, cy: 152, lostAt: 2},
    {id: 6, cx: 337, cy: 142, lostAt: 2},
    // 右叠（第 5 章雇渡船 -5）
    {id: 7, cx: 378, cy: 172, lostAt: 1},
    {id: 8, cx: 380, cy: 162, lostAt: 1},
    {id: 9, cx: 379, cy: 152, lostAt: 1},
    {id: 10, cx: 381, cy: 142, lostAt: 1},
    {id: 11, cx: 380, cy: 132, lostAt: 1},
] as const;

const props = withDefaults(defineProps<{
    progress?: number;
    day?: boolean;
    compact?: boolean;
    /** 独立 Lab 预览时自带书房环境底；嵌进单舞台影院时传 false 融入共享全景书案。 */
    framed?: boolean;
}>(), {progress: 0.92, day: false, compact: false, framed: true});

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3);

const manualChapter = ref<number | null>(null);
const manualAnchor = ref(0);
const activeTopic = ref<SketchTopic>("coins");

watch(() => props.progress, (next) => {
    if (manualChapter.value !== null && Math.abs(next - manualAnchor.value) > 0.08) {
        manualChapter.value = null;
    }
});

/** 离散章阶阈值（0 = 第一章，1 = 第五章，2 = 第十八章），彻底脱离滚轮速度，避免快滚时动画一闪而过。 */
const activeIdx = computed<0 | 1 | 2>(() => {
    if (manualChapter.value !== null) return manualChapter.value as 0 | 1 | 2;
    if (props.compact) return 2;
    const p = clamp01(props.progress);
    if (p < 0.34) return 0;
    if (p < 0.68) return 1;
    return 2;
});

const activeChapter = computed(() => CHAPTERS[activeIdx.value]!);

/** 独立时间驱动的手绘墨迹进度与右页落字进度（初始挂载直接定格当前章终态，切章时播放完整手写划改节奏）。 */
const ch5Progress = ref<number>(activeIdx.value >= 1 ? 1 : 0);
const ch18Progress = ref<number>(activeIdx.value >= 2 ? 1 : 0);
const typedReveal = ref<number>(1);
const noteRevealVal = ref<number>(1);

let animFrame = 0;
function stopAnim(): void {
    if (animFrame !== 0) {
        cancelAnimationFrame(animFrame);
        animFrame = 0;
    }
}

function animateChapterChange(next: 0 | 1 | 2, prev: 0 | 1 | 2): void {
    stopAnim();
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || props.compact) {
        ch5Progress.value = next >= 1 ? 1 : 0;
        ch18Progress.value = next >= 2 ? 1 : 0;
        typedReveal.value = 1;
        noteRevealVal.value = 1;
        return;
    }

    const forward = next > prev;
    // 快滚越界防积压：跳过的历史章（如 0 -> 2 时的第 5 章）直接落定终态，仅当前落点章完整播放 560ms 墨迹划改。
    if (next === 2 && prev === 0) ch5Progress.value = 1;

    const fromCh5 = ch5Progress.value;
    const toCh5 = next >= 1 ? 1 : 0;
    const fromCh18 = ch18Progress.value;
    const toCh18 = next >= 2 ? 1 : 0;
    const startTyped = forward ? 0 : 0.32;
    const inkDuration = forward ? 560 : 240;
    const typeDuration = forward ? 640 : 260;
    const inkDelay = forward ? 110 : 0;
    const totalDuration = Math.max(typeDuration, inkDelay + inkDuration);
    const startAt = performance.now();

    typedReveal.value = startTyped;
    noteRevealVal.value = forward ? 0 : 0.4;

    const tick = (now: number): void => {
        const elapsed = now - startAt;
        const tt = easeOutCubic(elapsed / typeDuration);
        typedReveal.value = startTyped + (1 - startTyped) * tt;
        noteRevealVal.value = easeOutCubic((elapsed - (forward ? 160 : 0)) / (forward ? 420 : 220));

        const it = easeOutCubic((elapsed - inkDelay) / inkDuration);
        ch5Progress.value = fromCh5 + (toCh5 - fromCh5) * it;
        ch18Progress.value = fromCh18 + (toCh18 - fromCh18) * it;

        if (elapsed < totalDuration) {
            animFrame = requestAnimationFrame(tick);
        } else {
            animFrame = 0;
            ch5Progress.value = toCh5;
            ch18Progress.value = toCh18;
            typedReveal.value = 1;
            noteRevealVal.value = 1;
        }
    };
    animFrame = requestAnimationFrame(tick);
}

watch(activeIdx, (next, prev) => {
    if (prev !== undefined && next !== prev) animateChapterChange(next, prev);
});

onBeforeUnmount(stopAnim);

const typedCount = computed(() => Math.round(activeChapter.value.prose.length * typedReveal.value));
const typedProse = computed(() => activeChapter.value.prose.slice(0, typedCount.value));
const isTyping = computed(() => typedCount.value > 0 && typedCount.value < activeChapter.value.prose.length);

/** 拆出右页原句里的关键词，敲完该词即手绘朱圈圈住 */
const proseParts = computed(() => {
    const shown = typedProse.value;
    const kw = activeChapter.value.highlight;
    const idx = shown.indexOf(kw);
    if (idx === -1) return [{text: shown, hit: false}];
    const out: Array<{readonly text: string; readonly hit: boolean}> = [];
    if (idx > 0) out.push({text: shown.slice(0, idx), hit: false});
    out.push({text: kw, hit: true});
    if (idx + kw.length < shown.length) out.push({text: shown.slice(idx + kw.length), hit: false});
    return out;
});

const appliedIdx = computed(() => activeIdx.value);
const coinsLeft = computed(() => (appliedIdx.value === 0 ? 12 : appliedIdx.value === 1 ? 7 : 2));

/** 右页手写随笔眉批显现进度（3 行固定占高，只改透明度） */
const noteReveal = computed(() => [
    clamp01(noteRevealVal.value * 1.45),
    clamp01((noteRevealVal.value - 0.16) * 1.45),
    clamp01((noteRevealVal.value - 0.32) * 1.45),
]);

/** 左页底缘定高逐章手写来历（固定 2 行空间，绝不跳高） */
const originText = computed(() => {
    const lvl = appliedIdx.value;
    if (activeTopic.value === "coins") {
        if (lvl === 0) return "来历 · 盘缠：第一章初值十二枚。";
        if (lvl === 1) return "来历 · 盘缠：第一章十二枚 → 第五章雇夜渡船去五枚，余七枚。";
        return "来历 · 盘缠：初十二枚 → 五章渡船 −5 → 十八章守夜人 −5，余二枚。";
    }
    if (activeTopic.value === "key") {
        return lvl >= 1
            ? "来历 · 银钥匙：第一章码头石缝拾得 → 第五章灰塔铁链绷断坠井。"
            : "来历 · 银钥匙：第一章自霜港码头石缝拾得，藏于袖口。";
    }
    if (activeTopic.value === "wrist") {
        return lvl >= 1
            ? "来历 · 左腕：第一章渗血新伤布条包扎 → 第五章愈为淡色旧疤。"
            : "来历 · 左腕：第一章渗血新伤，以布条草草勒紧。";
    }
    if (activeTopic.value === "master") {
        return lvl >= 2
            ? "来历 · 师傅：前史失踪四十天 → 第十八章烛火见真容，即灰塔守门人。"
            : "来历 · 师傅：前史失踪已满四十天，下落不明。";
    }
    return "轻点左页任意手绘草图，查看该设定跨章来历。";
});

const FACT_TOPICS: readonly {readonly id: Exclude<SketchTopic, null>; readonly label: string}[] = [
    {id: "key", label: "随身之物 · 银钥匙"},
    {id: "coins", label: "随身盘缠 · 银币"},
    {id: "wrist", label: "左腕 · 伤口"},
    {id: "master", label: "师傅 · 下落"},
] as const;

function pickChapter(idx: number): void {
    manualAnchor.value = props.progress;
    manualChapter.value = idx;
}

function selectTopic(topic: Exclude<SketchTopic, null>): void {
    activeTopic.value = topic;
}
</script>

<template>
    <section
        class="hd-canon"
        :class="{'hd-canon--day': day, 'hd-canon--compact': compact, 'hd-canon--unframed': !framed}"
        :style="{
            '--hd-paper': `url(${PARCHMENT})`,
            '--hd-velvet': `url(${VELVET})`,
            '--hd-walnut': `url(${WALNUT_DUSK})`,
            '--hd-library': `url(${LIBRARY})`,
        }"
        :data-canon-page="appliedIdx"
        :data-canon-typed="typedCount"
        :data-canon-coins="coinsLeft"
        aria-label="活设定 Canon：纯手绘世界手账"
    >
        <!-- 独立 Lab 预览时才画背景；嵌进单舞台时完全透明共享全景书案 -->
        <div v-if="framed" class="hd-env" aria-hidden="true">
            <div class="hd-env__surface"></div>
            <div class="hd-env__beam"></div>
            <div class="hd-env__vignette"></div>
        </div>

        <div class="hd-canon__inner">
            <header class="hd-head">
                <span class="hd-head__k">活设定 · CANON</span>
                <h2 class="hd-head__title"><span>翻到哪一章，</span><span>人物就活在哪一章。</span></h2>
                <img :src="FILIGREE" alt="" class="hd-head__filigree" aria-hidden="true" />
            </header>

            <!-- 微斜摊开的对开手工纸世界手账（严格定宽定高，零布局重排） -->
            <div class="hd-spread-wrap">
                <div class="hd-spread">
                    <div class="hd-spread__spine" aria-hidden="true"></div>

                    <!-- 左页：100% 纯蘸水笔 SVG 手绘人物手账（零任何 HTML 卡片/方框/按钮） -->
                    <div class="hd-page hd-page--left">
                        <svg class="hd-sketch" viewBox="0 0 460 446" role="img" aria-label="艾莉丝手绘设定档案页">
                            <!-- 淡墨暗纹手绘横线 -->
                            <g stroke="#8a6c48" stroke-opacity="0.16" stroke-width="0.9">
                                <path d="M 24 64 Q 230 62.5 436 64.5" fill="none" />
                                <path d="M 26 248 Q 230 249.5 434 247.5" fill="none" stroke-dasharray="3 4" />
                                <path d="M 26 364 Q 230 365.5 434 363.5" fill="none" stroke-dasharray="2 5" />
                            </g>

                            <!-- 页头：手书「艾莉丝」+ 手绘朱方印 + 右上章次 -->
                            <text x="26" y="48" class="sk-title">艾莉丝</text>
                            <g transform="translate(106, 26) rotate(-3)">
                                <path d="M 1 2 L 22 1 L 23 23 L 2 24 Z" fill="none" stroke="#a62b1f" stroke-width="1.35" stroke-linejoin="round" />
                                <text x="12" y="17.5" text-anchor="middle" class="sk-seal">人</text>
                            </g>
                            <text x="434" y="46" text-anchor="end" class="sk-ch-tag">
                                {{ appliedIdx === 0 ? "第一章 · 霜港" : appliedIdx === 1 ? "第五章 · 灰塔" : "第十八章 · 钟停" }}
                            </text>

                            <!-- ══ 左上纯手绘区：无齿银钥匙（第 1 章落墨，第 5 章红褐双斜叉 + 深井水纹） ══ -->
                            <g
                                class="sk-hit"
                                :class="{'is-selected': activeTopic === 'key'}"
                                data-canon-fact="key"
                                @click="selectTopic('key')"
                            >
                                <rect x="18" y="74" width="218" height="162" fill="transparent" />
                                <text x="28" y="96" class="sk-label">随身之物</text>
                                <!-- 蘸水笔手绘无齿银钥匙 -->
                                <g
                                    transform="translate(32, 114) rotate(-8)"
                                    stroke="#2d1f15"
                                    fill="none"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    :opacity="1 - ch5Progress * 0.48"
                                >
                                    <!-- 镂空环柄 -->
                                    <ellipse cx="26" cy="24" rx="18" ry="15" stroke-width="2" />
                                    <ellipse cx="26" cy="24" rx="11" ry="8.5" stroke-width="1.15" />
                                    <path d="M 20 12 Q 26 5 32 12" stroke-width="1.2" />
                                    <!-- 细长无齿钥杆 -->
                                    <path d="M 44 24 L 146 23.5" stroke-width="2.2" />
                                    <path d="M 56 19 L 56 29 M 63 20 L 63 28" stroke-width="1.3" />
                                    <!-- 平滑无齿末梢 -->
                                    <path d="M 134 24 L 134 38 Q 141 40 148 37 L 148 24" stroke-width="1.65" />
                                    <path d="M 139 27 L 139 34" stroke-width="0.9" stroke-opacity="0.6" />
                                </g>
                                <text x="32" y="182" class="sk-hand" :opacity="1 - ch5Progress * 0.48">无齿银钥匙</text>
                                <!-- 第 5 章红褐朱笔斜叉 + 深井水纹手绘（错开文字落于右侧） -->
                                <g :opacity="ch5Progress">
                                    <path
                                        d="M 46 116 C 88 134, 134 152, 178 164"
                                        fill="none"
                                        stroke="#a62b1f"
                                        stroke-width="2.2"
                                        stroke-linecap="round"
                                        pathLength="1"
                                        :stroke-dasharray="1"
                                        :stroke-dashoffset="1 - ch5Progress"
                                    />
                                    <path
                                        d="M 174 114 C 132 134, 88 150, 48 166"
                                        fill="none"
                                        stroke="#a62b1f"
                                        stroke-width="1.9"
                                        stroke-linecap="round"
                                        pathLength="1"
                                        :stroke-dasharray="1"
                                        :stroke-dashoffset="1 - ch5Progress"
                                    />
                                    <ellipse cx="194" cy="199" rx="19" ry="4.6" fill="none" stroke="#8a6c48" stroke-width="1.05" stroke-dasharray="4 3" />
                                    <ellipse cx="194" cy="199" rx="9.5" ry="2.1" fill="none" stroke="#8a6c48" stroke-width="0.9" />
                                    <text x="30" y="203" class="sk-red-note">五章坠入第八层深井</text>
                                </g>

                                <!-- 第 18 章才钢笔描出的「焦黑灰塔密图」残角线稿（始终占位，0 重排） -->
                                <g :opacity="ch18Progress">
                                    <g transform="translate(30, 214)">
                                        <path d="M 2 2 L 56 1 L 60 7 L 55 12 L 59 18 L 52 24 Q 36 21 20 25 L 1 22 Z" fill="#e5d0aa" fill-opacity="0.5" stroke="#3c2616" stroke-width="1.25" stroke-linejoin="round" />
                                        <path d="M 11 20 L 14 10 L 17 5 L 20 10 L 23 20 M 12 15 L 22 15 M 13 11 L 21 11 M 17 3 L 17 5" fill="none" stroke="#4f3117" stroke-width="1" stroke-linecap="round" />
                                        <path d="M 28 17 Q 37 11 47 16 M 30 9 Q 39 6 48 10" fill="none" stroke="#8a5a2b" stroke-width="0.9" stroke-dasharray="2 2" />
                                        <text x="70" y="17" class="sk-gold-note">新得：半张焦黑灰塔密图</text>
                                    </g>
                                </g>
                            </g>

                            <!-- ══ 右上纯手绘区：12 枚叠放银币线稿（12 → 7 → 2 随滚轮逐堆划去） ══ -->
                            <g
                                class="sk-hit"
                                :class="{'is-selected': activeTopic === 'coins'}"
                                data-canon-fact="coins"
                                @click="selectTopic('coins')"
                            >
                                <rect x="246" y="74" width="202" height="162" fill="transparent" />
                                <text x="260" y="96" class="sk-label">随身盘缠</text>

                                <!-- 12 枚真实钢笔手绘银币 -->
                                <g stroke-linecap="round">
                                    <g
                                        v-for="coin in COINS"
                                        :key="coin.id"
                                        :opacity="coin.lostAt === 1 ? 1 - ch5Progress * 0.74 : coin.lostAt === 2 ? 1 - ch18Progress * 0.74 : 1"
                                    >
                                        <path
                                            :d="`M ${coin.cx - 17} ${coin.cy} v 6 a 17 5.5 0 0 0 34 0 v -6`"
                                            fill="#e2cca2"
                                            fill-opacity="0.6"
                                            stroke="#3b2818"
                                            stroke-width="1.25"
                                        />
                                        <ellipse
                                            :cx="coin.cx"
                                            :cy="coin.cy"
                                            rx="17"
                                            ry="5.5"
                                            fill="#f3e5c6"
                                            stroke="#3b2818"
                                            stroke-width="1.35"
                                        />
                                        <ellipse :cx="coin.cx" :cy="coin.cy" rx="10" ry="2.6" fill="none" stroke="#8c6d44" stroke-width="0.7" />
                                    </g>

                                    <!-- 第 5 章划去右叠 5 枚 -->
                                    <path
                                        d="M 358 176 L 402 126"
                                        fill="none"
                                        stroke="#a62b1f"
                                        stroke-width="1.9"
                                        pathLength="1"
                                        :stroke-dasharray="1"
                                        :stroke-dashoffset="1 - ch5Progress"
                                        :opacity="ch5Progress"
                                    />
                                    <!-- 第 18 章划去中叠 5 枚 -->
                                    <path
                                        d="M 314 176 L 358 134"
                                        fill="none"
                                        stroke="#a62b1f"
                                        stroke-width="1.9"
                                        pathLength="1"
                                        :stroke-dasharray="1"
                                        :stroke-dashoffset="1 - ch18Progress"
                                        :opacity="ch18Progress"
                                    />
                                </g>

                                <!-- 手写数字划改链：十二枚 → 七枚 → 二枚（固定坐标，0 重排） -->
                                <g transform="translate(260, 206)">
                                    <text x="0" y="0" class="sk-num" :opacity="ch5Progress > 0.35 ? 0.42 : 1">十二枚</text>
                                    <path d="M -2 -5 L 44 -7" stroke="#a62b1f" stroke-width="1.6" :opacity="ch5Progress" />

                                    <text x="58" y="0" class="sk-num" :opacity="ch5Progress * (ch18Progress > 0.35 ? 0.42 : 1)">七枚</text>
                                    <path d="M 56 -5 L 88 -7" stroke="#a62b1f" stroke-width="1.6" :opacity="ch18Progress" />

                                    <text x="102" y="0" class="sk-num sk-num--em" :opacity="ch18Progress">二枚</text>
                                </g>

                                <!-- 细手写支出批注 -->
                                <text x="260" y="228" class="sk-red-note" :opacity="ch5Progress">五章雇船 −5</text>
                                <text x="342" y="228" class="sk-red-note" :opacity="ch18Progress">十八章贿守 −5</text>
                            </g>

                            <!-- ══ 中下纯手写区 1：左腕体征（绷带草图 → 细疤线） ══ -->
                            <g
                                class="sk-hit"
                                :class="{'is-selected': activeTopic === 'wrist'}"
                                data-canon-fact="wrist"
                                @click="selectTopic('wrist')"
                            >
                                <rect x="18" y="256" width="424" height="46" fill="transparent" />
                                <text x="28" y="285" class="sk-label">左腕</text>
                                <!-- 手绘前臂与缠绕绷带/淡疤 -->
                                <g transform="translate(74, 269)" fill="none" stroke="#362417" stroke-linecap="round">
                                    <path d="M 2 14 Q 24 10 52 13 M 4 24 Q 26 22 50 23" stroke-width="1.3" />
                                    <!-- 第 1 章交叉绷带 -->
                                    <path d="M 16 11 L 24 23 M 24 11 L 32 23 M 32 12 L 22 23" stroke="#a62b1f" stroke-width="1.35" :opacity="1 - ch5Progress" />
                                    <!-- 第 5 章愈合后的细疤痕 -->
                                    <path d="M 18 18 Q 26 16 34 18" stroke="#7d5c3b" stroke-width="1.2" stroke-dasharray="2 2" :opacity="ch5Progress" />
                                </g>
                                <text x="142" y="286" class="sk-hand" :opacity="ch5Progress > 0.35 ? 0.42 : 1">渗血新伤</text>
                                <path d="M 140 280 L 204 278" stroke="#a62b1f" stroke-width="1.5" :opacity="ch5Progress" />
                                <text x="220" y="286" class="sk-hand sk-hand--em" :opacity="ch5Progress">淡成浅疤</text>
                            </g>

                            <!-- ══ 中下纯手写区 2：师傅关系（裂隙面具手绘 + 红褐手绘椭圆圈注） ══ -->
                            <g
                                class="sk-hit"
                                :class="{'is-selected': activeTopic === 'master'}"
                                data-canon-fact="master"
                                @click="selectTopic('master')"
                            >
                                <rect x="18" y="306" width="424" height="52" fill="transparent" />
                                <text x="28" y="337" class="sk-label">师傅</text>
                                <text x="78" y="337" class="sk-hand" :opacity="ch18Progress > 0.35 ? 0.42 : 1">失踪四十天，下落不明</text>
                                <path d="M 76 331 L 222 329" stroke="#a62b1f" stroke-width="1.5" :opacity="ch18Progress" />
                                <!-- 第 18 章：裂隙面具手绘 + 朱笔圈注「即灰塔守门人」 -->
                                <g :opacity="ch18Progress">
                                    <g transform="translate(238, 314)" fill="none" stroke="#362417" stroke-width="1.25">
                                        <path d="M 12 2 Q 24 2 24 15 Q 24 29 12 33 Q 0 29 0 15 Q 0 2 12 2 Z" />
                                        <path d="M 6 14 L 10 14 M 14 14 L 18 14" stroke-width="1.4" />
                                        <path d="M 14 3 L 10 17 L 15 27" stroke="#a62b1f" stroke-width="1.1" />
                                    </g>
                                    <ellipse cx="348" cy="332" rx="68" ry="15" fill="none" stroke="#a62b1f" stroke-width="1.3" transform="rotate(-1.5 348 332)" />
                                    <text x="348" y="337" text-anchor="middle" class="sk-red-em">即灰塔守门人</text>
                                </g>
                            </g>

                            <!-- ══ 页底定高墨笔溯源边注（严格定坐标，绝对 0 重排） ══ -->
                            <text x="28" y="396" class="sk-origin-line">{{ originText }}</text>
                            <text x="28" y="422" class="sk-origin-sub">
                                轻点上方银钥匙、银币堆、左腕或师傅草图切换逐章来历
                            </text>
                        </svg>
                        <!-- 与左页 4 处手绘溯源热区一一对应的键盘/屏幕阅读器访问按钮（视觉透明零破坏手绘，键盘 Tab 聚焦时清晰浮现金框） -->
                        <div class="hd-fact-a11y" role="group" aria-label="手绘档案逐章来历溯源">
                            <button
                                v-for="topic in FACT_TOPICS"
                                :key="topic.id"
                                type="button"
                                class="hd-fact-btn"
                                :class="[`hd-fact-btn--${topic.id}`, {'is-selected': activeTopic === topic.id}]"
                                :aria-pressed="activeTopic === topic.id"
                                :data-canon-fact-btn="topic.id"
                                @click="selectTopic(topic.id)"
                            >
                                <span class="hd-sr">{{ topic.label }}</span>
                            </button>
                        </div>
                        <p class="hd-sr" role="status" aria-live="polite">{{ originText }}</p>
                    </div>

                    <!-- 右页：纯手写羊皮横线稿纸（滚轮 1:1 执笔打字机 + 关键词手绘朱圈 + 3 行定高随手眉批） -->
                    <article class="hd-page hd-page--right">
                        <div class="hd-right__head">
                            <span class="hd-right__book">灰塔制图师</span>
                            <span class="hd-right__ch">{{ activeChapter.chapter }}　{{ activeChapter.title }}</span>
                        </div>

                        <div class="hd-right__lines">
                            <p class="hd-right__prose">
                                <template v-for="(seg, idx) in proseParts" :key="idx">
                                    <span v-if="seg.hit" class="hd-ink-circle">{{ seg.text }}</span>
                                    <span v-else>{{ seg.text }}</span>
                                </template>
                                <span v-if="isTyping || typedCount === 0" class="hd-caret" aria-hidden="true"></span>
                            </p>
                        </div>

                        <!-- 固定 3 行手写眉批（全以 opacity 显现，绝不撑高重排） -->
                        <div class="hd-right__notes">
                            <p
                                v-for="(note, idx) in activeChapter.marginNotes"
                                :key="idx"
                                class="hd-margin-note"
                                :style="{opacity: noteReveal[idx]}"
                            >
                                {{ note }}
                            </p>
                        </div>

                        <p class="hd-right__tip">
                            {{
                                compact
                                    ? "轻点上方章节书签或左页手绘草图，对照同一人物的跨章变化"
                                    : activeIdx === 2
                                        ? "拨动右侧「一」号纸折耳或倒滚滚轮：十二枚银币与银钥匙瞬间还原"
                                        : "继续向下滚动翻页，看左页手绘随正文一笔笔演化"
                            }}
                        </p>
                    </article>

                    <!-- 右外缘 3 枚毛边手工纸折耳书签（代网页 Tab，靠自然探出与叠影区分当前章） -->
                    <nav class="hd-bookmarks" aria-label="翻阅章节折耳书签">
                        <button
                            v-for="ch in CHAPTERS"
                            :key="ch.id"
                            type="button"
                            class="hd-bm"
                            :class="{'is-now': activeIdx === ch.id}"
                            :aria-pressed="activeIdx === ch.id"
                            :data-canon-tab="ch.id"
                            @click="pickChapter(ch.id)"
                        >
                            <span>{{ ch.numeral }}</span>
                        </button>
                    </nav>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.hd-canon {
    --hd-bg: #140d11;
    --hd-ink: #f5ede1;
    --hd-muted: rgb(232 216 192 / 0.68);
    --hd-gold: #e6bf78;
    --hd-paper-bg: #f3e8d4;
    --hd-paper-ink: #2b1e15;
    --hd-paper-muted: #7a634b;
    --hd-paper-rule: rgb(138 104 62 / 0.21);
    --hd-crimson: #a62b1f;
    --hd-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    --hd-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

    container-type: inline-size;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 100%;
    padding: 28px 36px;
    overflow-x: clip;
    background: var(--hd-bg);
    color: var(--hd-ink);
}

.hd-canon--unframed {
    background: transparent;
}

.hd-canon--day {
    --hd-bg: #e7dcc9;
    --hd-ink: #2a1e15;
    --hd-muted: rgb(88 64 42 / 0.74);
    --hd-gold: #965d14;
    --hd-paper-bg: #fcf7ec;
}

.hd-canon--day.hd-canon--unframed {
    background: transparent;
}

/* 独立预览时的背景 */
.hd-env {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
}

.hd-env__surface {
    position: absolute;
    inset: 0;
    background:
        linear-gradient(180deg, rgb(20 13 17 / 0.72), rgb(16 10 13 / 0.52) 50%, rgb(13 8 11 / 0.82)),
        var(--hd-walnut) center / cover no-repeat;
}

.hd-env__surface::after {
    content: "";
    position: absolute;
    inset: 0;
    background-image: var(--hd-velvet);
    background-size: 460px 460px;
    opacity: 0.2;
    mix-blend-mode: soft-light;
}

.hd-canon--day .hd-env__surface {
    background:
        linear-gradient(180deg, rgb(238 228 212 / 0.78), rgb(230 218 198 / 0.72) 55%, rgb(220 205 182 / 0.86)),
        var(--hd-library) center top / cover no-repeat;
}

.hd-env__beam {
    position: absolute;
    inset: -10% 10% 0;
    background: radial-gradient(50% 76% at 50% 6%, rgb(252 214 148 / 0.22), rgb(224 166 86 / 0.06) 52%, transparent 78%);
}

.hd-canon--day .hd-env__beam {
    background: radial-gradient(56% 70% at 24% 0%, rgb(255 247 224 / 0.68), rgb(246 218 168 / 0.22) 52%, transparent 78%);
}

.hd-env__vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(110% 96% at 50% 48%, transparent 54%, rgb(8 4 6 / 0.56) 100%);
}

.hd-canon--day .hd-env__vignette {
    background: radial-gradient(110% 96% at 50% 48%, transparent 60%, rgb(96 68 38 / 0.16) 100%);
}

.hd-canon__inner {
    position: relative;
    z-index: 1;
    width: min(1010px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
}

.hd-head {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
}

.hd-head__k {
    font-family: var(--hd-mono);
    font-size: 11.5px;
    letter-spacing: 0.24em;
    color: var(--hd-gold);
}

.hd-head__title {
    margin: 0;
    font-family: var(--hd-serif);
    font-size: clamp(28px, 3.2vw, 42px);
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1.2;
}

.hd-head__filigree {
    width: 148px;
    height: auto;
    margin-top: 2px;
    opacity: 0.52;
}

.hd-canon--day .hd-head__filigree {
    opacity: 0.42;
    filter: sepia(0.35) brightness(0.68);
}

/* 严格定宽定高的对开手工纸跨页（绝对 0 布局抖动） */
.hd-spread-wrap {
    position: relative;
    width: min(940px, 100%);
    padding-right: 36px;
}

.hd-spread {
    position: relative;
    width: 100%;
    height: 468px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    transform: rotate(-0.35deg);
    box-shadow: 0 30px 76px rgb(0 0 0 / 0.58);
}

.hd-canon--day .hd-spread {
    box-shadow: 0 22px 54px rgb(68 44 22 / 0.24);
}

.hd-spread__spine {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 32px;
    transform: translateX(-50%);
    background: linear-gradient(
        90deg,
        transparent,
        rgb(48 28 14 / 0.16) 40%,
        rgb(24 12 6 / 0.34) 50%,
        rgb(48 28 14 / 0.14) 60%,
        transparent
    );
    pointer-events: none;
    z-index: 4;
}

.hd-page {
    position: relative;
    height: 100%;
    background-color: var(--hd-paper-bg);
    background-image: var(--hd-paper);
    background-size: cover;
    color: var(--hd-paper-ink);
    overflow: hidden;
}

.hd-page--left {
    border-radius: 4px 0 0 4px;
    box-shadow: inset 0 0 0 1px rgb(160 120 68 / 0.24);
}

.hd-page--right {
    border-radius: 0 4px 4px 0;
    box-shadow: inset 0 0 0 1px rgb(160 120 68 / 0.24);
    padding: 32px 36px 24px 40px;
    display: flex;
    flex-direction: column;
}

/* 左页纯 SVG 手绘样式 */
.hd-sketch {
    width: 100%;
    height: 100%;
    display: block;
    user-select: none;
}

.sk-hit {
    cursor: pointer;
}

.sk-hit:hover .sk-label,
.sk-hit.is-selected .sk-label {
    fill: #9b5212;
}

.sk-title {
    font-family: var(--hd-serif);
    font-size: 24px;
    font-weight: 600;
    letter-spacing: 0.14em;
    fill: #2a1d14;
}

.sk-seal {
    font-family: var(--hd-serif);
    font-size: 13px;
    font-weight: 600;
    fill: #a62b1f;
}

.sk-ch-tag {
    font-family: var(--hd-serif);
    font-size: 12.5px;
    letter-spacing: 0.1em;
    fill: #7c5832;
}

.sk-label {
    font-family: var(--hd-serif);
    font-size: 12.5px;
    letter-spacing: 0.14em;
    fill: #7f6448;
    transition: fill 160ms ease;
}

.sk-hand {
    font-family: var(--hd-serif);
    font-size: 15px;
    letter-spacing: 0.06em;
    fill: #2d1f15;
}

.sk-hand--em {
    fill: #6a3e16;
    font-weight: 600;
}

.sk-num {
    font-family: var(--hd-serif);
    font-size: 15.5px;
    font-weight: 600;
    fill: #2d1f15;
}

.sk-num--em {
    fill: #9a4710;
}

.sk-red-note {
    font-family: var(--hd-serif);
    font-size: 12px;
    font-style: italic;
    fill: #a62b1f;
}

.sk-red-em {
    font-family: var(--hd-serif);
    font-size: 14px;
    font-weight: 600;
    fill: #a62b1f;
}

.sk-gold-note {
    font-family: var(--hd-serif);
    font-size: 12.5px;
    font-weight: 600;
    fill: #7c4712;
}

.sk-origin-line {
    font-family: var(--hd-serif);
    font-size: 12.5px;
    fill: #4f3a27;
}

.sk-origin-sub {
    font-family: var(--hd-serif);
    font-size: 11px;
    fill: #8c7256;
}

/* 右页纯手写羊皮横线稿纸 */
.hd-right__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    padding-bottom: 11px;
    border-bottom: 1px solid var(--hd-paper-rule);
    font-family: var(--hd-serif);
}

.hd-right__book {
    font-size: 12px;
    letter-spacing: 0.2em;
    color: var(--hd-paper-muted);
}

.hd-right__ch {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.1em;
    color: #7c4f1d;
}

.hd-right__lines {
    height: 196px;
    margin-top: 12px;
    background-image: repeating-linear-gradient(
        180deg,
        transparent 0,
        transparent 39px,
        var(--hd-paper-rule) 39px,
        var(--hd-paper-rule) 40px
    );
    background-position: 0 12px;
    overflow: hidden;
}

.hd-right__prose {
    margin: 0;
    font-family: var(--hd-serif);
    font-size: 20px;
    line-height: 40px;
    letter-spacing: 0.04em;
    color: var(--hd-paper-ink);
}

.hd-ink-circle {
    display: inline-block;
    white-space: nowrap;
    color: var(--hd-crimson);
    text-decoration: underline wavy rgb(166 43 31 / 0.72);
    text-underline-offset: 5px;
    text-decoration-thickness: 1.6px;
}

.hd-caret {
    display: inline-block;
    width: 2px;
    height: 1.05em;
    margin-left: 2px;
    vertical-align: -0.16em;
    background: #8a561a;
}

/* 3 行定高随手眉批（绝对不引起高度变化） */
.hd-right__notes {
    height: 102px;
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px dashed rgb(138 104 62 / 0.34);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    transform: rotate(-0.5deg);
}

.hd-margin-note {
    margin: 0;
    font-family: var(--hd-serif);
    font-size: 13.5px;
    font-style: italic;
    line-height: 1.45;
    color: #6b4622;
    transition: opacity 220ms ease;
}

.hd-right__tip {
    margin: auto 0 0;
    font-family: var(--hd-serif);
    font-size: 11.5px;
    color: rgb(122 99 75 / 0.8);
}

/* 页右探出的 3 枚毛边手工纸折耳书签（零网页 Tab 外观） */
.hd-bookmarks {
    position: absolute;
    top: 42px;
    right: -34px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    z-index: 2;
}

.hd-bm {
    width: 36px;
    height: 64px;
    padding: 0 0 0 4px;
    border: none;
    border-radius: 0 3px 3px 0;
    background: #d8c39d;
    color: #5a422b;
    font-family: var(--hd-serif);
    font-size: 13px;
    font-weight: 600;
    writing-mode: vertical-rl;
    letter-spacing: 0.12em;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow:
        inset 4px 0 8px rgb(42 26 12 / 0.22),
        6px 6px 14px rgb(0 0 0 / 0.32);
    transform: translateX(-8px);
    transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), background 180ms ease, color 180ms ease;
}

.hd-bm:hover {
    transform: translateX(-2px);
    background: #ead8b5;
}

.hd-bm.is-now {
    transform: translateX(2px);
    background: var(--hd-paper-bg);
    color: var(--hd-crimson);
    box-shadow:
        inset 3px 0 5px rgb(42 26 12 / 0.1),
        8px 8px 18px rgb(0 0 0 / 0.36);
}

.hd-bm:focus-visible {
    outline: 2px solid var(--hd-gold);
    outline-offset: 2px;
}

.hd-fact-a11y {
    position: absolute;
    inset: 0;
    pointer-events: none;
}

.hd-fact-btn {
    position: absolute;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
    pointer-events: auto;
}

.hd-fact-btn:focus-visible {
    outline: 2px solid #a62b1f;
    outline-offset: 1px;
    background: rgb(166 43 31 / 0.08);
}

.hd-fact-btn--key {
    left: 3.9%;
    top: 16.6%;
    width: 47.4%;
    height: 36.3%;
}

.hd-fact-btn--coins {
    left: 53.5%;
    top: 16.6%;
    width: 43.9%;
    height: 36.3%;
}

.hd-fact-btn--wrist {
    left: 3.9%;
    top: 57.4%;
    width: 92.2%;
    height: 10.3%;
}

.hd-fact-btn--master {
    left: 3.9%;
    top: 68.6%;
    width: 92.2%;
    height: 11.7%;
}

.hd-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

@container (max-width: 900px) {
    .hd-canon {
        padding: 26px 14px;
        align-items: flex-start;
    }

    .hd-head__title {
        font-size: clamp(20px, 5.8cqi, 26px);
        line-height: 1.35;
    }

    .hd-head__title span {
        display: inline-block;
    }
    .hd-spread-wrap {
        padding-right: 0;
    }

    .hd-spread {
        height: auto;
        grid-template-columns: minmax(0, 1fr);
        transform: none;
    }

    .hd-spread__spine {
        display: none;
    }

    .hd-page--left {
        border-radius: 4px 4px 0 0;
        aspect-ratio: 460 / 446;
        height: auto;
    }

    .hd-page--right {
        border-radius: 0 0 4px 4px;
        border-top: 1px dashed rgb(138 104 62 / 0.32);
        padding: 20px 18px 22px;
        height: auto;
    }

    .hd-right__lines {
        height: auto;
        min-height: 156px;
    }

    .hd-right__prose {
        font-size: 17px;
        line-height: 36px;
    }

    .hd-right__notes {
        height: auto;
        gap: 6px;
    }

    .hd-bookmarks {
        position: relative;
        top: auto;
        right: auto;
        flex-direction: row;
        justify-content: center;
        gap: 10px;
        margin-top: 12px;
    }

    .hd-bm {
        writing-mode: horizontal-tb;
        width: auto;
        height: 32px;
        padding: 0 14px;
        border-radius: 3px;
        transform: none;
    }

    .hd-bm.is-now,
    .hd-bm:hover {
        transform: none;
    }
}
</style>
