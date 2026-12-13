<script setup lang="ts">
/** 管理区：已下架。列出被下架的插件（含下架者与理由），可恢复。 */
import type {DelistedPluginItem} from "@notnotype/nb-site-market-contract/constants";
import {Button} from "@notnotype/nb-ui/components";
import {computed, onMounted, ref} from "vue";
import {RouterLink} from "vue-router";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import {pluginPath} from "../catalog/paths";
import ReasonDialog from "../console/ReasonDialog.vue";
import SectionHeading from "../console/SectionHeading.vue";
import {useWrite} from "../console/use-write";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";
import AdminListFrame from "./AdminListFrame.vue";
import {useAdminList} from "./use-admin-list";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.delisted.title"));

const list = useAdminList((query, signal) => ctx.api.adminDelisted(query, signal));
onMounted(() => list.reload());
const data = computed(() => list.block.data.value);

function who(item: DelistedPluginItem): string {
    if (item.delistedBy === null) return t("admin.delisted.unknownBy");
    return t(`admin.delisted.by${item.delistedBy.kind === "author" ? "Author" : item.delistedBy.kind === "admin" ? "Admin" : item.delistedBy.kind === "cli" ? "Cli" : "System"}`);
}

const target = ref<DelistedPluginItem | null>(null);
const open = ref(false);
const write = useWrite();
const restore = () => ctx.api.adminRestore(target.value?.pluginId ?? "");
</script>

<template>
    <section>
        <SectionHeading>{{ t("admin.delisted.title") }}</SectionHeading>
        <AdminListFrame name="delisted" :state="list.block.state.value" :has-data="data !== null" :failure="list.block.failure.value" :retry-in="list.block.retryIn.value" :empty-text="t('admin.delisted.empty')" :total="data?.total ?? 0" :page="list.page.value" :page-size="data?.pageSize ?? 20" @retry="list.block.run()" @page="list.go">
            <ul class="market-delisted__list">
                <li v-for="item in data?.items ?? []" :key="item.pluginId" class="market-delisted__row" :data-delisted-row="item.pluginId">
                    <div class="market-delisted__main">
                        <RouterLink :to="`/console${pluginPath(item.pluginId)}`" class="market-delisted__id">{{ item.pluginId }}</RouterLink>
                        <span class="market-delisted__meta">{{ t("admin.delisted.by", {who: who(item)}) }}<template v-if="item.delistedAt"> · {{ fullDate(item.delistedAt) }}</template> · {{ t("admin.delisted.versions", {count: item.includedVersions}) }}</span>
                        <span v-if="item.reason" class="market-delisted__reason">{{ item.reason }}</span>
                    </div>
                    <Button variant="subtle" size="sm" data-delisted-restore @click="target = item; open = true">{{ t("admin.delisted.restore") }}</Button>
                </li>
            </ul>
        </AdminListFrame>
        <ReasonDialog v-model:open="open" :title="t('console.dialog.restoreTitle', {id: target?.pluginId ?? ''})" :description="t('console.dialog.restoreDesc')" :confirm-label="t('console.dialog.restoreConfirm')" :write="write" :action="restore" no-reason data-dialog="restore" @done="list.reload()" />
    </section>
</template>

<style scoped>
.market-delisted__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-delisted__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 56px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-delisted__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.market-delisted__id {
    font-family: var(--font-mono);
}

.market-delisted__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-delisted__reason {
    flex-basis: 100%;
    font-size: var(--text-sm);
}
</style>
