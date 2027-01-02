<script setup lang="ts">
/**
 * 单条 Agent 报告的全文详情对话框（`site.feedback` 输出 24）：对照同站 `MessagesPage.vue` 的“点一份看全文”交互，
 * 完整展示报告元信息与 `issue` 原文（纯文本、保留换行与长词折行，不做任何 HTML/Markdown 渲染），并提供复制 Markdown 摘要、
 * 复制原始 JSON 与删除此报告操作。
 *
 * 复制反馈：按钮图标原地切换为勾选标记（同宽图标不改变按钮尺寸），“简述原文”标题行右端就地显示轻量状态字（宽屏与 390px
 * 窄屏皆可见、不挤动布局），读屏由常驻挂载的 `sr-only` `role="status"` 播报一次；复制失败经 `ModalDialog` 的 `:status`
 * 以错误态显示；不抢焦点。
 */

import type {AdminReportItem} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, shallowRef, watch} from "vue";

import {useSite} from "../../../context";
import {useAdminText} from "../text";
import {formatReportJson, formatReportMarkdown} from "./report-export";

/** 复制成功的图标与状态提示停留时长（毫秒）。 */
const COPIED_NOTICE_MS = 2000;

const props = defineProps<{
    open: boolean;
    report: AdminReportItem | undefined;
}>();

const emit = defineEmits<{
    (event: "update:open", value: boolean): void;
    (event: "delete"): void;
}>();

const {clock} = useSite();
const t = useAdminText();

type CopyKind = "markdown" | "json";
const copiedKind = shallowRef<CopyKind>();
const copyError = shallowRef("");
let resetTimer: (() => void) | undefined;

function clearCopyFeedback(): void {
    resetTimer?.();
    resetTimer = undefined;
    copiedKind.value = undefined;
    copyError.value = "";
}

watch(
    [() => props.open, () => props.report?.reportId],
    () => {
        clearCopyFeedback();
    },
);

onBeforeUnmount(clearCopyFeedback);

const KNOWN_CATEGORIES = ["tool", "ui", "cli", "provider", "canon", "plot", "agent", "doc", "other"] as const;
type KnownCategory = (typeof KNOWN_CATEGORIES)[number];
const KNOWN_CATEGORY_SET: ReadonlySet<string> = new Set(KNOWN_CATEGORIES);

function isKnownCategory(category: string): category is KnownCategory {
    return KNOWN_CATEGORY_SET.has(category);
}

function categoryLabel(category: string): string {
    return isKnownCategory(category) ? t(`admin.reports.categories.${category}`) : category;
}

function formatAge(ageSec: number): string {
    if (ageSec < 60) return t("admin.reports.detail.age.seconds", {count: ageSec});
    if (ageSec < 3600) return t("admin.reports.detail.age.minutes", {count: Math.floor(ageSec / 60)});
    return t("admin.reports.detail.age.hours", {count: Math.floor(ageSec / 3600)});
}

const metaItems = computed<Array<{label: string; value: string; mono?: boolean; num?: boolean; danger?: boolean}>>(() => {
    const item = props.report;
    if (item === undefined) return [];
    const {appVersion, channel, form, os, locale} = item.environment;
    return [
        {label: t("admin.reports.detail.fields.day"), value: item.day, num: true},
        ...(item.format === undefined ? [] : [{label: t("admin.reports.detail.fields.format"), value: t("admin.reports.detail.formatVersion", {version: item.format}), num: true}]),
        ...(item.category === undefined || item.category === null ? [] : [{label: t("admin.reports.detail.fields.category"), value: categoryLabel(item.category)}]),
        {label: t("admin.reports.detail.fields.tool"), value: item.tool, mono: true},
        ...(item.errorCode === undefined || item.errorCode === null || item.errorCode === "" ? [] : [{label: t("admin.reports.detail.fields.errorCode"), value: item.errorCode, mono: true, danger: true}]),
        {label: t("admin.reports.detail.fields.profile"), value: item.profile},
        {
            label: t("admin.reports.detail.fields.environment"),
            value: t("admin.reports.detail.environment", {version: appVersion, channel, form, os, locale}),
        },
        {label: t("admin.reports.detail.fields.reportId"), value: item.reportId, mono: true},
    ];
});

const hasSteps = computed(() => typeof props.report?.steps === "string" && props.report.steps !== "");
const hasExpected = computed(() => typeof props.report?.expected === "string" && props.report.expected !== "");
const recentErrors = computed(() => (Array.isArray(props.report?.recentErrors) ? props.report.recentErrors : []));

const copiedNotice = computed(() => {
    if (copiedKind.value === "markdown") return t("admin.reports.detail.copiedMarkdown");
    if (copiedKind.value === "json") return t("admin.reports.detail.copiedJson");
    return "";
});

async function copy(kind: CopyKind): Promise<void> {
    const item = props.report;
    if (item === undefined) return;
    const content = kind === "markdown" ? formatReportMarkdown(item) : formatReportJson(item);
    copyError.value = "";
    try {
        if (typeof navigator === "undefined" || navigator.clipboard === undefined) throw new Error("clipboard_unavailable");
        await navigator.clipboard.writeText(content);
        resetTimer?.();
        copiedKind.value = kind;
        resetTimer = clock.every(COPIED_NOTICE_MS, () => {
            resetTimer?.();
            resetTimer = undefined;
            copiedKind.value = undefined;
        });
    } catch {
        copiedKind.value = undefined;
        copyError.value = t("admin.reports.detail.copyFailed");
    }
}
</script>

<template>
    <!-- 挡页面：只看，只看一份 Agent 报告全文、没有输入（nb-ui `ModalDialog.md` 的“什么时候用”：只看一样东西的）。 -->
    <ModalDialog
        :open="props.open"
        :width="640"
        :title="props.report?.tool ?? ''"
        :status="copyError"
        initial-focus="[data-site-admin-report-detail-close]"
        data-site-admin-report-detail
        @update:open="emit('update:open', $event)"
    >
        <!-- 常驻读屏播报区：宽屏与 390px 窄屏均只播报一次，先于结果出现挂载。 -->
        <span class="sr-only" role="status">{{ copiedNotice }}</span>
        <dl class="reports-dl">
            <template v-for="entry in metaItems" :key="entry.label">
                <dt class="reports-dl__key">{{ entry.label }}</dt>
                <dd
                    class="reports-dl__value"
                    :class="{'admin-num': entry.num, 'reports-dl__value--mono': entry.mono, 'reports-dl__value--danger': entry.danger}"
                >{{ entry.value }}</dd>
            </template>
        </dl>
        <section class="reports-issue-section">
            <div class="reports-issue-section__head">
                <h3 class="reports-issue-section__label">{{ t("admin.reports.detail.fields.issue") }}</h3>
                <span v-if="copiedNotice !== ''" class="reports-issue-section__copied" aria-hidden="true">
                    <span class="i-lucide-check" aria-hidden="true" />{{ copiedNotice }}
                </span>
            </div>
            <div class="reports-issue-section__body" data-site-admin-report-issue>{{ props.report?.issue }}</div>
        </section>
        <section v-if="hasSteps" class="reports-issue-section" data-site-admin-report-steps>
            <h3 class="reports-issue-section__label reports-issue-section__label--block">{{ t("admin.reports.detail.fields.steps") }}</h3>
            <div class="reports-issue-section__body">{{ props.report?.steps }}</div>
        </section>
        <section v-if="hasExpected" class="reports-issue-section" data-site-admin-report-expected>
            <h3 class="reports-issue-section__label reports-issue-section__label--block">{{ t("admin.reports.detail.fields.expected") }}</h3>
            <div class="reports-issue-section__body">{{ props.report?.expected }}</div>
        </section>
        <section v-if="recentErrors.length > 0" class="reports-issue-section" data-site-admin-report-recent-errors>
            <h3 class="reports-issue-section__label reports-issue-section__label--block">{{ t("admin.reports.detail.fields.recentErrors") }}</h3>
            <ul class="reports-recent-list">
                <li v-for="(entry, index) in recentErrors" :key="`${entry.tool}-${entry.code}-${index}`" class="reports-recent-list__item">
                    <code class="reports-recent-list__tool">{{ entry.tool }}</code>
                    <code class="reports-recent-list__code">{{ entry.code }}</code>
                    <span class="reports-recent-list__age admin-num">{{ formatAge(entry.ageSec) }}</span>
                </li>
            </ul>
        </section>
        <template #footer-leading>
            <Button variant="danger" size="md" icon-class="i-lucide-trash-2" class="shrink-0" data-site-admin-report-detail-delete @click="emit('delete')">
                {{ t("admin.reports.detail.delete") }}
            </Button>
        </template>
        <template #footer="{cancel, fillsRow}">
            <div class="reports-detail-actions" :class="{'reports-detail-actions--narrow': fillsRow}">
                <Button
                    variant="secondary"
                    size="md"
                    :icon-class="copiedKind === 'markdown' ? 'i-lucide-check' : 'i-lucide-copy'"
                    data-site-admin-report-copy-markdown
                    @click="copy('markdown')"
                >{{ t("admin.reports.detail.copyMarkdown") }}</Button>
                <Button
                    variant="secondary"
                    size="md"
                    :icon-class="copiedKind === 'json' ? 'i-lucide-check' : 'i-lucide-braces'"
                    data-site-admin-report-copy-json
                    @click="copy('json')"
                >{{ t("admin.reports.detail.copyJson") }}</Button>
                <Button variant="primary" size="md" data-site-admin-report-detail-close @click="cancel">
                    {{ t("admin.reports.detail.close") }}
                </Button>
            </div>
        </template>
    </ModalDialog>
</template>

<style scoped>
.reports-dl {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-3) var(--space-5);
    margin: 0;
}

.reports-dl__key {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    user-select: none;
}

.reports-dl__value {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
    user-select: text;
}

.reports-dl__value--mono {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.reports-dl__value--danger {
    color: var(--status-danger);
}

.reports-issue-section {
    margin-top: var(--space-5);
    padding-top: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
}

.reports-issue-section__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 1lh;
    margin-bottom: var(--space-2);
}

.reports-issue-section__label {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    user-select: none;
}

.reports-issue-section__label--block {
    margin-bottom: var(--space-2);
}

.reports-recent-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}

.reports-recent-list__item {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    font-size: var(--text-xs);
    line-height: 1.5;
    user-select: text;
}

.reports-recent-list__tool {
    color: var(--text-main);
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
}

.reports-recent-list__code {
    padding: 1px var(--space-2);
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
    color: var(--status-danger);
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
}

.reports-recent-list__age {
    color: var(--text-muted);
}

.reports-issue-section__copied {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--status-success);
    font-size: var(--text-xs);
    user-select: none;
}

.reports-issue-section__body {
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: 1.65;
    overflow-wrap: anywhere;
    word-break: break-word;
    user-select: text;
    white-space: pre-wrap;
}

.reports-detail-actions {
    display: flex;
    flex: 0 0 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2) var(--space-3);
}

/* 390px 窄屏时 DialogSurface 会把页脚设为 flex-wrap + rowGap: 0；动作组独占下一行并留足上间距，避免与左缘删除按钮贴死。 */
.reports-detail-actions--narrow {
    flex: 1 0 100%;
    margin-top: var(--space-3);
}
</style>
