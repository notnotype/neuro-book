<script setup lang="ts">
/** 设置窗口里的“Bot”页（同名 .md）：按页面模型摆左列、身份与主对话两组。 */
import {Button, Select, Spinner} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import type {BotItem} from "../../shared/contracts";
import {failureText} from "../failure-text";
import type {BotSettingsModel} from "../settings-page";
import {useBotsPageText} from "../text";
import BotIdentity from "./BotIdentity.vue";
import BotMainGroup from "./BotMainGroup.vue";
import BotRail from "./BotRail.vue";

const props = defineProps<{
    model: BotSettingsModel;
    avatarSource: (bot: BotItem) => string | null;
    reportWriteFailure: (subject: string, failure: {readonly reason: string; readonly uncertain?: boolean}) => void;
}>();

const emit = defineEmits<{
    (event: "open-profile", key: string): void;
}>();

const t = useBotsPageText();
const identity = ref<InstanceType<typeof BotIdentity> | null>(null);

const rail = computed(() => props.model.bots.value.map((bot) => ({id: bot.id, name: bot.name, avatar: props.avatarSource(bot)})));
const pickerOptions = computed(() => props.model.bots.value.map((bot) => ({value: bot.id, label: bot.name})));
const error = computed(() => (props.model.failure.value === null ? null : failureText(props.model.failure.value, t)));
const reportApproval = (_subject: string, failure: {readonly reason: string; readonly uncertain?: boolean}): void => props.reportWriteFailure(t("main.approvalSubject"), failure);

function openProfile(): void {
    const bot = props.model.current.value;
    if (bot !== null) emit("open-profile", bot.profile);
}
</script>

<template>
    <div class="bot-page" :data-state="model.state.value" data-bot-settings>
        <div v-if="model.state.value === 'loading'" class="bot-page__state" role="status" aria-busy="true">
            <Spinner />
            <p>{{ t("page.loading") }}</p>
        </div>
        <div v-else-if="model.state.value === 'failed'" class="bot-page__state" role="alert">
            <span class="i-lucide-circle-alert bot-page__state-icon" aria-hidden="true" />
            <p>{{ t("page.loadFailed", {code: model.failedCode.value ?? ""}) }}</p>
            <Button size="sm" variant="secondary" data-bot-settings-retry @click="model.retry()">{{ t("page.retry") }}</Button>
        </div>
        <div v-else-if="model.state.value === 'empty' || model.current.value === null" class="bot-page__state">
            <p>{{ t("page.empty") }}</p>
        </div>
        <div v-else class="bot-page__split">
            <BotRail class="bot-page__rail" :items="rail" :current="model.current.value.id" @select="model.select" />
            <div class="bot-page__main">
                <div class="bot-page__picker">
                    <Select :model-value="model.current.value.id" :options="pickerOptions" size="sm" :aria-label="t('page.rail')" data-bot-picker @update:model-value="model.select" />
                </div>
                <div class="bot-page__detail">
                    <BotIdentity
                        ref="identity"
                        :name="model.name.value"
                        :stored-name="model.current.value.name"
                        :avatar="avatarSource(model.current.value)"
                        :avatar-state="model.avatarState.value"
                        :can-reset="model.current.value.avatar.custom"
                        :error="error"
                        @name-focus="model.nameFocus()"
                        @name-input="model.nameInput"
                        @name-blur="model.nameBlur()"
                        @name-enter="model.nameEnter()"
                        @name-cancel="model.nameCancel()"
                        @reset="void model.resetAvatar()"
                    />
                    <BotMainGroup :profile-label="model.profileLabel.value" :main="model.main.value" :control="model.approvalControl.value ?? undefined" :report="reportApproval" @open-profile="openProfile" @retry="model.retryMain()" />
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.bot-page {
    height: 100%;
    min-height: 0;
    container-type: inline-size;
}

.bot-page__state {
    display: flex;
    height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.bot-page__state p {
    margin: 0;
}

.bot-page__state-icon {
    width: 20px;
    height: 20px;
    color: var(--status-danger);
}

.bot-page__split {
    display: flex;
    height: 100%;
    min-height: 0;
    gap: var(--space-5);
}

/* 自己滚动的区域会裁掉贴边控件的焦点环：四周留一点内边距（头像外圈与焦点环更宽，顶上多留一些）。 */
.bot-page__main {
    min-width: 0;
    flex: 1;
    overflow-y: auto;
    padding: var(--space-3) var(--space-2) var(--space-5);
}

.bot-page__detail {
    display: flex;
    max-width: 720px;
    flex-direction: column;
    gap: var(--space-7);
}

.bot-page__picker {
    display: none;
}

/* 页面不到 600px：左列收成顶上的下拉（输出 14，同 Profile 页）。 */
@container (max-width: 600px) {
    .bot-page__rail {
        display: none;
    }

    .bot-page__picker {
        display: grid;
        margin-bottom: var(--space-5);
    }
}
</style>
