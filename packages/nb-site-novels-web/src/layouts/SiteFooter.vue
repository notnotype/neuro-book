<script setup lang="ts">
import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
</script>

<template>
    <footer class="novels-footer">
        <div class="novels-footer__inner">
            <span>{{ t("brand.name") }}</span>
            <div v-if="ctx.meta.value" class="novels-footer__links">
                <a :href="ctx.meta.value.accountUrl" rel="noopener">{{ t("brand.accountCenter") }}</a>
                <a :href="ctx.meta.value.termsUrl" rel="noopener">{{ t("brand.terms") }}</a>
                <a :href="ctx.meta.value.privacyUrl" rel="noopener">{{ t("brand.privacy") }}</a>
            </div>
        </div>
    </footer>
</template>

<style scoped>
.novels-footer {
    border-top: var(--border-w) solid var(--divider);
}

.novels-footer__inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    box-sizing: border-box;
    width: 100%;
    max-width: var(--novels-shell-width);
    margin-inline: auto;
    padding: 16px 24px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.novels-footer__links {
    display: inline-flex;
    align-items: center;
    gap: 16px;
}

.novels-footer__links a {
    color: var(--text-secondary);
    text-decoration: none;
}

.novels-footer__links a:hover {
    color: var(--text-main);
}

@media (max-width: 960px) {
    .novels-footer__inner {
        padding-inline: 20px;
    }
}

@media (max-width: 720px) {
    .novels-footer__inner {
        padding-inline: 16px;
    }
}
</style>
