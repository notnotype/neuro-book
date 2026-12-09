<script setup lang="ts">
/**
 * 安装、升级、降级、换来源的确认框（同名 .md 的“确认框”），一键更新与“全部更新”停下时也用它。
 *
 * - 写明装的是哪个插件、哪个版本、谁发布、从哪来、仓库在哪、带了什么，以及需要留意的变化；来源是市场时来源一行写“官方市场”或
 *   “第三方市场”加市场名，市场自称的发布者与清单的发布者不同时另写一句（谁说的要分清）；是哪几件由与命令行共用的
 *   `remindersOf` 判断，这里只管措辞；
 * - 关闭期间保留上一次的预览：淡出动画里正文不会先变空；
 * - 提交由页面做：页面把安装函数作为 `run` 交进来，框在里面等结果、失败原因由 `AlertDialog` 写在正文里；“全部更新”停下时
 *   页面把进度写进 `pauseNote`。
 */
import {AlertDialog} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {remindersOf} from "nbook/plugin-platform/shared/update-reminders";

import type {BlockedPlugin, InstallPreview} from "../../shared/contracts";
import {contributionsText, marketOriginText, originText, repositoryDisplay, safeRepositoryUrl} from "../plugin-status";
import {usePluginsText} from "../text";
import type {PluginsTextKey} from "../text";

const props = withDefaults(defineProps<{
    open: boolean;
    preview: InstallPreview | null;
    /** 确认后做的事：成功交回 `null`（框关闭），失败交回原因（写在框里、框不关）。契约同 `AlertDialog` 的 `run`。 */
    run: () => Promise<string | null>;
    /** “全部更新”停在这个插件时的进度说明；空则不写，写在正文末尾。 */
    pauseNote?: string;
    /** 拖入的文件夹或插件包的名字与大小，写在来源一行下面；路径安装与远程来源为空。 */
    sourceNote?: string;
    /** `stage` 解析来源时的一句话（例如本机路径盖住了 `o/r` 的写法），写在来源一行下面；任何来源都可能有。 */
    hint?: string;
    join: (parts: ReadonlyArray<string>) => string;
}>(), {pauseNote: "", sourceNote: "", hint: ""});

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "closed"): void;
}>();

const text = usePluginsText();

const PREVIEW_KEYS: Readonly<Record<InstallPreview["relation"], {readonly title: PluginsTextKey; readonly confirm: PluginsTextKey}>> = {
    "install": {title: "preview.install.title", confirm: "preview.install.confirm"},
    "upgrade": {title: "preview.upgrade.title", confirm: "preview.upgrade.confirm"},
    "downgrade": {title: "preview.downgrade.title", confirm: "preview.downgrade.confirm"},
    "same-content": {title: "preview.sameContent.title", confirm: "preview.sameContent.confirm"},
};

const BLOCKED_KEYS: Readonly<Record<BlockedPlugin["reason"], PluginsTextKey>> = {
    "version-mismatch": "preview.blockedReasons.version-mismatch",
    "missing-service": "preview.blockedReasons.missing-service",
    "dependency-cycle": "preview.blockedReasons.dependency-cycle",
    "provider-blocked": "preview.blockedReasons.provider-blocked",
};

const cached = ref<InstallPreview | null>(props.preview);
watch(() => props.preview, (next) => {
    if (next !== null) cached.value = next;
}, {immediate: true});
const shown = computed(() => props.preview ?? cached.value);
const keys = computed(() => PREVIEW_KEYS[shown.value?.relation ?? "install"]);
const versionLabel = computed(() => {
    const item = shown.value;
    if (item === null) return "";
    return item.installed === null || item.relation === "same-content" ? item.version : `${item.installed} → ${item.version}`;
});
/** 来源一行：市场来源写市场（写法与详情的来源一行同一个函数 `marketOriginText`），其余来源写来源本身。 */
const originLine = computed(() => {
    const item = shown.value;
    if (item === null) return "";
    if (item.market === undefined || item.origin.kind !== "market") return originText(text, item.origin);
    return marketOriginText(text, item.market);
});
const reminders = computed(() => (shown.value === null ? null : remindersOf(shown.value)));
const repositoryLink = computed(() => (shown.value?.repository == null ? null : safeRepositoryUrl(shown.value.repository)));
const hasWarnings = computed(() => {
    const item = shown.value;
    const found = reminders.value;
    if (item === null || found === null) return false;
    return item.relation === "downgrade" || found.sourceChanged || found.modified || found.repositoryChanged || found.addedServerCode || found.addedAgentTools > 0 || found.blocked > 0 || item.unchecked.length > 0;
});

/** 仓库地址变了的一句：写出原地址与新地址；服务端没给原地址（老服务端）时只说“不同”。 */
const repositoryChangedText = computed(() => {
    const item = shown.value;
    if (item?.previousRepository == null) return text("confirm.repositoryChanged");
    const from = repositoryDisplay(item.previousRepository);
    return item.repository == null ? text("confirm.repositoryRemoved", {from}) : text("confirm.repositoryChangedFrom", {from, to: repositoryDisplay(item.repository)});
});

/** 升级确认框里一条受阻的插件：版本不符时写出它要求的范围。 */
const blockedLine = (item: BlockedPlugin): string => text(BLOCKED_KEYS[item.reason], {plugin: item.plugin, entries: props.join(item.entries), range: item.range ?? "", service: item.service ?? ""});
</script>

<template>
    <!--
        安装或升级完全受信任的第三方插件（可执行任意本机代码）前的确认，确认后在框里等结果：规范要求这类确认用 AlertDialog 加 run，
        不用 ModalDialog 加 busy 另起一套。没有选 ModalDialog 的理由是“成功后在同一个框里换内容”不成立：成功即关框，“全部更新”
        的下一个插件在这个框收起之后重新打开（PluginsPage 的 onConfirmClosed），不在框里换。装了还能卸载，所以确认按钮是主按钮样式（neutral）。
    -->
    <AlertDialog
        :open="open"
        :title="text(keys.title)"
        :confirm-label="text(keys.confirm)"
        :cancel-label="text('dialog.cancel')"
        tone="neutral"
        :run="run"
        data-plugin-confirm-dialog
        @update:open="(value: boolean) => emit('update:open', value)"
        @closed="emit('closed')"
    >
        <template #description>
            <div v-if="shown !== null && reminders !== null" class="confirm-body">
                <div class="confirm-identity" data-plugin-confirm-publisher>
                    <div class="confirm-identity__main">
                        <span class="confirm-identity__name">{{ shown.displayName ?? shown.id }}</span>
                        <span class="confirm-identity__version" data-plugin-confirm-version>{{ versionLabel }}</span>
                    </div>
                    <p class="confirm-identity__sub">
                        <span class="confirm-identity__id">{{ shown.id }}</span>
                        <span class="confirm-sep" aria-hidden="true">·</span>
                        <span>{{ text("confirm.publisher", {publisher: shown.publisher}) }}</span>
                        <template v-if="shown.market?.marketPublisher !== undefined">
                            <span class="confirm-sep" aria-hidden="true">·</span>
                            <span class="confirm-identity__mismatch" data-plugin-confirm-market-publisher>{{ text("confirm.marketPublisher", {publisher: shown.market.marketPublisher}) }}</span>
                        </template>
                    </p>
                </div>

                <dl class="confirm-meta">
                    <div class="confirm-meta__row" data-plugin-confirm-origin :data-plugin-confirm-origin-kind="shown.origin.kind">
                        <dt class="confirm-meta__label">{{ text("confirm.originLabel") }}</dt>
                        <dd class="confirm-meta__value">
                            <span class="select-text" :data-plugin-confirm-market="shown.market === undefined ? undefined : shown.market.official ? 'official' : 'third-party'">{{ originLine }}</span>
                            <span v-if="sourceNote !== ''" class="confirm-meta__sub" data-plugin-preview-source>{{ sourceNote }}</span>
                            <span v-if="hint !== ''" class="confirm-meta__sub" data-plugin-confirm-hint>{{ hint }}</span>
                        </dd>
                    </div>

                    <div v-if="shown.repository" class="confirm-meta__row" data-plugin-confirm-repository>
                        <dt class="confirm-meta__label">{{ text("confirm.repositoryLabel") }}</dt>
                        <dd class="confirm-meta__value">
                            <a v-if="repositoryLink !== null" class="confirm-link select-text" :href="repositoryLink" target="_blank" rel="noopener noreferrer">
                                <span>{{ repositoryDisplay(shown.repository) }}</span>
                                <span class="i-lucide-external-link confirm-link__icon" aria-hidden="true" />
                            </a>
                            <span v-else class="select-text">{{ shown.repository }}</span>
                        </dd>
                    </div>

                    <div class="confirm-meta__row" data-plugin-confirm-contributes>
                        <dt class="confirm-meta__label">{{ text("confirm.contributesLabel") }}</dt>
                        <dd class="confirm-meta__value">{{ contributionsText(text, shown.contributes, join) }}</dd>
                    </div>
                </dl>

                <p v-if="shown.relation === 'same-content'" class="confirm-note">{{ text("confirm.sameContent") }}</p>

                <div v-if="hasWarnings" class="confirm-warnings" role="region" :aria-label="text('confirm.warningsLabel')">
                    <p v-if="shown.relation === 'downgrade'" class="confirm-warning-line" data-plugin-confirm-downgrade>
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span>{{ text("preview.downgradeWarning") }}</span>
                    </p>
                    <p v-if="reminders.sourceChanged && shown.originFrom !== null" class="confirm-warning-line" data-plugin-confirm-origin-changed>
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span class="select-text">{{ text("confirm.originChanged", {from: originText(text, shown.originFrom), to: originText(text, shown.origin)}) }}</span>
                    </p>
                    <p v-if="reminders.modified" class="confirm-warning-line" data-plugin-confirm-modified>
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span>{{ text("confirm.modified") }}</span>
                    </p>
                    <p v-if="reminders.repositoryChanged" class="confirm-warning-line" data-plugin-confirm-repository-changed>
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span class="select-text">{{ repositoryChangedText }}</span>
                    </p>
                    <p v-if="reminders.addedServerCode" class="confirm-warning-line" data-plugin-confirm-added="server">
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span>{{ text("confirm.addedServer") }}</span>
                    </p>
                    <p v-if="reminders.addedAgentTools > 0" class="confirm-warning-line" data-plugin-confirm-added="tools">
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span>{{ text("confirm.addedTools", {count: reminders.addedAgentTools}) }}</span>
                    </p>

                    <div v-if="shown.blocked.length > 0" class="confirm-blocked" data-plugin-preview-blocked>
                        <p class="confirm-warning-line">
                            <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                            <span>{{ text("preview.blockedTitle") }}</span>
                        </p>
                        <ul class="confirm-blocked__list">
                            <li v-for="item in shown.blocked" :key="`${item.plugin} ${item.reason} ${item.range ?? item.service ?? ''}`" :data-plugin-preview-blocked-item="item.plugin">{{ blockedLine(item) }}</li>
                        </ul>
                    </div>

                    <p v-if="shown.unchecked.length > 0" class="confirm-warning-line" data-plugin-preview-unchecked>
                        <span class="i-lucide-triangle-alert confirm-warning-line__icon" aria-hidden="true" />
                        <span>{{ text("preview.unchecked", {plugins: join(shown.unchecked)}) }}</span>
                    </p>
                </div>

                <p class="confirm-trust">
                    <span class="i-lucide-shield-alert confirm-trust__icon" aria-hidden="true" />
                    <span>{{ text("preview.trust") }}</span>
                </p>

                <p v-if="pauseNote" class="confirm-pause" data-plugin-confirm-pause>{{ pauseNote }}</p>
            </div>
        </template>
    </AlertDialog>
</template>

<style scoped>
.confirm-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    max-width: 34em;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-main);
}

.confirm-identity {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.confirm-identity__main {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
}

.confirm-identity__name {
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.confirm-identity__version {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.confirm-identity__sub {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.confirm-identity__id {
    user-select: text;
    font-family: var(--font-mono);
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.confirm-identity__mismatch {
    color: var(--status-warning);
}

.confirm-sep {
    color: var(--text-muted);
}

.confirm-meta {
    display: flex;
    flex-direction: column;
    margin: 0;
    border-top: var(--border-w) solid var(--divider);
    border-bottom: var(--border-w) solid var(--divider);
}

.confirm-meta__row {
    display: grid;
    grid-template-columns: 5.5em minmax(0, 1fr);
    gap: var(--space-3);
    align-items: baseline;
    padding: var(--space-3) 0;
}

.confirm-meta__row + .confirm-meta__row {
    border-top: var(--border-w) solid var(--divider);
}

.confirm-meta__label {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    user-select: none;
}

.confirm-meta__value {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.confirm-link {
    display: inline-flex;
    gap: var(--space-1);
    align-items: center;
    max-width: 100%;
    color: var(--accent-text);
    text-decoration: none;
    border-radius: 3px;
    transition: color var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.confirm-link:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
}

.confirm-link:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
}

.confirm-link__icon {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    opacity: 0.8;
}

.confirm-meta__sub {
    display: block;
    margin-top: var(--space-1);
    color: var(--text-muted);
    user-select: text;
}

.confirm-note {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.confirm-warnings {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-bottom: var(--space-4);
    border-bottom: var(--border-w) solid var(--divider);
}

.confirm-warning-line {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-warning);
    overflow-wrap: anywhere;
}

.confirm-warning-line__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: calc((1lh - 14px) / 2);
}

.confirm-blocked {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.confirm-blocked__list {
    margin: 0;
    padding-left: var(--space-6);
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.confirm-trust {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.confirm-trust__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    margin-top: calc((1lh - 14px) / 2);
    color: var(--text-muted);
}

.confirm-pause {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
</style>
