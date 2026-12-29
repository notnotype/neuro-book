<script setup lang="ts">
/**
 * 管理面板的“用户反馈”页（w00053 t11 S3；`site.feedback` 输出 23、25）：通用表格，工具条左边是筛选（类别、只看未读、服务端日一对日期），
 * 右边按联系方式搜；点一行（或键盘到标题按钮上回车）打开详情对话框，看全文、自动标已读，能标回未读、能删除。
 *
 * 地址里放页码与五项筛选（`list-query.ts`）；联系方式的输入停 300 毫秒才写进地址，别的选定就写。日期按服务端日（UTC）输入与显示，
 * 值是 `YYYY-MM-DD` 字符串，原样写进地址与请求，与浏览器的时区无关。
 *
 * 已读的显示：详情里标已读、标回未读之后，表里这一行的标记立刻变，不重取列表（`rows` 一换成新数组表格就回顶，管理员翻到第 18 行
 * 点开又关上不该被甩回顶上）。这份“已读覆盖”按反馈编号记在 `readOverride` 里，新的一批行到了就清掉，以服务端的为准；
 * 勾着“只看未读”时标已读的那一行也留在表里，直到下一次取数。已读的反馈打开时不再调接口。
 *
 * 详情用只读的模态对话框：只看一份东西，没有输入。正文、标题与联系方式是用户写的原文，一律当纯文字显示（不用 `v-html`），正文保留换行。
 * 反馈是另一个管理员也可能刚删掉的：标已读时回 `not_found` 就关掉详情、重取列表，不写失败文案（反馈模块的 `not_found` 文案说的是问卷）。
 */

import {MESSAGE_CATEGORIES, MESSAGE_CONTACT} from "@notnotype/nb-site-feedback-contract/constants";
import type {AdminMessageItem} from "@notnotype/nb-site-feedback-contract/constants";
import {Badge, Button, DataTable, DateInput, FilterBar, Input, ModalDialog, Switch} from "@notnotype/nb-ui/components";
import type {FilterBarOption, FilterBarValue, TableColumn} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, shallowRef, watch} from "vue";

import {useSite} from "../../context";
import {failureText} from "../../http/failure-text";
import type {Result} from "../../http/core";
import {createFeedbackAdminApi} from "../../http/feedback-admin";
import {locale} from "../../locale";
import {useAdminText} from "./text";
import AdminConfirmDialog from "./AdminConfirmDialog.vue";
import AdminListFrame from "./AdminListFrame.vue";
import {goneIsDone} from "./gone-is-done";
import {matching, oneOf, searchText, withField} from "./list-query";
import type {ListSchema} from "./list-query";
import {ADMIN_PAGE_SIZE, useAdminList, useListRoute, useTextFilter} from "./use-admin-list";

const ROUTE_NAME = "admin-messages";

const CATEGORY_FILTERS = ["all", ...MESSAGE_CATEGORIES] as const;

type Field = "category" | "unread" | "from" | "to" | "contact";
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const SCHEMA: ListSchema<Field> = {
    category: oneOf(CATEGORY_FILTERS, "all"),
    unread: oneOf(["", "true"], ""),
    from: matching(DAY),
    to: matching(DAY),
    contact: searchText(MESSAGE_CONTACT.maxLength),
};

const {api, clock} = useSite();
const feedbackApi = createFeedbackAdminApi(api);
const t = useAdminText();
const port = useText();

const listRoute = useListRoute(SCHEMA, ROUTE_NAME);
const state = listRoute.state;
const pager = listRoute.pager();
const page = pager.page;

const list = useAdminList<Field, AdminMessageItem, never>({
    schema: SCHEMA,
    state: () => state.value,
    fetch: (current, anchor) => {
        const {category, unread, from, to, contact} = current.fields;
        const only = MESSAGE_CATEGORIES.find((candidate) => candidate === category);
        return feedbackApi.listMessages({
            page: String(current.page),
            pageSize: String(ADMIN_PAGE_SIZE),
            ...(anchor === undefined ? {} : {anchor}),
            ...(only === undefined ? {} : {category: only}),
            ...(from === "" ? {} : {from}),
            ...(to === "" ? {} : {to}),
            ...(contact === "" ? {} : {contact}),
            ...(unread === "true" ? {unread: "true" as const} : {}),
        });
    },
    onPastEnd: pager.pastEnd,
    owner: "feedback",
});

// ---- 筛选 ----

const CATEGORY_ICONS: Readonly<Record<(typeof CATEGORY_FILTERS)[number], string>> = {
    all: "i-lucide-layers",
    problem: "i-lucide-bug",
    suggestion: "i-lucide-lightbulb",
    other: "i-lucide-message-square",
};

const categoryOptions = computed<FilterBarOption[]>(() => CATEGORY_FILTERS.map((value) => ({value, label: t(`admin.messages.categories.${value}`), iconClass: CATEGORY_ICONS[value]})));

function setCategory(value: FilterBarValue): void {
    const current = state.value;
    if (current === undefined || typeof value !== "string" || value === current.fields.category) return;
    void listRoute.go(withField(current, "category", value), "push");
}

function setUnread(value: boolean): void {
    const current = state.value;
    const next = value ? "true" : "";
    if (current === undefined || next === current.fields.unread) return;
    void listRoute.go(withField(current, "unread", next), "push");
}

/** 日期选定就写进地址；清掉一段时 `DateInput` 给 `null`，等于没筛这一项。 */
function setDay(name: "from" | "to", value: string | null): void {
    const current = state.value;
    const day = value ?? "";
    if (current === undefined || day === current.fields[name]) return;
    void listRoute.go(withField(current, name, day), "push");
}

const contactFilter = useTextFilter(listRoute, clock, "contact");

// ---- 表格与已读的显示 ----

const readOverride = shallowRef<ReadonlyMap<string, boolean>>(new Map());
watch(list.rows, () => {
    readOverride.value = new Map();
});

function isRead(item: AdminMessageItem): boolean {
    return readOverride.value.get(item.messageId) ?? item.read;
}

function setReadDisplay(messageId: string, read: boolean): void {
    readOverride.value = new Map(readOverride.value).set(messageId, read);
}

const columns = computed<TableColumn<AdminMessageItem>[]>(() => [
    {key: "day", label: t("admin.messages.columns.day"), width: "110px"},
    {key: "category", label: t("admin.messages.columns.category"), width: "80px"},
    {key: "title", label: t("admin.messages.columns.title")},
    {key: "contact", label: t("admin.messages.columns.contact"), width: "220px"},
    {key: "read", label: t("admin.messages.columns.state"), width: "80px"},
]);

// ---- 详情 ----

/** 打开时取定的那一份：列表之后重取、换页，详情里的内容不跟着变。 */
const detail = shallowRef<AdminMessageItem>();
const detailOpen = shallowRef(false);
/** 详情页脚的状态行：标已读或标回未读失败的原因。 */
const detailStatus = shallowRef("");
const toggling = shallowRef(false);

function open(item: AdminMessageItem): void {
    detail.value = item;
    detailStatus.value = "";
    detailOpen.value = true;
    if (!isRead(item)) void setRead(item, true);
}

function closeDetail(): void {
    detailOpen.value = false;
}

/** 改已读：成功后表里这一行与详情里的按钮一起变；失败写在详情的状态行（详情还是这一份时）。 */
async function setRead(item: AdminMessageItem, read: boolean): Promise<void> {
    toggling.value = true;
    try {
        const result = await feedbackApi.patchMessage(item.messageId, {read});
        if (result.ok) {
            setReadDisplay(item.messageId, read);
            if (detail.value?.messageId === item.messageId) detailStatus.value = "";
            return;
        }
        const failure = result.failure;
        if (failure.kind === "code" && failure.handled === true) return;
        if (failure.kind === "code" && failure.code === "not_found") {
            if (detail.value?.messageId === item.messageId) closeDetail();
            void list.reload();
            return;
        }
        if (detail.value?.messageId === item.messageId) detailStatus.value = port.t(failureText("feedback", failure));
    } finally {
        toggling.value = false;
    }
}

function toggleRead(): void {
    const item = detail.value;
    if (item !== undefined) void setRead(item, !isRead(item));
}

const detailItems = computed<Array<{label: string; value: string; empty?: boolean}>>(() => {
    const item = detail.value;
    if (item === undefined) return [];
    const environment = item.environment;
    return [
        {label: t("admin.messages.detail.fields.category"), value: t(`admin.messages.categories.${item.category}`)},
        {label: t("admin.messages.detail.fields.day"), value: item.day},
        item.contact === null ? {label: t("admin.messages.detail.fields.contact"), value: t("admin.messages.noContact"), empty: true} : {label: t("admin.messages.detail.fields.contact"), value: item.contact},
        environment === null
            ? {label: t("admin.messages.detail.fields.environment"), value: t("admin.messages.detail.noEnvironment"), empty: true}
            : {
                  label: t("admin.messages.detail.fields.environment"),
                  value: t("admin.messages.detail.environment", {version: environment.appVersion, channel: environment.channel, form: environment.form, os: environment.os, locale: environment.locale}),
              },
    ];
});

// ---- 删除 ----

const deleteOpen = shallowRef(false);

const deleteRun = (): Promise<Result<unknown>> => {
    const item = detail.value;
    return item === undefined ? Promise.resolve({ok: true, value: {}}) : feedbackApi.deleteMessage(item.messageId).then(goneIsDone);
};

/** 删掉之后详情没有东西可看了：关掉，重取列表（总数与页数都可能变）。 */
function deleted(): void {
    closeDetail();
    void list.reload();
}
</script>

<template>
    <AdminListFrame :title="t('admin.messages.title')" page="admin-messages">
        <DataTable
            v-model:page="page"
            :columns="columns"
            :rows="list.rows.value"
            row-key="messageId"
            :total="list.total.value"
            :page-size="ADMIN_PAGE_SIZE"
            :loading="list.loading.value"
            :error="list.error.value"
            :empty-text="t('admin.messages.empty')"
            class="messages-list"
            data-site-admin-list="messages"
            @retry="list.reload()"
            @row-click="open"
        >
            <template #filters>
                <div class="messages-filters">
                    <div class="messages-filters__categories">
                        <FilterBar
                            size="sm"
                            :model-value="state?.fields.category ?? 'all'"
                            :options="categoryOptions"
                            :aria-label="t('admin.messages.filterLabel')"
                            data-site-admin-filter
                            @update:model-value="setCategory"
                        />
                    </div>
                    <Switch :model-value="state?.fields.unread === 'true'" size="sm" :label="t('admin.messages.unreadOnly')" data-site-admin-unread @update:model-value="setUnread" />
                    <div class="messages-filters__days">
                        <span class="messages-filters__days-label">{{ t("admin.messages.filters.day") }}</span>
                        <DateInput size="sm" :model-value="state?.fields.from || null" :aria-label="t('admin.messages.filters.from')" data-site-admin-filter-from @update:model-value="setDay('from', $event)" />
                        <span class="admin-muted" aria-hidden="true">–</span>
                        <DateInput size="sm" :model-value="state?.fields.to || null" :aria-label="t('admin.messages.filters.to')" data-site-admin-filter-to @update:model-value="setDay('to', $event)" />
                    </div>
                </div>
            </template>
            <template #actions>
                <div class="messages-search">
                    <Input
                        :model-value="contactFilter.input.value"
                        type="search"
                        size="sm"
                        icon-class="i-lucide-search"
                        :placeholder="t('admin.messages.search')"
                        :aria-label="t('admin.messages.searchLabel')"
                        :maxlength="MESSAGE_CONTACT.maxLength"
                        data-site-admin-search
                        @update:model-value="contactFilter.onInput"
                        @keydown.enter="contactFilter.onEnter"
                    />
                </div>
            </template>
            <template #cell-day="{row}"><span class="admin-num">{{ row.day }}</span></template>
            <template #cell-category="{row}">{{ t(`admin.messages.categories.${row.category}`) }}</template>
            <template #cell-title="{row}">
                <!-- 标题是按钮：行本身不可聚焦，键盘靠它进详情。点它时不再让整行的点击打开第二次。 -->
                <button
                    type="button"
                    class="messages-title nb-ui-focus-ring"
                    :class="{'is-unread': !isRead(row)}"
                    :title="row.title"
                    :data-site-admin-message="row.messageId"
                    :data-read="isRead(row) ? 'true' : 'false'"
                    @click.stop="open(row)"
                >{{ row.title }}</button>
            </template>
            <template #cell-contact="{row}">
                <span v-if="row.contact !== null" class="messages-cell" :title="row.contact">{{ row.contact }}</span>
                <span v-else class="admin-muted">{{ t("admin.messages.noContact") }}</span>
            </template>
            <template #cell-read="{row}">
                <Badge v-if="!isRead(row)" tone="accent" variant="soft" size="sm" dot>{{ t("admin.messages.unread") }}</Badge>
                <span v-else class="admin-muted">{{ t("admin.messages.read") }}</span>
            </template>
        </DataTable>
        <!-- 挡页面：只看，只看一份反馈、没有输入（nb-ui `ModalDialog.md` 的“什么时候用”：只看一样东西的）。 -->
        <ModalDialog v-model:open="detailOpen" size="md" :title="detail?.title ?? ''" :status="detailStatus" data-site-admin-message-detail>
            <dl class="messages-dl">
                <template v-for="entry in detailItems" :key="entry.label">
                    <dt class="messages-dl__key">{{ entry.label }}</dt>
                    <dd class="messages-dl__value" :data-empty="entry.empty === true ? '' : undefined">{{ entry.value }}</dd>
                </template>
            </dl>
            <div class="messages-body" data-site-admin-message-body>{{ detail?.body }}</div>
            <template #footer="{cancel}">
                <div class="messages-footer">
                    <Button variant="danger" size="md" icon-class="i-lucide-trash-2" data-site-admin-message-delete @click="deleteOpen = true">{{ t("admin.messages.detail.delete") }}</Button>
                    <div class="messages-footer__main">
                        <Button
                            v-if="detail !== undefined && isRead(detail)"
                            variant="secondary"
                            size="md"
                            :disabled="toggling"
                            data-site-admin-message-unread
                            @click="toggleRead"
                        >{{ t("admin.messages.detail.markUnread") }}</Button>
                        <Button v-else variant="secondary" size="md" :disabled="toggling" data-site-admin-message-read @click="toggleRead">{{ t("admin.messages.detail.markRead") }}</Button>
                        <Button variant="primary" size="md" data-site-admin-message-close @click="cancel">{{ t("admin.messages.detail.close") }}</Button>
                    </div>
                </div>
            </template>
        </ModalDialog>
        <AdminConfirmDialog
            v-model:open="deleteOpen"
            :title="t('admin.messages.deleteConfirm.title')"
            :description="t('admin.messages.deleteConfirm.description', {title: detail?.title ?? ''})"
            :confirm-label="t('admin.messages.deleteConfirm.confirm')"
            danger
            owner="feedback"
            :run="deleteRun"
            @done="deleted"
        />
    </AdminListFrame>
</template>

<style scoped>
.messages-list :deep(tbody tr) {
    cursor: pointer;
}

.messages-list :deep(.nb-data-table-bar-start) {
    flex: 1 1 420px;
}

.messages-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-5);
    width: 100%;
    min-width: 0;
}

.messages-filters__categories {
    flex: 0 1 280px;
    width: 280px;
    max-width: 100%;
    min-width: 0;
}

.messages-filters__days {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.messages-filters__days-label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.messages-search {
    width: 240px;
    max-width: 100%;
}

.messages-title,
.messages-cell {
    display: block;
    max-width: min(520px, 40vw);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.messages-title {
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-main);
    font: inherit;
    text-align: left;
    cursor: pointer;
}

/* 未读的标题加粗；已读的与表里别的字同一个字重。归属不靠色条（design-language“归属不靠贴色”）。 */
.messages-title.is-unread {
    font-weight: var(--weight-strong);
}

.messages-body {
    margin-top: var(--space-5);
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: 1.6;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.messages-dl {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-4) var(--space-5);
    margin: 0;
}

.messages-dl__key {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.messages-dl__value {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
    user-select: text;
    white-space: pre-wrap;
}

.messages-dl__value[data-empty] {
    color: var(--text-muted);
}

.messages-footer {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
}

.messages-footer__main {
    display: flex;
    gap: var(--space-3);
}
</style>
