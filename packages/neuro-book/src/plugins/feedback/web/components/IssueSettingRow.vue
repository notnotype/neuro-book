<script setup lang="ts">
/**
 * 设置窗口“问卷与反馈”一组里的“Agent 碰到问题时”（同名 .md；docs/specs/feedback/issue-reports.md 输出 8、10）：两选一的表单选块（`ChoiceGroup`），没回答过时两项都不选。
 * 不用 `SettingsRow`：它的“恢复默认”会把这个三态的设置恢复成“没问过”，而这个设置只能回答不能撤回。写入交给宿主。
 */
import {ChoiceGroup} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption, ChoiceGroupValue} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";

import {feedbackSettings} from "../../shared/contracts";
import type {IssueSettingStatus} from "../../shared/issues";
import {ISSUE_REASON_KEY} from "../issues";
import {useFeedbackText} from "../text";

const props = defineProps<{
    /** 发送设置与前提不成立的原因；还没读到为 null。 */
    status: IssueSettingStatus | null;
}>();

const emit = defineEmits<{
    (event: "answer", value: "auto" | "never"): void;
}>();

const text = useFeedbackText();
const {issueReports} = feedbackSettings.settings;

const options = computed<ChoiceGroupOption[]>(() => [
    {value: "auto", label: text("page.issues.auto")},
    {value: "never", label: text("page.issues.never")},
]);

/** 没回答过时传 null：两项都不选中。 */
const selected = computed<ChoiceGroupValue>(() => props.status?.setting ?? null);
const blocked = computed(() => props.status?.blocked ?? null);
const reason = computed(() => (blocked.value === null ? null : text(ISSUE_REASON_KEY[blocked.value])));
const disabled = computed(() => props.status === null || blocked.value !== null);

function choose(value: ChoiceGroupValue): void {
    if (value === "auto" || value === "never") emit("answer", value);
}
</script>

<template>
    <SettingsActionRow
        v-slot="{describedby}"
        :title="text('page.issues.title')"
        :description="reason"
        :data-settings-item="issueReports.key"
        :data-feedback-issue-setting="status === null ? undefined : (status.setting ?? 'unasked')"
        :data-feedback-issue-block="blocked ?? undefined"
    >
        <ChoiceGroup
            :model-value="selected"
            :options="options"
            size="sm"
            :disabled="disabled"
            :aria-label="text('page.issues.title')"
            :describedby="describedby"
            @update:model-value="choose"
        />
    </SettingsActionRow>
</template>
