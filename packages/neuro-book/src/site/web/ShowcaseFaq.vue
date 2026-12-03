<script setup lang="ts">
/**
 * 05.5 常见问题（Step 2 商业站顾虑消除块）：
 * 极简克制、Apple 级留白，仅回答创作者下载前最核心的 4 个高频疑虑：
 * 迁移已有书稿、不配 AI 与离线写作、自带 API Key 计费与数据流、账号/开源与版权归属。
 * 透明叠放于全页唯一连续底景之上（`framed = false`），独立 Lab 预览自带书房底。
 */
import {ref} from "vue";

import {SITE_LINKS} from "./site-links";

interface FaqItem {
    readonly id: string;
    readonly question: string;
    readonly answer: string;
    readonly linkLabel?: string;
    readonly linkHref?: string;
}

const ITEMS: readonly FaqItem[] = [
    {
        id: "migration",
        question: "我已经在 Word、Scrivener 或 Obsidian 里写了几十万字，能迁过来吗？",
        answer: "可以。NeuroBook 作品就是本地普通文件夹，正文与设定均以标准 Markdown（.md）与纯文本日志存放。你可直接把现有 Markdown 章节拖入作品目录，或把 Word / Scrivener 文稿导出为 Markdown 后放入；哪天想换回其他编辑器，直接打开同一个文件夹即可，零锁定。",
    },
    {
        id: "offline",
        question: "完全不配 AI 模型、全程断网能用吗？收费吗？",
        answer: "可以，且核心软件按 AGPL-3.0-only 开源免费。离线状态下，长篇多栏编辑、章节组织、中文排版、自定义书房主题、活设定与本地剧情表全部正常运行，不依赖网络，也不强制登录任何账号。",
    },
    {
        id: "byok",
        question: "如果接入 AI 模型，费用怎么算？我的稿子会发给谁？",
        answer: "NeuroBook 不卖会员套壳，也不在模型调用上加价。你填入自己的服务商 API Key，按所选服务商原价计费；若你使用 Ollama 等本机模型，数据不离开本机。仅当你主动触发云端模型请求时，才会把所需正文或设定上下文发往你自选的模型服务商。",
        linkLabel: "阅读完整隐私政策与数据流说明 ↗",
        linkHref: SITE_LINKS.privacy,
    },
    {
        id: "account",
        question: "桌面端与 CLI 目前支持哪些系统？需要注册官方账号吗？",
        answer: "不需要注册账号即可开始写作。当前预览版提供 Windows x64（安装版与便携版）、部分版本提供 macOS Apple Silicon 预览安装包，以及基于 Bun（≥1.4.4）的跨平台 CLI；桌面安装包目前暂未签名，首次启动请按安装说明放行系统提示。",
        linkLabel: "查看平台支持与安装指引 ↗",
        linkHref: SITE_LINKS.installGuide,
    },
] as const;

withDefaults(defineProps<{
    day?: boolean;
    framed?: boolean;
}>(), {day: false, framed: true});

const openId = ref<string | null>(ITEMS[0]!.id);

function toggle(id: string): void {
    openId.value = openId.value === id ? null : id;
}
</script>

<template>
    <section
        id="faq"
        class="sf"
        :class="{'sf--day': day, 'sf--unframed': !framed}"
        aria-labelledby="sf-title"
    >
        <div class="sf-inner">
            <header class="sf-head">
                <span class="sf-kicker">常见问题</span>
                <h2 id="sf-title" class="sf-title">动手之前，你可能想确认的四件事。</h2>
            </header>

            <div class="sf-list">
                <article
                    v-for="item in ITEMS"
                    :key="item.id"
                    class="sf-item"
                    :class="{'is-open': openId === item.id}"
                >
                    <h3 class="sf-q-wrap">
                        <button
                            :id="`sf-btn-${item.id}`"
                            type="button"
                            class="sf-q"
                            :aria-expanded="openId === item.id"
                            :aria-controls="`sf-panel-${item.id}`"
                            :data-faq-btn="item.id"
                            @click="toggle(item.id)"
                        >
                            <span class="sf-q__text">{{ item.question }}</span>
                            <span class="sf-q__plus" aria-hidden="true"></span>
                        </button>
                    </h3>
                    <div
                        :id="`sf-panel-${item.id}`"
                        class="sf-panel"
                        role="region"
                        :aria-labelledby="`sf-btn-${item.id}`"
                        :hidden="openId !== item.id"
                    >
                        <p class="sf-a">{{ item.answer }}</p>
                        <a
                            v-if="item.linkHref && item.linkLabel"
                            class="sf-link"
                            :href="item.linkHref"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {{ item.linkLabel }}
                        </a>
                    </div>
                </article>
            </div>
        </div>
    </section>
</template>

<style scoped>
.sf {
    --sf-ink: rgb(245 239 230 / 0.94);
    --sf-muted: rgb(232 216 192 / 0.72);
    --sf-gold: #d4ae6d;
    --sf-line: rgb(212 174 109 / 0.22);
    --sf-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    --sf-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

    container-type: inline-size;
    position: relative;
    width: 100%;
    padding: 96px 28px 84px;
    box-sizing: border-box;
    color: var(--sf-ink);
    background: #120c10;
    font-family: var(--sf-serif);
}

.sf--unframed {
    background: transparent;
}

.sf--day {
    --sf-ink: #1f1914;
    --sf-muted: rgb(58 45 34 / 0.8);
    --sf-gold: #8c5c26;
    --sf-line: rgb(154 107 59 / 0.24);
    background: #ece3d2;
}

.sf--day.sf--unframed {
    background: transparent;
}

.sf-inner {
    width: min(760px, 100%);
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 36px;
}

.sf-head {
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
}

.sf-kicker {
    font-family: var(--sf-mono);
    font-size: 12px;
    letter-spacing: 0.22em;
    color: var(--sf-gold);
}

.sf-title {
    margin: 0;
    font-size: clamp(24px, 2.8vw, 36px);
    font-weight: 600;
    letter-spacing: 0.03em;
    line-height: 1.24;
    color: var(--sf-ink);
}

.sf-list {
    border-top: 1px solid var(--sf-line);
}

.sf-item {
    border-bottom: 1px solid var(--sf-line);
}

.sf-q-wrap {
    margin: 0;
}

.sf-q {
    width: 100%;
    padding: 22px 4px;
    border: 0;
    background: transparent;
    color: var(--sf-ink);
    font-family: var(--sf-serif);
    font-size: 17px;
    font-weight: 500;
    line-height: 1.5;
    text-align: left;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    cursor: pointer;
    transition: color 160ms ease;
}

.sf-q:hover {
    color: #f3d79e;
}

.sf--day .sf-q:hover {
    color: #7c4b14;
}

.sf-q:focus-visible {
    outline: 2px solid var(--sf-gold);
    outline-offset: 2px;
    border-radius: 4px;
}

.sf-q__plus {
    position: relative;
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--sf-gold);
}

.sf-q__plus::before,
.sf-q__plus::after {
    content: "";
    position: absolute;
    left: 0;
    top: 50%;
    width: 16px;
    height: 1.5px;
    background: currentColor;
    transform: translateY(-50%);
    transition: transform 200ms ease, opacity 200ms ease;
}

.sf-q__plus::after {
    transform: translateY(-50%) rotate(90deg);
}

.sf-item.is-open .sf-q__plus::after {
    transform: translateY(-50%) rotate(0deg);
    opacity: 0;
}

.sf-panel {
    padding: 0 28px 22px 4px;
}

.sf-a {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.85;
    color: var(--sf-muted);
}

.sf-link {
    display: inline-block;
    margin-top: 10px;
    font-size: 13px;
    color: var(--sf-gold);
    text-decoration: none;
    border-bottom: 1px solid rgb(212 174 109 / 0.36);
}

.sf-link:hover {
    color: #ffe8b8;
    border-bottom-color: #ffe8b8;
}

.sf--day .sf-link:hover {
    color: #5b3812;
    border-bottom-color: #5b3812;
}

.sf-link:focus-visible {
    outline: 2px solid var(--sf-gold);
    outline-offset: 2px;
    border-radius: 2px;
}

@container (max-width: 720px) {
    .sf {
        padding: 64px 18px 56px;
    }

    .sf-q {
        padding: 18px 2px;
        font-size: 15.5px;
    }

    .sf-panel {
        padding: 0 4px 18px 2px;
    }

    .sf-a {
        font-size: 14px;
        line-height: 1.8;
    }
}
</style>
