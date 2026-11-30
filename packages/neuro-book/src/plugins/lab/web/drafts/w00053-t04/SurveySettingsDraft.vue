<script setup lang="ts">
/**
 * w00053 t04 第 1 轮静态稿：设置窗口里的“问卷”页（同名 .md）。只画内容区：“邀请我参加问卷”开关，下面是本机清单里合适的问卷。
 * 行用 `SettingsActionRow` 摆出与设置行相同的版式（真实页面用 `SettingsRow`），版式照 t07 的“隐私”页。
 */
import {Badge, Button, Switch} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {LISTED} from "./samples";

const props = withDefaults(defineProps<{
    invites?: boolean;
    /** 列表的样子：几份问卷、没有问卷、取不到新的。 */
    list?: "some" | "empty" | "stale";
    /** 联网的前提不满足的原因；有时页面上方一行写明，列表照常。 */
    offline?: "none" | "dev" | "env";
}>(), {invites: true, list: "some", offline: "none"});

const invitesOn = ref(props.invites);
watch(() => props.invites, (value) => {
    invitesOn.value = value;
});

const surveys = computed(() => props.list === "empty" ? [] : LISTED);
const notice = computed(() => props.offline === "dev" ? "此构建不取问卷" : props.offline === "env" ? "已关闭（环境变量）"
    : props.list === "stale" ? "暂时取不到新的问卷" : "");
</script>

<template>
    <div class="survey-settings-draft" data-survey-settings-draft>
        <header class="survey-settings-draft__head">
            <h2>问卷</h2>
        </header>

        <section class="survey-settings-draft__group" aria-labelledby="survey-draft-invites">
            <h3 id="survey-draft-invites" class="survey-settings-draft__title">邀请</h3>
            <SettingsActionRow title="邀请我参加问卷">
                <Switch v-model="invitesOn" aria-label="邀请我参加问卷" />
            </SettingsActionRow>
        </section>

        <section class="survey-settings-draft__group" aria-labelledby="survey-draft-list">
            <h3 id="survey-draft-list" class="survey-settings-draft__title">
                <span>当前问卷</span>
                <span v-if="notice" class="survey-settings-draft__notice">{{ notice }}</span>
            </h3>
            <SettingsActionRow
                v-for="survey in surveys"
                :key="survey.id"
                :title="survey.title"
                :description="`${survey.count} 道题，${survey.closes}`"
            >
                <Badge v-if="survey.state === 'done'" tone="success" variant="soft">已提交</Badge>
                <template v-else-if="survey.state === 'pending'">
                    <Badge tone="warning" variant="soft">待发送</Badge>
                    <Button variant="ghost" size="sm">取消发送</Button>
                </template>
                <Button v-else variant="secondary" size="md">参加</Button>
            </SettingsActionRow>
            <p v-if="surveys.length === 0" class="survey-settings-draft__empty">现在没有问卷</p>
        </section>
    </div>
</template>

<style scoped>
.survey-settings-draft {
    box-sizing: border-box;
    width: 100%;
    max-width: 720px;
    padding: var(--space-7) var(--space-6);
    color: var(--text-main);
}

.survey-settings-draft__head {
    margin-bottom: var(--space-7);
}

.survey-settings-draft__head h2 {
    margin: 0;
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
}

.survey-settings-draft__group {
    display: flex;
    flex-direction: column;
}

.survey-settings-draft__group + .survey-settings-draft__group {
    margin-top: var(--space-7);
}

/* 同“隐私”页的小组标题；联网前提不满足或取不到时，原因跟在组标题后面，不另占一行、不推动列表。 */
.survey-settings-draft__title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.survey-settings-draft__notice {
    font-size: var(--text-xs);
    font-weight: normal;
    color: var(--text-muted);
}

.survey-settings-draft__empty {
    margin: var(--space-4) 0 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}
</style>
