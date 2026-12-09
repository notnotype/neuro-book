<script setup lang="ts">
/**
 * “反馈”设置页原型（同名 .md；w00053 t11 第 1 轮）。
 * 沿用 SurveySettingsPage 的组标题、SettingsRow 与 SettingsActionRow 版式，自上而下排：
 * 1. 把 Agent 遇到的问题发给开发者（自动发送 / 不发送，初值都没选）
 * 2. 邀请我参加问卷（Switch）
 * 3. 当前问卷列表（照旧）
 */
import {Badge, Button, SegmentedControl, Switch} from "@notnotype/nb-ui/components";
import type {BadgeTone, SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, useId} from "vue";

import type {SettingsService} from "nbook/shared/settings";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";

import {copyOf} from "./copy";
import type {
    FeedbackLocale,
    IssuePrerequisite,
    IssueReportSetting,
    NetworkPrerequisite,
    PrototypeSurveyItem,
    PrototypeSurveyState,
} from "./model";
import {draftFeedbackSettings} from "./settings-bridge";

const props = withDefaults(defineProps<{
    settings: SettingsService;
    issueSetting: IssueReportSetting;
    issuePrerequisite: IssuePrerequisite;
    surveyNetwork: NetworkPrerequisite;
    surveys: readonly PrototypeSurveyItem[];
    writable?: boolean;
    locale?: FeedbackLocale;
}>(), {
    writable: true,
    locale: "zh-CN",
});

const emit = defineEmits<{
    (event: "choose-issue-setting", choice: "auto" | "never"): void;
    (event: "toggle-invites", value: boolean): void;
    (event: "join-survey", surveyId: string): void;
    (event: "cancel-survey", surveyId: string): void;
}>();

const t = computed(() => copyOf(props.locale));
const issuesGroupId = useId();
const invitesGroupId = useId();
const surveysGroupId = useId();

const {issueReports, invites} = draftFeedbackSettings.settings;

const issueOptions = computed<SegmentedControlOption[]>(() => [
    {value: "auto", label: t.value.issues.autoSend},
    {value: "never", label: t.value.issues.neverSend},
]);

/** 没问过时传 null，使 SegmentedControl 两个选项都不选中。 */
const issueControlValue = computed<SegmentedControlValue>(() =>
    props.issueSetting === "unasked" ? null : props.issueSetting,
);

const issueReasonText = computed(() =>
    props.issuePrerequisite === "ok" ? null : t.value.issueReasons[props.issuePrerequisite],
);

const surveyNotice = computed(() =>
    props.surveyNetwork === "ok" ? null : t.value.surveyNetworkReasons[props.surveyNetwork],
);

const surveyBadges: Record<Exclude<PrototypeSurveyState, "open">, {tone: BadgeTone; key: "pending" | "done" | "unconfirmed"}> = {
    pending: {tone: "warning", key: "pending"},
    done: {tone: "success", key: "done"},
    unconfirmed: {tone: "neutral", key: "unconfirmed"},
};

function onIssueChange(value: SegmentedControlValue): void {
    if (value === "auto" || value === "never") {
        emit("choose-issue-setting", value);
    }
}

function metaOf(item: PrototypeSurveyItem): string | null {
    if (item.questionCount === null || item.closesMonth === null || item.closesDay === null) return null;
    return t.value.settings.surveyMeta(item.questionCount, item.closesMonth, item.closesDay);
}

function tailKey(item: PrototypeSurveyItem): string {
    if (item.state === "pending") return item.cancellable ? "pending-cancellable" : "pending";
    return item.state;
}
</script>

<template>
    <div class="fb-settings" data-feedback-settings-page>
        <section class="fb-settings__group" :aria-labelledby="issuesGroupId">
            <h3 :id="issuesGroupId" class="fb-settings__title">{{ t.settings.issuesGroup }}</h3>
            <SettingsRow :settings="settings" :setting="issueReports" layer="user">
                <template v-if="issueReasonText !== null" #description>
                    <span class="fb-settings__inline-reason" data-settings-issue-reason>{{ issueReasonText }}</span>
                </template>
                <template #default="slot">
                    <SegmentedControl
                        :id="slot.id"
                        :model-value="issueControlValue"
                        :options="issueOptions"
                        size="sm"
                        :disabled="slot.disabled || !writable || issuePrerequisite !== 'ok'"
                        :aria-labelledby="slot.labelId"
                        :describedby="slot.describedby"
                        data-settings-issue-control
                        @update:model-value="onIssueChange"
                    />
                </template>
            </SettingsRow>
        </section>

        <section class="fb-settings__group" :aria-labelledby="invitesGroupId">
            <h3 :id="invitesGroupId" class="fb-settings__title">{{ t.settings.invitesGroup }}</h3>
            <SettingsRow :settings="settings" :setting="invites" layer="user">
                <template #default="slot">
                    <Switch
                        :id="slot.id"
                        :model-value="slot.value === true"
                        :disabled="slot.disabled || !writable"
                        :aria-describedby="slot.describedby"
                        data-settings-invites-switch
                        @update:model-value="(value: boolean) => emit('toggle-invites', value)"
                    />
                </template>
            </SettingsRow>
        </section>

        <section class="fb-settings__group" :aria-labelledby="surveysGroupId">
            <div class="fb-settings__head">
                <h3 :id="surveysGroupId" class="fb-settings__heading">{{ t.settings.surveysGroup }}</h3>
                <Transition name="fb-settings-fade" mode="out-in">
                    <span v-if="surveyNotice !== null" :key="surveyNotice" class="fb-settings__notice" role="status">
                        {{ surveyNotice }}
                    </span>
                </Transition>
            </div>
            <div class="fb-settings__list">
                <SettingsActionRow
                    v-for="entry in surveys"
                    :key="entry.surveyId"
                    v-slot="{describedby}"
                    :title="entry.title"
                    :description="metaOf(entry)"
                    :data-survey-id="entry.surveyId"
                >
                    <Transition name="fb-settings-fade" mode="out-in">
                        <span :key="tailKey(entry)" class="fb-settings__tail">
                            <Button
                                v-if="entry.state === 'open'"
                                variant="secondary"
                                size="sm"
                                :aria-describedby="describedby"
                                @click="emit('join-survey', entry.surveyId)"
                            >{{ t.settings.surveyJoin }}</Button>
                            <template v-else>
                                <Badge :tone="surveyBadges[entry.state].tone" variant="soft" dot>
                                    {{ t.settings.surveyStates[surveyBadges[entry.state].key] }}
                                </Badge>
                                <Button
                                    v-if="entry.state === 'pending' && entry.cancellable"
                                    variant="secondary"
                                    size="sm"
                                    :aria-describedby="describedby"
                                    data-survey-cancel
                                    @click="emit('cancel-survey', entry.surveyId)"
                                >{{ t.settings.surveyCancel }}</Button>
                            </template>
                        </span>
                    </Transition>
                </SettingsActionRow>
            </div>
        </section>
    </div>
</template>

<style scoped>
.fb-settings {
    width: 100%;
    max-width: 720px;
}

.fb-settings__group {
    display: flex;
    flex-direction: column;
}

.fb-settings__group + .fb-settings__group {
    margin-top: var(--space-7);
}

.fb-settings__title,
.fb-settings__head {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-settings__title,
.fb-settings__heading {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

.fb-settings__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
}

.fb-settings__heading {
    margin: 0;
}

.fb-settings__notice {
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.fb-settings__inline-reason {
    color: var(--text-muted);
}

.fb-settings__list {
    display: flex;
    flex-direction: column;
}

.fb-settings__tail {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.fb-settings-fade-enter-active,
.fb-settings-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-settings-fade-enter-from,
.fb-settings-fade-leave-to {
    opacity: 0;
}
</style>
