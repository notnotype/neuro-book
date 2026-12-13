<script setup lang="ts">
/** 管理区：待批准。按插件分组，批准或拒绝成功后重读队列。 */
import {computed, onMounted} from "vue";

import {useAppContext} from "../app-context";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import BlockError from "../components/BlockError.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";
import {groupQueue} from "./queue-groups";
import QueueGroupCard from "./QueueGroupCard.vue";
import SectionHeading from "../console/SectionHeading.vue";
import {EmptyState, Skeleton} from "@notnotype/nb-ui/components";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.queue.title"));

const block = useCatalogBlock((signal) => ctx.api.adminQueue(signal), (queue) => queue.versions.length === 0 && queue.sources.length === 0);
onMounted(() => void block.run());
const groups = computed(() => (block.data.value === null ? [] : groupQueue(block.data.value)));
</script>

<template>
    <section data-block="queue" :data-state="block.state.value">
        <SectionHeading>{{ t("admin.queue.title") }}</SectionHeading>
        <BlockError v-if="block.state.value === 'error'" block="queue" :failure="block.failure.value" :retry-in="block.retryIn.value" :title="t('admin.list.loadFailed')" @retry="block.run()" />
        <Skeleton v-if="block.data.value === null && block.state.value !== 'error'" shape="block" height="160px" />
        <EmptyState v-else-if="block.state.value === 'empty'" :title="t('admin.queue.empty')" icon-class="i-lucide-check-check" data-admin-empty />
        <div v-else class="market-queue">
            <QueueGroupCard v-for="group in groups" :key="group.pluginId" :group="group" @changed="block.run()" />
        </div>
    </section>
</template>

<style scoped>
.market-queue {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}
</style>
