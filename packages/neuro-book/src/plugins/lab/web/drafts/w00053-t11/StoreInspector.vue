<script setup lang="ts">
/**
 * 可收起的原型存储数据面板：贴右侧非模态滑出（SidePanel），只读呈现当前 FeedbackStoreState 原样 JSON，
 * 方便一边操作界面一边核对状态机写入结果。
 */
import {CodeBlock, IconButton, SegmentedControl, SidePanel} from "@notnotype/nb-ui/components";
import type {CodeBlockLine, SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {copyOf} from "./copy";
import type {FeedbackLocale, FeedbackStoreState} from "./model";

type InspectorScope = "all" | "messages" | "issues";

const props = withDefaults(defineProps<{
    state: FeedbackStoreState;
    locale?: FeedbackLocale;
}>(), {locale: "zh-CN"});

const open = defineModel<boolean>("open", {required: true});
const scope = ref<InspectorScope>("all");

const t = computed(() => copyOf(props.locale));
const scopeOptions = computed<SegmentedControlOption[]>(() => [
    {value: "all", label: t.value.inspector.all},
    {value: "messages", label: t.value.inspector.messages},
    {value: "issues", label: t.value.inspector.issues},
]);

function setScope(value: SegmentedControlValue): void {
    if (value === "all" || value === "messages" || value === "issues") {
        scope.value = value;
    }
}

const sliceData = computed(() => {
    if (scope.value === "messages") return props.state.messages;
    if (scope.value === "issues") return props.state.issueReports;
    return props.state;
});

const lines = computed<CodeBlockLine[]>(() =>
    JSON.stringify(sliceData.value, null, 2)
        .split("\n")
        .map((text) => ({text})),
);
</script>

<template>
    <SidePanel v-model:open="open" :label="t.inspector.title" width="400px">
        <div class="fb-inspector" data-feedback-inspector>
            <header class="fb-inspector__head">
                <h2 class="fb-inspector__title">{{ t.inspector.title }}</h2>
                <IconButton
                    size="sm"
                    icon-class="i-lucide-x"
                    :aria-label="t.inspector.close"
                    @click="open = false"
                />
            </header>
            <div class="fb-inspector__bar">
                <SegmentedControl
                    :model-value="scope"
                    :options="scopeOptions"
                    size="xs"
                    full-width
                    :aria-label="t.inspector.scopeLabel"
                    @update:model-value="setScope"
                />
            </div>
            <div class="fb-inspector__body">
                <CodeBlock :lines="lines" :label="`${scope}.json`" />
            </div>
        </div>
    </SidePanel>
</template>

<style scoped>
.fb-inspector {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    color: var(--text-main);
}

.fb-inspector__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-inspector__title {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: var(--leading-ui);
}

.fb-inspector__bar {
    padding: var(--space-3) var(--space-4) var(--space-2);
}

.fb-inspector__body {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
    padding: 0 var(--space-4) var(--space-4);
}

.fb-inspector__body :deep(.nb-code-block) {
    font-size: var(--text-2xs);
}

.fb-inspector__body :deep(.nb-code-block__scroll) {
    max-height: none;
}
</style>
