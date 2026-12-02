<script setup lang="ts">
/** “Bot”页的“主对话”一组（同名 .md）：岗位一行与嵌进来的审批模式控件。 */
import {Button, Spinner} from "@notnotype/nb-ui/components";
import {computed, useId} from "vue";
import type {Component} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {mainFailedText} from "../failure-text";
import type {MainView} from "../settings-page";
import {useBotsPageText} from "../text";
import {unavailableText} from "../unavailable-text";

const props = defineProps<{
    profileLabel: string | null;
    main: MainView;
    /** 嵌进来的审批模式控件；`main` 是 `ready` 时才用到，还没取到时不传。 */
    control?: Component;
    report: (subject: string, failure: {readonly reason: string; readonly uncertain?: boolean}) => void;
}>();

const emit = defineEmits<{
    (event: "open-profile"): void;
    (event: "retry"): void;
}>();

const t = useBotsPageText();
const titleId = useId();
// 打不开与不能用是同一种样子（原因加“重试”），原因各按各的写。原因放在行下的状态行（整行宽、会折行）：控件列只有 240px，
// 带工具 id 的原因放在里面会被截掉要补救的那一半。
const failedText = computed(() => {
    if (props.main.state === "failed") return mainFailedText(props.main.code, t);
    if (props.main.state === "unavailable") return unavailableText(props.main.reason, t);
    return null;
});
</script>

<template>
    <section class="bot-main" :aria-labelledby="titleId" :data-bot-main-state="main.state" data-bot-main>
        <h3 :id="titleId" class="bot-main__title">{{ t("main.title") }}</h3>
        <!-- Profile 列表还没取到时说明给空串：先占着说明那一行，取到后这一行不变高、下面的行不跳。 -->
        <SettingsActionRow :title="t('main.profile')" :description="profileLabel ?? ''" stack-narrow data-bot-profile>
            <template #default="{describedby}">
                <Button variant="secondary" size="sm" icon-class="i-lucide-user-round-cog" :aria-describedby="describedby" data-bot-profile-open @click="emit('open-profile')">{{ t("main.openProfile") }}</Button>
            </template>
        </SettingsActionRow>
        <SettingsActionRow :title="t('main.approval')" :status="failedText" tone="danger" stack-narrow data-bot-approval-row>
            <template #default="{describedby}">
                <div class="bot-main__control" data-bot-approval>
                    <Transition name="bot-main-fade" mode="out-in">
                        <div v-if="main.state === 'loading'" key="loading" class="bot-main__placeholder" role="status" aria-busy="true">
                            <Spinner size="sm" />
                            <span>{{ t("main.loading") }}</span>
                        </div>
                        <div v-else-if="main.state === 'failed' || main.state === 'unavailable'" :key="main.state" class="bot-main__failed">
                            <Button variant="ghost" size="sm" :aria-describedby="describedby" data-bot-main-retry @click="emit('retry')">{{ t("main.retry") }}</Button>
                        </div>
                        <component :is="control" v-else-if="control !== undefined" :key="`ready:${main.sessionId}`" :session-id="main.sessionId" :report="report" />
                    </Transition>
                </div>
            </template>
        </SettingsActionRow>
    </section>
</template>

<style scoped>
.bot-main {
    display: flex;
    flex-direction: column;
}

.bot-main__title {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.bot-main__control {
    display: grid;
    width: 240px;
    max-width: 100%;
}

/* 页面不到 600px：行把控件换到标题下面、左缘对标题（`stackNarrow`），控件列占满这一行，同 Profile 页的下拉；“重试”跟着靠左。 */
@container (max-width: 600px) {
    .bot-main__control {
        width: 100%;
    }

    .bot-main__failed {
        justify-content: flex-start;
    }
}

/* 占位与失败同控件的触发器一样高：换内容时这一行不跳。 */
.bot-main__placeholder,
.bot-main__failed {
    display: flex;
    min-height: var(--control-h-sm);
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
}

.bot-main__placeholder {
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bg-hover);
    color: var(--text-muted);
    cursor: not-allowed;
}

/* 原因在行下的状态行里（危险色），控件列只放“重试”，靠右对齐控件的右缘。 */
.bot-main__failed {
    justify-content: flex-end;
}

.bot-main-fade-enter-active,
.bot-main-fade-leave-active {
    transition: opacity var(--motion-base) var(--ease-standard);
}

.bot-main-fade-enter-from,
.bot-main-fade-leave-to {
    opacity: 0;
}
</style>
