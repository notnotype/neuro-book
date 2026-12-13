<script setup lang="ts">
/** “没有找到”：未知地址、目录里没有的插件与发布者共用。带回首页的链接；页面不让搜索引擎收录。 */
import {Button} from "@notnotype/nb-ui/components";
import {RouterLink} from "vue-router";

import {useDocumentTitle, useNoindex} from "../document-title";
import {useMarketText, type MarketTextKey} from "../text";

const props = withDefaults(defineProps<{readonly title?: MarketTextKey}>(), {title: "notFound.title"});
const t = useMarketText();
useDocumentTitle(() => t(props.title));
useNoindex();
</script>

<template>
    <section class="market-not-found" data-market-page="not-found" data-market-not-found>
        <h1 class="market-not-found__title">{{ t(title) }}</h1>
        <p class="market-not-found__desc">{{ t("notFound.desc") }}</p>
        <Button :as="RouterLink" to="/" variant="subtle">{{ t("notFound.action") }}</Button>
    </section>
</template>

<style scoped>
.market-not-found {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-8) var(--market-shell-gutter);
}

.market-not-found__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-normal);
}

.market-not-found__desc {
    margin: 0;
    color: var(--text-secondary);
}
</style>
