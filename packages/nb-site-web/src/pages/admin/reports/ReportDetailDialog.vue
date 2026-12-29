<script setup lang="ts">
/**
 * 单条 Agent 报告的全文详情对话框（`site.feedback` 输出 24）：对照同站 `MessagesPage.vue` 的“点一份看全文”交互，
 * 完整展示报告元信息与 `issue` 原文（纯文本、保留换行与长词折行，不做任何 HTML/Markdown 渲染），并提供复制 Markdown 摘要、
 * 复制原始 JSON 与删除此报告操作。
 *
 * 复制反馈：按钮图标原地切换为勾选标记（同宽图标不改变按钮尺寸），同时经 `ModalDialog` 的 `#status` 播报结果，
 * 复制失败经 `:status` 属性以错误态显示；不抢焦点，不改变对话框版式。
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

const metaItems = computed<Array<{label: string; value: string; mono?: boolean; num?: boolean}>>(() => {
    const item = props.report;
    if (item === undefined) return [];
    const {appVersion, channel, form, os, locale} = item.environment;
    return [
        {label: t("admin.reports.detail.fields.day"), value: item.day, num: true},
        {label: t("admin.reports.detail.fields.tool"), value: item.tool},
        {label: t("admin.reports.detail.fields.profile"), value: item.profile},
        {
            label: t("admin.reports.detail.fields.environment"),
            value: t("admin.reports.detail.environment", {version: appVersion, channel, form, os, locale}),
        },
        {label: t("admin.reports.detail.fields.reportId"), value: item.reportId, mono: true},
    ];
});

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
        data-site-admin-report-detail
        @update:open="emit('update:open', $event)"
    >
        <dl class="reports-dl">
            <template v-for="entry in metaItems" :key="entry.label">
                <dt class="reports-dl__key">{{ entry.label }}</dt>
                <dd class="reports-dl__value" :class="{'admin-num': entry.num, 'reports-dl__value--mono': entry.mono}">{{ entry.value }}</dd>
            </template>
        </dl>
        <section class="reports-issue-section">
            <h3 class="reports-issue-section__label">{{ t("admin.reports.detail.fields.issue") }}</h3>
            <div class="reports-issue-section__body" data-site-admin-report-issue>{{ props.report?.issue }}</div>
        </section>
        <template #status>{{ copiedNotice }}</template>
        <template #footer-leading>
            <Button variant="danger" size="md" icon-class="i-lucide-trash-2" data-site-admin-report-detail-delete @click="emit('delete')">
                {{ t("admin.reports.detail.delete") }}
            </Button>
        </template>
        <template #footer="{cancel}">
            <div class="reports-detail-actions">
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

.reports-issue-section {
    margin-top: var(--space-5);
    padding-top: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
}

.reports-issue-section__label {
    margin: 0 0 var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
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
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}
</style>
