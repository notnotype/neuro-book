<script setup lang="ts">
import {useAppContext} from "../app-context";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
</script>

<template>
    <footer class="market-footer">
        <div class="market-footer__inner">
            <span>{{ t("brand.name") }}</span>
            <div v-if="ctx.meta.value" class="market-footer__links">
                <a :href="ctx.meta.value.accountUrl" rel="noopener">{{ t("brand.accountCenter") }}</a>
                <a :href="ctx.meta.value.termsUrl" rel="noopener">{{ t("brand.terms") }}</a>
                <a :href="ctx.meta.value.privacyUrl" rel="noopener">{{ t("brand.privacy") }}</a>
            </div>
        </div>
    </footer>
</template>

<style scoped>
.market-footer {
    border-top: var(--border-w) solid var(--divider);
}

.market-footer__inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: 16px var(--market-shell-gutter);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-footer__links {
    display: inline-flex;
    align-items: center;
    gap: 16px;
}

.market-footer__links a {
    color: var(--text-secondary);
    text-decoration: none;
}

.market-footer__links a:hover {
    color: var(--text-main);
}
</style>
