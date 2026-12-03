<script setup lang="ts">
/**
 * NeuroBook 官方下载中心（/download）：
 * 基于构建期同步的静态 `release-manifest.json`（浏览器零外连 GitHub API），
 * 自动识别访客平台并支持手动切换，展示确切版本、MB 体积、SHA-256 核验、未签名放行步骤与 AGPL 对应源码链接。
 */
import {computed, onBeforeUnmount, onMounted, ref} from "vue";

import NeuroBookMark from "nbook/ui/brand/NeuroBookMark.vue";

import GiltButton from "./GiltButton.vue";
import {formatDateZh, formatMegabytes, RELEASE_MANIFEST, SITE_BUN_ENGINE, SITE_STAGE, SITE_VERSION, stageLabel} from "./release-manifest";
import {SITE_LINKS} from "./site-links";

type PlatformTab = "windows" | "macos" | "cli";
type CopyKey = "win-setup" | "win-portable" | "macos-dmg" | "cli";
type CopyState = "idle" | "done" | "manual";

const props = withDefaults(defineProps<{
    night?: boolean;
}>(), {night: true});

const emit = defineEmits<{
    (event: "toggle-night"): void;
    (event: "navigate", path: string): void;
}>();

function detectPlatform(): PlatformTab {
    if (typeof navigator === "undefined") return "windows";
    const ua = `${navigator.userAgent} ${navigator.platform ?? ""}`.toLowerCase();
    if (ua.includes("mac")) return "macos";
    if (ua.includes("linux") && !ua.includes("android")) return "cli";
    return "windows";
}

const detected = ref<PlatformTab>("windows");
const activeTab = ref<PlatformTab>("windows");
onMounted(() => {
    const guess = detectPlatform();
    detected.value = guess;
    activeTab.value = guess;
});

const latest = RELEASE_MANIFEST.latest;
const assets = latest.assets;
const publishedDate = computed(() => formatDateZh(latest.publishedAt));
const stageText = computed(() => stageLabel(SITE_STAGE));

const copyStates = ref<Record<CopyKey, CopyState>>({
    "win-setup": "idle",
    "win-portable": "idle",
    "macos-dmg": "idle",
    "cli": "idle",
});
const copyLiveMsg = ref("");
const timers = new Map<CopyKey, number>();

async function copyValue(key: CopyKey, text: string, label: string): Promise<void> {
    const setState = (state: CopyState, msg: string): void => {
        copyStates.value = {...copyStates.value, [key]: state};
        copyLiveMsg.value = msg;
        const old = timers.get(key);
        if (old !== undefined) window.clearTimeout(old);
        const t = window.setTimeout(() => {
            copyStates.value = {...copyStates.value, [key]: "idle"};
            timers.delete(key);
        }, state === "manual" ? 3200 : 1800);
        timers.set(key, t);
    };
    try {
        if (navigator.clipboard?.writeText === undefined) throw new Error("clipboard unavailable");
        await navigator.clipboard.writeText(text);
        setState("done", `已复制${label}`);
    } catch {
        setState("manual", `浏览器阻止了自动复制，请手动复制${label}`);
    }
}

onBeforeUnmount(() => {
    for (const timer of timers.values()) window.clearTimeout(timer);
    timers.clear();
});

const TABS: readonly {readonly id: PlatformTab; readonly label: string; readonly sub: string}[] = [
    {id: "windows", label: "Windows", sub: "x64 安装版 / 便携版"},
    {id: "macos", label: "macOS", sub: "Apple Silicon (M 系列)"},
    {id: "cli", label: "命令行 / Linux", sub: `Bun ${SITE_BUN_ENGINE}`},
] as const;

function onTabKeydown(event: KeyboardEvent, current: PlatformTab): void {
    const idx = TABS.findIndex((t) => t.id === current);
    if (idx === -1) return;
    let next = -1;
    if (event.key === "ArrowRight") next = (idx + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (idx - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next === -1) return;
    event.preventDefault();
    const target = TABS[next]!;
    activeTab.value = target.id;
    const list = (event.currentTarget as HTMLElement | null)?.closest("[role='tablist']");
    list?.querySelector<HTMLButtonElement>(`[data-dl-tab='${target.id}']`)?.focus();
}
</script>

<template>
    <div class="dl" :class="{'dl--day': !props.night}">
        <header class="dl-nav" aria-label="下载中心顶部导航">
            <a class="dl-nav__brand" href="/" @click.prevent="emit('navigate', '/')">
                <NeuroBookMark decorative class="dl-nav__mark" />
                <span>NeuroBook</span>
            </a>
            <nav class="dl-nav__links" aria-label="页面导航">
                <a href="/" @click.prevent="emit('navigate', '/')">首页</a>
                <a :href="SITE_LINKS.docs" target="_blank" rel="noopener noreferrer">文档</a>
                <a :href="SITE_LINKS.github" target="_blank" rel="noopener noreferrer">GitHub</a>
                <button
                    type="button"
                    class="dl-nav__theme"
                    :aria-pressed="props.night"
                    :aria-label="props.night ? '切换昼景' : '切换夜景'"
                    @click="emit('toggle-night')"
                >
                    <span :class="props.night ? 'i-lucide-sun' : 'i-lucide-moon'" aria-hidden="true"></span>
                </button>
            </nav>
        </header>

        <main class="dl-main">
            <section class="dl-hero">
                <p class="dl-kicker">官方发行清单 · {{ latest.tag }} · {{ publishedDate }}</p>
                <h1 class="dl-title">下载 NeuroBook 桌面端与命令行版本。</h1>
                <p class="dl-sub">
                    当前为 <strong>v{{ SITE_VERSION }}（{{ stageText }}）</strong>，核心代码遵循 AGPL-3.0-only 开源免费，作品以标准 Markdown 保存在本地硬盘。
                </p>

                <div class="dl-tabs" role="tablist" aria-label="选择操作系统平台">
                    <button
                        v-for="tab in TABS"
                        :key="tab.id"
                        type="button"
                        role="tab"
                        class="dl-tab"
                        :class="{'is-on': activeTab === tab.id}"
                        :aria-selected="activeTab === tab.id"
                        :tabindex="activeTab === tab.id ? 0 : -1"
                        :data-dl-tab="tab.id"
                        @click="activeTab = tab.id"
                        @keydown="onTabKeydown($event, tab.id)"
                    >
                        <span class="dl-tab__name">
                            {{ tab.label }}
                            <em v-if="detected === tab.id" class="dl-tab__rec">推荐</em>
                        </span>
                        <span class="dl-tab__sub">{{ tab.sub }}</span>
                    </button>
                </div>
            </section>

            <!-- Windows 面板 -->
            <section v-if="activeTab === 'windows'" class="dl-panel" role="tabpanel" aria-label="Windows 下载选项" data-dl-panel="windows">
                <div class="dl-grid">
                    <article v-if="assets.winSetup" class="dl-card dl-card--primary">
                        <div class="dl-card__head">
                            <span class="dl-badge">推荐 · 安装版</span>
                            <span class="dl-meta">{{ assets.winSetup.tag }} · {{ formatMegabytes(assets.winSetup.sizeBytes) }}</span>
                        </div>
                        <h2 class="dl-card__title">Windows x64 安装包</h2>
                        <p class="dl-card__desc">标准桌面安装与开始菜单快捷方式，解压后运行安装程序即可；后续支持应用内自动更新。</p>
                        <div class="dl-card__cta">
                            <GiltButton primary :day="!props.night" size="regular" :href="assets.winSetup.url" target="_blank" rel="noopener noreferrer">
                                下载 Windows 安装版（.zip）
                            </GiltButton>
                            <span class="dl-card__file">{{ assets.winSetup.name }}</span>
                        </div>
                        <div v-if="assets.winSetup.sha256" class="dl-hash">
                            <span class="dl-hash__label">SHA-256</span>
                            <code class="dl-hash__val">{{ assets.winSetup.sha256 }}</code>
                            <button
                                type="button"
                                class="dl-copy"
                                data-dl-copy="win-setup"
                                :data-copy-state="copyStates['win-setup']"
                                @click="copyValue('win-setup', assets.winSetup.sha256!, 'Windows 安装版 SHA-256')"
                            >
                                {{ copyStates["win-setup"] === "done" ? "已复制" : copyStates["win-setup"] === "manual" ? "请手动复制" : "复制" }}
                            </button>
                        </div>
                    </article>

                    <article v-if="assets.winPortable" class="dl-card">
                        <div class="dl-card__head">
                            <span class="dl-badge">免安装 · 便携版</span>
                            <span class="dl-meta">{{ assets.winPortable.tag }} · {{ formatMegabytes(assets.winPortable.sizeBytes) }}</span>
                        </div>
                        <h2 class="dl-card__title">Windows x64 便携压缩包</h2>
                        <p class="dl-card__desc">无需系统安装权限，解压到任意文件夹或 U 盘即可运行，适合多机携带测试。</p>
                        <div class="dl-card__cta">
                            <GiltButton :day="!props.night" size="regular" :href="assets.winPortable.url" target="_blank" rel="noopener noreferrer">
                                下载 Windows 便携版（.zip）
                            </GiltButton>
                            <span class="dl-card__file">{{ assets.winPortable.name }}</span>
                        </div>
                        <div v-if="assets.winPortable.sha256" class="dl-hash">
                            <span class="dl-hash__label">SHA-256</span>
                            <code class="dl-hash__val">{{ assets.winPortable.sha256 }}</code>
                            <button
                                type="button"
                                class="dl-copy"
                                data-dl-copy="win-portable"
                                :data-copy-state="copyStates['win-portable']"
                                @click="copyValue('win-portable', assets.winPortable.sha256!, 'Windows 便携版 SHA-256')"
                            >
                                {{ copyStates["win-portable"] === "done" ? "已复制" : copyStates["win-portable"] === "manual" ? "请手动复制" : "复制" }}
                            </button>
                        </div>
                    </article>
                </div>

                <aside class="dl-notice">
                    <h3>首次启动说明（Windows SmartScreen 暂未签名）</h3>
                    <p>
                        当前预览版桌面包尚未购买商业代码签名证书，Windows Defender SmartScreen 首次启动可能弹出“Windows 已保护你的电脑”。请先核对上方 SHA-256（PowerShell 执行
                        <code>Get-FileHash .\NeuroBook-win-x64-Setup.zip -Algorithm SHA256</code>），确认一致后点击弹窗中的「更多信息」→「仍要运行」。
                    </p>
                </aside>
            </section>

            <!-- macOS 面板 -->
            <section v-else-if="activeTab === 'macos'" class="dl-panel" role="tabpanel" aria-label="macOS 下载选项" data-dl-panel="macos">
                <article v-if="assets.macosArm64" class="dl-card dl-card--primary">
                    <div class="dl-card__head">
                        <span class="dl-badge">Apple Silicon (M1 / M2 / M3 / M4)</span>
                        <span class="dl-meta">{{ assets.macosArm64.tag }} · {{ formatMegabytes(assets.macosArm64.sizeBytes) }}</span>
                    </div>
                    <p v-if="assets.macosArm64.fallback" class="dl-fallback-banner" role="note">
                        最新 {{ latest.tag }} 暂缺 macOS 构建包，已为你自动回退展示最近包含 DMG 的 {{ assets.macosArm64.tag }}（{{ formatDateZh(assets.macosArm64.publishedAt) }}）。
                    </p>
                    <h2 class="dl-card__title">macOS Apple Silicon 预览安装包</h2>
                    <p class="dl-card__desc">
                        仅支持 Apple Silicon（arm64）Mac；暂不提供 Intel Mac 桌面包（Intel Mac 可通过下方命令行版本使用）。
                    </p>
                    <div class="dl-card__cta">
                        <GiltButton primary :day="!props.night" size="regular" :href="assets.macosArm64.url" target="_blank" rel="noopener noreferrer">
                            下载 macOS 预览版（.dmg）
                        </GiltButton>
                        <span class="dl-card__file">{{ assets.macosArm64.name }}</span>
                    </div>
                    <div v-if="assets.macosArm64.sha256" class="dl-hash">
                        <span class="dl-hash__label">SHA-256</span>
                        <code class="dl-hash__val">{{ assets.macosArm64.sha256 }}</code>
                        <button
                            type="button"
                            class="dl-copy"
                            data-dl-copy="macos-dmg"
                            :data-copy-state="copyStates['macos-dmg']"
                            @click="copyValue('macos-dmg', assets.macosArm64.sha256!, 'macOS DMG SHA-256')"
                        >
                            {{ copyStates["macos-dmg"] === "done" ? "已复制" : copyStates["macos-dmg"] === "manual" ? "请手动复制" : "复制" }}
                        </button>
                    </div>
                </article>
                <article v-else class="dl-card">
                    <h2 class="dl-card__title">macOS 桌面预览包暂缺</h2>
                    <p class="dl-card__desc">当前发布清单中未包含 macOS DMG，请前往 GitHub Releases 查看历史版本，或切换至「命令行 / Linux」使用 Bun CLI 启动。</p>
                </article>

                <aside class="dl-notice">
                    <h3>首次启动说明（macOS Gatekeeper 暂未公证）</h3>
                    <p>
                        预览版 DMG 尚未经 Apple Developer 公证，打开时可能提示“无法验证开发者”或“已损坏”。核对 SHA-256（<code>shasum -a 256 NeuroBook-macos-arm64.dmg</code>）并将应用拖入「应用程序」后，在终端执行一次：
                        <code>xattr -dr com.apple.quarantine /Applications/NeuroBook.app</code> 即可正常打开。
                    </p>
                </aside>
            </section>

            <!-- CLI / Linux 面板 -->
            <section v-else class="dl-panel" role="tabpanel" aria-label="命令行与 Linux 安装说明" data-dl-panel="cli">
                <article class="dl-card dl-card--primary">
                    <div class="dl-card__head">
                        <span class="dl-badge">全平台通用 · Linux / macOS / Windows</span>
                        <span class="dl-meta">需 Bun {{ SITE_BUN_ENGINE }}</span>
                    </div>
                    <h2 class="dl-card__title">通过命令行安装与启动</h2>
                    <p class="dl-card__desc">
                        Linux 桌面安装包暂未提供；在 Linux、Intel Mac 或习惯终端的环境里，可通过 Bun 全局安装并启动同一套本地 Web 工作台。
                    </p>
                    <div class="dl-cli-box">
                        <code class="dl-cli-box__cmd">{{ SITE_LINKS.cliCommand }}</code>
                        <button
                            type="button"
                            class="dl-copy"
                            data-dl-copy="cli"
                            :data-copy-state="copyStates.cli"
                            @click="copyValue('cli', SITE_LINKS.cliCommand, 'CLI 启动命令')"
                        >
                            {{ copyStates.cli === "done" ? "已复制" : copyStates.cli === "manual" ? "请手动复制" : "复制命令" }}
                        </button>
                    </div>
                    <div class="dl-card__cta">
                        <GiltButton :day="!props.night" size="regular" :href="SITE_LINKS.npm" target="_blank" rel="noopener noreferrer">
                            在 npm 上查看包详情 ↗
                        </GiltButton>
                    </div>
                </article>
            </section>

            <span class="dl-sr" role="status" aria-live="polite">{{ copyLiveMsg }}</span>

            <section class="dl-source" aria-label="开源对应源码与合规模板">
                <div class="dl-source__item">
                    <h3>AGPL-3.0-only 对应源码（{{ latest.tag }}）</h3>
                    <p>
                        本页发布的二进制与静态产物均严格对应标签 <code>{{ latest.tag }}</code> 的完整开源代码：
                        <a :href="SITE_LINKS.sourceTree" target="_blank" rel="noopener noreferrer">浏览 {{ latest.tag }} 源码树 ↗</a> ·
                        <a :href="SITE_LINKS.sourceTarball" target="_blank" rel="noopener noreferrer">下载源码压缩包 (.tar.gz) ↗</a> ·
                        <a :href="SITE_LINKS.releasesAll" target="_blank" rel="noopener noreferrer">全部历史发布 ↗</a>
                    </p>
                </div>
                <div class="dl-source__item">
                    <h3>许可、隐私与品牌边界</h3>
                    <p>
                        <a :href="SITE_LINKS.license" target="_blank" rel="noopener noreferrer">AGPL-3.0-only 完整协议</a> ·
                        <a :href="SITE_LINKS.notices" target="_blank" rel="noopener noreferrer">第三方开源与字体许可声明</a> ·
                        <a :href="SITE_LINKS.privacy" target="_blank" rel="noopener noreferrer">隐私政策与数据流 ↗</a> ·
                        <a :href="SITE_LINKS.terms" target="_blank" rel="noopener noreferrer">服务条款 ↗</a> ·
                        <a :href="SITE_LINKS.brand" target="_blank" rel="noopener noreferrer">BRAND.md（星璃版权）↗</a>
                    </p>
                </div>
            </section>
        </main>
    </div>
</template>

<style scoped>
.dl {
    --dl-bg: #120c10;
    --dl-panel: rgb(26 18 22 / 0.88);
    --dl-ink: #f7f2ec;
    --dl-muted: rgb(232 216 192 / 0.76);
    --dl-gold: #e0b773;
    --dl-line: rgb(224 183 115 / 0.22);
    --dl-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    --dl-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

    min-height: 100vh;
    background:
        radial-gradient(64% 46% at 50% 0%, rgb(224 176 102 / 0.14), transparent 72%),
        var(--dl-bg);
    color: var(--dl-ink);
    font-family: var(--dl-serif);
}

.dl--day {
    --dl-bg: #eee5d5;
    --dl-panel: rgb(252 248 240 / 0.92);
    --dl-ink: #1f1914;
    --dl-muted: rgb(62 49 38 / 0.82);
    --dl-gold: #8c5c26;
    --dl-line: rgb(154 107 59 / 0.24);
    background:
        radial-gradient(64% 46% at 50% 0%, rgb(255 248 232 / 0.85), transparent 72%),
        var(--dl-bg);
}

.dl-nav {
    position: sticky;
    top: 0;
    z-index: 20;
    height: 54px;
    padding: 0 28px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: rgb(16 11 14 / 0.84);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-bottom: 1px solid var(--dl-line);
}

.dl--day .dl-nav {
    background: rgb(245 239 228 / 0.88);
}

.dl-nav__brand {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    color: var(--dl-ink);
    font-family: "Fraunces", Georgia, serif;
    font-size: 16px;
    font-weight: 560;
    text-decoration: none;
}

.dl-nav__mark {
    width: 22px;
    height: 22px;
    color: var(--dl-gold);
}

.dl-nav__links {
    display: flex;
    align-items: center;
    gap: 18px;
    flex-shrink: 0;
}

.dl-nav__links a {
    color: var(--dl-muted);
    font-size: 13.5px;
    text-decoration: none;
    white-space: nowrap;
}

.dl-nav__links a:hover {
    color: var(--dl-ink);
}
.dl-nav__theme {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 999px;
    border: 1px solid var(--dl-line);
    background: transparent;
    color: var(--dl-gold);
    cursor: pointer;
}

.dl-main {
    width: min(980px, 100%);
    margin: 0 auto;
    padding: 56px 24px 80px;
    display: flex;
    flex-direction: column;
    gap: 32px;
}

.dl-hero {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}

.dl-kicker {
    font-family: var(--dl-mono);
    font-size: 12px;
    letter-spacing: 0.16em;
    color: var(--dl-gold);
}

.dl-title {
    margin: 0;
    font-size: clamp(28px, 4vw, 44px);
    font-weight: 600;
    letter-spacing: 0.03em;
    line-height: 1.24;
}

.dl-sub {
    max-width: 640px;
    font-size: 15px;
    line-height: 1.8;
    color: var(--dl-muted);
}

.dl-tabs {
    margin-top: 10px;
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
}

.dl-tab {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 10px 18px;
    border-radius: 12px;
    border: 1px solid var(--dl-line);
    background: var(--dl-panel);
    color: var(--dl-muted);
    font-family: inherit;
    cursor: pointer;
    transition: border-color 160ms ease, color 160ms ease, background 160ms ease;
}

.dl-tab.is-on {
    border-color: var(--dl-gold);
    color: var(--dl-ink);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.22);
}

.dl--day .dl-tab.is-on {
    box-shadow: 0 8px 22px rgb(68 46 22 / 0.1);
}

.dl-tab__name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 15px;
    font-weight: 600;
}

.dl-tab__rec {
    font-style: normal;
    font-size: 10.5px;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid var(--dl-gold);
    color: var(--dl-gold);
}

.dl-tab__sub {
    font-family: var(--dl-mono);
    font-size: 11px;
    opacity: 0.8;
}

.dl-panel {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.dl-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
}

.dl-card {
    padding: 26px;
    border-radius: 14px;
    border: 1px solid var(--dl-line);
    background: var(--dl-panel);
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.dl-card--primary {
    border-color: rgb(224 183 115 / 0.44);
}

.dl--day .dl-card--primary {
    border-color: rgb(154 107 59 / 0.48);
}

.dl-card__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.dl-badge {
    font-size: 12px;
    padding: 2px 10px;
    border-radius: 999px;
    border: 1px solid var(--dl-line);
    color: var(--dl-gold);
}

.dl-meta {
    font-family: var(--dl-mono);
    font-size: 12px;
    color: var(--dl-muted);
}

.dl-card__title {
    margin: 0;
    font-size: 21px;
    font-weight: 600;
}

.dl-card__desc {
    font-size: 14px;
    line-height: 1.75;
    color: var(--dl-muted);
}

.dl-card__cta {
    margin-top: 4px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
}

.dl-card__cta :deep(.gb) {
    max-width: 100%;
}

.dl-card__file {
    font-family: var(--dl-mono);
    font-size: 11.5px;
    color: var(--dl-muted);
    word-break: break-all;
}

.dl-fallback-banner {
    padding: 10px 14px;
    border-radius: 8px;
    border: 1px solid rgb(224 183 115 / 0.42);
    background: rgb(224 183 115 / 0.1);
    font-size: 13px;
    line-height: 1.65;
    color: var(--dl-ink);
}

.dl-hash,
.dl-cli-box {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--dl-line);
    background: rgb(10 6 8 / 0.45);
}

.dl--day .dl-hash,
.dl--day .dl-cli-box {
    background: rgb(242 234 218 / 0.72);
}

.dl-hash__label {
    flex: none;
    font-family: var(--dl-mono);
    font-size: 11px;
    color: var(--dl-gold);
}

.dl-hash__val,
.dl-cli-box__cmd {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--dl-mono);
    font-size: 12px;
    color: var(--dl-ink);
    user-select: all;
}

.dl-copy {
    flex: none;
    height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid var(--dl-line);
    background: transparent;
    color: var(--dl-gold);
    font-family: inherit;
    font-size: 12px;
    cursor: pointer;
}

.dl-copy:hover {
    border-color: var(--dl-gold);
}

.dl-notice {
    padding: 18px 22px;
    border-radius: 12px;
    border: 1px solid var(--dl-line);
    background: rgb(224 183 115 / 0.06);
}

.dl-notice h3 {
    margin: 0 0 8px;
    font-size: 15px;
    font-weight: 600;
    color: var(--dl-gold);
}

.dl-notice p {
    font-size: 13.5px;
    line-height: 1.8;
    color: var(--dl-muted);
}

.dl-notice code {
    font-family: var(--dl-mono);
    font-size: 12px;
    padding: 1px 6px;
    border-radius: 4px;
    background: rgb(0 0 0 / 0.28);
    color: var(--dl-ink);
}

.dl--day .dl-notice code {
    background: rgb(154 107 59 / 0.14);
}

.dl-source {
    padding-top: 24px;
    border-top: 1px solid var(--dl-line);
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
}

.dl-source__item h3 {
    margin: 0 0 8px;
    font-size: 14px;
    font-weight: 600;
    color: var(--dl-gold);
}

.dl-source__item p {
    font-size: 13px;
    line-height: 1.8;
    color: var(--dl-muted);
}

.dl-source__item a {
    color: var(--dl-ink);
    text-decoration: none;
    border-bottom: 1px solid var(--dl-line);
}

.dl-source__item a:hover {
    border-bottom-color: var(--dl-gold);
}

.dl-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

@media (max-width: 760px) {
    .dl-nav {
        padding: 0 14px;
        gap: 10px;
    }

    .dl-nav__links {
        gap: 12px;
    }

    .dl-nav__links a {
        font-size: 13px;
    }

    .dl-main {
        padding: 36px 16px 56px;
    }

    .dl-grid,
    .dl-source {
        grid-template-columns: minmax(0, 1fr);
    }

    .dl-card {
        padding: 20px 16px;
    }

    .dl-notice code {
        word-break: break-all;
    }
}
</style>
