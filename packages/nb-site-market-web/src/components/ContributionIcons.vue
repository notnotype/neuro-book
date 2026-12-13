<script setup lang="ts">
/** 卡片行尾的贡献图标：服务端代码、浏览器代码、Agent 工具、视图；有才画，名称在悬停提示与读屏名称里。 */
import type {ContributionCounts} from "@notnotype/nb-site-market-contract/constants";
import {computed} from "vue";

import {useMarketText} from "../text";

const props = defineProps<{readonly contributes: ContributionCounts}>();
const t = useMarketText();

const items = computed(() => {
    const c = props.contributes;
    const list: {key: string; icon: string; label: string}[] = [];
    if (c.serverCode) list.push({key: "server", icon: "i-lucide-server", label: t("contributes.serverCode")});
    if (c.browserCode) list.push({key: "browser", icon: "i-lucide-code-xml", label: t("contributes.browserCode")});
    if (c.agentTools > 0) list.push({key: "tools", icon: "i-lucide-bot", label: t("contributes.agentTools", {count: c.agentTools})});
    if (c.views > 0) list.push({key: "views", icon: "i-lucide-layout-panel-left", label: t("contributes.views", {count: c.views})});
    return list;
});
</script>

<template>
    <span class="market-contrib" data-market-contrib>
        <span v-for="item in items" :key="item.key" :class="item.icon" class="market-contrib__icon" role="img" :title="item.label" :aria-label="item.label" />
    </span>
</template>

<style scoped>
.market-contrib {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
}

.market-contrib__icon {
    width: 14px;
    height: 14px;
}
</style>
