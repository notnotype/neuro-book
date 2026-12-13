<script setup lang="ts">
/** 管理区：发布者。按名搜索与按状态筛选（搜索是提交式），冻结与解冻（理由必填）、转让给另一个账号。 */
import type {AdminPublisherItem} from "@notnotype/nb-site-market-contract/constants";
import {Badge, Button, Field, Input, ModalDialog, Select} from "@notnotype/nb-ui/components";
import {computed, onMounted, ref} from "vue";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import ReasonDialog from "../console/ReasonDialog.vue";
import SectionHeading from "../console/SectionHeading.vue";
import {useWrite} from "../console/use-write";
import WriteStatus from "../console/WriteStatus.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";
import AdminListFrame from "./AdminListFrame.vue";
import {useAdminList} from "./use-admin-list";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.publishers.title"));

const term = ref("");
const appliedQ = ref("");
/** 选择框不接受空串当选项值，“全部”用 `all`；发请求时才换成不带 `state`。 */
const state = ref<"all" | "active" | "frozen">("all");
const list = useAdminList((query, signal) => ctx.api.adminPublishers({...query, ...(appliedQ.value === "" ? {} : {q: appliedQ.value}), ...(state.value === "all" ? {} : {state: state.value})}, signal));
onMounted(() => list.reload());
const data = computed(() => list.block.data.value);
const counts = computed(() => data.value?.counts ?? {active: 0, frozen: 0});
const stateOptions = computed(() => [
    {value: "all", label: t("admin.publishers.stateAll")},
    {value: "active", label: t("admin.publishers.stateActive", {count: counts.value.active})},
    {value: "frozen", label: t("admin.publishers.stateFrozen", {count: counts.value.frozen})},
]);
function apply(): void {
    appliedQ.value = term.value.trim();
    list.reload();
}

const target = ref<AdminPublisherItem | null>(null);
const freezeOpen = ref(false);
const unfreezeOpen = ref(false);
const transferOpen = ref(false);
const freezeWrite = useWrite();
const unfreezeWrite = useWrite();
const transferWrite = useWrite();
const username = ref("");
const freeze = (reason: string) => ctx.api.adminFreezePublisher(target.value?.name ?? "", reason);
const unfreeze = (reason: string) => ctx.api.adminUnfreezePublisher(target.value?.name ?? "", reason);

function ask(item: AdminPublisherItem, kind: "freeze" | "unfreeze" | "transfer"): void {
    target.value = item;
    if (kind === "freeze") freezeOpen.value = true;
    else if (kind === "unfreeze") unfreezeOpen.value = true;
    else {
        username.value = "";
        transferWrite.clear();
        transferOpen.value = true;
    }
}
const missingUser = ref(false);
async function transfer(): Promise<void> {
    missingUser.value = username.value.trim() === "";
    if (missingUser.value) return;
    const result = await transferWrite.run(() => ctx.api.adminTransferPublisher(target.value?.name ?? "", username.value.trim()));
    if (!result.ok) return;
    transferOpen.value = false;
    list.reload();
}
</script>

<template>
    <section data-block-group="publishers">
        <SectionHeading>{{ t("admin.publishers.title") }}</SectionHeading>
        <form class="market-pubs__filters" role="search" @submit.prevent="apply">
            <Input v-model="term" type="search" icon-class="i-lucide-search" :placeholder="t('admin.publishers.searchPlaceholder')" :aria-label="t('admin.publishers.searchPlaceholder')" data-publisher-search />
            <Select :model-value="state" :options="stateOptions" :aria-label="t('admin.publishers.state')" data-publisher-state @update:model-value="(value: string) => { state = value as typeof state; list.reload(); }" />
            <Button type="submit" variant="subtle" data-publisher-search-submit>{{ t("list.submit") }}</Button>
        </form>
        <AdminListFrame
            name="publishers"
            :state="list.block.state.value"
            :has-data="data !== null"
            :failure="list.block.failure.value"
            :retry-in="list.block.retryIn.value"
            :empty-text="t('admin.list.empty')"
            :total="data?.total ?? 0"
            :page="list.page.value"
            :page-size="data?.pageSize ?? 20"
            @retry="list.block.run()"
            @page="list.go"
        >
            <ul class="market-pubs__list">
                <li v-for="item in data?.items ?? []" :key="item.name" class="market-pubs__row" :data-publisher-row="item.name" :data-state="item.state">
                    <div class="market-pubs__main">
                        <code class="market-pubs__name">{{ item.name }}</code>
                        <Badge v-if="item.state === 'frozen'" tone="warning" variant="soft" size="sm">{{ t("console.publishers.frozen") }}</Badge>
                        <span class="market-pubs__meta">{{ t("admin.publishers.owner", {name: item.owner.username}) }} · {{ t("admin.publishers.plugins", {visible: item.visiblePlugins, total: item.plugins}) }} · {{ fullDate(item.createdAt) }}</span>
                        <span v-if="item.frozenReason" class="market-pubs__meta">{{ t("admin.publishers.frozenReason", {reason: item.frozenReason}) }}</span>
                    </div>
                    <div class="market-pubs__ops">
                        <Button v-if="item.state === 'active'" variant="subtle" size="sm" data-publisher-freeze @click="ask(item, 'freeze')">{{ t("admin.publishers.freeze") }}</Button>
                        <Button v-else variant="subtle" size="sm" data-publisher-unfreeze @click="ask(item, 'unfreeze')">{{ t("admin.publishers.unfreeze") }}</Button>
                        <Button variant="subtle" size="sm" data-publisher-transfer @click="ask(item, 'transfer')">{{ t("admin.publishers.transfer") }}</Button>
                    </div>
                </li>
            </ul>
        </AdminListFrame>

        <ReasonDialog v-model:open="freezeOpen" :title="t('admin.publishers.freezeTitle', {name: target?.name ?? ''})" :description="t('admin.publishers.freezeDesc')" :confirm-label="t('admin.publishers.freezeConfirm')" :write="freezeWrite" :action="freeze" required data-dialog="freeze" @done="list.reload()" />
        <ReasonDialog v-model:open="unfreezeOpen" :title="t('admin.publishers.unfreezeTitle', {name: target?.name ?? ''})" :description="t('admin.publishers.unfreezeDesc')" :confirm-label="t('admin.publishers.unfreezeConfirm')" :write="unfreezeWrite" :action="unfreeze" required data-dialog="unfreeze" @done="list.reload()" />
        <!-- 挡页面：网页表单，转让要填新属主的用户名后提交 -->
        <ModalDialog v-model:open="transferOpen" :title="t('admin.publishers.transferTitle', {name: target?.name ?? ''})" :dirty="username.trim() !== ''" size="default" data-dialog="transfer">
            <form class="market-pubs__transfer" @submit.prevent="transfer">
                <Field :label="t('admin.publishers.transferLabel')">
                    <Input v-model="username" autocomplete="off" data-transfer-username />
                </Field>
                <WriteStatus :write="transferWrite" :problem="missingUser && username.trim() === '' ? t('admin.publishers.transferEmpty') : null" />
                <div class="market-pubs__transfer-actions">
                    <Button variant="ghost" size="sm" @click="transferOpen = false">{{ t("common.cancel") }}</Button>
                    <Button type="submit" variant="primary" size="sm" :disabled="transferWrite.pending.value" data-transfer-submit>{{ t("admin.publishers.transferConfirm") }}</Button>
                </div>
            </form>
        </ModalDialog>
    </section>
</template>

<style scoped>
.market-pubs__filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-bottom: var(--space-3);
}

/* 窄屏上搜索框独占一行，状态选择与提交按钮在下一行，不把页面撑宽。 */
@media (max-width: 720px) {
    .market-pubs__filters > :first-child {
        flex: 1 1 100%;
    }
}

.market-pubs__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-pubs__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 56px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-pubs__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.market-pubs__name {
    font-family: var(--font-mono);
}

.market-pubs__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-pubs__ops {
    display: flex;
    flex: none;
    gap: var(--space-2);
}

.market-pubs__transfer {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.market-pubs__transfer-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
}
</style>
