<script setup lang="ts">
/** 管理区：审计（只读）。管理员与应急命令行的每次处置：谁、做了什么、对谁、理由与时间，新的在前。 */
import {computed, onMounted} from "vue";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import SectionHeading from "../console/SectionHeading.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";
import AdminListFrame from "./AdminListFrame.vue";
import {useAdminList} from "./use-admin-list";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.audit.title"));

const list = useAdminList((query, signal) => ctx.api.adminAudit(query, signal));
onMounted(() => list.reload());
const data = computed(() => list.block.data.value);
</script>

<template>
    <section>
        <SectionHeading>{{ t("admin.audit.title") }}</SectionHeading>
        <AdminListFrame name="audit" :state="list.block.state.value" :has-data="data !== null" :failure="list.block.failure.value" :retry-in="list.block.retryIn.value" :empty-text="t('admin.audit.empty')" :total="data?.total ?? 0" :page="list.page.value" :page-size="data?.pageSize ?? 20" @retry="list.block.run()" @page="list.go">
            <ul class="market-audit__list">
                <li v-for="item in data?.items ?? []" :key="item.id" class="market-audit__row" :data-audit-row="item.id" :data-action="item.action">
                    <span class="market-audit__action">{{ t(`admin.audit.action.${item.action}`) }}</span>
                    <code class="market-audit__object">{{ item.object }}</code>
                    <span class="market-audit__who">{{ item.actor.kind === "admin" ? t("admin.audit.actor.admin", {id: item.actor.userId ?? 0}) : t(`admin.audit.actor.${item.actor.kind}`) }}</span>
                    <span class="market-audit__time">{{ fullDate(item.at) }}</span>
                    <span v-if="item.reason" class="market-audit__reason">{{ item.reason }}</span>
                </li>
            </ul>
        </AdminListFrame>
    </section>
</template>

<style scoped>
.market-audit__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-audit__row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-3);
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-audit__action {
    font-weight: var(--weight-medium);
}

.market-audit__object {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
}

.market-audit__who,
.market-audit__time {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-audit__reason {
    flex-basis: 100%;
    font-size: var(--text-sm);
}
</style>
