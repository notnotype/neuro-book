<script setup lang="ts">
/**
 * 设置窗口的“关于”页（同名 .md；docs/specs/settings/settings-window.md）。
 *
 * 版式取书籍版权页（Colophon）的克制层次：顶部为品牌字标、当前版本与首要 GitHub 仓库主入口，中段为版本更新检查与
 * 运行环境诊断复制，下段为更新日志、问题反馈、官方文档与开源许可外链列表。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref} from "vue";

import type {ManualUpdateCheckResult, UpdateChoice} from "nbook/shared/desktop-bridge";
import {PRODUCT_LICENSE, PRODUCT_LINKS} from "nbook/shared/product";
import NeuroBookLockup from "nbook/ui/brand/NeuroBookLockup.vue";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {formatAboutDiagnostics} from "../about-environment";
import type {AboutEnvironment, AboutUpdater} from "../about-environment";
import {useSettingsText} from "../text";

defineOptions({name: "AboutSettingsPage"});

const props = withDefaults(defineProps<{
    environment: AboutEnvironment;
    updater?: AboutUpdater | null;
    links?: typeof PRODUCT_LINKS;
    openExternal?: (url: string) => void;
    copyText?: (text: string) => Promise<void>;
    copiedResetMs?: number;
}>(), {
    updater: null,
    links: () => PRODUCT_LINKS,
    openExternal: undefined,
    copyText: undefined,
    copiedResetMs: 2000,
});

const text = useSettingsText();

// ── 品牌、版本与阶段通道 ──

const versionDisplay = computed(() => `v${props.environment.version}`);

const stageTone = computed((): "warning" | "info" | "success" => {
    switch (props.environment.stage) {
        case "canary":
            return "warning";
        case "preview":
            return "info";
        case "stable":
            return "success";
    }
});

const stageLabel = computed(() => text(`about.stage.${props.environment.stage}`));

// ── 外部链接（兼容桌面壳 preload 捕获拦截与 Web 新标签打开） ──

function onExternalClick(event: MouseEvent, url: string): void {
    // 桌面壳 preload.ts 在捕获阶段拦截 target="_blank" 的 <a> 并 preventDefault() 调系统浏览器；此处直接放行避免双开。
    if (event.defaultPrevented) return;
    if (props.openExternal === undefined) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    props.openExternal(url);
}

const communityLinks = computed(() => [
    {
        id: "releases",
        icon: "i-lucide-tag",
        title: text("about.links.releases.title"),
        meta: text("about.links.releases.meta"),
        href: props.links.releases,
    },
    {
        id: "issues",
        icon: "i-lucide-bug",
        title: text("about.links.issues.title"),
        meta: text("about.links.issues.meta"),
        href: props.links.issues,
    },
    {
        id: "docs",
        icon: "i-lucide-book-open",
        title: text("about.links.docs.title"),
        meta: text("about.links.docs.meta"),
        href: props.links.docs,
    },
    {
        id: "license",
        icon: "i-lucide-scale",
        title: text("about.links.license.title"),
        meta: PRODUCT_LICENSE,
        href: props.links.license,
    },
]);

// ── 更新检查与桌面提示协同 ──

const checking = ref(false);
const lastCheck = ref<ManualUpdateCheckResult | null>(null);

const activeHint = computed(() => props.updater?.hint.value ?? null);

async function checkUpdates(): Promise<void> {
    if (props.updater === null || checking.value) return;
    checking.value = true;
    try {
        lastCheck.value = await props.updater.check();
    } catch {
        lastCheck.value = {status: "failed"};
    } finally {
        checking.value = false;
    }
}

const updatePrimaryAction = computed((): {readonly label: string; readonly choice: UpdateChoice; readonly hintId: number} | null => {
    const current = activeHint.value;
    if (current === null) return null;
    switch (current.hint.kind) {
        case "available":
            return {label: text("about.update.actions.download"), choice: "download", hintId: current.id};
        case "notify-only":
            return {label: text("about.update.actions.openPage"), choice: "open-page", hintId: current.id};
        case "download-failed":
            return {label: text("about.update.actions.retry"), choice: "retry", hintId: current.id};
        default:
            return null;
    }
});

function runUpdateChoice(): void {
    const action = updatePrimaryAction.value;
    if (action === null || props.updater === null) return;
    props.updater.choose(action.hintId, action.choice);
}

const isDownloading = computed(() => activeHint.value?.hint.kind === "downloading");

const updateStatus = computed((): {readonly tone: "info" | "success" | "danger" | "muted"; readonly text: string} | null => {
    if (props.updater === null) return null;
    if (checking.value) {
        return {tone: "muted", text: text("about.update.status.checking")};
    }
    const current = activeHint.value;
    if (current !== null) {
        const version = {version: current.hint.version};
        switch (current.hint.kind) {
            case "available":
                return {tone: "info", text: text("about.update.status.available", version)};
            case "notify-only":
                return {tone: "info", text: text("about.update.status.notifyOnly", version)};
            case "downloading":
                return {tone: "info", text: text("about.update.status.downloading", version)};
            case "download-failed":
                return {tone: "danger", text: text("about.update.status.downloadFailed", version)};
            case "downloaded":
                return current.hint.terminal === true
                    ? {tone: "info", text: text("about.update.status.downloadedTerminal", version)}
                    : {tone: "success", text: text("about.update.status.downloaded", version)};
            case "updated":
                return {tone: "success", text: text("about.update.status.updated", version)};
            case "update-failed":
                return {tone: "danger", text: text("about.update.status.updateFailed", version)};
        }
    }
    const checked = lastCheck.value;
    if (checked === null) return null;
    switch (checked.status) {
        case "up-to-date":
            return {tone: "success", text: text("about.update.status.upToDate", {version: checked.version})};
        case "available":
            return {tone: "info", text: text("about.update.status.available", {version: checked.version})};
        case "notify-only":
            return {tone: "info", text: text("about.update.status.notifyOnly", {version: checked.version})};
        case "downloaded":
            return {tone: "success", text: text("about.update.status.downloaded", {version: checked.version})};
        case "unavailable":
            return {tone: "muted", text: text("about.update.status.unavailable")};
        case "failed":
            return {tone: "danger", text: text("about.update.status.failed")};
    }
});

const updateDescription = computed(() => (props.updater === null ? text("about.update.webDescription") : text("about.update.desktopDescription")));

// ── 环境信息与一键复制 ──

const environmentItems = computed(() => [
    {
        id: "version",
        label: text("about.env.version"),
        value: `v${props.environment.version} (${props.environment.stage})`,
    },
    {
        id: "mode",
        label: text("about.env.mode"),
        value: text(`about.env.modes.${props.environment.runtimeMode}`),
    },
    {
        id: "os",
        label: text("about.env.os"),
        value: text(`about.env.platforms.${props.environment.os}`),
    },
    {
        id: "locale",
        label: text("about.env.locale"),
        value: text(`about.env.locales.${props.environment.locale === "en-US" ? "en-US" : "zh-CN"}`),
    },
]);

const diagnosticsPayload = computed(() => formatAboutDiagnostics(props.environment));
const copied = ref(false);
const copyFailed = ref(false);
const copyAnnouncement = ref("");
let copyTimer: ReturnType<typeof setTimeout> | null = null;

function clearCopyTimer(): void {
    if (copyTimer !== null) {
        clearTimeout(copyTimer);
        copyTimer = null;
    }
}
onBeforeUnmount(clearCopyTimer);

async function writeClipboard(value: string): Promise<void> {
    if (props.copyText !== undefined) {
        await props.copyText(value);
        return;
    }
    const clipboard = (globalThis as {readonly navigator?: {readonly clipboard?: {writeText(data: string): Promise<void>}}}).navigator?.clipboard;
    if (clipboard === undefined || typeof clipboard.writeText !== "function") {
        throw new Error("Clipboard API unavailable");
    }
    await clipboard.writeText(value);
}

async function copyDiagnostics(): Promise<void> {
    clearCopyTimer();
    try {
        await writeClipboard(diagnosticsPayload.value);
        copyFailed.value = false;
        copied.value = true;
        copyAnnouncement.value = text("about.env.copiedAnnouncement");
        copyTimer = setTimeout(() => {
            copied.value = false;
            copyAnnouncement.value = "";
            copyTimer = null;
        }, props.copiedResetMs);
    } catch {
        copied.value = false;
        copyAnnouncement.value = "";
        copyFailed.value = true;
    }
}
</script>

<template>
    <div class="about-page" data-about-page>
        <!-- 1. 品牌与版本印记 + 首要显眼 GitHub 仓库入口 -->
        <SettingsGroup bare>
            <div class="about-page__hero">
                <div class="about-page__imprint">
                    <div class="about-page__brand">
                        <NeuroBookLockup class="about-page__lockup" />
                        <p class="about-page__tagline">{{ text("about.tagline") }}</p>
                    </div>
                    <div class="about-page__version-box">
                        <span class="about-page__version" data-about-version>{{ versionDisplay }}</span>
                        <span class="about-page__stage" :data-tone="stageTone" data-about-stage>
                            <span class="about-page__stage-dot" aria-hidden="true"></span>
                            <span>{{ stageLabel }}</span>
                        </span>
                    </div>
                </div>

                <div class="about-page__divider" aria-hidden="true"></div>

                <div class="about-page__github-bar">
                    <div class="about-page__github-lead">
                        <span class="about-page__github-badge" aria-hidden="true">
                            <svg viewBox="0 0 16 16" fill="currentColor" class="about-page__github-svg">
                                <path d="M8 0C3.58 0 0 3.58 0 8a8.01 8.01 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.63 7.63 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
                            </svg>
                        </span>
                        <div class="about-page__github-copy">
                            <span class="about-page__github-repo">notnotype/neuro-book</span>
                            <span class="about-page__github-desc">{{ text("about.github.description") }}</span>
                        </div>
                    </div>
                    <a
                        :href="props.links.github"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="about-page__github-cta nb-ui-focus-ring-offset"
                        data-about-github-primary
                        @click="(event) => onExternalClick(event, props.links.github)"
                    >
                        <span>{{ text("about.github.action") }}</span>
                        <span class="i-lucide-arrow-up-right about-page__cta-icon" aria-hidden="true"></span>
                    </a>
                </div>
            </div>
        </SettingsGroup>

        <!-- 2. 版本更新与运行环境诊断 -->
        <SettingsGroup class="about-page__section" :title="text('about.sections.environment')">
            <SettingsActionRow
                v-slot="action"
                :title="text('about.update.title')"
                :description="updateDescription"
                :status="updateStatus?.text ?? null"
                :tone="updateStatus?.tone ?? 'info'"
                data-about-update-row
            >
                <div v-if="props.updater !== null" class="about-page__update-actions">
                    <Button
                        v-if="updatePrimaryAction !== null"
                        size="sm"
                        variant="secondary"
                        :aria-describedby="action.describedby"
                        data-about-update-choice
                        @click="runUpdateChoice"
                    >
                        {{ updatePrimaryAction.label }}
                    </Button>
                    <Button
                        size="sm"
                        variant="secondary"
                        :aria-describedby="action.describedby"
                        :aria-busy="checking || isDownloading ? 'true' : undefined"
                        :aria-disabled="checking || isDownloading ? 'true' : undefined"
                        data-about-update-check
                        @click="checkUpdates"
                    >
                        <span class="about-page__swap">
                            <span :class="{'about-page__swap-hidden': checking || isDownloading}">{{ text("about.update.check") }}</span>
                            <span :class="{'about-page__swap-hidden': !checking || isDownloading}">{{ text("about.update.checking") }}</span>
                            <span :class="{'about-page__swap-hidden': !isDownloading}">{{ text("about.update.downloadingShort") }}</span>
                        </span>
                    </Button>
                </div>
                <a
                    v-else
                    :href="props.links.releases"
                    target="_blank"
                    rel="noopener noreferrer"
                    :aria-describedby="action.describedby"
                    class="about-page__secondary-link nb-ui-focus-ring"
                    data-about-releases-fallback
                    @click="(event) => onExternalClick(event, props.links.releases)"
                >
                    <span>{{ text("about.update.viewReleases") }}</span>
                    <span class="i-lucide-arrow-up-right about-page__inline-icon" aria-hidden="true"></span>
                </a>
            </SettingsActionRow>

            <div class="about-page__env" data-about-env>
                <div class="about-page__env-head">
                    <span class="about-page__env-title">{{ text("about.env.title") }}</span>
                    <Button
                        size="sm"
                        variant="secondary"
                        data-about-copy
                        :data-copied="copied ? '' : undefined"
                        @click="copyDiagnostics"
                    >
                        <span class="about-page__swap">
                            <span class="about-page__swap-item" :class="{'about-page__swap-hidden': copied}">
                                <span class="i-lucide-copy about-page__inline-icon" aria-hidden="true"></span>
                                <span>{{ text("about.env.copy") }}</span>
                            </span>
                            <span class="about-page__swap-item" :class="{'about-page__swap-hidden': !copied}">
                                <span class="i-lucide-check about-page__inline-icon about-page__check-icon" aria-hidden="true"></span>
                                <span>{{ text("about.env.copied") }}</span>
                            </span>
                        </span>
                    </Button>
                </div>

                <!-- 预先挂载的状态播报区：点击复制后不移焦点、读屏稳定念出 -->
                <span class="about-page__sr-only" role="status" aria-live="polite" data-about-copy-status>{{ copyAnnouncement }}</span>

                <dl class="about-page__facts">
                    <div v-for="item in environmentItems" :key="item.id" class="about-page__fact" :data-about-fact="item.id">
                        <dt class="about-page__fact-label">{{ item.label }}</dt>
                        <dd class="about-page__fact-value">{{ item.value }}</dd>
                    </div>
                </dl>

                <div v-if="copyFailed" class="about-page__copy-fallback" role="alert" data-about-copy-fallback>
                    <p class="about-page__copy-fallback-hint">{{ text("about.env.copyFailed") }}</p>
                    <pre class="about-page__copy-fallback-code">{{ diagnosticsPayload }}</pre>
                </div>
            </div>
        </SettingsGroup>

        <!-- 3. 社区、文档与开源许可外链 -->
        <SettingsGroup class="about-page__section" :title="text('about.sections.resources')" bare>
            <ul class="about-page__links" :aria-label="text('about.sections.resources')">
                <li v-for="item in communityLinks" :key="item.id" class="about-page__link-item">
                    <a
                        :href="item.href"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="about-page__link-row nb-ui-focus-ring-inset"
                        :data-about-link="item.id"
                        @click="(event) => onExternalClick(event, item.href)"
                    >
                        <span :class="item.icon" class="about-page__link-icon" aria-hidden="true"></span>
                        <span class="about-page__link-title">{{ item.title }}</span>
                        <span class="about-page__link-meta">{{ item.meta }}</span>
                        <span class="i-lucide-arrow-up-right about-page__link-arrow" aria-hidden="true"></span>
                    </a>
                </li>
            </ul>
        </SettingsGroup>

        <!-- 4. 书籍版权页尾注 -->
        <p class="about-page__colophon" data-about-colophon>
            <span>{{ text("about.colophon.prefix", {license: PRODUCT_LICENSE}) }}</span>
            <a
                :href="props.links.brand"
                target="_blank"
                rel="noopener noreferrer"
                class="about-page__brand-link nb-ui-focus-ring"
                data-about-link="brand"
                @click="(event) => onExternalClick(event, props.links.brand)"
            >BRAND.md</a>
            <span>{{ text("about.colophon.suffix") }}</span>
        </p>
    </div>
</template>

<style scoped>
.about-page {
    user-select: none;
}

.about-page__section {
    margin-top: 28px;
}

/* ── 1. 顶部品牌印记与首要 GitHub 栏 ── */

.about-page__hero {
    display: flex;
    flex-direction: column;
}

.about-page__imprint {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4) var(--space-6);
    padding: 20px 16px 18px;
}

.about-page__brand {
    display: flex;
    min-width: 0;
    flex: 1 1 260px;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
}

.about-page__lockup {
    height: 26px;
    flex: none;
    color: var(--text-main);
}

.about-page__tagline {
    margin: 0;
    max-width: 34em;
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: var(--text-sm);
    line-height: 1.6;
    user-select: text;
}

.about-page__version-box {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding-top: 2px;
}

.about-page__version {
    color: var(--text-main);
    font-size: var(--text-lg);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-strong);
    letter-spacing: -0.01em;
    line-height: 24px;
    user-select: text;
}

/* 通道印记：正文色保证 ≥ 7:1 对比度，圆点兼顾语义色区分（不单靠颜色表达状态）。 */
.about-page__stage {
    display: inline-flex;
    height: 22px;
    align-items: center;
    gap: 6px;
    padding: 0 9px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 1;
    user-select: text;
}

.about-page__stage-dot {
    width: 6px;
    height: 6px;
    flex: none;
    border-radius: var(--radius-pill);
    background: var(--status-info);
}

.about-page__stage[data-tone="warning"] .about-page__stage-dot {
    background: var(--status-warning);
}

.about-page__stage[data-tone="success"] .about-page__stage-dot {
    background: var(--status-success);
}

.about-page__divider {
    height: 1px;
    margin: 0 16px;
    background: var(--divider);
}

.about-page__github-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4) var(--space-5);
    padding: 15px 16px;
    background: color-mix(in srgb, var(--text-main) 2.5%, transparent);
}

.about-page__github-lead {
    display: flex;
    min-width: 0;
    flex: 1 1 220px;
    align-items: center;
    gap: 12px;
}

.about-page__github-badge {
    display: grid;
    width: 36px;
    height: 36px;
    flex: none;
    place-items: center;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--control-surface);
    color: var(--text-main);
}

.about-page__github-svg {
    width: 18px;
    height: 18px;
}

.about-page__github-copy {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.about-page__github-repo {
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 20px;
    text-overflow: ellipsis;
    user-select: text;
    white-space: nowrap;
}

.about-page__github-desc {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
    user-select: text;
}

/* 全页唯一的主操作入口（Primary CTA）：消费按钮高度、圆角与主操作投影令牌 */
.about-page__github-cta {
    display: inline-flex;
    height: var(--control-h-md);
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0 14px;
    border-radius: var(--radius-button-md);
    background: var(--accent-main);
    box-shadow: var(--button-primary-shadow);
    color: var(--text-inverse);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-decoration: none;
    white-space: nowrap;
    transition-property: background-color, box-shadow, transform;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.about-page__github-cta:hover {
    background: color-mix(in srgb, var(--accent-main) 90%, var(--text-main));
    box-shadow: var(--button-primary-shadow-hover);
}

.about-page__github-cta:active {
    box-shadow: var(--button-primary-shadow-active);
    transform: scale(0.985);
}

.about-page__cta-icon {
    width: 15px;
    height: 15px;
    flex: none;
}

/* ── 2. 更新与环境诊断 ── */

.about-page__update-actions {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
}

.about-page__secondary-link {
    display: inline-flex;
    height: var(--control-h-sm);
    align-items: center;
    gap: 5px;
    padding: 0 11px;
    border: var(--border-w) solid var(--button-outline);
    border-radius: var(--radius-button-sm);
    background: var(--button-surface);
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-decoration: none;
    white-space: nowrap;
    transition-property: background-color, border-color, box-shadow, transform;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.about-page__secondary-link:hover {
    background: var(--bg-hover);
    box-shadow: var(--button-secondary-shadow-hover);
}

.about-page__secondary-link:active {
    transform: scale(0.985);
}

.about-page__env {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px 0 16px;
}

.about-page__env-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
}

.about-page__env-title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
}

.about-page__facts {
    display: grid;
    margin: 0;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px 16px;
}

.about-page__fact {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 2px;
}

.about-page__fact-label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
}

.about-page__fact-value {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    user-select: text;
}

.about-page__copy-fallback {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

.about-page__copy-fallback-hint {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
}

.about-page__copy-fallback-code {
    margin: 0;
    overflow-x: auto;
    color: var(--text-main);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    line-height: 1.5;
    user-select: text;
    white-space: pre-wrap;
}

/* 同格叠放：切换文字与图标时按钮宽度恒定不抖动 */
.about-page__swap {
    display: inline-grid;
    align-items: center;
    justify-items: center;
}

.about-page__swap > span {
    grid-area: 1 / 1;
}

.about-page__swap-item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.about-page__swap-hidden {
    visibility: hidden;
}

.about-page__inline-icon {
    width: 14px;
    height: 14px;
    flex: none;
}

.about-page__check-icon {
    color: var(--status-success);
}

/* ── 3. 开源与文档等高外链列表 ── */

.about-page__links {
    margin: 0;
    padding: 0;
    list-style: none;
}

.about-page__link-item + .about-page__link-item {
    border-top: 1px solid var(--divider);
}

.about-page__link-row {
    display: grid;
    height: 48px;
    align-items: center;
    grid-template-columns: 18px minmax(0, 1fr) auto 16px;
    gap: 12px;
    padding: 0 16px;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-decoration: none;
    transition-property: background-color, color;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.about-page__link-row:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.about-page__link-icon {
    width: 16px;
    height: 16px;
    color: var(--text-secondary);
}

.about-page__link-title {
    overflow: hidden;
    font-weight: var(--weight-medium);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.about-page__link-meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    white-space: nowrap;
}

.about-page__link-arrow {
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition-property: color, transform;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.about-page__link-row:hover .about-page__link-arrow {
    color: var(--text-main);
    transform: translate(1px, -1px);
}

@media (prefers-reduced-motion: reduce) {
    .about-page__link-row:hover .about-page__link-arrow,
    .about-page__github-cta:active,
    .about-page__secondary-link:active {
        transform: none;
    }
}

/* ── 4. 版权尾注与容器响应式 ── */

.about-page__colophon {
    margin: 20px 0 0;
    padding: 0 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.6;
    user-select: text;
}

.about-page__brand-link {
    border-radius: var(--radius-inline);
    color: var(--text-secondary);
    text-decoration: underline;
    text-underline-offset: 2px;
    transition-property: color;
    transition-duration: var(--motion-fast);
    transition-timing-function: var(--ease-layout);
}

.about-page__brand-link:hover {
    color: var(--text-main);
}

.about-page__sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

/* SettingsGroup 自身声明了 container-type: inline-size，内部直接按卡片宽度自适应收敛 */
@container (max-width: 560px) {
    .about-page__facts {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

@container (max-width: 420px) {
    .about-page__imprint {
        padding: 18px 16px 16px;
    }

    .about-page__divider {
        margin: 0 16px;
    }

    .about-page__github-bar {
        padding: 14px 16px;
    }

    .about-page__github-cta {
        width: 100%;
    }

    .about-page__link-meta {
        display: none;
    }

    .about-page__link-row {
        grid-template-columns: 18px minmax(0, 1fr) 16px;
    }
}

@container (max-width: 320px) {
    .about-page__facts {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
