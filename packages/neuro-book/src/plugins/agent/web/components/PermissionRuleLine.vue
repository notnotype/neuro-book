<script setup lang="ts">
/** 一条说死的规矩（同名 .md）：跑某条命令、动某处的稿子能在行里直接改，别的写成一句话、在编辑窗口里改。 */
import {Badge, DropdownMenu, IconButton, Input, Select} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, nextTick, onMounted, ref, useTemplateRef, watch} from "vue";

import type {Rule, RuleAction} from "../../shared/permissions";
import {lineOf, lineRule} from "../permission-deeds";
import type {LineKind} from "../permission-deeds";
import {ruleSummary} from "../permission-rules";
import {useAgentPageText} from "../text";

defineOptions({name: "PermissionRuleLine"});

const props = withDefaults(defineProps<{
    rule: Rule;
    /** 只读：作品自己的规则，写在作品的文件里。 */
    readonly?: boolean;
    disabled?: boolean;
    first?: boolean;
    last?: boolean;
    /** 刚加的一条，还没写下：出现时焦点进内容框，填了内容才写。 */
    fresh?: boolean;
}>(), {readonly: false, disabled: false, first: true, last: true, fresh: false});
const emit = defineEmits<{
    (event: "change", rule: Rule): void;
    (event: "remove"): void;
    (event: "move", delta: -1 | 1): void;
    (event: "edit"): void;
}>();

const text = useAgentPageText();

const TONE = {allow: "success", ask: "accent", deny: "danger"} as const;
const line = computed(() => (props.readonly ? null : lineOf(props.rule)));
const saved = () => ({kind: line.value?.kind ?? "command", value: line.value?.value ?? "", action: props.rule.action});
/** 行里填着的；内容空着的不写出去，规则照原来的生效。 */
const draft = ref<{kind: LineKind; value: string; action: RuleAction}>(saved());
watch(() => props.rule, () => {
    draft.value = saved();
});

const kinds = computed(() => (["command", "path"] as const).map((value) => ({value, label: text(`permissions.line.${value}`)})));
const actions = computed(() => (["deny", "ask", "allow"] as const).map((value) => ({value, label: text(`permissions.action.${value}`)})));

const root = useTemplateRef<HTMLElement>("root");
const focusValue = (): void => root.value?.querySelector("input")?.focus();
onMounted(() => {
    if (props.fresh) focusValue();
});

/** 换了种类时内容不再是一回事：清空重填。 */
function changeKind(kind: string): void {
    if (kind === draft.value.kind) return;
    draft.value = {...draft.value, kind: kind as LineKind, value: ""};
    void nextTick(focusValue);
}

function changeAction(action: string): void {
    draft.value.action = action as RuleAction;
    commit();
}

function commit(): void {
    const {kind, action} = draft.value;
    const value = draft.value.value.trim();
    const before = saved();
    if (value === "" || (!props.fresh && kind === before.kind && value === before.value && action === before.action)) return;
    emit("change", lineRule(kind, value, action, props.rule.reason));
}

/** 离开内容框：填好的写下；清空的回到原来的样子，刚加的一条留着等填。从框里去点旁边的下拉不算离开。 */
function leave(event: FocusEvent): void {
    if (event.relatedTarget instanceof Node && root.value?.contains(event.relatedTarget) === true) return;
    if (draft.value.value.trim() === "" && !props.fresh) draft.value = saved();
    else commit();
}

const summary = computed(() => {
    const parts = ruleSummary(props.rule);
    switch (parts.key) {
        case "none": return text("permissions.summary.none");
        case "json": return text("permissions.summary.json");
        case "keywords": return text("permissions.summary.keywords", {field: parts.field, value: parts.value});
        case "subject": return text("permissions.summary.subject", {field: parts.field, value: parts.value});
        default: return text(`permissions.summary.${parts.key}`, {value: parts.value});
    }
});
const ignored = computed(() => props.readonly && props.rule.action === "allow");

const more = computed<DropdownMenuItemData[]>(() => [
    {id: "up", label: text("permissions.moveUp"), iconClass: "i-lucide-arrow-up", disabled: props.first},
    {id: "down", label: text("permissions.moveDown"), iconClass: "i-lucide-arrow-down", disabled: props.last},
    {id: "edit", label: text("permissions.edit"), iconClass: "i-lucide-pencil"},
]);
function act(id: string): void {
    if (id === "edit") emit("edit");
    else emit("move", id === "up" ? -1 : 1);
}
</script>

<template>
    <div ref="root" class="permission-rule-line" :class="{'is-ignored': ignored}" data-permission-rule>
        <div v-if="line !== null" class="permission-rule-line__fields">
            <Select class="permission-rule-line__kind" :model-value="draft.kind" :options="kinds" :disabled="disabled" :aria-label="text('permissions.field.kind')" @update:model-value="changeKind" />
            <Input
                v-model="draft.value"
                class="permission-rule-line__value"
                :disabled="disabled"
                :placeholder="text(`permissions.placeholder.${draft.kind}`)"
                :aria-label="text(`permissions.field.value.${draft.kind}`)"
                data-permission-line-value
                @keydown.enter="commit"
                @focusout="leave"
            />
            <Select class="permission-rule-line__action" :model-value="draft.action" :options="actions" :disabled="disabled" :aria-label="text('permissions.field.action')" @update:model-value="changeAction" />
        </div>
        <div v-else class="permission-rule-line__said">
            <Badge :tone="TONE[rule.action]" variant="soft" size="sm">{{ text(`permissions.action.${rule.action}`) }}</Badge>
            <code>{{ rule.tool }}</code>
            <span>{{ summary }}</span>
        </div>
        <p v-if="ignored || rule.reason !== undefined" class="permission-rule-line__reason">{{ ignored ? text("permissions.project.allowIgnored") : rule.reason }}</p>
        <div v-if="!readonly" class="permission-rule-line__tools">
            <DropdownMenu v-if="!fresh" :items="more" :disabled="disabled" align="end" @select="act">
                <IconButton size="sm" icon-class="i-lucide-ellipsis" :disabled="disabled" :title="text('permissions.more')" :aria-label="text('permissions.more')" data-permission-more />
            </DropdownMenu>
            <IconButton size="sm" icon-class="i-lucide-x" :disabled="disabled" :title="text('permissions.remove')" :aria-label="text('permissions.remove')" data-permission-remove @click="emit('remove')" />
        </div>
    </div>
</template>

<style scoped>
.permission-rule-line {
    display: grid;
    min-height: 52px;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-2) var(--space-5);
    padding-block: var(--space-4);
}

.permission-rule-line.is-ignored {
    color: var(--text-muted);
}

.permission-rule-line__fields {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    gap: 8px;
}

.permission-rule-line__kind {
    width: 140px;
}

.permission-rule-line__value {
    min-width: 120px;
    max-width: 320px;
    flex: 1 1 200px;
}

.permission-rule-line__action {
    width: 116px;
}

/* 规则是用户写的内容，要能复制（nb-ui 规范的“文字能否选中”）。 */
.permission-rule-line__said {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 8px;
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
    user-select: text;
}

.permission-rule-line__said code {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.permission-rule-line__reason {
    grid-column: 1;
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    user-select: text;
}

.permission-rule-line__tools {
    display: flex;
    grid-row: 1;
    grid-column: 2;
    gap: 2px;
}
</style>
