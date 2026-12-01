<script setup lang="ts">
/**
 * 管理面板的问卷列表（w00053 t04 计划 3.4；`site.feedback` 输出 16；版式照决定 11 第 3 轮定稿 `SiteSurveyListDraft`）。列表用
 * `site.admin` 的分页参数，没有筛选，地址里只有页码。工具条左边是“已发布 n / 5”（满了换警告色，“新建问卷”照样能用：新建的是草稿），
 * 右边是“新建问卷”。点一行进那一份：草稿进出题页，已发布、已关闭进结果页。每行“…”里能删除。
 *
 * 别的问卷页发现问卷已经不在了时换到这里，并在导航的 `state` 里带 `surveyMissing`（`missing-state.ts`）：页脚的状态行写一句。
 */

import {MAX_PUBLISHED} from "@notnotype/nb-site-feedback-contract/constants";
import type {AdminSurveyItem, SurveyListResponse} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, DataTable, DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, TableColumn} from "@notnotype/nb-ui/components";
import type {TextRef} from "@notnotype/nb-ui/text";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, shallowRef} from "vue";
import {RouterLink, useRouter} from "vue-router";

import FormStatus from "../../components/FormStatus.vue";
import {useSite} from "../../context";
import {createFeedbackAdminApi} from "../../http/feedback-admin";
import {failureText} from "../../http/failure-text";
import {locale} from "../../locale";
import {adminRef, useAdminText} from "./text";
import AdminConfirmDialog from "./AdminConfirmDialog.vue";
import AdminListFrame from "./AdminListFrame.vue";
import {fullTime, shortDate} from "./format";
import type {ListSchema} from "./list-query";
import {clearSurveyMissing, surveyMissingIn} from "./surveys/missing-state";
import {ADMIN_PAGE_SIZE, useAdminList, useListRoute} from "./use-admin-list";

const ROUTE_NAME = "admin-surveys";

/** 没有筛选与搜索：地址里只有页码。 */
const SCHEMA: ListSchema<never> = {};

/** 表格的一行：问卷那一项加上“…”一列的键（不对应字段）。 */
type SurveyRow = AdminSurveyItem & {readonly actions?: undefined};

const {api, clock} = useSite();
const feedbackApi = createFeedbackAdminApi(api);
const t = useAdminText();
const port = useText();
const router = useRouter();

const listRoute = useListRoute(SCHEMA, ROUTE_NAME);
const state = listRoute.state;
const pager = listRoute.pager();
const page = pager.page;

const list = useAdminList<never, SurveyRow, SurveyListResponse["counts"]>({
    schema: SCHEMA,
    state: () => state.value,
    fetch: (current, anchor) => feedbackApi.listSurveys({page: String(current.page), pageSize: String(ADMIN_PAGE_SIZE), ...(anchor === undefined ? {} : {anchor})}),
    onPastEnd: pager.pastEnd,
    owner: "feedback",
});

const numbers = computed(() => new Intl.NumberFormat(locale.value));

/** 已发布且没结束的份数；第一次取回来之前不写。 */
const published = computed(() => list.counts.value?.publishedActive);

const columns = computed<TableColumn<SurveyRow>[]>(() => [
    {key: "title", label: t("admin.surveys.list.columns.title")},
    {key: "state", label: t("admin.surveys.list.columns.state"), width: "96px"},
    {key: "responseCount", label: t("admin.surveys.list.columns.responses"), width: "128px", align: "right"},
    {key: "closesAt", label: t("admin.surveys.list.columns.closesAt"), width: "88px"},
    {key: "publishedAt", label: t("admin.surveys.list.columns.publishedAt"), width: "88px"},
    {key: "actions", label: "", width: "48px", align: "right"},
]);

function titleOf(item: AdminSurveyItem): string {
    return item.title === "" ? t("admin.surveys.untitled") : item.title;
}

/** 一份问卷该进哪一页：草稿进出题页，别的进结果页。 */
function routeOf(item: AdminSurveyItem): {name: string; params: {id: string}} {
    return {name: item.state === "draft" ? "admin-survey-edit" : "admin-survey", params: {id: item.id}};
}

function open(item: AdminSurveyItem): void {
    void router.push(routeOf(item));
}

// ---- 页脚的状态行：问卷已经不在了、新建失败 ----

const footStatus = shallowRef<{readonly reason: string; readonly text: TextRef} | undefined>(
    surveyMissingIn(router.options.history.state) ? {reason: "missing", text: adminRef("admin.surveys.list.missing")} : undefined,
);
clearSurveyMissing(router.options.history);

// ---- 新建 ----

const creating = shallowRef(false);

/** 新建一份空草稿，进它的出题页。在途时再点不发第二次（按钮也停用着）。 */
async function create(): Promise<void> {
    if (creating.value) return;
    creating.value = true;
    footStatus.value = undefined;
    try {
        const result = await feedbackApi.createSurvey();
        if (!result.ok) {
            const failure = result.failure;
            // 会话失效、没有权限由统一处理接走（`site.ts`），这里不再写一遍。
            if (failure.kind !== "code" || failure.handled !== true) footStatus.value = {reason: failure.kind === "code" ? failure.code : failure.kind, text: failureText("feedback", failure)};
            return;
        }
        await router.push({name: "admin-survey-edit", params: {id: result.value.id}});
    } finally {
        creating.value = false;
    }
}

// ---- 删除 ----

const menuItems = computed<DropdownMenuItemData[]>(() => [{id: "delete", label: t("admin.surveys.delete.menu"), iconClass: "i-lucide-trash-2", tone: "danger"}]);

const deleteOpen = shallowRef(false);
const deleting = shallowRef<AdminSurveyItem>();

function onMenu(item: AdminSurveyItem, id: string): void {
    if (id !== "delete") return;
    deleting.value = item;
    deleteOpen.value = true;
}

/** 删除当前要删的那一份。对话框第一次要用时才画出来，之后一直留着（关掉的淡出期间标题还在）。 */
const deleteRun = computed(() => {
    const item = deleting.value;
    return item === undefined ? undefined : () => feedbackApi.deleteSurvey(item.id);
});
</script>

<template>
    <AdminListFrame :title="t('admin.surveys.title')" :page="ROUTE_NAME">
        <DataTable
            v-model:page="page"
            class="surveys-list"
            :columns="columns"
            :rows="list.rows.value"
            row-key="id"
            :total="list.total.value"
            :page-size="ADMIN_PAGE_SIZE"
            :loading="list.loading.value"
            :error="list.error.value"
            :empty-text="t('admin.surveys.list.empty')"
            data-site-admin-list="surveys"
            @retry="list.reload()"
            @row-click="open"
        >
            <template #filters>
                <Transition name="surveys-fade">
                    <span
                        v-if="published !== undefined"
                        class="surveys-quota"
                        :class="{'is-full': published >= MAX_PUBLISHED}"
                        :data-survey-quota="`${published}/${MAX_PUBLISHED}`"
                    >{{ t("admin.surveys.list.quota", {count: published, max: MAX_PUBLISHED}) }}</span>
                </Transition>
            </template>
            <template #actions>
                <Button variant="primary" size="sm" :loading="creating" :disabled="creating" data-survey-new @click="create">{{ t("admin.surveys.list.new") }}</Button>
            </template>
            <template #cell-title="{row}">
                <!-- 标题是链接：键盘也能进那一份。点它时不再让整行的点击导航一次。 -->
                <RouterLink :to="routeOf(row)" class="surveys-title nb-ui-focus-ring" :class="{'is-untitled': row.title === ''}" :data-survey-row="row.id" @click.stop>{{ titleOf(row) }}</RouterLink>
            </template>
            <template #cell-state="{row}">
                <span class="surveys-state" :data-state="row.state"><span aria-hidden="true" />{{ t(`admin.surveys.states.${row.state}`) }}</span>
            </template>
            <template #cell-responseCount="{row}">
                <span v-if="row.state !== 'draft'" class="admin-num" :class="{'is-full': row.responseCount >= row.maxResponses}">{{ t("admin.surveys.list.responses", {count: numbers.format(row.responseCount), max: numbers.format(row.maxResponses)}) }}</span>
            </template>
            <template #cell-closesAt="{row}">
                <time v-if="row.closesAt !== null" class="admin-num" :datetime="row.closesAt" :title="fullTime(row.closesAt, locale)">{{ shortDate(row.closesAt, clock.now()) }}</time>
                <span v-else class="admin-muted">{{ t("admin.surveys.list.noDeadline") }}</span>
            </template>
            <template #cell-publishedAt="{row}">
                <time v-if="row.publishedAt !== null" class="admin-muted admin-num" :datetime="row.publishedAt" :title="fullTime(row.publishedAt, locale)">{{ shortDate(row.publishedAt, clock.now()) }}</time>
            </template>
            <template #cell-actions="{row}">
                <!-- 菜单的触发器在行里：点它不进那一份。 -->
                <span class="surveys-actions" @click.stop>
                    <DropdownMenu :items="menuItems" align="end" @select="onMenu(row, $event)">
                        <IconButton size="xs" icon-class="i-lucide-ellipsis" :title="t('admin.surveys.list.rowActions', {title: titleOf(row)})" :aria-label="t('admin.surveys.list.rowActions', {title: titleOf(row)})" />
                    </DropdownMenu>
                </span>
            </template>
        </DataTable>
        <AdminConfirmDialog
            v-if="deleteRun !== undefined"
            v-model:open="deleteOpen"
            :title="t('admin.surveys.delete.title', {title: deleting === undefined ? '' : titleOf(deleting)})"
            :description="t('admin.surveys.delete.description')"
            :confirm-label="t('admin.surveys.delete.confirm')"
            danger
            owner="feedback"
            :run="deleteRun"
            @done="list.reload()"
            @missing="list.reload()"
        />
        <template #foot>
            <FormStatus :text="footStatus === undefined ? '' : port.t(footStatus.text)" :reason="footStatus?.reason" />
        </template>
    </AdminListFrame>
</template>

<style scoped>
.surveys-list :deep(tbody tr) {
    cursor: pointer;
}

.surveys-quota {
    padding-left: var(--space-2);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

/* 满 5 份时“新建”照样能用（新建的是草稿），发布时才会被拒；这里只把计数换成警告色（第 3 轮定稿）。 */
.surveys-quota.is-full {
    color: var(--status-warning);
}

.surveys-title {
    color: var(--text-main);
    font-weight: var(--weight-medium);
    text-decoration: none;
}

.surveys-title.is-untitled {
    color: var(--text-muted);
}

.surveys-state {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.surveys-state > span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text-muted);
}

.surveys-state[data-state="published"] {
    color: var(--text-main);
}

.surveys-state[data-state="published"] > span {
    background: var(--status-success);
}

.surveys-state[data-state="draft"],
.surveys-state[data-state="closed"] {
    color: var(--text-muted);
}

.is-full {
    color: var(--status-warning);
}

.surveys-actions {
    display: inline-flex;
}

.surveys-fade-enter-active,
.surveys-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.surveys-fade-enter-from,
.surveys-fade-leave-to {
    opacity: 0;
}
</style>
