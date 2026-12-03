<script setup lang="ts">
/**
 * 第 31 轮 · 05 创作主权：《Apple 紧凑呼吸双幕：模型自选 + 稿子留硬盘》。
 *
 * 去掉过度的整屏纯黑死空洞（取消 900px 强制最小高度），保留单焦呼吸感与大尺度排版：
 * - 画面一（BYOK）：大主标 + 一句克制副标 + 全出血双轨 26 家单色鎏金图标缓行廊 + 3 枚无框大数字（50+ / 5 档 / 0%）。
 * - 画面二（本地开源）：约 104px 呼吸留白后，大主标 + 一句克制副标 + 本地作品卷宗夹静物（~/Novels/ 与 chapter-01.md）+ 单行开源外链。
 */
import anthropicSvg from "@lobehub/icons-static-svg/icons/anthropic.svg?url";
import azureSvg from "@lobehub/icons-static-svg/icons/azure.svg?url";
import bedrockSvg from "@lobehub/icons-static-svg/icons/bedrock.svg?url";
import claudeSvg from "@lobehub/icons-static-svg/icons/claude.svg?url";
import cloudflareSvg from "@lobehub/icons-static-svg/icons/cloudflare.svg?url";
import cohereSvg from "@lobehub/icons-static-svg/icons/cohere.svg?url";
import deepseekSvg from "@lobehub/icons-static-svg/icons/deepseek.svg?url";
import geminiSvg from "@lobehub/icons-static-svg/icons/gemini.svg?url";
import groqSvg from "@lobehub/icons-static-svg/icons/groq.svg?url";
import huggingfaceSvg from "@lobehub/icons-static-svg/icons/huggingface.svg?url";
import kimiSvg from "@lobehub/icons-static-svg/icons/kimi.svg?url";
import lmstudioSvg from "@lobehub/icons-static-svg/icons/lmstudio.svg?url";
import metaSvg from "@lobehub/icons-static-svg/icons/meta.svg?url";
import minimaxSvg from "@lobehub/icons-static-svg/icons/minimax.svg?url";
import mistralSvg from "@lobehub/icons-static-svg/icons/mistral.svg?url";
import moonshotSvg from "@lobehub/icons-static-svg/icons/moonshot.svg?url";
import ollamaSvg from "@lobehub/icons-static-svg/icons/ollama.svg?url";
import openaiSvg from "@lobehub/icons-static-svg/icons/openai.svg?url";
import openrouterSvg from "@lobehub/icons-static-svg/icons/openrouter.svg?url";
import perplexitySvg from "@lobehub/icons-static-svg/icons/perplexity.svg?url";
import qwenSvg from "@lobehub/icons-static-svg/icons/qwen.svg?url";
import siliconcloudSvg from "@lobehub/icons-static-svg/icons/siliconcloud.svg?url";
import stepfunSvg from "@lobehub/icons-static-svg/icons/stepfun.svg?url";
import vertexaiSvg from "@lobehub/icons-static-svg/icons/vertexai.svg?url";
import xaiSvg from "@lobehub/icons-static-svg/icons/xai.svg?url";
import zhipuSvg from "@lobehub/icons-static-svg/icons/zhipu.svg?url";

import {SITE_LINKS} from "./site-links";

interface BrandGlyph {
    readonly name: string;
    readonly icon: string;
}

const UPPER_ROW: readonly BrandGlyph[] = [
    {name: "OpenAI", icon: openaiSvg},
    {name: "Anthropic", icon: anthropicSvg},
    {name: "Claude", icon: claudeSvg},
    {name: "Gemini", icon: geminiSvg},
    {name: "DeepSeek", icon: deepseekSvg},
    {name: "xAI", icon: xaiSvg},
    {name: "Mistral", icon: mistralSvg},
    {name: "Groq", icon: groqSvg},
    {name: "OpenRouter", icon: openrouterSvg},
    {name: "Moonshot", icon: moonshotSvg},
    {name: "Kimi", icon: kimiSvg},
    {name: "Qwen", icon: qwenSvg},
    {name: "Zhipu", icon: zhipuSvg},
] as const;

const LOWER_ROW: readonly BrandGlyph[] = [
    {name: "MiniMax", icon: minimaxSvg},
    {name: "StepFun", icon: stepfunSvg},
    {name: "SiliconCloud", icon: siliconcloudSvg},
    {name: "Ollama", icon: ollamaSvg},
    {name: "LM Studio", icon: lmstudioSvg},
    {name: "Meta", icon: metaSvg},
    {name: "HuggingFace", icon: huggingfaceSvg},
    {name: "Cloudflare", icon: cloudflareSvg},
    {name: "Azure", icon: azureSvg},
    {name: "Bedrock", icon: bedrockSvg},
    {name: "VertexAI", icon: vertexaiSvg},
    {name: "Cohere", icon: cohereSvg},
    {name: "Perplexity", icon: perplexitySvg},
] as const;

const UPPER_ICONS: readonly BrandGlyph[] = [...UPPER_ROW, ...UPPER_ROW];
const LOWER_ICONS: readonly BrandGlyph[] = [...LOWER_ROW, ...LOWER_ROW];

const METRICS = [
    {value: "50+", label: "内置服务商模板"},
    {value: "5 档", label: "轻重角色分档"},
    {value: "0%", label: "平台抽成加价"},
] as const;
withDefaults(defineProps<{
    progress?: number;
    day?: boolean;
    compact?: boolean;
    framed?: boolean;
}>(), {progress: 0.9, day: false, compact: false, framed: true});

const maskStyle = (url: string): Record<string, string> => ({
    "--sv-ico": `url("${url}")`,
});
</script>

<template>
    <section
        class="sv-apple"
        :class="{'sv-apple--day': day, 'sv-apple--unframed': !framed, 'sv-apple--compact': compact}"
        aria-label="创作主权：模型自选与本地开源"
    >
        <!-- ══════════ 画面一：BYOK 模型自选 ══════════ -->
        <div class="sv-moment sv-moment--models">
            <header class="sv-head">
                <span class="sv-kicker">05 · 创作主权</span>
                <h2 class="sv-title">用你的密钥，直连自选模型。</h2>
                <p class="sv-sub">云端官方、兼容网关或本机模型随心切换；平台零抽成，费用直接按所选服务商计费。</p>
            </header>

            <div class="sv-ribbon" aria-label="支持 50 余套云端服务商、OpenAI 兼容网关与本机模型模板">
                <div class="sv-rail">
                    <div class="sv-marquee sv-marquee--left">
                        <div v-for="copy in 2" :key="`u-${copy}`" class="sv-track" :aria-hidden="copy === 2">
                            <span
                                v-for="(item, idx) in UPPER_ICONS"
                                :key="`u-${copy}-${idx}-${item.name}`"
                                class="sv-glyph"
                                :title="item.name"
                                :aria-label="item.name"
                            >
                                <span class="sv-glyph__ico" :style="maskStyle(item.icon)"></span>
                            </span>
                        </div>
                    </div>
                </div>

                <div class="sv-rail">
                    <div class="sv-marquee sv-marquee--right">
                        <div v-for="copy in 2" :key="`l-${copy}`" class="sv-track" :aria-hidden="copy === 2">
                            <span
                                v-for="(item, idx) in LOWER_ICONS"
                                :key="`l-${copy}-${idx}-${item.name}`"
                                class="sv-glyph"
                                :title="item.name"
                                :aria-label="item.name"
                            >
                                <span class="sv-glyph__ico" :style="maskStyle(item.icon)"></span>
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            <dl class="sv-metrics">
                <div v-for="m in METRICS" :key="m.label" class="sv-metric">
                    <dt>{{ m.label }}</dt>
                    <dd>{{ m.value }}</dd>
                </div>
            </dl>
            <p class="sv-brand-note">图示品牌归各自权利方所有，仅示意协议与接入兼容，不代表官方合作或背书。</p>
        </div>

        <!-- ══════════ 画面二：纯本地 Markdown 与开源 ══════════ -->
        <div class="sv-moment sv-moment--local">
            <header class="sv-head">
                <h2 class="sv-title sv-title--local">作品文件存在你的硬盘里。</h2>
                <p class="sv-sub">标准 Markdown 与纯文本日志，离开软件照样打开；仅在你启用云模型时，按需将上下文发往所选服务商。</p>
            </header>

            <div class="sv-portfolio" aria-label="本地文件夹 ~/Novels/chapter-01.md">
                <div class="sv-portfolio__shadow" aria-hidden="true"></div>
                <div class="sv-portfolio__back" aria-hidden="true">
                    <span class="sv-portfolio__tab"></span>
                </div>
                <div class="sv-sheet sv-sheet--rear" aria-hidden="true"></div>
                <div class="sv-sheet sv-sheet--front">
                    <span class="sv-sheet__file">chapter-01.md</span>
                    <span class="sv-sheet__line sv-sheet__line--1" aria-hidden="true"></span>
                    <span class="sv-sheet__line sv-sheet__line--2" aria-hidden="true"></span>
                </div>
                <div class="sv-portfolio__front">
                    <span class="sv-portfolio__path">~/Novels/</span>
                </div>
            </div>

            <p class="sv-open-line">
                <a class="sv-open-link" :href="SITE_LINKS.license" target="_blank" rel="noopener noreferrer">AGPL-3.0</a>
                <span> 开源 · </span>
                <a class="sv-open-link" :href="SITE_LINKS.github" target="_blank" rel="noopener noreferrer">GitHub 源码 ↗</a>
                <span> · </span>
                <a class="sv-open-link" :href="SITE_LINKS.privacy" target="_blank" rel="noopener noreferrer">隐私与数据流说明 ↗</a>
            </p>
        </div>
    </section>
</template>

<style scoped>
.sv-apple {
    --sv-bg: #120f0d;
    --sv-ink: rgb(245 239 230 / 0.96);
    --sv-muted: rgb(156 144 130 / 0.88);
    --sv-gold: #c8a46b;
    --sv-gold-line: rgb(200 164 107 / 0.24);
    --sv-folder-front: linear-gradient(165deg, #211b17 0%, #17120f 100%);
    --sv-folder-back: #16110e;
    --sv-sheet-front: linear-gradient(180deg, #ede4d4 0%, #dfd3be 100%);
    --sv-sheet-rear: #cfc2ac;
    --sv-sheet-ink: #3a2d22;
    --sv-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    --sv-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

    container-type: inline-size;
    box-sizing: border-box;
    position: relative;
    width: 100%;
    padding: 96px 0 68px;
    overflow: clip;
    background: var(--sv-bg);
    color: var(--sv-ink);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 104px;
}

.sv-apple--unframed {
    background: transparent;
}

.sv-apple--day {
    --sv-bg: #f5efe4;
    --sv-ink: rgb(31 25 20 / 0.95);
    --sv-muted: rgb(110 98 86 / 0.88);
    --sv-gold: #9a6b3b;
    --sv-gold-line: rgb(154 107 59 / 0.28);
    --sv-folder-front: linear-gradient(165deg, #ebe2d2 0%, #e1d4be 100%);
    --sv-folder-back: #dcd0bc;
    --sv-sheet-front: linear-gradient(180deg, #fdfbf6 0%, #f6f0e4 100%);
    --sv-sheet-rear: #efe7d8;
    --sv-sheet-ink: #3d2e20;
}

.sv-apple--day.sv-apple--unframed {
    background: transparent;
}

.sv-moment {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
}

.sv-head {
    padding: 0 24px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
}

.sv-kicker {
    font-family: var(--sv-mono);
    font-size: 13px;
    letter-spacing: 0.16em;
    color: var(--sv-gold);
}

.sv-title {
    margin: 0;
    font-family: var(--sv-serif);
    font-size: clamp(32px, 4vw, 56px);
    font-weight: 600;
    letter-spacing: 0.03em;
    line-height: 1.12;
    color: var(--sv-ink);
}

.sv-title--local {
    font-size: clamp(30px, 3.6vw, 48px);
}

.sv-sub {
    margin: 2px 0 0;
    font-family: var(--sv-serif);
    font-size: 15.5px;
    letter-spacing: 0.04em;
    color: var(--sv-muted);
}

/* ── 画面一焦点：全出血双轨 26 家单色鎏金图标缓行廊 ── */
.sv-ribbon {
    width: 100%;
    margin-top: 44px;
    display: flex;
    flex-direction: column;
    gap: 26px;
    mask-image: linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%);
    -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%);
}

.sv-rail {
    width: 100%;
    overflow: hidden;
}

.sv-marquee {
    display: flex;
    width: max-content;
    will-change: transform;
}

.sv-marquee--left {
    animation: sv-left 86s linear infinite;
}

.sv-marquee--right {
    animation: sv-right 94s linear infinite;
}

.sv-rail:hover .sv-marquee {
    animation-play-state: paused;
}

@keyframes sv-left {
    from { transform: translate3d(0, 0, 0); }
    to { transform: translate3d(-50%, 0, 0); }
}

@keyframes sv-right {
    from { transform: translate3d(-50%, 0, 0); }
    to { transform: translate3d(0, 0, 0); }
}

.sv-track {
    display: flex;
    align-items: center;
    flex: none;
}

.sv-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px 28px;
    color: var(--sv-gold);
    opacity: 0.58;
    transition: opacity 200ms ease, transform 200ms ease;
}

.sv-apple--day .sv-glyph {
    opacity: 0.56;
}

.sv-glyph:hover {
    opacity: 0.94;
    transform: translateY(-2px);
}

.sv-glyph__ico {
    width: 30px;
    height: 30px;
    display: inline-block;
    background: currentColor;
    mask-image: var(--sv-ico);
    mask-size: contain;
    mask-repeat: no-repeat;
    mask-position: center;
    -webkit-mask-image: var(--sv-ico);
    -webkit-mask-size: contain;
    -webkit-mask-repeat: no-repeat;
    -webkit-mask-position: center;
}

/* 3 枚 Apple 大尺度无框数字 */
.sv-metrics {
    margin: 48px 0 0;
    padding: 0 24px;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 28px 104px;
}

.sv-metric {
    display: flex;
    flex-direction: column-reverse;
    align-items: center;
    gap: 8px;
}

.sv-metric dd {
    margin: 0;
    font-family: var(--sv-serif);
    font-size: clamp(38px, 3.6vw, 52px);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
    line-height: 1;
    color: var(--sv-ink);
}

.sv-metric dt {
    font-family: var(--sv-serif);
    font-size: 14px;
    letter-spacing: 0.1em;
    color: var(--sv-muted);
}

.sv-brand-note {
    margin: 22px 0 0;
    padding: 0 24px;
    text-align: center;
    font-family: var(--sv-serif);
    font-size: 12px;
    letter-spacing: 0.04em;
    color: var(--sv-muted);
    opacity: 0.86;
}

/* ── 画面二焦点：博物馆级本地作品卷宗夹静物 ── */
.sv-portfolio {
    position: relative;
    width: min(480px, calc(100% - 48px));
    height: 268px;
    margin-top: 38px;
}

.sv-portfolio__shadow {
    position: absolute;
    left: 8%;
    right: 8%;
    bottom: -14px;
    height: 34px;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgb(0 0 0 / 0.62), transparent 78%);
    filter: blur(12px);
}

.sv-apple--day .sv-portfolio__shadow {
    background: radial-gradient(closest-side, rgb(56 38 18 / 0.22), transparent 78%);
}

.sv-portfolio__back {
    position: absolute;
    inset: 20px 0 0;
    border-radius: 10px;
    border: 1px solid var(--sv-gold-line);
    background: var(--sv-folder-back);
}

.sv-portfolio__tab {
    position: absolute;
    left: -1px;
    top: -20px;
    width: 140px;
    height: 22px;
    border-radius: 8px 10px 0 0;
    border: 1px solid var(--sv-gold-line);
    border-bottom: none;
    background: var(--sv-folder-back);
}

.sv-sheet {
    position: absolute;
    left: 26px;
    right: 26px;
    border-radius: 4px 4px 0 0;
    box-shadow: 0 -4px 16px rgb(0 0 0 / 0.24);
}

.sv-apple--day .sv-sheet {
    box-shadow: 0 -3px 12px rgb(68 48 24 / 0.12);
}

.sv-sheet--rear {
    top: 30px;
    bottom: 58px;
    left: 42px;
    right: 34px;
    background: var(--sv-sheet-rear);
    transform: rotate(-1.2deg);
}

.sv-sheet--front {
    top: 42px;
    bottom: 44px;
    padding: 16px 22px;
    box-sizing: border-box;
    background: var(--sv-sheet-front);
    display: flex;
    flex-direction: column;
    gap: 11px;
}

.sv-sheet__file {
    font-family: var(--sv-mono);
    font-size: 13px;
    letter-spacing: 0.04em;
    color: var(--sv-sheet-ink);
}

.sv-sheet__line {
    display: block;
    height: 1px;
    background: rgb(58 45 34 / 0.14);
}

.sv-sheet__line--1 { width: 64%; }
.sv-sheet__line--2 { width: 42%; }

.sv-portfolio__front {
    position: absolute;
    left: 0;
    right: 0;
    top: 98px;
    bottom: 0;
    border-radius: 6px 6px 12px 12px;
    border: 1px solid var(--sv-gold-line);
    border-top-color: rgb(200 164 107 / 0.42);
    background: var(--sv-folder-front);
    box-shadow:
        inset 0 1px 0 rgb(255 244 218 / 0.14),
        0 20px 44px rgb(0 0 0 / 0.34);
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    padding: 18px 24px;
    box-sizing: border-box;
}

.sv-apple--day .sv-portfolio__front {
    box-shadow:
        inset 0 1px 0 rgb(255 255 255 / 0.7),
        0 14px 32px rgb(68 48 24 / 0.12);
}

.sv-portfolio__path {
    font-family: var(--sv-mono);
    font-size: 13px;
    letter-spacing: 0.06em;
    color: var(--sv-gold);
    opacity: 0.85;
}

.sv-open-line {
    margin: 36px 0 0;
    padding: 0 24px;
    text-align: center;
    font-family: var(--sv-serif);
    font-size: 15px;
    letter-spacing: 0.04em;
    color: var(--sv-muted);
}

.sv-open-link {
    color: var(--sv-ink);
    text-decoration: none;
    border-bottom: 1px solid var(--sv-gold-line);
    padding-bottom: 2px;
    transition: color 180ms ease, border-color 180ms ease;
}

.sv-open-link:hover {
    color: var(--sv-gold);
    border-bottom-color: var(--sv-gold);
}

.sv-open-link:focus-visible {
    outline: 2px solid var(--sv-gold);
    outline-offset: 4px;
    border-radius: 2px;
}

@media (prefers-reduced-motion: reduce) {
    .sv-marquee {
        animation: none !important;
        width: 100%;
        justify-content: center;
    }

    .sv-track:nth-child(2) {
        display: none;
    }

    .sv-track {
        flex-wrap: nowrap;
        justify-content: center;
    }
}

@container (max-width: 900px) {
    .sv-apple {
        padding: 68px 0 56px;
        gap: 72px;
    }

    .sv-title {
        font-size: clamp(25px, 7cqi, 34px);
    }

    .sv-sub {
        font-size: 13.5px;
    }

    .sv-ribbon {
        margin-top: 32px;
        gap: 18px;
    }

    .sv-glyph {
        padding: 4px 18px;
    }

    .sv-glyph__ico {
        width: 24px;
        height: 24px;
    }

    .sv-metrics {
        margin-top: 36px;
        gap: 24px 36px;
    }

    .sv-metric dd {
        font-size: 34px;
    }

    .sv-portfolio {
        height: 220px;
        margin-top: 32px;
    }

    .sv-portfolio__front {
        top: 82px;
        padding: 14px 18px;
    }

    .sv-open-line {
        margin-top: 28px;
        font-size: 13.5px;
    }
}
</style>
