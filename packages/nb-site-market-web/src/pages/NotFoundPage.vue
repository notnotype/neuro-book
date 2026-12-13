<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {RouterLink} from "vue-router";

import {useMarketText} from "../text";

const t = useMarketText();
</script>

<template>
    <section class="market-not-found" data-market-not-found>
        <h1 class="market-not-found__title">{{ t("notFound.title") }}</h1>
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
    font-weight: var(--weight-medium);
}

.market-not-found__desc {
    margin: 0;
    color: var(--text-secondary);
}
</style>
