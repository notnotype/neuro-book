<script setup lang="ts">
/**
 * 写反馈的发送前确认与结果（同名 .md；docs/specs/feedback/messages.md 输出 10、11、14、21）。显示的原文与交给服务端的请求体只差
 * 服务端在确认时才分配的 `messageId`（`../format.ts` 的 `previewBody`）；发送、重新载入、冲突都是会话的事。
 */
import {FEEDBACK_PATHS} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, Checkbox, CodeBlock, Collapsible, CollapsibleCard} from "@notnotype/nb-ui/components";
import type {CodeBlockLine} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref} from "vue";

import {previewBody} from "../format";
import {useFeedbackWindow} from "../session-context";
import {useFeedbackText} from "../text";

const {session, environment} = useFeedbackWindow();
const text = useFeedbackText();
const port = useText();

const buffer = computed(() => session.buffer.value);
const rawExpanded = ref(false);

// 标签列宽按语言取：英文标签更长，同一块里的值要对齐成一列。
const english = computed(() => port.locale.value.startsWith("en"));
const proofLabelWidth = computed(() => (english.value ? "4.25rem" : "3.75rem"));
const environmentLabelWidth = computed(() => (english.value ? "6.75rem" : "4rem"));

type ProofItem = {label: string; value: string; empty?: boolean};

const proofItems = computed<ProofItem[]>(() => {
    const draft = buffer.value;
    if (draft === null) return [];
    const contact = draft.contact.trim();
    return [
        {label: text("window.compose.categoryLabel"), value: text(`window.categories.${draft.category}`)},
        {label: text("window.compose.titleLabel"), value: draft.title.trim()},
        {label: text("window.compose.bodyLabel"), value: draft.body.trim()},
        {label: text("window.compose.contactLabel"), value: contact === "" ? text("window.preview.emptyContact") : contact, empty: contact === ""},
    ];
});

const environmentItems = computed<ProofItem[]>(() => {
    const env = environment();
    return [
        {label: text("environment.appVersion"), value: env.appVersion},
        {label: text("environment.channel"), value: text(`environment.channels.${env.channel}`)},
        {label: text("environment.form"), value: text(`environment.forms.${env.form}`)},
        {label: text("environment.os"), value: text(`environment.oses.${env.os}`)},
        {label: text("environment.locale"), value: text(`environment.locales.${env.locale}`)},
    ];
});

const rawLines = computed<CodeBlockLine[]>(() => {
    const draft = buffer.value;
    return draft === null ? [] : previewBody(draft, environment()).split("\n").map((line) => ({text: line}));
});

const recorded = computed(() => session.result.value === "recorded");
const toggleEnvironment = (value: boolean): void => void session.setIncludeEnvironment(value);
const viewSent = (): void => void session.setTab("sent");
const done = (): void => void session.finish();
</script>

<template>
    <div v-if="session.step.value === 'preview' && buffer !== null" class="fb-preview" data-feedback-preview>
        <section class="fb-proof" tabindex="-1" :aria-label="text('window.preview.summaryHeading')" data-feedback-summary>
            <div class="fb-proof__summary">
                <div class="fb-dl-wrap">
                    <dl class="fb-dl" :style="{'--fb-dl-label': proofLabelWidth}">
                        <template v-for="item in proofItems" :key="item.label">
                            <dt class="fb-dl__key">{{ item.label }}</dt>
                            <dd class="fb-dl__value" :data-empty="item.empty === true ? '' : undefined">{{ item.value }}</dd>
                        </template>
                    </dl>
                </div>
            </div>
            <div class="fb-proof__env">
                <Checkbox
                    :model-value="buffer.includeEnvironment"
                    :label="text('window.preview.includeEnvironment')"
                    :disabled="session.submitting.value"
                    data-feedback-env-toggle
                    @update:model-value="toggleEnvironment"
                />
                <Collapsible :open="buffer.includeEnvironment">
                    <div class="fb-proof__env-list" data-feedback-env-list>
                        <div class="fb-dl-wrap">
                            <dl class="fb-dl fb-dl--two" :style="{'--fb-dl-label': environmentLabelWidth}">
                                <template v-for="item in environmentItems" :key="item.label">
                                    <dt class="fb-dl__key">{{ item.label }}</dt>
                                    <dd class="fb-dl__value">{{ item.value }}</dd>
                                </template>
                            </dl>
                        </div>
                    </div>
                </Collapsible>
            </div>
        </section>

        <p class="fb-preview__destination" data-feedback-destination>
            <span class="i-lucide-globe fb-preview__destination-icon" aria-hidden="true" />
            <span>{{ text("window.preview.destination") }}<template v-if="buffer.body.trim() !== ''"> <span data-feedback-identity-reminder>{{ text("window.preview.identityReminder") }}</span></template></span>
        </p>

        <CollapsibleCard v-model:expanded="rawExpanded" :title="text('window.preview.rawHeading')" flush data-feedback-raw :data-collapsed="rawExpanded ? undefined : ''">
            <CodeBlock :lines="rawLines" :label="`POST ${FEEDBACK_PATHS.messages}`" wrap bare />
        </CollapsibleCard>
    </div>

    <div v-else-if="session.step.value === 'result' && session.result.value !== null" class="fb-result-wrap" data-feedback-result-page>
        <div class="fb-result" role="status" aria-atomic="true" :data-feedback-result="session.result.value">
            <span class="fb-result__icon" :data-kind="session.result.value" aria-hidden="true">
                <span :class="recorded ? 'i-lucide-circle-check' : 'i-lucide-clock-3'" />
            </span>
            <h2 class="fb-result__title">{{ recorded ? text("window.result.recorded") : text("window.result.uncertain") }}</h2>
            <div class="fb-result__actions">
                <Button variant="secondary" :data-feedback-view-sent="recorded ? '' : undefined" :data-feedback-view-pending="recorded ? undefined : ''" @click="viewSent">{{ recorded ? text("window.result.viewSent") : text("window.result.viewPending") }}</Button>
                <Button variant="primary" data-feedback-done @click="done">{{ text("window.result.done") }}</Button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.fb-preview {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-6) var(--fb-pad-x) var(--space-6);
}

.fb-proof {
    min-width: 0;
    overflow: hidden;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--control-surface);
    outline: none;
}

.fb-proof__summary {
    padding: var(--space-5) var(--space-6);
}

.fb-proof__env {
    padding: var(--space-5) var(--space-6);
    border-top: var(--border-w) solid var(--divider);
    background: var(--strip-surface);
}

.fb-proof__env-list {
    padding-top: var(--space-4);
    padding-left: 24px;
}

.fb-dl-wrap {
    min-width: 0;
    container-type: inline-size;
}

.fb-dl {
    display: grid;
    grid-template-columns: var(--fb-dl-label, fit-content(40%)) minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-4) var(--space-5);
    margin: 0;
}

.fb-dl--two {
    grid-template-columns:
        var(--fb-dl-label, fit-content(30%)) minmax(0, 1fr)
        var(--fb-dl-label, fit-content(30%)) minmax(0, 1fr);
    column-gap: var(--space-5);
}

@container (max-width: 359px) {
    .fb-dl--two {
        grid-template-columns: var(--fb-dl-label, fit-content(40%)) minmax(0, 1fr);
    }
}

.fb-dl__key {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.fb-dl__value {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
    user-select: text;
    white-space: pre-wrap;
}

.fb-dl__value[data-empty] {
    color: var(--text-muted);
}

@container (max-width: 390px) {
    .fb-proof__env-list {
        padding-left: 0;
    }
}

.fb-preview__destination {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    margin: 0;
    padding-inline: var(--space-1);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.fb-preview__destination-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-top: 2px;
}

.fb-result-wrap {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    padding: var(--space-7) var(--fb-pad-x);
}

.fb-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    max-width: 340px;
    text-align: center;
}

.fb-result__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: var(--space-5);
    font-size: 36px;
}

.fb-result__icon[data-kind="recorded"] {
    color: var(--accent-text);
}

.fb-result__icon[data-kind="uncertain"] {
    color: var(--status-warning);
}

.fb-result__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.fb-result__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-4);
    margin-top: var(--space-7);
}
</style>
