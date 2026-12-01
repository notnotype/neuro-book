<script setup lang="ts">
/**
 * w00053 t09 第 1 轮静态稿：设置窗口的“统计”页加一行“打开统计”（同名 .md；开发者 2026-12-01 定的入口之一）。打开的仍是编辑区的标签页，
 * 设置窗口随之关闭。清除一行沿用 t06 的画法，说明里不再提视图上看不到的“错误次数”。
 */
import {Button} from "@notnotype/nb-ui/components";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
</script>

<template>
    <div class="stats-settings-r1">
        <section class="stats-settings-r1__group" aria-labelledby="stats-settings-r1-view">
            <h3 id="stats-settings-r1-view" class="stats-settings-r1__title">查看</h3>
            <SettingsActionRow v-slot="action" title="统计" description="每天写了多少字、用了哪些模型" :status="null">
                <Button variant="secondary" size="md" :aria-describedby="action.describedby">
                    <span class="i-lucide-chart-column" aria-hidden="true" />
                    打开统计
                </Button>
            </SettingsActionRow>
        </section>
        <section class="stats-settings-r1__group" aria-labelledby="stats-settings-r1-data">
            <h3 id="stats-settings-r1-data" class="stats-settings-r1__title">数据</h3>
            <SettingsActionRow v-slot="action" title="清除全部统计数据" description="删除本机记下的全部统计，删除后找不回" :status="null">
                <Button variant="danger" size="md" :aria-describedby="action.describedby">清除…</Button>
            </SettingsActionRow>
        </section>
    </div>
</template>

<style scoped>
.stats-settings-r1 {
    box-sizing: border-box;
    width: 100%;
    max-width: 720px;
    padding: var(--space-7) var(--space-6);
    color: var(--text-main);
}

.stats-settings-r1__group + .stats-settings-r1__group {
    margin-top: var(--space-8);
}

.stats-settings-r1__title {
    margin: 0 0 var(--space-4);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}
</style>
