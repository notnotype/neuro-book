<script setup lang="ts">
/**
 * 待批准队列里一个插件的一组：组头（id、作者、仓库、所有者对照框）、待批的版本（勾选后一起批准，逐个拒绝）与待批的新来源。
 * 批准不带理由，请求体只有版本号清单；待批理由含“来源”的版本先批来源，在此之前复选框置灰。拒绝必填理由，逐个版本，不做批量。
 * 批准与拒绝成功后通知页面重读队列（`changed`）。
 */
import {Badge, Button, Checkbox} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";
import {RouterLink} from "vue-router";

import {useAppContext} from "../app-context";
import PluginMark from "../components/PluginMark.vue";
import {pluginPath} from "../catalog/paths";
import ReasonDialog from "../console/ReasonDialog.vue";
import {useWrite, type WriteState} from "../console/use-write";
import type {ApiResult} from "../http/api";
import WriteStatus from "../console/WriteStatus.vue";
import {useMarketText} from "../text";
import {defaultSelection, needsSourceFirst, type QueueGroup} from "./queue-groups";

const props = defineProps<{readonly group: QueueGroup}>();
const emit = defineEmits<{(event: "changed"): void}>();

const ctx = useAppContext();
const t = useMarketText();
const approveWrite = useWrite();
const rejectWrite = useWrite();
const sourceWrite = useWrite();

const selected = ref<string[]>(defaultSelection(props.group));
// 队列重读后组里的版本可能变了：只保留还在、且不需要先批来源的勾选。
watch(
    () => props.group.versions.map((item) => item.version.version).join("|"),
    () => {
        const allowed = new Set(defaultSelection(props.group));
        selected.value = selected.value.filter((version) => allowed.has(version));
    },
);

const toggle = (version: string, on: boolean): void => {
    selected.value = on ? [...new Set([...selected.value, version])] : selected.value.filter((entry) => entry !== version);
};

// 别的管理员先处理了这一项（`review_stale`）：重读队列，并用专用说明替换通用的“页面已过期”。
const isStale = (result: ApiResult<unknown>): boolean => !result.ok && result.failure.kind === "code" && result.failure.code === "review_stale";
function staleRefresh(write: WriteState): void {
    write.failure.value = {key: "admin.queue.stale", params: {}};
    emit("changed");
}

async function approve(): Promise<void> {
    if (selected.value.length === 0) return;
    const result = await approveWrite.run(() => ctx.api.adminApprove(props.group.pluginId, selected.value));
    if (result.ok) emit("changed");
    else if (isStale(result)) staleRefresh(approveWrite);
}

const rejecting = ref<string | null>(null);
const rejectOpen = ref(false);
const reject = (reason: string) => ctx.api.adminReject(props.group.pluginId, rejecting.value ?? "", reason);

const sourceRejectOpen = ref(false);
const rejectSource = (reason: string) => ctx.api.adminRejectSource(props.group.pluginId, reason);
async function approveSource(): Promise<void> {
    const source = props.group.source;
    if (source === null) return;
    const result = await sourceWrite.run(() => ctx.api.adminApproveSource(props.group.pluginId, {repoId: source.proposed.repoId, path: source.proposed.path}));
    if (result.ok) emit("changed");
    else if (isStale(result)) staleRefresh(sourceWrite);
}

const reasons = computed(() => (item: QueueGroup["versions"][number]) => item.version.pendingReasons.map((reason) => t(`console.versions.reason.${reason}`)));
</script>

<template>
    <article class="market-qgroup" :data-queue-group="group.pluginId">
        <header class="market-qgroup__head">
            <PluginMark :id="group.pluginId" size="sm" />
            <RouterLink :to="`/console${pluginPath(group.pluginId)}`" class="market-qgroup__id" data-queue-open>{{ group.pluginId }}</RouterLink>
            <span class="market-qgroup__meta">{{ t("admin.queue.author", {name: group.author}) }} · {{ group.repository }}</span>
        </header>
        <div v-if="group.ownerMismatch" class="market-qgroup__compare" data-owner-compare role="note">
            <Badge tone="warning" variant="soft" size="sm">{{ t("admin.queue.mismatch") }}</Badge>
            <span>{{ t("admin.queue.mismatchPublisher") }} <code>{{ group.publisher }}</code></span>
            <span class="i-lucide-arrow-left-right" aria-hidden="true" />
            <span>{{ t("admin.queue.mismatchOwner") }} <code>{{ group.repositoryOwner }}</code></span>
        </div>

        <ul v-if="group.versions.length > 0" class="market-qgroup__list">
            <li v-for="item in group.versions" :key="item.version.version" class="market-qgroup__row" :data-queue-item="item.version.version">
                <Checkbox
                    :model-value="selected.includes(item.version.version)"
                    :disabled="needsSourceFirst(item)"
                    :aria-label="t('admin.queue.selectVersion', {version: item.version.version})"
                    data-queue-select
                    @update:model-value="(on: boolean) => toggle(item.version.version, on)"
                >
                    <code class="market-qgroup__version">{{ item.version.version }}</code>
                </Checkbox>
                <span class="market-qgroup__why">
                    <template v-if="needsSourceFirst(item)"><span data-source-first>{{ t("admin.queue.sourceFirst") }}</span> · </template>{{ reasons(item).join("；") }}
                </span>
                <Button variant="subtle" size="sm" data-reject @click="rejecting = item.version.version; rejectOpen = true">{{ t("admin.queue.reject") }}</Button>
            </li>
        </ul>

        <div v-if="group.source" class="market-qgroup__row market-qgroup__source" data-queue-item="source">
            <Badge tone="info" variant="soft" size="sm">{{ t("admin.queue.sourceTitle") }}</Badge>
            <span class="market-qgroup__paths">
                <s class="market-qgroup__old" data-source-old>{{ group.source.current.path }}</s>
                <span class="i-lucide-arrow-right" aria-hidden="true" />
                <code data-source-new>{{ group.source.proposed.path }}</code>
            </span>
            <span class="market-qgroup__why">{{ group.source.proposed.requested ? t("admin.queue.sourceRequested") : t("admin.queue.sourceFound") }}</span>
            <span class="market-qgroup__actions">
                <Button variant="secondary" size="sm" :disabled="sourceWrite.pending.value" data-source-approve @click="approveSource">{{ t("admin.queue.sourceApprove") }}</Button>
                <Button variant="subtle" size="sm" data-source-reject @click="sourceRejectOpen = true">{{ t("admin.queue.sourceReject") }}</Button>
            </span>
        </div>
        <WriteStatus :write="sourceWrite" />

        <footer v-if="group.versions.length > 0" class="market-qgroup__foot">
            <Button variant="primary" size="sm" :disabled="selected.length === 0 || approveWrite.pending.value" data-approve @click="approve">{{ t("admin.queue.approveCount", {count: selected.length}) }}</Button>
            <WriteStatus :write="approveWrite" />
        </footer>

        <ReasonDialog v-model:open="rejectOpen" :title="t('admin.queue.rejectTitle', {version: rejecting ?? ''})" :description="t('admin.queue.rejectDesc')" :confirm-label="t('admin.queue.rejectConfirm')" :write="rejectWrite" :action="reject" required data-dialog="reject" @done="emit('changed')" />
        <ReasonDialog v-model:open="sourceRejectOpen" :title="t('admin.queue.sourceRejectTitle', {id: group.pluginId})" :description="t('admin.queue.sourceRejectDesc')" :confirm-label="t('admin.queue.rejectConfirm')" :write="rejectWrite" :action="rejectSource" required data-dialog="reject-source" @done="emit('changed')" />
    </article>
</template>

<style scoped>
.market-qgroup {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    background: var(--page-surface);
}

.market-qgroup__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.market-qgroup__id {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

.market-qgroup__meta,
.market-qgroup__why {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-qgroup__compare {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: var(--border-w) dashed var(--status-warning-border);
    border-radius: var(--radius-control);
    font-size: var(--text-sm);
}

.market-qgroup__list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}

.market-qgroup__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-height: 44px;
    padding: var(--space-2) 0;
    border-top: var(--border-w) solid var(--page-rule);
}

.market-qgroup__version {
    font-family: var(--font-mono);
}

.market-qgroup__why {
    flex: 1;
    min-width: 12em;
}

.market-qgroup__paths {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

.market-qgroup__old {
    color: var(--text-muted);
}

.market-qgroup__actions {
    display: flex;
    gap: var(--space-2);
    margin-inline-start: auto;
}

.market-qgroup__foot {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}
</style>
