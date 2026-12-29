<script setup lang="ts">
/**
 * 管理面板的“Agent 的报告”页（w00053 t11 S3；`site.feedback` 输出 24、22）：上面一条带，左边是按工具汇总的份数，右边是报告与反馈两张表的
 * 用量；下面是通用表格，工具条左边是筛选（工具、应用版本是输入框，服务端日是一对日期），右边是“导出”与“删除符合筛选的报告”。
 * 点一行（或键盘到简述按钮上回车）打开只读详情对话框，查看 `issue` 完整原文与完整环境，可复制 Markdown 摘要、复制原始 JSON 或删除。
 *
 * 汇总带：按份数倒序最多写前 `TOOL_CHIPS_MAX` 个工具，其余折成一格“其余 N 个”（份数的合计放在它的 `title` 里）；刚好比上限多一个时
 * 不折，因为折起来占的位置与它自己一样。汇总跟着当前筛选走（接口收同样的四项），份数才与表格的总数对得上。
 *
 * 日期按服务端日（UTC）输入与显示：值就是 `YYYY-MM-DD` 字符串，原样写进地址与请求，不经 `Date`，所以与浏览器的时区无关。
 * 地址里放页码与四项筛选（`list-query.ts`）；工具与应用版本的输入停 300 毫秒才写进地址，日期选定就写。
 *
 * 导出按当前已生效的筛选调用 `GET reports/export` 拉取全部匹配项（受服务端上限截断），支持导出 Markdown 与 JSON 并触发浏览器下载；
 * 超过上限时在页头状态位给出截断提示。批量删除只在地址里已生效的筛选至少有一项时可用（输出 22）：看地址而不看输入框里正在打的字，
 * 两者在停顿的 300 毫秒里不一致。确认框里的份数与删除用的筛选都在点开那一刻取定，之后地址再怎么变，写在框里的与实际删的是同一份筛选；
 * 份数取表格当时的总数，所以写“大约”，实际删掉的以回答里的为准，显示在页名旁边。简述等文字都是服务端存下的原文，一律当纯文字显示（不用 `v-html`）。
 */

import {APP_VERSION_MAX_LENGTH, ISSUE_CATEGORIES, ISSUE_TOOL} from "@notnotype/nb-site-feedback-contract/constants";
import type {AdminReportItem, IssueCategory} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, DataTable, DateInput, DropdownMenu, IconButton, Input, Progress, Select} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, SelectOption, TableColumn} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, shallowRef, watch} from "vue";

import {useSite} from "../../context";
import type {Result} from "../../http/core";
import {failureText} from "../../http/failure-text";
import {createFeedbackAdminApi} from "../../http/feedback-admin";
import type {ReportSummaryQuery} from "../../http/feedback-admin";
import {locale} from "../../locale";
import {useAdminText} from "./text";
import AdminConfirmDialog from "./AdminConfirmDialog.vue";
import AdminListFrame from "./AdminListFrame.vue";
import {formatBytes} from "./format";
import {goneIsDone} from "./gone-is-done";
import {matching, memberOf, oneOf, searchText, withField} from "./list-query";
import type {ListSchema} from "./list-query";
import ReportDetailDialog from "./reports/ReportDetailDialog.vue";
import {exportFilename, formatReportsExportJson, formatReportsExportMarkdown} from "./reports/report-export";
import type {ReportExportFormat} from "./reports/report-export";
import {ADMIN_PAGE_SIZE, useAdminList, useListRoute, useTextFilter} from "./use-admin-list";
import {useLatestResult} from "./use-latest-result";

const ROUTE_NAME = "admin-reports";

/** 汇总带里最多写几个工具；更多的折成“其余 N 个”。 */
const TOOL_CHIPS_MAX = 8;

/** 用量到这个比例换警告色，满了换危险色。 */
const USAGE_WARNING_RATIO = 0.9;

/** 不筛类别时的取值（reka Select 不接受空串，写地址时它是缺省、不写）。 */
const ALL_CATEGORIES = "all";
const CATEGORY_VALUES = [ALL_CATEGORIES, ...ISSUE_CATEGORIES] as const;

type Field = "tool" | "category" | "appVersion" | "from" | "to";
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const SCHEMA: ListSchema<Field> = {
    tool: searchText(ISSUE_TOOL.maxLength),
    category: oneOf(CATEGORY_VALUES, ALL_CATEGORIES),
    appVersion: searchText(APP_VERSION_MAX_LENGTH),
    from: matching(DAY),
    to: matching(DAY),
};

/** 表格的一行：报告那一项加上最后一列的键（不对应字段）。 */
type ReportRow = AdminReportItem & {readonly actions?: undefined};

const {api, clock, downloadFile} = useSite();
const feedbackApi = createFeedbackAdminApi(api);
const t = useAdminText();
const port = useText();

const listRoute = useListRoute(SCHEMA, ROUTE_NAME);
const state = listRoute.state;
const pager = listRoute.pager();
const page = pager.page;

/** 地址里的筛选写成接口的查询项：没筛的项不写（空串或“全部类别”不发给接口）。 */
function filterOf(fields: Readonly<Record<Field, string>>): ReportSummaryQuery {
    const category = memberOf(CATEGORY_VALUES, fields.category, ALL_CATEGORIES);
    return {
        ...(fields.tool === "" ? {} : {tool: fields.tool}),
        ...(category === ALL_CATEGORIES ? {} : {category}),
        ...(fields.appVersion === "" ? {} : {appVersion: fields.appVersion}),
        ...(fields.from === "" ? {} : {from: fields.from}),
        ...(fields.to === "" ? {} : {to: fields.to}),
    };
}

const list = useAdminList<Field, ReportRow, never>({
    schema: SCHEMA,
    state: () => state.value,
    fetch: (current, anchor) => feedbackApi.listReports({page: String(current.page), pageSize: String(ADMIN_PAGE_SIZE), ...(anchor === undefined ? {} : {anchor}), ...filterOf(current.fields)}),
    onPastEnd: pager.pastEnd,
    owner: "feedback",
});

// ---- 汇总与用量 ----

/** 最近一次批量删除实际删掉的份数；换了筛选就收起。 */
const deletedCount = shallowRef<number>();

/** 最近一次导出的结果提示或失败原因；换了筛选就收起。 */
type ExportNotice = {readonly kind: "done" | "truncated" | "empty"; readonly text: string};
const exportNotice = shallowRef<ExportNotice>();
const exportError = shallowRef("");
const exporting = shallowRef(false);
let exportSeq = 0;

let summaryFilter: ReportSummaryQuery = {};
const summary = useLatestResult(() => feedbackApi.reportSummary(summaryFilter), "feedback");
const usage = useLatestResult(() => feedbackApi.usage(), "feedback");
void usage.reload();

const filterKey = computed(() => (state.value === undefined ? undefined : JSON.stringify(filterOf(state.value.fields))));
watch(
    filterKey,
    () => {
        const current = state.value;
        if (current === undefined) return;
        summaryFilter = filterOf(current.fields);
        // 换了筛选，上一次删除与导出的结果提示就与眼前的列表无关了。
        deletedCount.value = undefined;
        exportNotice.value = undefined;
        exportError.value = "";
        void summary.reload();
    },
    {immediate: true},
);

const numbers = computed(() => new Intl.NumberFormat(locale.value));

const chips = computed(() => {
    const tools = summary.value.value?.tools ?? [];
    if (tools.length <= TOOL_CHIPS_MAX + 1) return {shown: tools, restCount: 0, restTotal: 0};
    const rest = tools.slice(TOOL_CHIPS_MAX);
    return {shown: tools.slice(0, TOOL_CHIPS_MAX), restCount: rest.length, restTotal: rest.reduce((sum, item) => sum + item.count, 0)};
});

const USAGE_KINDS = ["issues", "messages"] as const;

/** 一张表的用量写成两条：份数与容量，各带占上限的比例。 */
function usageBars(kind: (typeof USAGE_KINDS)[number]): {key: "rows" | "bytes"; text: string; used: number; max: number; tone: "accent" | "warning" | "danger"}[] {
    const table = usage.value.value?.[kind];
    if (table === undefined) return [];
    const bar = (key: "rows" | "bytes", used: number, max: number, text: string) => {
        const ratio = max > 0 ? used / max : 0;
        return {key, text, used, max, tone: ratio >= 1 ? ("danger" as const) : ratio >= USAGE_WARNING_RATIO ? ("warning" as const) : ("accent" as const)};
    };
    return [
        bar("rows", table.rows, table.maxRows, t("admin.reports.usage.of", {used: numbers.value.format(table.rows), max: numbers.value.format(table.maxRows)})),
        bar("bytes", table.bytes, table.maxBytes, t("admin.reports.usage.of", {used: formatBytes(table.bytes, locale.value), max: formatBytes(table.maxBytes, locale.value)})),
    ];
}

// ---- 筛选 ----

const toolFilter = useTextFilter(listRoute, clock, "tool");
const versionFilter = useTextFilter(listRoute, clock, "appVersion");

const categoryFilter = computed(() => state.value?.fields.category ?? ALL_CATEGORIES);
const categoryOptions = computed<SelectOption[]>(() =>
    CATEGORY_VALUES.map((value) => ({value, label: t(`admin.reports.categories.${value}`)})),
);

function setCategory(value: string): void {
    const current = state.value;
    if (current === undefined || value === current.fields.category) return;
    void listRoute.go(withField(current, "category", value), "push");
}

function categoryLabel(category: IssueCategory): string {
    return t(`admin.reports.categories.${category}`);
}

/** 日期选定就写进地址；清掉一段时 `DateInput` 给 `null`，等于没筛这一项。 */
function setDay(name: "from" | "to", value: string | null): void {
    const current = state.value;
    const day = value ?? "";
    if (current === undefined || day === current.fields[name]) return;
    void listRoute.go(withField(current, name, day), "push");
}

const hasFilter = computed(() => state.value !== undefined && Object.keys(filterOf(state.value.fields)).length > 0);

// ---- 表格 ----

const columns = computed<TableColumn<ReportRow>[]>(() => [
    {key: "day", label: t("admin.reports.columns.day"), width: "104px"},
    {key: "category", label: t("admin.reports.columns.category"), width: "84px"},
    {key: "tool", label: t("admin.reports.columns.tool"), width: "156px"},
    {key: "issue", label: t("admin.reports.columns.issue")},
    {key: "profile", label: t("admin.reports.columns.profile"), width: "130px"},
    {key: "environment", label: t("admin.reports.columns.appVersion"), width: "112px"},
    {key: "actions", label: "", width: "44px", align: "right"},
]);

/** 环境里应用版本以外的几项，放在版本格的 `title` 里：行不因它变高。 */
function environmentText(report: AdminReportItem): string {
    const {channel, form, os, locale: language} = report.environment;
    return t("admin.reports.environment", {channel, form, os, locale: language});
}

// ---- 详情 ----

/** 打开时取定的那一份：列表之后重取、换页，详情里的内容不跟着变。 */
const detail = shallowRef<AdminReportItem>();
const detailOpen = shallowRef(false);

function openDetail(report: AdminReportItem): void {
    detail.value = report;
    detailOpen.value = true;
}

// ---- 导出 ----

const EXPORT_EMPTY_HINT_ID = "admin-reports-export-empty-hint";

const exportItems = computed<DropdownMenuItemData[]>(() => [
    {id: "markdown", label: t("admin.reports.export.markdown"), iconClass: "i-lucide-file-text"},
    {id: "json", label: t("admin.reports.export.json"), iconClass: "i-lucide-file-code"},
]);

/** 当前筛选命中的报告为空（或首次载入尚无数据）时不可导出。 */
const exportEmpty = computed(() => {
    const total = list.total.value;
    if (total !== undefined) return total === 0;
    return list.rows.value.length === 0;
});

const exportDisabled = computed(() => exporting.value || exportEmpty.value);
const exportDisabledReason = computed(() => (exportEmpty.value && !exporting.value ? t("admin.reports.export.emptyHint") : undefined));

async function runExport(format: ReportExportFormat): Promise<void> {
    const current = state.value;
    if (current === undefined || exporting.value) return;
    const filter = filterOf(current.fields);
    const startedFilterKey = filterKey.value;
    const seq = ++exportSeq;

    exporting.value = true;
    deletedCount.value = undefined;
    exportNotice.value = undefined;
    exportError.value = "";

    try {
        const result = await feedbackApi.exportReports(filter);
        if (seq !== exportSeq) return;
        if (!result.ok) {
            const failure = result.failure;
            if (failure.kind === "code" && failure.handled === true) return;
            if (filterKey.value === startedFilterKey) {
                exportError.value = t("admin.reports.export.failed", {reason: port.t(failureText("feedback", failure))});
            }
            return;
        }
        const {items, total, truncated, limit} = result.value;
        if (items.length === 0) {
            if (filterKey.value === startedFilterKey) {
                exportNotice.value = {kind: "empty", text: t("admin.reports.export.empty")};
            }
            return;
        }
        const nowMs = clock.now();
        const payload = {exportedAt: new Date(nowMs).toISOString(), filter, items, total, truncated, limit};
        const content = format === "json" ? formatReportsExportJson(payload) : formatReportsExportMarkdown(payload);
        const mime = format === "json" ? "application/json;charset=utf-8" : "text/markdown;charset=utf-8";
        downloadFile({filename: exportFilename(format, nowMs), content, mimeType: mime});
        if (filterKey.value === startedFilterKey) {
            exportNotice.value = truncated
                ? {kind: "truncated", text: t("admin.reports.export.truncated", {count: numbers.value.format(items.length), total: numbers.value.format(total)})}
                : {kind: "done", text: t("admin.reports.export.done", {count: numbers.value.format(items.length)})};
        }
    } finally {
        if (seq === exportSeq) exporting.value = false;
    }
}

function onExportSelect(id: string): void {
    if (id === "markdown" || id === "json") void runExport(id);
}

// ---- 删除 ----

/** 处置之后：表格、汇总与用量都变了。 */
function refreshAll(): void {
    void list.reload();
    void summary.reload();
    void usage.reload();
}

const deleteOpen = shallowRef(false);
const deleting = shallowRef<AdminReportItem>();

function openDelete(report: AdminReportItem): void {
    deleting.value = report;
    deleteOpen.value = true;
}

function openDeleteFromDetail(): void {
    const current = detail.value;
    if (current !== undefined) openDelete(current);
}

function onSingleDeleted(): void {
    if (deleting.value !== undefined && detail.value?.reportId === deleting.value.reportId) {
        detailOpen.value = false;
    }
    refreshAll();
}

const deleteRun = (): Promise<Result<unknown>> => {
    const report = deleting.value;
    return report === undefined ? Promise.resolve({ok: true, value: {}}) : feedbackApi.deleteReport(report.reportId).then(goneIsDone);
};

/** 点开批量删除那一刻取定的：删除用的筛选与写进确认框的份数。 */
const bulk = shallowRef<{readonly filter: ReportSummaryQuery; readonly count: number}>();
const bulkOpen = shallowRef(false);

function openBulk(): void {
    const current = state.value;
    if (current === undefined) return;
    bulk.value = {filter: filterOf(current.fields), count: list.total.value ?? 0};
    bulkOpen.value = true;
}

const bulkDescription = computed(() => {
    const current = bulk.value;
    if (current === undefined) return "";
    const {tool, category, appVersion, from, to} = current.filter;
    const parts = [
        ...(tool === undefined ? [] : [t("admin.reports.delete.parts.tool", {value: tool})]),
        ...(category === undefined ? [] : [t("admin.reports.delete.parts.category", {value: categoryLabel(category)})]),
        ...(appVersion === undefined ? [] : [t("admin.reports.delete.parts.appVersion", {value: appVersion})]),
        ...(from !== undefined && to !== undefined ? [t("admin.reports.delete.parts.dayBoth", {from, to})] : []),
        ...(from !== undefined && to === undefined ? [t("admin.reports.delete.parts.dayFrom", {from})] : []),
        ...(from === undefined && to !== undefined ? [t("admin.reports.delete.parts.dayTo", {to})] : []),
    ];
    return t("admin.reports.delete.description", {filters: parts.join(t("admin.reports.delete.parts.separator")), count: numbers.value.format(current.count)});
});

/** 照点开时取定的筛选删，回答里的份数留下来给页名旁的提示。 */
async function bulkRun(): Promise<Result<unknown>> {
    const current = bulk.value;
    if (current === undefined) return {ok: true, value: {}};
    const result = await feedbackApi.deleteReports(current.filter);
    if (result.ok) {
        exportNotice.value = undefined;
        exportError.value = "";
        deletedCount.value = result.value.deleted;
    }
    return result;
}
</script>

<template>
    <AdminListFrame :title="t('admin.reports.title')" page="admin-reports">
        <template #head>
            <!-- 实删份数与导出反馈：容器一直在，里面的字出现时读屏才会播报，且不推动下方布局。 -->
            <div class="reports-head-status">
                <span class="reports-deleted" role="status" :data-site-admin-reports-deleted="deletedCount">
                    <Transition name="reports-fade">
                        <span v-if="deletedCount !== undefined" class="reports-deleted__text admin-num">
                            <span class="i-lucide-circle-check" aria-hidden="true" />{{ t("admin.reports.delete.done", {count: numbers.format(deletedCount)}) }}
                        </span>
                    </Transition>
                </span>
                <span class="reports-export-status" role="status" :data-site-admin-reports-exported="exportNotice?.kind">
                    <Transition name="reports-fade">
                        <span
                            v-if="exportNotice !== undefined"
                            class="reports-export-status__text admin-num"
                            :class="{'is-warning': exportNotice.kind === 'truncated', 'is-muted': exportNotice.kind === 'empty'}"
                            :title="exportNotice.text"
                        >
                            <span
                                :class="exportNotice.kind === 'truncated' ? 'i-lucide-triangle-alert' : exportNotice.kind === 'empty' ? 'i-lucide-info' : 'i-lucide-circle-check'"
                                aria-hidden="true"
                            /><span class="reports-export-status__label">{{ exportNotice.text }}</span>
                        </span>
                    </Transition>
                </span>
                <span class="reports-export-error" role="alert" :data-site-admin-reports-export-error="exportError !== '' ? '' : undefined">
                    <Transition name="reports-fade">
                        <span v-if="exportError !== ''" class="reports-export-error__text">
                            <span class="i-lucide-circle-alert" aria-hidden="true" />{{ exportError }}
                        </span>
                    </Transition>
                </span>
            </div>
        </template>
        <template #band>
            <section class="reports-band">
                <div class="reports-band__tools" data-site-admin-reports-summary>
                    <span class="reports-band__label">{{ t("admin.reports.summary.label") }}</span>
                    <ul v-if="chips.shown.length > 0" class="reports-chips">
                        <li v-for="item in chips.shown" :key="item.tool" class="reports-chip" :data-tool="item.tool" :data-count="item.count">
                            <span class="reports-chip__tool" :title="item.tool">{{ item.tool }}</span>
                            <span class="reports-chip__count admin-num">{{ numbers.format(item.count) }}</span>
                        </li>
                        <li v-if="chips.restCount > 0" class="reports-chip reports-chip--rest" :title="t('admin.reports.summary.otherTitle', {count: numbers.format(chips.restTotal)})" data-site-admin-reports-summary-rest>
                            <span class="reports-chip__tool">{{ t("admin.reports.summary.other", {count: numbers.format(chips.restCount)}) }}</span>
                            <span class="reports-chip__count admin-num">{{ numbers.format(chips.restTotal) }}</span>
                        </li>
                    </ul>
                    <span v-else-if="summary.value.value !== undefined" class="admin-muted">{{ t("admin.reports.summary.empty") }}</span>
                    <span v-if="summary.error.value !== undefined" class="reports-band__failed" role="alert">
                        {{ t("admin.reports.summary.failed") }}：{{ summary.error.value }}
                        <Button variant="ghost" size="xs" @click="summary.reload()">{{ t("admin.reports.summary.retry") }}</Button>
                    </span>
                </div>
                <div class="reports-band__usage">
                    <span v-if="usage.error.value !== undefined" class="reports-band__failed" role="alert">
                        {{ t("admin.reports.usage.failed") }}：{{ usage.error.value }}
                        <Button variant="ghost" size="xs" @click="usage.reload()">{{ t("admin.reports.summary.retry") }}</Button>
                    </span>
                    <template v-else>
                        <div v-for="kind in USAGE_KINDS" :key="kind" class="reports-usage" :data-site-admin-usage="kind" :data-rows="usage.value.value?.[kind].rows" :data-bytes="usage.value.value?.[kind].bytes">
                            <span class="reports-usage__name">{{ t(`admin.reports.usage.${kind}`) }}</span>
                            <div v-for="bar in usageBars(kind)" :key="bar.key" class="reports-usage__bar">
                                <span class="reports-usage__label">{{ t(`admin.reports.usage.${bar.key}`) }}</span>
                                <Progress :model-value="bar.used" :max="bar.max" :tone="bar.tone" size="sm" :aria-label="`${t(`admin.reports.usage.${kind}`)} ${t(`admin.reports.usage.${bar.key}`)}`" />
                                <span class="reports-usage__value admin-num" :class="{'is-warning': bar.tone === 'warning', 'is-danger': bar.tone === 'danger'}">{{ bar.text }}</span>
                            </div>
                        </div>
                    </template>
                </div>
            </section>
        </template>
        <DataTable
            v-model:page="page"
            :columns="columns"
            :rows="list.rows.value"
            row-key="reportId"
            :total="list.total.value"
            :page-size="ADMIN_PAGE_SIZE"
            :loading="list.loading.value"
            :error="list.error.value"
            :empty-text="t('admin.reports.empty')"
            class="reports-list"
            data-site-admin-list="reports"
            @retry="list.reload()"
            @row-click="openDetail"
        >
            <template #filters>
                <div class="reports-filters" role="group" :aria-label="t('admin.reports.filters.label')">
                    <div class="reports-filters__category">
                        <Select
                            :model-value="categoryFilter"
                            :options="categoryOptions"
                            size="sm"
                            class="w-full"
                            :aria-label="t('admin.reports.filters.category')"
                            data-site-admin-filter-category
                            @update:model-value="setCategory"
                        />
                    </div>
                    <div class="reports-filters__text">
                        <Input
                            :model-value="toolFilter.input.value"
                            size="sm"
                            icon-class="i-lucide-wrench"
                            :placeholder="t('admin.reports.filters.tool')"
                            :aria-label="t('admin.reports.filters.tool')"
                            :maxlength="ISSUE_TOOL.maxLength"
                            data-site-admin-filter-tool
                            @update:model-value="toolFilter.onInput"
                            @keydown.enter="toolFilter.onEnter"
                        />
                    </div>
                    <div class="reports-filters__text">
                        <Input
                            :model-value="versionFilter.input.value"
                            size="sm"
                            icon-class="i-lucide-tag"
                            :placeholder="t('admin.reports.filters.appVersion')"
                            :aria-label="t('admin.reports.filters.appVersion')"
                            :maxlength="APP_VERSION_MAX_LENGTH"
                            data-site-admin-filter-app-version
                            @update:model-value="versionFilter.onInput"
                            @keydown.enter="versionFilter.onEnter"
                        />
                    </div>
                    <div class="reports-filters__days">
                        <span class="reports-filters__days-label">{{ t("admin.reports.filters.day") }}</span>
                        <DateInput size="sm" :model-value="state?.fields.from || null" :aria-label="t('admin.reports.filters.from')" data-site-admin-filter-from @update:model-value="setDay('from', $event)" />
                        <span class="admin-muted" aria-hidden="true">–</span>
                        <DateInput size="sm" :model-value="state?.fields.to || null" :aria-label="t('admin.reports.filters.to')" data-site-admin-filter-to @update:model-value="setDay('to', $event)" />
                    </div>
                </div>
            </template>
            <template #actions>
                <div class="reports-actions">
                    <span class="reports-export-wrap" :title="exportDisabledReason">
                        <DropdownMenu :items="exportItems" align="end" :disabled="exportDisabled" @select="onExportSelect">
                            <Button
                                variant="secondary"
                                size="sm"
                                icon-class="i-lucide-download"
                                :loading="exporting"
                                :disabled="exportDisabled"
                                :aria-describedby="exportDisabledReason !== undefined ? EXPORT_EMPTY_HINT_ID : undefined"
                                data-site-admin-reports-export
                            >{{ t("admin.reports.export.menu") }}</Button>
                        </DropdownMenu>
                        <span v-if="exportDisabledReason !== undefined" :id="EXPORT_EMPTY_HINT_ID" class="sr-only">{{ exportDisabledReason }}</span>
                    </span>
                    <Button variant="danger" size="sm" icon-class="i-lucide-trash-2" :disabled="!hasFilter" :title="hasFilter ? undefined : t('admin.reports.delete.needFilter')" data-site-admin-reports-delete @click="openBulk">
                        {{ t("admin.reports.delete.matching") }}
                    </Button>
                </div>
            </template>
            <template #cell-day="{row}"><span class="admin-num">{{ row.day }}</span></template>
            <template #cell-category="{row}">
                <span v-if="row.category != null" class="reports-cell" :data-site-admin-report-category="row.category">{{ categoryLabel(row.category) }}</span>
                <span v-else class="admin-muted" aria-hidden="true">—</span>
            </template>
            <template #cell-tool="{row}"><span class="reports-cell" :title="row.tool">{{ row.tool }}</span></template>
            <template #cell-issue="{row}">
                <!-- 简述是按钮：行本身不可聚焦，键盘靠它进详情。点它时不再让整行的点击打开第二次。 -->
                <div class="reports-issue-cell">
                    <code v-if="row.errorCode" class="reports-error-code" :title="row.errorCode" :data-site-admin-report-error-code="row.errorCode">{{ row.errorCode }}</code>
                    <button
                        type="button"
                        class="reports-issue reports-cell reports-cell--issue nb-ui-focus-ring"
                        :title="row.issue"
                        :data-site-admin-report="row.reportId"
                        @click.stop="openDetail(row)"
                    >{{ row.issue }}</button>
                </div>
            </template>
            <template #cell-profile="{row}"><span class="reports-cell admin-muted" :title="row.profile">{{ row.profile }}</span></template>
            <template #cell-environment="{row}"><span class="admin-num" :title="environmentText(row)">{{ row.environment.appVersion }}</span></template>
            <template #cell-actions="{row}">
                <IconButton size="xs" variant="danger" icon-class="i-lucide-trash-2" :title="t('admin.reports.deleteOne.menu')" :aria-label="t('admin.reports.deleteOne.menu')" :data-site-admin-report-delete="row.reportId" @click.stop="openDelete(row)" />
            </template>
        </DataTable>
        <ReportDetailDialog v-model:open="detailOpen" :report="detail" @delete="openDeleteFromDetail" />
        <AdminConfirmDialog
            v-model:open="deleteOpen"
            :title="t('admin.reports.deleteOne.title')"
            :description="deleting === undefined ? '' : t('admin.reports.deleteOne.description', {tool: deleting.tool, day: deleting.day})"
            :confirm-label="t('admin.reports.deleteOne.confirm')"
            danger
            owner="feedback"
            :run="deleteRun"
            @done="onSingleDeleted"
        />
        <AdminConfirmDialog
            v-model:open="bulkOpen"
            :title="t('admin.reports.delete.title')"
            :description="bulkDescription"
            :confirm-label="t('admin.reports.delete.confirm')"
            danger
            owner="feedback"
            :run="bulkRun"
            @done="refreshAll"
        />
    </AdminListFrame>
</template>

<style scoped>
.reports-head-status {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    min-height: 1lh;
}

.reports-deleted,
.reports-export-status,
.reports-export-error {
    display: inline-flex;
    align-items: center;
    min-width: 0;
}

.reports-deleted__text,
.reports-export-status__text,
.reports-export-error__text {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: min(520px, 65vw);
    font-size: var(--text-xs);
}

.reports-export-status__label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.reports-deleted__text,
.reports-export-status__text {
    color: var(--status-success);
}

.reports-export-status__text.is-warning {
    color: var(--status-warning);
}

.reports-export-status__text.is-muted {
    color: var(--text-muted);
}

.reports-export-error__text {
    color: var(--status-danger);
    user-select: text;
}

.reports-list :deep(tbody tr) {
    cursor: pointer;
}

.reports-actions {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.reports-export-wrap {
    display: inline-flex;
}

.reports-fade-enter-active,
.reports-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.reports-fade-enter-from,
.reports-fade-leave-to {
    opacity: 0;
}

.reports-band {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-4) var(--space-8);
    padding: var(--space-4) var(--space-5);
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.reports-band__tools {
    display: flex;
    flex: 1 1 360px;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.reports-band__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.reports-band__failed {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.reports-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}

.reports-chip {
    display: inline-flex;
    align-items: baseline;
    gap: var(--space-2);
    max-width: 220px;
    padding: 2px var(--space-3);
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    font-size: var(--text-xs);
}

.reports-chip__tool {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.reports-chip__count {
    color: var(--text-secondary);
}

.reports-chip--rest .reports-chip__tool {
    color: var(--text-secondary);
}

.reports-band__usage {
    display: flex;
    flex: 0 1 auto;
    flex-wrap: wrap;
    gap: var(--space-4) var(--space-8);
}

.reports-usage {
    display: grid;
    gap: var(--space-2);
    min-width: 220px;
}

.reports-usage__name {
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.reports-usage__bar {
    display: grid;
    grid-template-columns: 36px minmax(60px, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-xs);
}

.reports-usage__label {
    color: var(--text-muted);
}

.reports-usage__value {
    min-width: 88px;
    color: var(--text-secondary);
    text-align: right;
}

.reports-usage__value.is-warning {
    color: var(--status-warning);
}

.reports-usage__value.is-danger {
    color: var(--status-danger);
}

.reports-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.reports-filters__category {
    width: 132px;
}

.reports-filters__text {
    width: 160px;
}

.reports-filters__days {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.reports-filters__days-label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.reports-cell {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 简述最长 2000 个字（format: 2）：给一个上限宽度、超出用省略号，点开看全文；不用 `wrap`，免得行高不齐。 */
.reports-issue-cell {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    max-width: min(560px, 48vw);
    min-width: 0;
}

.reports-error-code {
    flex: none;
    max-width: 140px;
    overflow: hidden;
    padding: 1px var(--space-2);
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--status-danger) 10%, transparent);
    color: var(--status-danger);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.reports-issue {
    flex: 1 1 auto;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-main);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: color var(--motion-fast);
}

.reports-issue:hover {
    color: var(--accent-text);
}
</style>
