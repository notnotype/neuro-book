<script setup lang="ts">
/**
 * 改截止与上限（同名 .md；计划 3.4）。只发改过的项：`PATCH` 至少要一项，两项都没改时不发、直接关上。
 * 规则照 `site.feedback` 的接口表：截止晚于现在、至多发布后 `CLOSES_WITHIN_DAYS` 天；上限不少于已收的份数。服务端照样再判一遍，
 * 它回的失败写在状态行；`not_found` 另发 `missing`，别的另发 `failed`（结果页据此重读）。
 */

import {CLOSES_WITHIN_DAYS, MAX_RESPONSES} from "@notnotype/nb-site-feedback-contract/constants";
import type {PatchSurveyRequest, SurveyDetail} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, ModalDialog, NumberInput} from "@notnotype/nb-ui/components";
import {computed, shallowRef, useId, watch} from "vue";

import {useSite} from "../../../context";
import type {Failure} from "../../../http/core";
import type {FeedbackAdminApi} from "../../../http/feedback-admin";
import {locale} from "../../../locale";
import {useFormFeedback} from "../../form-feedback";
import {useAdminText} from "../text";
import ClosesAtInput from "./ClosesAtInput.vue";
import {integerOf} from "./model";

const props = defineProps<{
    open: boolean;
    survey: Pick<SurveyDetail, "id" | "closesAt" | "maxResponses" | "responseCount" | "publishedAt">;
    api: FeedbackAdminApi;
}>();

const emit = defineEmits<{
    (event: "update:open", open: boolean): void;
    (event: "done"): void;
    (event: "missing"): void;
    (event: "failed", failure: Failure): void;
}>();

const DAY_MS = 86_400_000;

const {clock} = useSite();
const t = useAdminText();
const closesId = useId();
const maxId = useId();
const numbers = computed(() => new Intl.NumberFormat(locale.value));

const closesAt = shallowRef<string | null>(null);
/** “时:分”写到一半、写法不对：这时的截止不算数。 */
const closesTyping = shallowRef(false);
const maxText = shallowRef("");
const submitting = shallowRef(false);

const feedback = useFormFeedback<never>(shallowRef(null), clock, {owner: "feedback"});
const {statusSteady} = feedback;

/**
 * 判“截止晚于现在”用的“此刻”：存成响应式的值，打开、改截止、点保存时换成当时。计算属性不会因为时间走了而重算，对话框开着过了
 * 截止时刻再点保存，判的是点的那一刻。
 */
const judgedAt = shallowRef(clock.now());

watch(
    () => props.open,
    (open) => {
        if (!open) return;
        closesAt.value = props.survey.closesAt;
        closesTyping.value = false;
        judgedAt.value = clock.now();
        maxText.value = String(props.survey.maxResponses);
        feedback.reset();
    },
    {immediate: true},
);

const minResponses = computed(() => Math.max(MAX_RESPONSES.min, props.survey.responseCount));

watch(closesAt, () => {
    judgedAt.value = clock.now();
});

const closesFits = computed(() => {
    if (closesTyping.value || closesAt.value === null) return false;
    const at = Date.parse(closesAt.value);
    const publishedAt = props.survey.publishedAt === null ? Number.NaN : Date.parse(props.survey.publishedAt);
    return at > judgedAt.value && at <= publishedAt + CLOSES_WITHIN_DAYS * DAY_MS;
});

const maxValue = computed(() => integerOf(maxText.value));
const maxFits = computed(() => Number.isInteger(maxValue.value) && maxValue.value >= minResponses.value && maxValue.value <= MAX_RESPONSES.max);

/** 改过的项；没改的不带。 */
const patch = computed<PatchSurveyRequest>(() => ({
    ...(closesAt.value !== null && closesAt.value !== props.survey.closesAt ? {closesAt: closesAt.value} : {}),
    ...(maxFits.value && maxValue.value !== props.survey.maxResponses ? {maxResponses: maxValue.value} : {}),
}));

/** 有没保存的改动：截止或上限的输入与问卷现在的值不同（含写到一半不合规则的）；`ModalDialog` 据此在关闭前问一句。 */
const dirty = computed(() => closesAt.value !== props.survey.closesAt || closesTyping.value || maxText.value !== String(props.survey.maxResponses));

const canSubmit = computed(() => closesFits.value && maxFits.value && !submitting.value && !feedback.waiting.value);

async function submit(): Promise<void> {
    judgedAt.value = clock.now();
    if (!canSubmit.value) return;
    const body = patch.value;
    if (body.closesAt === undefined && body.maxResponses === undefined) {
        emit("update:open", false);
        return;
    }
    submitting.value = true;
    feedback.reset();
    try {
        const result = await props.api.patchSurvey(props.survey.id, body);
        if (result.ok) {
            emit("done");
            emit("update:open", false);
            return;
        }
        if (!feedback.showFailure(result.failure)) return;
        if (result.failure.kind === "code" && result.failure.code === "not_found") emit("missing");
        else emit("failed", result.failure);
    } finally {
        submitting.value = false;
    }
}
</script>

<template>
    <!-- 挡页面：网页表单，官方站是给访客看的网页，表单居中挡页面 -->
    <ModalDialog
        :open="open"
        size="md"
        :title="t('admin.surveys.results.limitsDialog.title')"
        :status="statusSteady"
        :busy="submitting"
        :close-on-overlay="false"
        :dirty="dirty"
        data-survey-limits
        @update:open="emit('update:open', $event)"
    >
        <form id="survey-limits-form" class="survey-limits" novalidate @submit.prevent="submit">
            <div class="survey-limits__field">
                <label :for="closesId">{{ t("admin.surveys.results.limitsDialog.closesAt") }}</label>
                <ClosesAtInput :id="closesId" v-model="closesAt" :invalid="!closesFits" @update:typing="closesTyping = $event" />
                <small :class="{'is-error': !closesFits}">
                    <Transition name="survey-limits-fade" mode="out-in">
                        <span :key="closesFits ? 'hint' : 'rule'">{{ closesFits ? t("admin.surveys.results.limitsDialog.closesAtHint", {days: CLOSES_WITHIN_DAYS}) : t("admin.surveys.results.limitsDialog.rules.closesAt", {days: CLOSES_WITHIN_DAYS}) }}</span>
                    </Transition>
                </small>
            </div>
            <div class="survey-limits__field">
                <label :for="maxId">{{ t("admin.surveys.results.limitsDialog.maxResponses") }}</label>
                <NumberInput :id="maxId" v-model="maxText" :min="String(minResponses)" :max="String(MAX_RESPONSES.max)" :invalid="!maxFits" />
                <small :class="{'is-error': !maxFits}">
                    <Transition name="survey-limits-fade" mode="out-in">
                        <span :key="maxFits ? 'hint' : 'rule'">{{ maxFits
                            ? t("admin.surveys.results.limitsDialog.maxResponsesHint", {count: numbers.format(survey.responseCount)})
                            : t("admin.surveys.results.limitsDialog.rules.maxResponses", {min: numbers.format(minResponses), max: numbers.format(MAX_RESPONSES.max)}) }}</span>
                    </Transition>
                </small>
            </div>
        </form>
        <template #footer="{cancel}">
            <Button variant="secondary" :disabled="submitting" @click="cancel">{{ t("admin.list.cancel") }}</Button>
            <Button variant="primary" type="submit" form="survey-limits-form" :disabled="!canSubmit" :loading="submitting">{{ t("admin.surveys.results.limitsDialog.submit") }}</Button>
        </template>
    </ModalDialog>
</template>

<style scoped>
.survey-limits {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.survey-limits__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.survey-limits__field > label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

/* 规则常驻在控件下面；不合时原地换成规则，高度不变。 */
.survey-limits__field small {
    min-height: 18px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

.survey-limits__field small.is-error {
    color: var(--status-danger);
}

.survey-limits-fade-enter-active,
.survey-limits-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.survey-limits-fade-enter-from,
.survey-limits-fade-leave-to {
    opacity: 0;
}
</style>
