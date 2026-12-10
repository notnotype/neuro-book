<script setup lang="ts">
/**
 * 写反馈的编辑一步（同名 .md；docs/specs/feedback/messages.md 输出 1 到 9、19）。输入框读写 `session.buffer`：每次输入立即改缓冲，
 * 存盘与冲突都是会话的事；字段不合格时只给输入框画出错外观，原因写在窗口页脚（不在字段下另画一行，免得推动布局）。
 */
import {MESSAGE_BODY, MESSAGE_CATEGORIES, MESSAGE_TITLE, codePointLength} from "@notnotype/nb-site-feedback-contract/constants";
import type {DraftField} from "@notnotype/nb-site-feedback-contract/constants";
import {Badge, Button, Checkbox, EmptyState, Field, InfoTip, Input, SegmentedControl, Textarea} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed} from "vue";

import {MAX_USER_DRAFTS} from "../../shared/messages";
import {requestFieldFocus, useFeedbackWindow} from "../session-context";
import {useFeedbackText} from "../text";

/** 字数计数出现的门槛：标题到 70、正文到 3500 个码点才画，平时不打扰。 */
const TITLE_COUNTER_FROM = 70;
const BODY_COUNTER_FROM = 3500;

const {session} = useFeedbackWindow();
const text = useFeedbackText();
const port = useText();

const buffer = computed(() => session.buffer.value);
/** 正在提交：整张表停用。 */
const submitting = computed(() => session.submitting.value);
/** 冲突：不能再改，但文字要能选中复制（用户得把没存下的那段带走再重新载入），所以输入框用只读，不用停用。 */
const locked = computed(() => session.conflict.value);
const frozen = computed(() => locked.value || submitting.value);
const userDraftsFull = computed(() => session.draftsFull.value || session.drafts.value.filter((draft) => draft.owner === "user").length >= MAX_USER_DRAFTS);

const categoryOptions = computed<SegmentedControlOption[]>(() => MESSAGE_CATEGORIES.map((value) => ({value, label: text(`window.categories.${value}`)})));

// 联系方式的标签列宽：英文标签更长，同一行里输入框要与下面的勾选框左对齐。
const labelWidth = computed(() => (port.locale.value.startsWith("en") ? "4.5rem" : "3.75rem"));

const titleCount = computed(() => codePointLength(buffer.value?.title.trim() ?? ""));
const bodyCount = computed(() => codePointLength(buffer.value?.body.trim() ?? ""));
const showTitleCount = computed(() => titleCount.value >= TITLE_COUNTER_FROM);
const showBodyCount = computed(() => bodyCount.value >= BODY_COUNTER_FROM);

const invalidField = computed<DraftField | null>(() => {
    const status = session.status.value;
    return status.kind === "field" ? status.field : null;
});

const viewDrafts = (): void => void session.setTab("drafts");

/** 新建成功后焦点落到正文（外壳按 `focusRequest` 等正文挂上再聚焦）。 */
async function newDraft(): Promise<void> {
    await session.enter({kind: "new"});
    requestFieldFocus(session, "body");
}

function onCategory(value: SegmentedControlValue): void {
    if (value === "problem" || value === "suggestion" || value === "other") session.edit({category: value});
}
</script>

<template>
    <div v-if="buffer !== null" class="fb-compose" :style="{'--fb-label-w': labelWidth}" data-feedback-compose>
        <div class="fb-compose__top">
            <SegmentedControl
                :model-value="buffer.category"
                :options="categoryOptions"
                size="sm"
                :aria-label="text('window.compose.categoryLabel')"
                :disabled="frozen"
                data-feedback-category
                @update:model-value="onCategory"
            />
            <Transition name="fb-fade">
                <Badge v-if="buffer.origin === 'agent'" tone="accent" variant="soft" size="sm" icon-class="i-lucide-sparkles" class="shrink-0" data-feedback-ai-badge>{{ text("window.compose.aiDrafted") }}</Badge>
            </Transition>
        </div>

        <div class="fb-compose__title-row">
            <Field class="fb-compose__title-field" :label="text('window.compose.titleLabel')" required hide-label>
                <Input
                    variant="inline"
                    :model-value="buffer.title"
                    :placeholder="text('window.compose.titlePlaceholder')"
                    :disabled="submitting"
                    :readonly="locked"
                    :invalid="invalidField === 'title'"
                    autocomplete="off"
                    data-feedback-title
                    @update:model-value="(value: string) => session.edit({title: value})"
                />
            </Field>
            <Transition name="fb-fade">
                <span v-if="showTitleCount" class="fb-counter" :data-over="titleCount > MESSAGE_TITLE.maxLength ? '' : undefined" data-feedback-title-count>{{ text("window.compose.counter", {length: titleCount, max: MESSAGE_TITLE.maxLength}) }}</span>
            </Transition>
        </div>

        <Field class="fb-compose__body-field" :label="text('window.compose.bodyLabel')" required hide-label>
            <Textarea
                class="fb-compose__textarea"
                variant="bare"
                line-height="1.75"
                :model-value="buffer.body"
                :placeholder="text('window.compose.bodyPlaceholder')"
                :disabled="submitting"
                :readonly="locked"
                :invalid="invalidField === 'body'"
                data-feedback-body
                @update:model-value="(value: string) => session.edit({body: value})"
            />
        </Field>

        <div class="fb-compose__body-foot">
            <Transition name="fb-fade">
                <span v-if="showBodyCount" class="fb-counter" :data-over="bodyCount > MESSAGE_BODY.maxLength ? '' : undefined" data-feedback-body-count>{{ text("window.compose.counter", {length: bodyCount, max: MESSAGE_BODY.maxLength}) }}</span>
            </Transition>
        </div>

        <div class="fb-compose__extras">
            <Field :label="text('window.compose.contactLabel')" size="sm" layout="inline" :label-width="labelWidth">
                <Input
                    :model-value="buffer.contact"
                    size="md"
                    :placeholder="text('window.compose.contactPlaceholder')"
                    :disabled="submitting"
                    :readonly="locked"
                    :invalid="invalidField === 'contact'"
                    data-feedback-contact
                    @update:model-value="(value: string) => session.edit({contact: value})"
                >
                    <!-- 补充解释（为什么要这项数据）：收进说明图标，不摆在控件下方；“可选”已在占位符里。 -->
                    <template #suffix><InfoTip :text="text('window.compose.contactHint')" side="top" align="end" data-feedback-contact-hint /></template>
                </Input>
            </Field>
            <div class="fb-compose__env-row">
                <Checkbox
                    :model-value="buffer.includeEnvironment"
                    :label="text('window.compose.includeEnvironment')"
                    label-tone="secondary"
                    :disabled="frozen"
                    data-feedback-env-toggle
                    @update:model-value="(value: boolean) => session.edit({includeEnvironment: value})"
                />
            </div>
        </div>
    </div>

    <div v-else class="fb-compose-empty" data-feedback-compose-empty>
        <EmptyState
            :icon-class="userDraftsFull ? 'i-lucide-file-warning' : 'i-lucide-message-square-plus'"
            :title="userDraftsFull ? text('window.compose.fullTitle', {max: MAX_USER_DRAFTS}) : text('window.compose.noActiveTitle')"
            :description="userDraftsFull ? text('window.compose.fullDescription') : ''"
        >
            <template #action>
                <Button v-if="userDraftsFull" variant="secondary" data-feedback-view-drafts @click="viewDrafts">{{ text("window.compose.viewDrafts") }}</Button>
                <Button v-else variant="primary" data-feedback-new @click="newDraft">{{ text("window.compose.newDraft") }}</Button>
            </template>
        </EmptyState>
    </div>
</template>

<style scoped>
.fb-compose {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-height: 100%;
    padding: var(--space-5) var(--fb-pad-x) var(--space-3);
}

.fb-compose__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
    min-height: var(--control-h-sm);
    margin-bottom: var(--space-5);
}

.fb-compose__title-row {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    padding-bottom: var(--space-4);
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-compose__title-field {
    flex: 1;
    min-width: 0;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.fb-compose__body-field {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 88px;
    padding-top: var(--space-4);
}

.fb-compose__textarea {
    flex: 1 1 auto;
    min-height: 76px;
}

.fb-compose__body-foot {
    display: flex;
    flex-shrink: 0;
    justify-content: flex-end;
    align-items: center;
    height: 16px;
}

.fb-counter {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1;
    transition: color var(--motion-fast) var(--ease-layout);
}

.fb-counter[data-over] {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.fb-compose__extras {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: var(--space-3);
    padding-top: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
}

.fb-compose__env-row {
    padding-left: calc(var(--fb-label-w, 3.75rem) + var(--space-4));
}

.fb-compose-empty {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    padding: var(--space-7) var(--fb-pad-x);
}

@container (max-width: 390px) {
    .fb-compose__title-field {
        font-size: var(--text-md);
    }

    .fb-compose__env-row {
        padding-left: 0;
    }
}

.fb-fade-enter-active,
.fb-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-fade-enter-from,
.fb-fade-leave-to {
    opacity: 0;
}
</style>
