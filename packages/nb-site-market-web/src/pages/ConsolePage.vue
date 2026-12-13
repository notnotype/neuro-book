<script setup lang="ts">
/** 控制台首页：发布者名、登记插件、我登记的插件。数据来自应用上下文里的 `/me`，写操作后刷新它。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {RouterLink} from "vue-router";

import {useAppContext} from "../app-context";
import MyPluginList from "../console/MyPluginList.vue";
import PublisherCards from "../console/PublisherCards.vue";
import RegisterForm from "../console/RegisterForm.vue";
import {useDocumentTitle} from "../document-title";
import PageTitle from "../components/PageTitle.vue";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("console.pageTitle"));

const account = computed(() => ctx.account.value);
const isAdmin = computed(() => ctx.user.value?.role === "admin");
const ownPublishers = computed(() => (account.value?.publishers ?? []).filter((publisher) => publisher.state === "active").map((publisher) => publisher.name));
</script>

<template>
    <div v-if="account" class="market-console" data-market-page="console">
        <PageTitle :title="t('console.title')" />
        <!-- 手机宽时顶栏里没有管理入口（见 SiteHeader），管理员从这里进。 -->
        <Button v-if="isAdmin" :as="RouterLink" to="/admin" variant="secondary" class="market-console__admin" data-console-admin-link>{{ t("admin.enter") }}</Button>
        <PublisherCards :publishers="account.publishers" />
        <RegisterForm :publishers="ownPublishers" />
        <MyPluginList :plugins="account.plugins" />
    </div>
</template>

<style scoped>
.market-console {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.market-console__admin {
    align-self: flex-start;
}
</style>
