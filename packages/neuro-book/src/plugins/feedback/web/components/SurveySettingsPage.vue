<script setup lang="ts">
/**
 * 设置窗口的“反馈”页（同名 .md；docs/specs/feedback/surveys.md 输出 2、3、6、11、12、13，issue-reports.md 输出 8）：最上面是“Agent 遇到的问题”
 * 的发送设置行，下面是“邀请我参加问卷”开关与问卷列表。
 * 开关经传入的配置服务写用户层，写失败交给设置窗口的通知；列表取宿主读到的状态（`web/settings-page.ts` 先订阅 `changed`、再读、
 * 再手动取一次清单），“参加”“取消发送”交给宿主。
 */
import {Badge, Button, Switch} from "@notnotype/nb-ui/components";
import type {BadgeTone} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, useId} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";

import {feedbackSettings} from "../../shared/contracts";
import type {EntryState, FeedbackEntry, FeedbackView} from "../../shared/contracts";
import type {IssueSettingStatus} from "../../shared/issues";
import {useFeedbackText} from "../text";
import IssueSettingRow from "./IssueSettingRow.vue";

const props = defineProps<{
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 宿主读到的状态；还没读到为 null（列表空着、不写空态）。 */
    view: FeedbackView | null;
    /** 正在取消发送的问卷 id。 */
    cancelling: ReadonlyArray<string>;
    /** 问题报告的发送设置与前提不成立的原因；还没读到或没给为 null（那一行的选项停用）。 */
    issueStatus?: IssueSettingStatus | null;
}>();

const emit = defineEmits<{
    (event: "join", surveyId: string): void;
    (event: "cancel", surveyId: string): void;
    (event: "answer-issue-setting", value: "auto" | "never"): void;
}>();

const text = useFeedbackText();
const port = useText();
const issuesId = useId();
const invitesId = useId();
const surveysId = useId();
const {invites} = feedbackSettings.settings;

async function write(value: boolean): Promise<void> {
    const result = await props.settings.update(invites, value, {layer: "user"});
    if (!result.ok) props.reportWriteFailure(text("settings.invites.title"), {reason: settingsFailureText(result.code, port), detail: result.detail, uncertain: result.code === "unknown-outcome"});
}

/**
 * 组标题旁的提示（输出 3）：联网的前提不满足时写原因，原因优先于“暂时取不到”；都没有时为 null。前提不满足时服务端入口不取清单，
 * `stale` 不会同时为真，这里仍按先后取一个，页面上至多一句。
 */
const notice = computed<"dev" | "env" | "stale" | null>(() => {
    const view = props.view;
    if (view === null) return null;
    if (view.network !== "ok") return view.network;
    return view.stale ? "stale" : null;
});

/** “n 道题，m 月 d 日截止”：截止日按本机时区；问卷已离开清单（只剩待发的答卷）时没有说明。 */
function metaOf(entry: FeedbackEntry): string | null {
    if (entry.survey === null) return null;
    const closes = new Date(entry.survey.closesAt);
    return text("page.meta", {count: entry.survey.questions.length, month: closes.getMonth() + 1, day: closes.getDate()});
}

/** 有徽标的状态：色调与文字（计划第 8 节）；`open` 没有徽标，行尾是“参加”。 */
const BADGES = {
    pending: {tone: "warning", key: "page.states.pending"},
    done: {tone: "success", key: "page.states.done"},
    unconfirmed: {tone: "neutral", key: "page.states.unconfirmed"},
} as const satisfies Record<Exclude<EntryState, "open">, {tone: BadgeTone; key: string}>;

/** 行尾那一列的样子；换了就整列淡出淡入。 */
function tailKey(entry: FeedbackEntry): string {
    if (entry.state === "open") return entry.survey === null ? "none" : "open";
    if (entry.state === "pending") return entry.cancellable ? "pending-cancellable" : "pending";
    return entry.state;
}
</script>

<template>
    <div class="survey-settings" data-feedback-settings>
        <section class="survey-settings__group" :aria-labelledby="issuesId">
            <h3 :id="issuesId" class="survey-settings__title">{{ text("page.issues.group") }}</h3>
            <IssueSettingRow :status="issueStatus ?? null" @answer="(value) => emit('answer-issue-setting', value)" />
        </section>

        <section class="survey-settings__group" :aria-labelledby="invitesId">
            <h3 :id="invitesId" class="survey-settings__title">{{ text("page.invites") }}</h3>
            <SettingsRow :settings="settings" :setting="invites" layer="user">
                <template #default="slot">
                    <Switch
                        :id="slot.id"
                        :model-value="slot.value === true"
                        :disabled="slot.disabled || !writable"
                        :aria-describedby="slot.describedby"
                        data-feedback-invites
                        @update:model-value="(value: boolean) => write(value)"
                    />
                </template>
            </SettingsRow>
        </section>

        <section class="survey-settings__group" :aria-labelledby="surveysId">
            <div class="survey-settings__head">
                <h3 :id="surveysId" class="survey-settings__heading">{{ text("page.surveys") }}</h3>
                <Transition name="survey-settings-fade" mode="out-in">
                    <span v-if="notice !== null" :key="notice" class="survey-settings__notice" role="status" :data-feedback-notice="notice">{{ text(`page.notices.${notice}`) }}</span>
                </Transition>
            </div>
            <TransitionGroup name="survey-settings-fade" tag="div" class="survey-settings__list">
                <SettingsActionRow
                    v-for="entry in view?.entries ?? []"
                    :key="entry.surveyId"
                    v-slot="{describedby}"
                    :title="entry.title"
                    :description="metaOf(entry)"
                    :data-feedback-survey="entry.surveyId"
                    :data-state="entry.state"
                >
                    <Transition name="survey-settings-fade" mode="out-in">
                        <span :key="tailKey(entry)" class="survey-settings__tail">
                            <Button
                                v-if="entry.state === 'open' && entry.survey !== null"
                                variant="secondary"
                                size="sm"
                                :aria-describedby="describedby"
                                @click="emit('join', entry.surveyId)"
                            >{{ text("page.join") }}</Button>
                            <template v-else-if="entry.state !== 'open'">
                                <Badge :tone="BADGES[entry.state].tone" variant="soft" dot>{{ text(BADGES[entry.state].key) }}</Badge>
                                <Button
                                    v-if="entry.state === 'pending' && entry.cancellable"
                                    variant="secondary"
                                    size="sm"
                                    :loading="cancelling.includes(entry.surveyId)"
                                    :aria-describedby="describedby"
                                    data-feedback-cancel
                                    @click="emit('cancel', entry.surveyId)"
                                >{{ text("page.cancel") }}</Button>
                            </template>
                        </span>
                    </Transition>
                </SettingsActionRow>
            </TransitionGroup>
            <Transition name="survey-settings-fade">
                <p v-if="view !== null && view.entries.length === 0" class="survey-settings__empty" :data-feedback-notice="notice === null ? 'empty' : undefined">{{ text("page.notices.empty") }}</p>
            </Transition>
        </section>
    </div>
</template>

<style scoped>
.survey-settings__group {
    display: flex;
    flex-direction: column;
}

.survey-settings__group + .survey-settings__group {
    margin-top: var(--space-7);
}

/* 同“隐私”页的小组标题：带分隔线的小号粗体。 */
.survey-settings__title,
.survey-settings__head {
    margin: 0 0 var(--space-1);
    padding-bottom: var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.survey-settings__title,
.survey-settings__heading {
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

/* 提示跟在组标题右端，不另占一行、不推动列表。 */
.survey-settings__head {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
}

.survey-settings__heading {
    margin: 0;
}

.survey-settings__notice {
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-settings__list {
    display: flex;
    flex-direction: column;
}

.survey-settings__tail {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
}

.survey-settings__empty {
    margin: 0;
    padding-block: var(--space-4);
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.survey-settings-fade-enter-active,
.survey-settings-fade-leave-active {
    transition-property: opacity;
    transition-duration: var(--motion-fast);
}

.survey-settings-fade-enter-from,
.survey-settings-fade-leave-to {
    opacity: 0;
}
</style>
