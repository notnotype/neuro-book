<script setup lang="ts">
/**
 * w00053 t06 第 1 轮静态稿：设置窗口里新加的“统计”页（同名 .md）。只画页面内容区：标题、一组“数据”、一行“清除全部统计数据”，
 * 点了弹确认框，确认后行下写“已清除”。设置窗口的导航轨与标题栏不画，评审板旁附现状截图。
 */
import {AlertDialog, Button} from "@notnotype/nb-ui/components";
import {ref, watch} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

const props = withDefaults(defineProps<{
    /** 画哪一步：还没点、确认框开着、已清除。 */
    step?: "idle" | "confirm" | "done";
}>(), {step: "idle"});

const confirming = ref(props.step === "confirm");
const cleared = ref(props.step === "done");
watch(() => props.step, (step) => {
    confirming.value = step === "confirm";
    cleared.value = step === "done";
});
</script>

<template>
    <div class="stats-settings-draft">
        <header class="stats-settings-draft__head">
            <h2>统计</h2>
            <span>本机记下的字数与模型用量</span>
        </header>
        <section class="stats-settings-draft__group" aria-labelledby="stats-settings-draft-data">
            <h3 id="stats-settings-draft-data" class="stats-settings-draft__title">数据</h3>
            <SettingsActionRow
                v-slot="action"
                title="清除全部统计数据"
                description="删除本机记下的字数、模型用量与错误次数，删除后找不回"
                :status="cleared ? '已清除' : null"
                tone="success"
            >
                <Button variant="danger" size="md" :aria-describedby="action.describedby" data-stats-clear @click="confirming = true">清除…</Button>
            </SettingsActionRow>
        </section>
        <AlertDialog
            v-model:open="confirming"
            title="清除全部统计数据？"
            description="本机记下的每天字数、模型用量与错误次数都会删除，无法恢复。作品、设置与 Agent 会话不受影响。"
            confirm-label="清除"
            cancel-label="取消"
            tone="danger"
            @confirm="cleared = true"
        />
    </div>
</template>

<style scoped>
.stats-settings-draft {
    box-sizing: border-box;
    width: 100%;
    max-width: 720px;
    padding: var(--space-7) var(--space-6);
    color: var(--text-main);
}

.stats-settings-draft__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-5);
    margin-bottom: var(--space-7);
}

.stats-settings-draft__head h2 {
    margin: 0;
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
}

.stats-settings-draft__head span {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.stats-settings-draft__group {
    display: flex;
    flex-direction: column;
}

/* 同网络页的小组标题：带分隔线的小号粗体。 */
.stats-settings-draft__title {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}
</style>
