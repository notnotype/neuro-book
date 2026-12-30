<script setup lang="ts">
import {IconButton} from "@notnotype/nb-ui/components";
import {useAgentText} from "../host";

const props = withDefaults(defineProps<{
    actions?: Array<{id: string; icon: string; label: string}>;
    branch?: {index: number; total: number} | null;
    disabled?: boolean;
    /** 分支切换不可点（运行中），别的操作照常。 */
    branchDisabled?: boolean;
}>(), {
    actions: () => [],
    branch: null,
    disabled: false,
});

const emit = defineEmits<{
    (e: "select", id: string): void;
    (e: "branch", direction: "previous" | "next"): void;
}>();

const {t} = useAgentText();
</script>

<template>
    <div class="agent-message-actions">
        <div v-if="props.branch && props.branch.total > 1" class="agent-message-actions__branch">
            <IconButton
                icon-class="i-lucide-chevron-left"
                size="xs"
                :disabled="props.disabled || props.branchDisabled || props.branch.index <= 1"
                :title="t('messageAction.previousBranch')"
                :aria-label="t('messageAction.previousBranch')"
                @click="emit('branch', 'previous')"
            />
            <span class="agent-message-actions__branch-label">{{ props.branch.index }}/{{ props.branch.total }}</span>
            <IconButton
                icon-class="i-lucide-chevron-right"
                size="xs"
                :disabled="props.disabled || props.branchDisabled || props.branch.index >= props.branch.total"
                :title="t('messageAction.nextBranch')"
                :aria-label="t('messageAction.nextBranch')"
                @click="emit('branch', 'next')"
            />
        </div>
        <IconButton
            v-for="action in props.actions"
            :key="action.id"
            :icon-class="action.icon"
            size="xs"
            :disabled="props.disabled"
            :title="action.label"
            :aria-label="action.label"
            @click="emit('select', action.id)"
        />
    </div>
</template>

<style scoped>
.agent-message-actions {
    display: inline-flex;
    align-items: center;
    gap: 1px;
}

.agent-message-actions__branch {
    display: inline-flex;
    align-items: center;
    margin-right: 2px;
}

/* 两个箭头夹着数字：收窄一点，不用描边也看得出是一组。 */
.agent-message-actions__branch :deep(button) {
    width: 18px;
}

.agent-message-actions__branch-label {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0 2px;
    color: var(--text-secondary);
    font-size: calc(var(--text-2xs) - 1px);
    font-variant-numeric: tabular-nums;
}
</style>
