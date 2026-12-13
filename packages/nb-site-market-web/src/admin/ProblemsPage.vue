<script setup lang="ts">
/** 管理区：副本问题。`hosted` 模式补副本时发现附件换过的版本，确认没问题后清除。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, onMounted} from "vue";
import {RouterLink} from "vue-router";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import {pluginPath} from "../catalog/paths";
import SectionHeading from "../console/SectionHeading.vue";
import {useWrite} from "../console/use-write";
import WriteStatus from "../console/WriteStatus.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";
import AdminListFrame from "./AdminListFrame.vue";
import {useAdminList} from "./use-admin-list";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.problems.title"));

const list = useAdminList((query, signal) => ctx.api.adminHostedProblems(query, signal));
onMounted(() => list.reload());
const data = computed(() => list.block.data.value);
const write = useWrite();

async function clear(pluginId: string, version: string): Promise<void> {
    const result = await write.run(() => ctx.api.adminClearHostedProblem(pluginId, version));
    if (result.ok) list.reload();
}
</script>

<template>
    <section>
        <SectionHeading>{{ t("admin.problems.title") }}</SectionHeading>
        <AdminListFrame name="problems" :state="list.block.state.value" :has-data="data !== null" :failure="list.block.failure.value" :retry-in="list.block.retryIn.value" :empty-text="t('admin.problems.empty')" :total="data?.total ?? 0" :page="list.page.value" :page-size="data?.pageSize ?? 20" @retry="list.block.run()" @page="list.go">
            <ul class="market-problems__list">
                <li v-for="item in data?.items ?? []" :key="`${item.pluginId}@${item.version}`" class="market-problems__row" :data-problem-row="`${item.pluginId}@${item.version}`">
                    <div class="market-problems__main">
                        <RouterLink :to="`/console${pluginPath(item.pluginId)}`" class="market-problems__id">{{ item.pluginId }}@{{ item.version }}</RouterLink>
                        <span class="market-problems__meta">{{ t(`console.versions.failure.${item.problem}`) }}<template v-if="item.recordedAt"> · {{ t("admin.problems.recorded", {time: fullDate(item.recordedAt)}) }}</template></span>
                    </div>
                    <Button variant="subtle" size="sm" :disabled="write.pending.value" data-problem-clear @click="clear(item.pluginId, item.version)">{{ t("admin.problems.clear") }}</Button>
                </li>
            </ul>
            <WriteStatus :write="write" />
        </AdminListFrame>
    </section>
</template>

<style scoped>
.market-problems__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-problems__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 56px;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-problems__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.market-problems__id {
    font-family: var(--font-mono);
}

.market-problems__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
