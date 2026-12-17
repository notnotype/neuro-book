<script setup lang="ts">
/**
 * Lab 私有导航树（原 nb-ui `Tree` 下沉至此，供 Component Lab 左侧组件树与草稿使用）。
 */
import {computed} from "vue";
import {TreeItem, TreeRoot} from "reka-ui";

export interface LabTreeNodeData {
    id: string;
    title: string;
    iconClass?: string;
    disabled?: boolean;
    muted?: boolean;
    children?: LabTreeNodeData[];
}

type TreeItemEvent = CustomEvent<{readonly originalEvent?: Event}>;

const props = withDefaults(defineProps<{
    items?: LabTreeNodeData[];
    modelValue?: string | string[];
    expanded?: string[];
    multiple?: boolean;
    disabled?: boolean;
    surface?: "card" | "plain";
    toggleOn?: "row" | "arrow";
}>(), {
    items: () => [],
    modelValue: undefined,
    expanded: () => [],
    multiple: false,
    disabled: false,
    surface: "card",
    toggleOn: "row",
});

defineSlots<{
    suffix?(props: {node: LabTreeNodeData}): unknown;
}>();

const emit = defineEmits<{
    (e: "update:modelValue", value: string | string[] | undefined): void;
    (e: "update:expanded", value: string[]): void;
    (e: "select", node: LabTreeNodeData): void;
}>();

const nodeById = computed(() => {
    const nodes = new Map<string, LabTreeNodeData>();
    const visit = (items: LabTreeNodeData[]): void => {
        for (const item of items) {
            nodes.set(item.id, item);
            if (item.children) visit(item.children);
        }
    };
    visit(props.items);
    return nodes;
});

const selectedNodes = computed<LabTreeNodeData | LabTreeNodeData[] | undefined>(() => {
    if (props.multiple) {
        const ids = Array.isArray(props.modelValue)
            ? props.modelValue
            : props.modelValue === undefined ? [] : [props.modelValue];
        return ids.flatMap((id) => {
            const node = nodeById.value.get(id);
            return node === undefined ? [] : [node];
        });
    }
    const id = Array.isArray(props.modelValue) ? props.modelValue[0] : props.modelValue;
    return id === undefined ? undefined : nodeById.value.get(id);
});

function emitModelValue(value: LabTreeNodeData | LabTreeNodeData[] | undefined): void {
    if (Array.isArray(value)) {
        emit("update:modelValue", value.map((node) => node.id));
        return;
    }
    emit("update:modelValue", value?.id);
}

const isArrowClick = (event: TreeItemEvent): boolean => {
    const target = event.detail?.originalEvent?.target;
    return target instanceof Element && target.closest("[data-tree-toggle]") !== null;
};

function onItemSelect(event: TreeItemEvent, node: LabTreeNodeData): void {
    if (props.toggleOn === "arrow" && isArrowClick(event)) {
        event.preventDefault();
        return;
    }
    emit("select", node);
}

function onItemToggle(event: TreeItemEvent): void {
    if (props.toggleOn === "arrow" && event.detail?.originalEvent instanceof MouseEvent && !isArrowClick(event)) event.preventDefault();
}

const surfaceClass = computed(() => props.surface === "card"
    ? "rounded-[var(--radius-panel)] border border-[color-mix(in_srgb,var(--border-color)_70%,transparent)] bg-[var(--panel-surface)] p-2 shadow-sm"
    : "p-2");

function indentFor(level: number): string {
    return `calc(var(--space-5) * ${level} + var(--space-2))`;
}
</script>

<template>
    <TreeRoot
        v-slot="{ flattenItems }"
        :items="props.items"
        :get-key="(item) => item.id"
        :get-children="(item) => item.children"
        :model-value="(selectedNodes as any)"
        :expanded="props.expanded"
        :multiple="props.multiple"
        :disabled="props.disabled"
        class="w-full select-none list-none space-y-[var(--space-1)]"
        :class="surfaceClass"
        @update:model-value="emitModelValue"
        @update:expanded="(val) => emit('update:expanded', val as string[])"
    >
        <TreeItem
            v-for="item in flattenItems"
            :key="item._id"
            v-slot="{ isExpanded }"
            :style="{ paddingInlineStart: indentFor(item.level) }"
            :value="item.value"
            :level="item.level"
            :data-tree-id="item.value.id"
            class="nb-ui-focus-ring group flex min-h-[var(--control-h-sm)] cursor-pointer items-center gap-[var(--space-3)] rounded-[calc(var(--radius-control)*0.75)] py-0.5 pe-[var(--space-3)] text-[length:var(--text-sm)] text-[var(--text-secondary)] transition-colors [transition-duration:var(--motion-fast)] [transition-timing-function:var(--ease-layout)] hover:bg-[color-mix(in_srgb,var(--text-main)_6%,transparent)] hover:text-[var(--text-main)] data-[selected]:bg-[color-mix(in_srgb,var(--accent-main)_12%,transparent)] data-[selected]:[font-weight:var(--weight-medium)] data-[selected]:text-[var(--accent-main)] disabled:cursor-not-allowed disabled:opacity-40"
            @select="(event: TreeItemEvent) => onItemSelect(event, item.value)"
            @toggle="onItemToggle"
        >
            <span
                v-if="item.hasChildren && props.toggleOn === 'arrow'"
                class="-m-1 flex size-5 shrink-0 items-center justify-center rounded-[calc(var(--radius-control)*0.6)] text-[var(--text-muted)] transition-colors [transition-duration:var(--motion-fast)] hover:bg-[color-mix(in_srgb,var(--text-main)_10%,transparent)] hover:text-[var(--text-main)]"
                aria-hidden="true"
                data-tree-toggle
            >
                <span class="h-3 w-3" :class="isExpanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" />
            </span>
            <span
                v-else-if="item.hasChildren"
                class="h-3 w-3 shrink-0 text-[var(--text-muted)]"
                :class="isExpanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                aria-hidden="true"
            />
            <span v-else class="h-3 w-3 shrink-0" aria-hidden="true" />

            <span
                v-if="item.value.iconClass"
                :class="item.value.iconClass"
                class="h-3.5 w-3.5 shrink-0 opacity-70"
                aria-hidden="true"
            />

            <span class="truncate" :class="item.value.muted ? 'text-[var(--text-muted)]' : ''">{{ item.value.title }}</span>
            <span v-if="$slots.suffix" class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-muted)]"><slot name="suffix" :node="item.value" /></span>
        </TreeItem>
    </TreeRoot>
</template>
