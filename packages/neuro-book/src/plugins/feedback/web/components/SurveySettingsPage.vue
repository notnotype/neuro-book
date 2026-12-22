<script setup lang="ts">
/**
 * 设置窗口“统计与隐私”页里“问卷与反馈”一组（同名 .md；docs/specs/feedback/surveys.md 输出 2、3、6、11、12、13，issue-reports.md 输出 8）：
 * “有问卷时邀请我”、问卷列表、“Agent 碰到问题时”、记下的问题与写给开发者。
 * 开关经传入的配置服务写用户层，写失败交给设置窗口的通知；列表取宿主读到的状态（`web/settings-page.ts` 先订阅 `changed`、再读、
 * 再手动取一次清单），“参加”“取消发送”与打开反馈窗口交给宿主。
 */
import {Badge, Button, Switch} from "@notnotype/nb-ui/components";
import type {BadgeTone} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";

import {feedbackSettings} from "../../shared/contracts";
import type {EntryState, FeedbackEntry, FeedbackView} from "../../shared/contracts";
import type {IssueSettingStatus} from "../../shared/issues";
import {useFeedbackText} from "../text";
import IssueSettingRow from "./IssueSettingRow.vue";

const props = withDefaults(defineProps<{
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 宿主读到的状态；还没读到为 null（列表空着、不写空态）。 */
    view: FeedbackView | null;
    /** 正在取消发送的问卷 id。 */
    cancelling: ReadonlyArray<string>;
    /** 问题报告的发送设置与前提不成立的原因；还没读到或没给为 null（那一行的选项停用）。 */
    issueStatus?: IssueSettingStatus | null;
    /** 记下了几份问题报告、其中几份还没发；还没读到为 null。 */
    issueCounts?: {readonly total: number; readonly pending: number} | null;
    /** 这个窗口能打开反馈窗口：不能时没有“记下的问题”“写给开发者”两行。 */
    canOpen?: boolean;
}>(), {issueStatus: null, issueCounts: null, canOpen: false});

const emit = defineEmits<{
    (event: "join", surveyId: string): void;
    (event: "cancel", surveyId: string): void;
    (event: "answer-issue-setting", value: "auto" | "never"): void;
    (event: "open", tab: "write" | "issues"): void;
}>();

const text = useFeedbackText();
const port = useText();
const {invites} = feedbackSettings.settings;

async function write(value: boolean): Promise<void> {
    const result = await props.settings.update(invites, value, {layer: "user"});
    if (!result.ok) props.reportWriteFailure(text("settings.invites.title"), {reason: settingsFailureText(result.code, port), detail: result.detail, uncertain: result.code === "unknown-outcome"});
}

/**
 * “当前问卷”那一行写的话（输出 3）：联网的前提不满足时写原因，原因优先于“暂时取不到”，再是没有问卷；都没有时为 null、没有这一行。
 * 前提不满足时服务端入口不取清单，`stale` 不会同时为真，这里仍按先后取一个。
 */
const notice = computed<"dev" | "env" | "stale" | "empty" | null>(() => {
    const view = props.view;
    if (view === null) return null;
    if (view.network !== "ok") return view.network;
    if (view.stale) return "stale";
    return view.entries.length === 0 ? "empty" : null;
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

const recorded = computed(() => {
    const counts = props.issueCounts;
    if (counts === null) return "";
    if (counts.total === 0) return text("page.recorded.none");
    return counts.pending === 0 ? text("page.recorded.count", {count: counts.total}) : text("page.recorded.waiting", {count: counts.total, pending: counts.pending});
});
</script>

<template>
    <div class="survey-settings" data-feedback-settings>
        <SettingsGroup :title="text('page.group')">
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
            <!-- 没有 `tag`：每一行都是卡片的直接子元素，行间的线由卡片画。 -->
            <TransitionGroup name="survey-settings-fade">
                <SettingsActionRow v-if="notice !== null" key="notice" :title="text('page.surveys')">
                    <Transition name="survey-settings-fade" mode="out-in">
                        <span :key="notice" class="survey-settings__value" role="status" :data-feedback-notice="notice">{{ text(`page.notices.${notice}`) }}</span>
                    </Transition>
                </SettingsActionRow>
                <SettingsActionRow
                    v-for="entry in view?.entries ?? []"
                    :key="`survey:${entry.surveyId}`"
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
            <IssueSettingRow :status="issueStatus" @answer="(value) => emit('answer-issue-setting', value)" />
            <SettingsActionRow v-if="canOpen" v-slot="{describedby}" :title="text('page.recorded.title')">
                <span class="survey-settings__tail">
                    <span class="survey-settings__value" data-feedback-recorded>{{ recorded }}</span>
                    <Button variant="secondary" size="sm" :aria-describedby="describedby" data-feedback-open="issues" @click="emit('open', 'issues')">{{ text("page.recorded.open") }}</Button>
                </span>
            </SettingsActionRow>
            <SettingsActionRow v-if="canOpen" v-slot="{describedby}" :title="text('page.write.title')">
                <Button variant="secondary" size="sm" :aria-describedby="describedby" data-feedback-open="write" @click="emit('open', 'write')">{{ text("page.write.open") }}</Button>
            </SettingsActionRow>
        </SettingsGroup>
    </div>
</template>

<style scoped>
.survey-settings__value {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

.survey-settings__tail {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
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
