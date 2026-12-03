<script setup lang="ts">
/**
 * 离案后第 4 幕仪式感终幕 Sticky 滚动影院（w00056 t06 第 19 轮 · 路线 C）：「合卷封缄 · 入殿启程」。
 *
 * 与首屏右下角酒红皮面鎏金包角精装大书形成首尾闭环（Bookend Symmetry）：
 * - 销毁 220px CSS 线框扁平书盒与孤立花饰，直接以占视口 42%–48% 宽度的同源影棚宏拍精装巨著（`codex-tome.webp`）居中端坐丝绒；
 * - 利用精确求解的 CSS `matrix3d` 单应变换将凹印烫金 `NEUROBOOK` 题字、`From words to world.`、
 *   实拍火漆印面（`wax-seal-disk.webp` + `NeuroBookMark`）与斜扫金色流光严丝合缝贴合进皮面透视平面；
 * - 下方仅留一行静谧烫银主权誓言、Apple 尺度主标与纯净双按钮（`下载桌面端` / `GitHub 源码`），
 *   原第三按钮收束为底部克制的发光文字微链 `↑ 回到首屏书桌自由试写`。
 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef} from "vue";

import NeuroBookMark from "nbook/ui/brand/NeuroBookMark.vue";

import CODEX_TOME from "./assets/codex-tome.webp";
import WAX_SEAL_DISK from "./assets/wax-seal-disk.webp";
import GiltButton from "./GiltButton.vue";
import {RELEASE_MANIFEST, SITE_LINKS, SITE_STAGE, SITE_VERSION, stageLabel} from "./site-links";
const props = withDefaults(defineProps<{
    progress: number;
    day?: boolean;
    compact?: boolean;
}>(), {day: false, compact: false});

const emit = defineEmits<{
    (event: "return-desk"): void;
    (event: "navigate", path: string): void;
}>();
const tomeFrame = useTemplateRef<HTMLElement>("tomeFrame");
const tomeScale = ref(0.48);

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number): number => {
    const t = clamp01((x - a) / Math.max(0.0001, b - a));
    return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const eff = computed(() => (props.compact ? 1 : clamp01(props.progress)));

// 0.00..0.42 孤光合卷升亮 → 0.20..0.72 封面金色流光划过 → 0.42..0.85 殿门开启主标与双按钮浮现
const litT = computed(() => (props.compact ? 1 : 0.42 + 0.58 * smooth(0.0, 0.42, eff.value)));
const sheenT = computed(() => (props.compact ? 0.52 : smooth(0.14, 0.74, eff.value)));
const sealT = computed(() => (props.compact ? 1 : smooth(0.20, 0.52, eff.value)));
const ctaT = computed(() => (props.compact ? 1 : 0.35 + 0.65 * smooth(0.32, 0.80, eff.value)));

const tomeTransform = computed(() => {
    if (props.compact) return "none";
    const lift = smooth(0.0, 0.55, eff.value);
    const sc = lerp(0.95, 1.02, lift);
    const ty = lerp(16, -6, lift);
    const rx = lerp(5, 0, lift);
    return `perspective(1200px) translate3d(0, ${ty.toFixed(1)}px, 0) rotateX(${rx.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
});

const rootStyle = computed(() => ({
    "--af-lit": String(litT.value),
    "--af-sheen": String(sheenT.value),
    "--af-seal": String(sealT.value),
    "--af-cta": String(ctaT.value),
    "--af-tome-scale": String(tomeScale.value),
}));

let resizeObs: ResizeObserver | null = null;
onMounted(() => {
    const el = tomeFrame.value;
    if (el === null) return;
    const sync = (): void => {
        tomeScale.value = Math.max(0.15, el.clientWidth / 1120);
    };
    sync();
    resizeObs = new ResizeObserver(sync);
    resizeObs.observe(el);
});

type CopyState = "idle" | "done" | "manual";
const cliCopyState = ref<CopyState>("idle");
const qqCopyState = ref<CopyState>("idle");
const copyLiveMsg = ref("");
const cliCodeEl = useTemplateRef<HTMLElement>("cliCodeEl");
let cliTimer = 0;
let qqTimer = 0;

function setCopyFeedback(which: "cli" | "qq", state: CopyState, message: string): void {
    copyLiveMsg.value = message;
    if (which === "cli") {
        cliCopyState.value = state;
        if (cliTimer !== 0) window.clearTimeout(cliTimer);
        cliTimer = window.setTimeout(() => {
            cliCopyState.value = "idle";
            cliTimer = 0;
        }, state === "manual" ? 3200 : 1800);
    } else {
        qqCopyState.value = state;
        if (qqTimer !== 0) window.clearTimeout(qqTimer);
        qqTimer = window.setTimeout(() => {
            qqCopyState.value = "idle";
            qqTimer = 0;
        }, state === "manual" ? 3200 : 1800);
    }
}

async function copyText(text: string, which: "cli" | "qq"): Promise<void> {
    const label = which === "cli" ? "启动命令" : `QQ 群号 ${text}`;
    try {
        if (navigator.clipboard?.writeText === undefined) {
            throw new Error("clipboard unavailable");
        }
        await navigator.clipboard.writeText(text);
        setCopyFeedback(which, "done", `已复制${label}`);
    } catch {
        if (which === "cli" && cliCodeEl.value !== null) {
            const range = document.createRange();
            range.selectNodeContents(cliCodeEl.value);
            const sel = window.getSelection();
            sel?.removeAllRanges();
            sel?.addRange(range);
        }
        setCopyFeedback(which, "manual", `浏览器阻止了自动复制，请手动复制${label}`);
    }
}
onBeforeUnmount(() => {
    resizeObs?.disconnect();
    if (cliTimer !== 0) window.clearTimeout(cliTimer);
    if (qqTimer !== 0) window.clearTimeout(qqTimer);
});
</script>

<template>
    <footer
        class="af"
        :class="{'af--day': day, 'af--compact': compact}"
        :style="rootStyle"
        aria-labelledby="af-title"
    >
        <div class="af-light" aria-hidden="true"></div>

        <div class="af-inner">
            <!-- 宏大尺度实拍酒红精装巨著（与首屏右下角大书完全同源） -->
            <div ref="tomeFrame" class="af-tome" :style="{transform: tomeTransform}" aria-hidden="true">
                <span class="af-tome__halo"></span>
                <img class="af-tome__photo" :src="CODEX_TOME" alt="" />

                <!-- 1120×831 基准坐标层，按实际像素等比缩放，内部用精确 matrix3d 单应矩阵锁死进封面皮纹平面 -->
                <div class="af-cover-stage">
                    <div class="af-cover-plane">
                        <span class="af-cover-sheen"></span>
                        <span class="af-cover-brand">NEUROBOOK</span>
                        <span class="af-cover-rule"></span>
                        <span class="af-cover-epigraph">From words to world.</span>
                        <div class="af-cover-seal">
                            <img class="af-cover-seal__img" :src="WAX_SEAL_DISK" alt="" />
                            <NeuroBookMark decorative class="af-cover-seal__mark" />
                        </div>
                    </div>
                </div>
            </div>

            <!-- 静谧烫银信任锚点 + Apple 尺度主标 + 真实商业下载/GitHub 双按钮 + 命令行体验条 -->
            <div class="af-copy">
                <p class="af-pledge">纯本地明文 Markdown 文件夹 · AGPL-3.0-only 开源 · 作品完全归你所有</p>

                <h2 id="af-title" class="af-title">
                    <span class="af-bright">推开案门，</span><span class="af-soft">开始写你的长篇。</span>
                </h2>

                <div class="af-actions">
                    <GiltButton
                        primary
                        :day="day"
                        size="regular"
                        :href="SITE_LINKS.download"
                        @click.prevent="emit('navigate', SITE_LINKS.download)"
                    >
                        下载桌面端（v{{ SITE_VERSION }}）
                    </GiltButton>
                    <GiltButton
                        :day="day"
                        size="regular"
                        :href="SITE_LINKS.releases"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        在 GitHub Releases 查看
                    </GiltButton>
                </div>

                <p class="af-platforms">
                    Windows x64（安装版 / 便携版）· macOS Apple Silicon 预览版（非每版提供）· 暂未签名，首次启动请放行提示 · CLI 需 Bun ≥1.4.4
                </p>

                <div class="af-cli" aria-label="命令行安装与启动命令">
                    <span class="af-cli__label">或命令行启动</span>
                    <code ref="cliCodeEl" class="af-cli__cmd">{{ SITE_LINKS.cliCommand }}</code>
                    <button
                        type="button"
                        class="af-cli__copy"
                        :class="{'is-done': cliCopyState === 'done', 'is-manual': cliCopyState === 'manual'}"
                        data-af-copy-cli
                        :data-copy-state="cliCopyState"
                        @click="copyText(SITE_LINKS.cliCommand, 'cli')"
                    >
                        {{ cliCopyState === "done" ? "已复制" : cliCopyState === "manual" ? "已选中，请 Ctrl+C" : "复制" }}
                    </button>
                </div>
                <span class="af-sr-live" role="status" aria-live="polite">{{ copyLiveMsg }}</span>

                <button type="button" class="af-back-link" @click="emit('return-desk')">
                    <span class="af-back-link__arrow" aria-hidden="true">↑</span>
                    回到首屏活书桌自由试写
                </button>
            </div>

            <!-- 商业级产品官网页脚（首尾统一暗夜鎏金，零冗余，全真实链接） -->
            <div class="af-site-footer" aria-label="站点页脚导航">
                <div class="af-footer-grid">
                    <div class="af-footer-brand">
                        <div class="af-footer-logo">
                            <NeuroBookMark decorative class="af-footer-logo__mark" />
                            <span class="af-footer-logo__name">NeuroBook</span>
                        </div>
                        <p class="af-footer-epigraph" lang="en">From words to world.</p>
                        <p class="af-footer-desc">面向长篇小说的本地优先创意写作 IDE。</p>
                    </div>

                    <div class="af-footer-col">
                        <h3 class="af-footer-col__h">产品</h3>
                        <ul class="af-footer-list">
                            <li><a :href="SITE_LINKS.download" @click.prevent="emit('navigate', SITE_LINKS.download)">官方下载中心（v{{ SITE_VERSION }}）</a></li>
                            <li><a :href="SITE_LINKS.releases" target="_blank" rel="noopener noreferrer">GitHub Releases 发布页 ↗</a></li>
                            <li><a :href="SITE_LINKS.npm" target="_blank" rel="noopener noreferrer">命令行版本（npm）↗</a></li>
                            <li><a :href="SITE_LINKS.account" target="_blank" rel="noopener noreferrer">官方账号站 ↗</a></li>
                            <li><button type="button" class="af-footer-btn" @click="emit('return-desk')">回到活书桌试写</button></li>
                        </ul>
                    </div>

                    <div class="af-footer-col">
                        <h3 class="af-footer-col__h">文档与法律</h3>
                        <ul class="af-footer-list">
                            <li><a :href="SITE_LINKS.docs" target="_blank" rel="noopener noreferrer">快速上手与说明 ↗</a></li>
                            <li><a :href="SITE_LINKS.pluginSdk" target="_blank" rel="noopener noreferrer">插件开发 SDK 文档 ↗</a></li>
                            <li><a :href="SITE_LINKS.privacy" target="_blank" rel="noopener noreferrer">隐私政策与数据流 ↗</a></li>
                            <li><a :href="SITE_LINKS.terms" target="_blank" rel="noopener noreferrer">服务条款 ↗</a></li>
                            <li><a :href="SITE_LINKS.notices" target="_blank" rel="noopener noreferrer">第三方开源与字体许可</a></li>
                        </ul>
                    </div>

                    <div class="af-footer-col">
                        <h3 class="af-footer-col__h">开源与社区</h3>
                        <ul class="af-footer-list">
                            <li><a :href="SITE_LINKS.sourceTree" target="_blank" rel="noopener noreferrer">{{ RELEASE_MANIFEST.latest.tag }} 对应源码 ↗</a></li>
                            <li><a :href="SITE_LINKS.issues" target="_blank" rel="noopener noreferrer">反馈与问题追踪 ↗</a></li>
                            <li><a :href="SITE_LINKS.discord" target="_blank" rel="noopener noreferrer">Discord 社区 ↗</a></li>
                            <li>
                                <button
                                    type="button"
                                    class="af-footer-btn"
                                    data-af-copy-qq
                                    :data-copy-state="qqCopyState"
                                    @click="copyText(SITE_LINKS.qqGroup, 'qq')"
                                >
                                    QQ 交流群 {{ SITE_LINKS.qqGroup }}（{{ qqCopyState === "done" ? "已复制" : qqCopyState === "manual" ? "请手动记下群号" : "点击复制" }}）
                                </button>
                            </li>
                            <li><a :href="SITE_LINKS.license" target="_blank" rel="noopener noreferrer">AGPL-3.0-only 开源协议</a></li>
                        </ul>
                    </div>
                </div>

                <div class="af-legal">
                    <span>© 2026 notnotype · v{{ SITE_VERSION }} {{ stageLabel(SITE_STAGE) }} · 代码遵循 AGPL-3.0-only 开源</span>
                    <span>
                        <a :href="SITE_LINKS.privacy" target="_blank" rel="noopener noreferrer">隐私政策 ↗</a> ·
                        <a :href="SITE_LINKS.terms" target="_blank" rel="noopener noreferrer">服务条款 ↗</a> ·
                        <a :href="SITE_LINKS.notices" target="_blank" rel="noopener noreferrer">第三方许可</a> ·
                        NeuroBook 标志与「星璃 · Lyra」保留所有权利（允许非商业同人 ·
                        <a :href="SITE_LINKS.brand" target="_blank" rel="noopener noreferrer">BRAND.md ↗</a>）
                    </span>
                </div>
            </div>
        </div>
    </footer>
</template>

<style scoped>
.af {
    --af-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", serif;
    --af-latin: "Fraunces", "Source Han Serif SC", serif;
    --af-ink: #f7efe0;
    --af-soft: rgb(244 232 212 / 0.58);
    position: relative;
    width: 100%;
    height: auto;
    min-height: 0;
    overflow: clip;
    container-type: inline-size;
    background: transparent;
    color: var(--af-ink);
    text-align: center;
    isolation: isolate;
}

.af--compact {
    height: auto;
    min-height: 0;
}
.af-light {
    position: absolute;
    inset: 0;
    background:
        radial-gradient(50% 34% at 50% 36%, rgb(224 166 84 / calc(0.14 * var(--af-lit))), transparent 68%),
        radial-gradient(44% 32% at 50% 40%, rgb(135 18 34 / calc(0.2 * var(--af-lit))), transparent 70%);
    mask-image: linear-gradient(180deg, transparent 0%, #000 18%);
    -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 18%);
    pointer-events: none;
    z-index: 0;
}

.af--day {
    --af-ink: #1f1914;
    --af-soft: rgb(74 56 40 / 0.72);
}

.af--day .af-light {
    background:
        radial-gradient(52% 34% at 50% 38%, rgb(255 251 242 / calc(0.46 * var(--af-lit))), transparent 72%),
        radial-gradient(42% 30% at 50% 40%, rgb(214 162 84 / calc(0.12 * var(--af-lit))), transparent 74%);
}

.af-inner {
    position: relative;
    z-index: 2;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    max-width: 1080px;
    margin: 0 auto;
    padding: 36px 28px 28px;
    gap: 14px;
}

.af--compact .af-inner {
    height: auto;
    padding: 44px 20px 32px;
    gap: 20px;
}

/* ── 45° 宏拍实体精装大书（与首屏大书首尾闭环） ── */
.af-tome {
    position: relative;
    width: min(380px, 35vw, 34vh);
    aspect-ratio: 1120 / 831;
    margin-top: 0;
    will-change: transform;
}

.af-tome__halo {
    position: absolute;
    inset: 14% 8% 4%;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgb(176 28 46 / 0.34), rgb(220 162 76 / 0.14) 55%, transparent 78%);
    filter: blur(26px);
    opacity: var(--af-lit);
    pointer-events: none;
}

.af-tome__photo {
    position: relative;
    z-index: 1;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    filter:
        brightness(calc(0.76 + 0.28 * var(--af-lit)))
        drop-shadow(0 30px 48px rgb(2 1 2 / 0.88));
    user-select: none;
}

.af--day .af-tome__halo {
    background: radial-gradient(closest-side, rgb(214 156 76 / 0.28), rgb(166 44 54 / 0.12) 55%, transparent 78%);
}

.af--day .af-tome__photo {
    filter:
        brightness(calc(0.92 + 0.12 * var(--af-lit)))
        drop-shadow(0 22px 34px rgb(54 34 16 / 0.34));
}
/* 精确锁定到 1120×831 书封皮面上的透视压印层 */
.af-cover-stage {
    position: absolute;
    left: 0;
    top: 0;
    width: 1120px;
    height: 831px;
    transform-origin: 0 0;
    transform: scale(var(--af-tome-scale));
    pointer-events: none;
    z-index: 2;
}

.af-cover-plane {
    position: absolute;
    left: 0;
    top: 0;
    width: 400px;
    height: 520px;
    transform-origin: 0 0;
    transform: matrix3d(
        0.9297584, -0.2482994, 0, 0.0001273,
        0.6488600, 0.5324738, 0, -0.0001520,
        0, 0, 1, 0,
        207.2, 176.172, 0, 1
    );
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    overflow: hidden;
    padding: 36px 24px 44px;
    box-sizing: border-box;
}

.af-cover-sheen {
    position: absolute;
    inset: -30%;
    background: linear-gradient(
        118deg,
        transparent 34%,
        rgb(255 236 184 / 0.28) 49%,
        rgb(255 248 228 / 0.42) 52%,
        transparent 66%
    );
    transform: translate3d(calc((var(--af-sheen) - 0.5) * 190%), 0, 0);
    mix-blend-mode: screen;
    opacity: calc(0.85 * var(--af-lit));
}

.af-cover-brand {
    position: relative;
    font-family: var(--af-latin);
    font-size: 38px;
    font-weight: 600;
    letter-spacing: 0.24em;
    padding-left: 0.24em;
    background: linear-gradient(180deg, #fff5d4 0%, #e4b668 55%, #8f5f1e 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    opacity: calc(0.76 + 0.22 * var(--af-lit));
    filter: drop-shadow(0 2px 2px rgb(34 4 8 / 0.92));
}

.af-cover-rule {
    position: relative;
    width: 148px;
    height: 1.5px;
    background: linear-gradient(90deg, transparent, rgb(236 190 112 / 0.78), transparent);
}

.af-cover-epigraph {
    position: relative;
    font-family: var(--af-latin);
    font-style: italic;
    font-size: 18px;
    font-weight: 500;
    letter-spacing: 0.1em;
    color: rgb(252 224 166 / 0.88);
    text-shadow: 0 1px 3px rgb(30 4 8 / 0.92);
}

.af-cover-seal {
    position: relative;
    margin-top: 26px;
    width: 122px;
    height: 122px;
    display: grid;
    place-items: center;
    opacity: calc(0.25 + 0.75 * var(--af-seal));
    transform: scale(calc(1.08 - 0.08 * var(--af-seal)));
    filter: drop-shadow(0 10px 18px rgb(24 3 6 / 0.72));
}

.af-cover-seal__img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.af-cover-seal__mark {
    position: relative;
    z-index: 2;
    width: 44px;
    height: 44px;
    color: #f4d28c;
    filter: drop-shadow(0 2px 2px rgb(44 4 8 / 0.9));
}

/* ── 底部克制召请 ── */
.af-copy {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: clamp(14px, 2vh, 22px);
    opacity: var(--af-cta);
    transform: translate3d(0, calc((1 - var(--af-cta)) * 16px), 0);
}

.af-pledge {
    margin: 0;
    font-family: var(--af-serif);
    font-size: clamp(12.5px, 1.05vw, 14px);
    letter-spacing: 0.12em;
    color: rgb(214 222 232 / 0.72);
}

.af-title {
    margin: 0;
    font-family: var(--af-serif);
    font-size: clamp(32px, 4.1vw, 56px);
    font-weight: 600;
    line-height: 1.14;
    letter-spacing: 0.04em;
}

.af-bright {
    background: linear-gradient(180deg, #fffcf4 0%, #f6e1b2 58%, #dfa85b 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
}

.af-soft {
    color: var(--af-soft);
}

.af-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 16px;
    margin-top: 4px;
}

.af-back-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
    padding: 6px 10px;
    border: 0;
    background: transparent;
    color: rgb(232 198 140 / 0.68);
    font-family: var(--af-serif);
    font-size: 13.5px;
    letter-spacing: 0.08em;
    cursor: pointer;
    transition: color 180ms ease, text-shadow 180ms ease;
}

.af-back-link:hover {
    color: #ffe8b8;
    text-shadow: 0 0 14px rgb(240 198 120 / 0.55);
}

.af-back-link:focus-visible {
    outline: 2px solid #f0c987;
    outline-offset: 4px;
    border-radius: 4px;
}

.af-back-link__arrow {
    font-family: system-ui, sans-serif;
    font-size: 14px;
}

.af-platforms {
    margin: 2px 0 0;
    font-family: var(--af-serif);
    font-size: 12.5px;
    letter-spacing: 0.05em;
    color: rgb(244 232 212 / 0.56);
}

.af-cli {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px 12px;
    margin-top: 4px;
    padding: 7px 10px 7px 14px;
    border: 1px solid rgb(224 184 114 / 0.24);
    border-radius: 3px;
    background: rgb(22 14 18 / 0.64);
}

.af-cli__label {
    font-family: var(--af-serif);
    font-size: 11.5px;
    color: rgb(232 204 156 / 0.66);
}

.af-cli__cmd {
    font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
    font-size: 12px;
    color: #f4e6cc;
    user-select: all;
}

.af-cli__copy {
    width: 64px;
    padding: 3px 0;
    border: 1px solid rgb(224 184 114 / 0.34);
    border-radius: 2px;
    background: transparent;
    color: #e8c37c;
    font-family: var(--af-serif);
    font-size: 11.5px;
    text-align: center;
    cursor: pointer;
    transition: background 160ms ease, color 160ms ease, border-color 160ms ease;
}

.af-cli__copy:hover,
.af-cli__copy.is-done {
    background: rgb(224 184 114 / 0.16);
    border-color: #f0cf8e;
    color: #fff2cf;
}

.af-cli__copy:focus-visible,
.af-footer-list a:focus-visible,
.af-footer-btn:focus-visible,
.af-legal a:focus-visible {
    outline: 2px solid #f0c987;
    outline-offset: 3px;
    border-radius: 2px;
}

/* ── 商业级官网页脚 ── */
.af-site-footer {
    width: 100%;
    margin-top: 16px;
    padding-top: 26px;
    border-top: 1px solid rgb(224 184 114 / 0.2);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.af-footer-grid {
    display: grid;
    grid-template-columns: minmax(210px, 1.35fr) repeat(3, minmax(130px, 1fr));
    gap: 28px 32px;
    align-items: start;
}

.af-footer-brand {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.af-footer-logo {
    display: inline-flex;
    align-items: center;
    gap: 9px;
}

.af-footer-logo__mark {
    width: 22px;
    height: 22px;
    color: #e2b86c;
}

.af-footer-logo__name {
    font-family: var(--af-latin);
    font-size: 17px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: #f7efe0;
}

.af-footer-epigraph {
    margin: 0;
    font-family: var(--af-latin);
    font-size: 12px;
    font-style: italic;
    color: rgb(232 198 140 / 0.68);
}

.af-footer-desc {
    margin: 2px 0 0;
    font-family: var(--af-serif);
    font-size: 12.5px;
    line-height: 1.65;
    color: rgb(244 232 212 / 0.56);
}

.af-footer-col {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.af-footer-col__h {
    margin: 0;
    font-family: var(--af-serif);
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: 0.12em;
    color: #e2bc78;
}

.af-footer-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.af-footer-list a,
.af-footer-btn {
    padding: 0;
    border: 0;
    background: transparent;
    color: rgb(244 232 212 / 0.66);
    font-family: var(--af-serif);
    font-size: 12.5px;
    line-height: 1.5;
    text-decoration: none;
    text-align: left;
    cursor: pointer;
    transition: color 160ms ease;
}

.af-footer-list a:hover,
.af-footer-btn:hover {
    color: #ffe8b8;
}

.af-legal {
    padding-top: 18px;
    border-top: 1px solid rgb(224 184 114 / 0.16);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 20px;
    font-size: 12px;
    line-height: 1.65;
    color: rgb(244 232 212 / 0.7);
}

.af-legal a {
    color: rgb(238 206 150 / 0.88);
    text-decoration: none;
    border-bottom: 1px solid rgb(238 206 150 / 0.34);
}

.af-legal a:hover {
    color: #ffe8b8;
    border-bottom-color: #ffe8b8;
}


.af-cli__copy.is-manual {
    border-color: #e6bf78;
    background: rgb(230 191 120 / 0.16);
    color: #fff2d4;
}

.af--day .af-cli__copy.is-manual {
    border-color: #8f5c22;
    background: rgb(154 107 59 / 0.14);
    color: #4b2d0d;
}
.af-sr-live {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
/* ── 昼景午后藏书阁终幕与商业页脚完整亮色适配 ── */
.af--day .af-pledge {
    color: rgb(104 76 44 / 0.84);
}

.af--day .af-bright {
    background: linear-gradient(180deg, #1f1610 0%, #3d2817 62%, #764a1a 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
}

.af--day .af-platforms {
    color: rgb(88 72 56 / 0.8);
}

.af--day .af-cli {
    border-color: rgb(154 107 59 / 0.32);
    background: rgb(252 248 240 / 0.72);
}

.af--day .af-cli__label {
    color: #7c5933;
}

.af--day .af-cli__cmd {
    color: #241911;
}

.af--day .af-cli__copy {
    border-color: rgb(154 107 59 / 0.42);
    color: #754a1c;
}

.af--day .af-cli__copy:hover,
.af--day .af-cli__copy.is-done {
    background: rgb(154 107 59 / 0.14);
    border-color: #8f5c22;
    color: #4b2d0d;
}

.af--day .af-back-link {
    color: #7b5020;
}

.af--day .af-back-link:hover {
    color: #492c0c;
    text-shadow: none;
}

.af--day .af-site-footer {
    border-top-color: rgb(154 107 59 / 0.24);
}

.af--day .af-footer-logo__mark {
    color: #9a6b3b;
}

.af--day .af-footer-logo__name {
    color: #1f1914;
}

.af--day .af-footer-epigraph {
    color: #825b32;
}

.af--day .af-footer-desc {
    color: rgb(68 54 42 / 0.78);
}

.af--day .af-footer-col__h {
    color: #8b5922;
}

.af--day .af-footer-list a,
.af--day .af-footer-btn {
    color: rgb(46 35 26 / 0.82);
}

.af--day .af-footer-list a:hover,
.af--day .af-footer-btn:hover {
    color: #8b5922;
}

.af--day .af-legal {
    border-top-color: rgb(154 107 59 / 0.18);
    color: rgb(62 49 38 / 0.84);
}

.af--day .af-legal a {
    color: #6b4114;
    border-bottom-color: rgb(154 107 59 / 0.42);
}

.af--day .af-legal a:hover {
    color: #422508;
    border-bottom-color: #422508;
}
.af--day .af-back-link:focus-visible,
.af--day .af-cli__copy:focus-visible,
.af--day .af-footer-list a:focus-visible,
.af--day .af-footer-btn:focus-visible,
.af--day .af-legal a:focus-visible {
    outline-color: #8f5c22;
}

@container (max-width: 900px) {
    .af {
        height: auto;
        min-height: 0;
    }

    .af-inner {
        height: auto;
        padding: 48px 18px 40px;
        gap: 20px;
    }

    .af-tome {
        width: min(310px, 84cqi);
        transform: none !important;
    }

    .af-copy {
        opacity: 1;
        transform: none;
        gap: 14px;
    }

    .af-pledge {
        font-size: 12px;
        letter-spacing: 0.04em;
        line-height: 1.6;
    }

    .af-title {
        font-size: clamp(24px, 6.8cqi, 34px);
        line-height: 1.24;
    }

    .af-bright,
    .af-soft {
        display: block;
    }

    .af-actions {
        gap: 12px;
    }

    .af-cli {
        max-width: 100%;
        padding: 8px 10px;
    }

    .af-cli__cmd {
        font-size: 11px;
        word-break: break-all;
    }

    .af-footer-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 22px 18px;
    }

    .af-footer-brand {
        grid-column: 1 / -1;
    }
}

@container (max-width: 460px) {
    .af-footer-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
