<script setup lang="ts">
/**
 * 名单放在宿主标题行里的操作（同名 .md）：几枚小按钮与一枚放大镜，搜索框点开才有，盖在标题上，不另占一行。
 */
import {nextTick, ref} from "vue";
import {IconButton} from "@notnotype/nb-ui/components";

import AgentListSearch from "./AgentListSearch.vue";
import {useAgentText} from "./text";

const props = defineProps<{
    /** 送到哪里：要是定位元素，外面有一层按宽度量的容器。 */
    target: HTMLElement;
    placeholder: string;
    label: string;
}>();
defineSlots<{
    /** 放大镜前面的按钮。 */
    default?(): unknown;
}>();
const query = defineModel<string>("query", {required: true});

const {t} = useAgentText();

/** 有搜索词时一直开着：宿主替用户记着词时，一眼看得出名单为什么少了几行。 */
const opened = ref(false);
const searchRef = ref<{focus(): void} | null>(null);
const buttonRef = ref<{$el: unknown} | null>(null);

async function open(): Promise<void> {
    opened.value = true;
    await nextTick();
    searchRef.value?.focus();
}
function close(): void {
    query.value = "";
    opened.value = false;
    void nextTick(() => (buttonRef.value?.$el as HTMLElement | null | undefined)?.focus?.());
}
function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    if (query.value !== "") onInput("");
    else close();
}
/** 没写字就走开：自己收回去。 */
function onFocusout(event: FocusEvent): void {
    if (query.value === "" && !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) opened.value = false;
}
/** 清空词的那一下焦点还在框里，不能跟着收起。 */
function onInput(value: string): void {
    opened.value = true;
    query.value = value;
}
defineExpose({focus: open});
</script>

<template>
    <Teleport :to="props.target">
        <slot />
        <IconButton ref="buttonRef" icon-class="i-lucide-search" size="xs" :title="props.label" :aria-label="props.label" :aria-expanded="opened || query !== ''" data-list-search-open @click="open" />
        <Transition name="acv-list-search">
            <div v-if="opened || query !== ''" class="acv-list-tools__search" data-list-search @focusout="onFocusout">
                <AgentListSearch ref="searchRef" :model-value="query" :placeholder="props.placeholder" :label="props.label" @update:model-value="onInput" @keydown="onKeydown">
                    <template #suffix>
                        <IconButton icon-class="i-lucide-x" size="xs" :title="t('panel.searchClose')" :aria-label="t('panel.searchClose')" data-list-search-close @click="close" />
                    </template>
                </AgentListSearch>
            </div>
        </Transition>
    </Teleport>
</template>

<style scoped>
/* 从放大镜那里往左滑开，盖住标题、不把它挤走。宿主那一行右端还有别的按钮时用变量把宽度减下来。 */
.acv-list-tools__search {
    position: absolute;
    top: 50%;
    right: 0;
    z-index: 3;
    display: flex;
    width: var(--acv-list-search-width, 100cqi);
    background: var(--panel-surface, var(--bg-panel));
    transform: translateY(-50%);
    clip-path: inset(-4px);
}

.acv-list-tools__search :deep(.acv-search) {
    height: 26px;
}

.acv-list-search-enter-active {
    transition: clip-path var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.acv-list-search-leave-active {
    transition: clip-path var(--motion-base) var(--ease-layout), opacity var(--motion-base) var(--ease-layout);
}

.acv-list-search-enter-from,
.acv-list-search-leave-to {
    clip-path: inset(-4px -4px -4px calc(100% - 28px));
    opacity: 0;
}
</style>
