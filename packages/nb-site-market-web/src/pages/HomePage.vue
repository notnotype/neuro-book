<script setup lang="ts">
import {useMarketText} from "../text";

const t = useMarketText();
</script>

<template>
    <section class="market-home" data-market-home>
        <h1 class="market-home__title">{{ t("home.title") }}</h1>
    </section>
</template>

<style scoped>
.market-home {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-8) var(--market-shell-gutter);
}

.market-home__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    font-weight: var(--weight-medium);
}
</style>
