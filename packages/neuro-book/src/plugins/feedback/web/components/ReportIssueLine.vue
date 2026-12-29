<script setup lang="ts">
/**
 * 对话里 `report_issue` 调用展开后的内容（同名 .md；docs/specs/feedback/issue-reports.md 输出 17）：记下的工具与脱敏后的简述。
 * 行本身（图标、“向开发者报告了一个问题”、状态、展开）由 `agent.toolCards` 的接收者画，标题来自贡献声明的 `title`（`../tool-cards.ts`）；
 * 失败的原因由对话视图的详情容器画，这里不画。
 */
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import {computed} from "vue";

import {useFeedbackText} from "../text";

const props = withDefaults(defineProps<{
    call: ToolCallView;
    /** 包装组件传来的会话编号；这里不用它，声明出来是免得它落成根节点上的 attribute。 */
    sessionId?: string | null;
}>(), {sessionId: null});

const text = useFeedbackText();

/** 一个 JSON 对象里的字符串字段；不是对象或字段不是字符串时为空串。 */
function field(source: unknown, key: "tool" | "category" | "errorCode" | "issue" | "expected" | "steps"): string {
    if (source === null || typeof source !== "object" || Array.isArray(source)) return "";
    const value = (source as Record<string, unknown>)[key];
    return typeof value === "string" ? value : "";
}

const KNOWN_CATEGORIES = new Set(["tool", "ui", "cli", "provider", "canon", "plot", "agent", "doc", "other"]);

/** 记下的工具、分类与脱敏后的结构化字段：先取服务端记下的那一份（工具结果的 `details`），没有结果时取调用参数。 */
const recorded = computed(() => {
    const details = props.call.result?.details;
    const category = field(details, "category") || field(props.call.args, "category");
    return {
        tool: field(details, "tool") || field(props.call.args, "tool"),
        category: KNOWN_CATEGORIES.has(category) ? text(`window.issues.categories.${category}`) : category,
        errorCode: field(details, "errorCode") || field(props.call.args, "errorCode"),
        issue: field(details, "issue") || field(props.call.args, "issue"),
        expected: field(details, "expected") || field(props.call.args, "expected"),
        steps: field(details, "steps") || field(props.call.args, "steps"),
    };
});

const failed = computed(() => props.call.status === "error" || props.call.status === "invalid" || props.call.status === "unknown");
</script>

<template>
    <dl v-if="!failed" class="fb-issue-detail" data-feedback-card="issue" :data-state="call.status === 'success' ? 'done' : 'running'">
        <div class="fb-issue-detail__row">
            <dt>{{ text("tools.issueLine.tool") }}</dt>
            <dd><code>{{ recorded.tool }}</code></dd>
        </div>
        <div v-if="recorded.category !== ''" class="fb-issue-detail__row">
            <dt>{{ text("tools.issueLine.category") }}</dt>
            <dd>{{ recorded.category }}</dd>
        </div>
        <div v-if="recorded.errorCode !== ''" class="fb-issue-detail__row">
            <dt>{{ text("tools.issueLine.errorCode") }}</dt>
            <dd><code>{{ recorded.errorCode }}</code></dd>
        </div>
        <div class="fb-issue-detail__row">
            <dt>{{ text("tools.issueLine.issue") }}</dt>
            <dd>{{ recorded.issue }}</dd>
        </div>
        <div v-if="recorded.expected !== ''" class="fb-issue-detail__row">
            <dt>{{ text("tools.issueLine.expected") }}</dt>
            <dd>{{ recorded.expected }}</dd>
        </div>
        <div v-if="recorded.steps !== ''" class="fb-issue-detail__row">
            <dt>{{ text("tools.issueLine.steps") }}</dt>
            <dd>{{ recorded.steps }}</dd>
        </div>
    </dl>
</template>

<style scoped>
.fb-issue-detail {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: var(--space-1) 0;
    font-size: var(--text-xs);
    line-height: 1.5;
}

.fb-issue-detail__row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    gap: var(--space-2);
}

.fb-issue-detail__row dt {
    color: var(--text-muted);
}

.fb-issue-detail__row dd {
    margin: 0;
    min-width: 0;
    color: var(--text-secondary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.fb-issue-detail__row code {
    font-family: var(--font-mono);
    color: var(--text-main);
}
</style>
