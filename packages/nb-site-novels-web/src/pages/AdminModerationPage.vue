<script setup lang="ts">
import {Badge, Button, ModalDialog, EmptyState, Input, Select, Tabs, Textarea} from "@notnotype/nb-ui/components";
import type {TabsItem} from "@notnotype/nb-ui/components";
import {
    WORK_VISIBILITIES,
    type AdminAuditLogItem,
    type AdminCommentItem,
    type AdminWorkItem,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onMounted, ref, watch} from "vue";

import {useAppContext} from "../app-context";
import AppShell from "../components/AppShell.vue";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();

const activeTab = ref<string>("works");
const workFilterVis = ref("__all__");
const workFilterQ = ref("");
const commentFilterStatus = ref<"all" | "active" | "removed">("all");
const commentFilterQ = ref("");

const adminWorks = ref<AdminWorkItem[]>([]);
const adminComments = ref<AdminCommentItem[]>([]);
const auditLogs = ref<AdminAuditLogItem[]>([]);
const loading = ref(false);
const errorMsg = ref("");

const reasonDialogOpen = ref(false);
const reasonTarget = ref<{kind: "work" | "comment"; id: string; title: string} | null>(null);
const reasonInput = ref("");
const submitting = ref(false);

const tabs = computed<TabsItem[]>(() => [
    {value: "works", label: t("admin.tabWorks")},
    {value: "comments", label: t("admin.tabComments")},
    {value: "audit", label: t("admin.tabAudit")},
]);

const visibilityOptions = computed(() => [
    {value: "__all__", label: "全部可见性"},
    ...WORK_VISIBILITIES.map((v) => ({value: v, label: t(`visibility.${v}` as const)})),
]);

const commentStatusOptions = [
    {value: "all", label: "全部评论"},
    {value: "active", label: "正常评论"},
    {value: "removed", label: "管理员已下架"},
];

async function loadTab(): Promise<void> {
    if (ctx.user.value?.role !== "admin") return;
    loading.value = true;
    errorMsg.value = "";
    if (activeTab.value === "works") {
        const res = await ctx.api.listAdminWorks({visibility: workFilterVis.value === "__all__" ? undefined : workFilterVis.value, q: workFilterQ.value.trim() || undefined});
        if (res.ok) adminWorks.value = [...res.value.items];
        else errorMsg.value = ctx.formatFailure(res.failure);
    } else if (activeTab.value === "comments") {
        const res = await ctx.api.listAdminComments({status: commentFilterStatus.value, q: commentFilterQ.value.trim() || undefined});
        if (res.ok) adminComments.value = [...res.value.items];
        else errorMsg.value = ctx.formatFailure(res.failure);
    } else {
        const res = await ctx.api.listAdminAuditLogs();
        if (res.ok) auditLogs.value = [...res.value.items];
        else errorMsg.value = ctx.formatFailure(res.failure);
    }
    loading.value = false;
}

function openRemoveDialog(kind: "work" | "comment", id: string, title: string): void {
    reasonTarget.value = {kind, id, title};
    reasonInput.value = "";
    reasonDialogOpen.value = true;
}

async function confirmRemove(): Promise<void> {
    if (!reasonTarget.value) return;
    submitting.value = true;
    const res =
        reasonTarget.value.kind === "work"
            ? await ctx.api.adminRemoveWork(reasonTarget.value.id, {reason: reasonInput.value.trim() || undefined})
            : await ctx.api.adminRemoveComment(reasonTarget.value.id, {reason: reasonInput.value.trim() || undefined});
    submitting.value = false;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    reasonDialogOpen.value = false;
    await loadTab();
}

async function restoreWork(workId: string): Promise<void> {
    const res = await ctx.api.adminRestoreWork(workId, {});
    if (res.ok) await loadTab();
    else errorMsg.value = ctx.formatFailure(res.failure);
}

async function restoreComment(commentId: string): Promise<void> {
    const res = await ctx.api.adminRestoreComment(commentId);
    if (res.ok) await loadTab();
    else errorMsg.value = ctx.formatFailure(res.failure);
}

watch([activeTab, workFilterVis, commentFilterStatus, () => ctx.user.value?.role], () => {
    void loadTab();
});

onMounted(() => {
    void loadTab();
});
</script>

<template>
    <AppShell>
        <section class="admin-page">
            <header class="admin-head">
                <h1 class="admin-title">{{ t("admin.title") }}</h1>
                <Tabs v-model="activeTab" :items="tabs" />
            </header>

            <EmptyState
                v-if="ctx.user.value?.role !== 'admin'"
                :title="t('admin.forbiddenTitle')"
                :description="t('admin.forbiddenDesc')"
            />

            <template v-else>
                <p v-if="errorMsg" class="admin-error" role="alert">{{ errorMsg }}</p>

                <!-- 作品治理 -->
                <div v-if="activeTab === 'works'" class="admin-section">
                    <div class="admin-toolbar">
                        <Input v-model="workFilterQ" placeholder="按作品名/ID/作者检索…" @keydown.enter="loadTab" />
                        <Select v-model="workFilterVis" :options="visibilityOptions" />
                        <Button variant="secondary" size="sm" @click="loadTab">{{ t("common.search") }}</Button>
                    </div>
                    <p v-if="loading">{{ t("common.loading") }}</p>
                    <EmptyState v-else-if="adminWorks.length === 0" :title="t('common.empty')" />
                    <ul v-else class="admin-list">
                        <li v-for="item in adminWorks" :key="item.work.id" class="admin-row">
                            <div class="admin-row__main">
                                <div class="admin-row__head">
                                    <strong>{{ item.work.title }}</strong>
                                    <Badge :tone="item.work.visibility === 'removed' ? 'danger' : 'neutral'" size="sm">
                                        {{ t(`visibility.${item.work.visibility}` as const) }}
                                    </Badge>
                                </div>
                                <div class="admin-row__meta">
                                    <span>{{ item.work.author.displayName }}（{{ item.work.id }}）</span>
                                    <span v-if="item.removeReason">· 下架原因：{{ item.removeReason }}</span>
                                </div>
                            </div>
                            <div class="admin-row__ops">
                                <Button
                                    v-if="item.work.visibility !== 'removed'"
                                    variant="danger"
                                    size="sm"
                                    @click="openRemoveDialog('work', item.work.id, item.work.title)"
                                >
                                    {{ t("admin.removeWork") }}
                                </Button>
                                <Button
                                    v-else
                                    variant="secondary"
                                    size="sm"
                                    @click="restoreWork(item.work.id)"
                                >
                                    {{ t("admin.restoreWork") }}
                                </Button>
                            </div>
                        </li>
                    </ul>
                </div>

                <!-- 评论治理（B1：支持列表筛选、预览、下架与恢复） -->
                <div v-else-if="activeTab === 'comments'" class="admin-section">
                    <div class="admin-toolbar">
                        <Input v-model="commentFilterQ" placeholder="按评论正文/ID/作品/作者检索…" @keydown.enter="loadTab" />
                        <Select v-model="commentFilterStatus" :options="commentStatusOptions" />
                        <Button variant="secondary" size="sm" @click="loadTab">{{ t("common.search") }}</Button>
                    </div>
                    <p v-if="loading">{{ t("common.loading") }}</p>
                    <EmptyState v-else-if="adminComments.length === 0" :title="t('common.empty')" />
                    <ul v-else class="admin-list">
                        <li v-for="c in adminComments" :key="c.id" class="admin-row">
                            <div class="admin-row__main">
                                <div class="admin-row__head">
                                    <span>{{ c.author?.displayName ?? "已自删用户" }} · {{ c.workTitle ?? c.workId }}</span>
                                    <Badge v-if="c.adminRemoved" tone="danger" size="sm">已下架</Badge>
                                    <Badge v-if="c.workAuthorHidden" tone="warning" size="sm">作者隐藏</Badge>
                                    <Badge v-if="c.authorDeleted" tone="neutral" size="sm">作者自删</Badge>
                                </div>
                                <p class="admin-row__body">{{ c.body ?? "（评论已被评论作者自行删除）" }}</p>
                                <div v-if="c.adminRemoveReason" class="admin-row__meta">下架原因：{{ c.adminRemoveReason }}</div>
                            </div>
                            <div class="admin-row__ops">
                                <Button
                                    v-if="!c.adminRemoved"
                                    variant="danger"
                                    size="sm"
                                    @click="openRemoveDialog('comment', c.id, c.id)"
                                >
                                    {{ t("admin.removeComment") }}
                                </Button>
                                <Button
                                    v-else
                                    variant="secondary"
                                    size="sm"
                                    @click="restoreComment(c.id)"
                                >
                                    {{ t("admin.restoreComment") }}
                                </Button>
                            </div>
                        </li>
                    </ul>
                </div>

                <!-- 不可变审计日志 -->
                <div v-else class="admin-section">
                    <p v-if="loading">{{ t("common.loading") }}</p>
                    <EmptyState v-else-if="auditLogs.length === 0" :title="t('common.empty')" />
                    <ul v-else class="admin-list">
                        <li v-for="log in auditLogs" :key="log.id" class="admin-row">
                            <div class="admin-row__main">
                                <div class="admin-row__head">
                                    <Badge tone="neutral" size="sm">{{ log.action }}</Badge>
                                    <span>目标 {{ log.targetType }}:{{ log.targetId }}</span>
                                </div>
                                <div class="admin-row__meta tabular-nums">
                                    操作者 #{{ log.actorUserId }} · {{ log.createdAt.slice(0, 19).replace("T", " ") }} · {{ JSON.stringify(log.params) }}
                                </div>
                            </div>
                        </li>
                    </ul>
                </div>

                <!-- 挡页面：网页表单，官方站是给访客看的网页，填下架原因再确认的表单居中挡页面 -->
                <ModalDialog
                    :open="reasonDialogOpen"
                    size="sm"
                    :title="reasonTarget?.kind === 'work' ? t('admin.removeWork') : t('admin.removeComment')"
                    :busy="submitting"
                    :close-on-overlay="false"
                    :dirty="reasonInput !== ''"
                    @update:open="reasonDialogOpen = $event"
                >
                    <Textarea v-model="reasonInput" :placeholder="t('admin.reasonPlaceholder')" :rows="3" />
                    <template #footer="{cancel}">
                        <Button variant="ghost" @click="cancel">{{ t("common.cancel") }}</Button>
                        <Button variant="danger" :disabled="submitting" @click="confirmRemove">{{ t("common.confirm") }}</Button>
                    </template>
                </ModalDialog>
            </template>
        </section>
    </AppShell>
</template>

<style scoped>
.admin-page {
    max-width: 1040px;
    width: 100%;
    margin: 0 auto;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.admin-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.admin-title {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
}

.admin-error {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.admin-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.admin-toolbar {
    display: grid;
    grid-template-columns: minmax(140px, 180px) minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
}

@media (max-width: 640px) {
    .admin-toolbar {
        grid-template-columns: 1fr;
    }
}

.admin-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.admin-row {
    padding: 12px 14px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.admin-row__main {
    flex: 1;
    min-width: 220px;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.admin-row__head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.admin-row__body {
    margin: 2px 0;
    white-space: pre-wrap;
    word-break: break-word;
}

.admin-row__meta {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.admin-row__ops {
    display: flex;
    gap: 6px;
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
