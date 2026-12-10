<script setup lang="ts">
/**
 * 对话里 `report_issue` 调用的一行（同名 .md；docs/specs/feedback/issue-reports.md 输出 17）：默认一行“向开发者报告了一个问题”，
 * 展开看记下的工具与脱敏后的简述。展开状态只在本组件里。
 */
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import {CollapsibleRow} from "@notnotype/nb-ui/components";
import type {CollapsibleRowStatus} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {useFeedbackText} from "../text";

const props = withDefaults(defineProps<{
    call: ToolCallView;
    /** 包装组件传来的会话编号；这一行不用它，声明出来是免得它落成根节点上的 attribute。 */
    sessionId?: string | null;
    /** 初始是否展开；只在挂载时读，之后用户点着开合。给 Lab 场景用。 */
    initiallyExpanded?: boolean;
}>(), {sessionId: null, initiallyExpanded: false});

const text = useFeedbackText();
const expanded = ref(props.initiallyExpanded);

/** 一个 JSON 对象里的字符串字段；不是对象或字段不是字符串时为空串。 */
function field(source: unknown, key: "tool" | "issue"): string {
    if (source === null || typeof source !== "object" || Array.isArray(source)) return "";
    const value = (source as Record<string, unknown>)[key];
    return typeof value === "string" ? value : "";
}

/** 记下的工具与简述：先取服务端记下的那一份（工具结果的 `details`），没有结果时取调用参数。 */
const recorded = computed(() => {
    const details = props.call.result?.details;
    return {tool: field(details, "tool") || field(props.call.args, "tool"), issue: field(details, "issue") || field(props.call.args, "issue")};
});

const state = computed<"running" | "done" | "error">(() => {
    const status = props.call.status;
    if (status === "streaming" || status === "running") return "running";
    return status === "success" ? "done" : "error";
});
const rowStatus = computed<CollapsibleRowStatus>(() => state.value);
const failure = computed(() => props.call.error ?? props.call.result?.text ?? "");
</script>

<template>
    <CollapsibleRow
        v-model:expanded="expanded"
        icon="i-lucide-flag"
        :label="text('tools.issueLine.label')"
        :detail="state === 'error' ? failure : ''"
        :status="rowStatus"
        data-feedback-card="issue"
        :data-state="state"
    >
        <p v-if="state === 'error'" class="fb-issue-detail__error">{{ failure }}</p>
        <dl v-else class="fb-issue-detail">
            <div class="fb-issue-detail__row">
                <dt>{{ text("tools.issueLine.tool") }}</dt>
                <dd><code>{{ recorded.tool }}</code></dd>
            </div>
            <div class="fb-issue-detail__row">
                <dt>{{ text("tools.issueLine.issue") }}</dt>
                <dd>{{ recorded.issue }}</dd>
            </div>
        </dl>
    </CollapsibleRow>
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

.fb-issue-detail__error {
    margin: 0;
    padding: var(--space-1) 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
    overflow-wrap: anywhere;
}
</style>
