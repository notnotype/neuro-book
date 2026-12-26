<script setup lang="ts">
/** “Bot”页详情卡里主对话的两行（同名 .md）：换岗位的一行与嵌进来的审批模式控件。 */
import {Button, IconButton, Select, Spinner} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import type {Component} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {mainFailedText} from "../failure-text";
import type {MainView, ProfileOption} from "../settings-page";
import {useBotsPageText} from "../text";
import {unavailableText} from "../unavailable-text";

const props = defineProps<{
    /** 此刻的岗位 key。 */
    profile: string;
    /** 能选的岗位；还没取到时为 null。 */
    profiles: readonly ProfileOption[] | null;
    profileLocked: boolean;
    /** 换岗位没做成的一句。 */
    profileError: string | null;
    main: MainView;
    /** 嵌进来的审批模式控件；`main` 是 `ready` 时才用到，还没取到时不传。 */
    control?: Component;
    report: (subject: string, failure: {readonly reason: string; readonly uncertain?: boolean}) => void;
}>();

const emit = defineEmits<{
    (event: "profile", key: string): void;
    (event: "open-profile"): void;
    (event: "retry"): void;
}>();

const t = useBotsPageText();
const options = computed(() => (props.profiles ?? []).map((item) => ({value: item.key, label: item.name, ...(item.selectable ? {} : {disabled: true})})));
const description = computed(() => props.profiles?.find((item) => item.key === props.profile)?.description ?? "");
// 打不开与不能用是同一种样子（原因加“重试”），原因各按各的写。原因放在行下的状态行（整行宽、会折行）：控件列只有 240px，
// 带工具 id 的原因放在里面会被截掉要补救的那一半。
const failedText = computed(() => {
    if (props.main.state === "failed") return mainFailedText(props.main.code, t);
    if (props.main.state === "unavailable") return unavailableText(props.main.reason, t);
    return null;
});
</script>

<template>
    <div class="bot-main" :data-bot-main-state="main.state" data-bot-main>
        <!-- 岗位目录还没取到时说明给空串：先占着说明那一行，取到后这一行不变高、下面的行不跳。 -->
        <SettingsActionRow :title="t('main.profile')" :description="description" :status="profileError" tone="danger" stack-narrow data-bot-profile>
            <template #default="{describedby}">
                <div class="bot-main__control bot-main__role">
                    <Select
                        size="sm"
                        :model-value="profiles === null ? '' : profile"
                        :options="options"
                        :placeholder="t('main.profileLoading')"
                        :disabled="profiles === null"
                        :readonly="profileLocked"
                        :aria-label="t('main.profile')"
                        :aria-describedby="describedby"
                        data-bot-profile-select
                        @update:model-value="(key: string) => emit('profile', key)"
                    />
                    <IconButton size="sm" icon-class="i-lucide-corner-right-down" :title="t('main.openProfile')" :aria-label="t('main.openProfile')" data-bot-profile-open @click="emit('open-profile')" />
                </div>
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
    </div>
</template>

<style scoped>
/* 行间的线同 SettingsGroup：它只给卡片的直接子元素画，这两行隔着本组件的根。 */
.bot-main > * + * {
    border-top: var(--border-w) solid var(--divider);
}

.bot-main__control {
    display: grid;
    width: 240px;
    max-width: 100%;
}

.bot-main__role {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2);
}

/* 页面不到 600px：行把控件换到标题下面、左缘对标题（`stackNarrow`），控件列占满这一行；“重试”跟着靠左。 */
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
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bot-main-fade-enter-from,
.bot-main-fade-leave-to {
    opacity: 0;
}
</style>
