<script setup lang="ts">
/** 侧栏头上的查找框（同名 .md）：从右往左展开、盖住标题，右边的按钮不动。找什么、找到什么由使用方管。 */
import {useTemplateRef} from "vue";

import "./sidebar-paper.css";

defineOptions({name: "SidebarFind", inheritAttrs: false});

const props = withDefaults(defineProps<{
    open: boolean;
    /** 往右多盖住这么宽（px）：栏窄时连右边头几枚按钮一起盖住，它们由使用方藏起来。 */
    cover?: number;
    label: string;
    placeholder: string;
    closeLabel: string;
}>(), {cover: 0});
const query = defineModel<string>({required: true});
const emit = defineEmits<{
    (event: "close"): void;
    /** 回车；输入法组字时的回车不发。 */
    (event: "submit"): void;
    /** 向下键：把焦点交给结果。 */
    (event: "down"): void;
}>();

const input = useTemplateRef<HTMLInputElement>("input");
defineExpose({focus: () => input.value?.focus()});

function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Escape") emit("close");
    else if (event.key === "Enter") emit("submit");
    else if (event.key === "ArrowDown") emit("down");
    else return;
    event.preventDefault();
    event.stopPropagation();
}
</script>

<template>
    <Transition name="sidebar-find">
        <div v-if="props.open" class="sidebar-find" :style="{'--sidebar-find-cover': `${String(props.cover)}px`}" role="search" data-no-drag @keydown="onKeydown">
            <input ref="input" v-model="query" type="text" class="sidebar-find__input nb-ui-native-input" autocomplete="off" spellcheck="false" :placeholder="props.placeholder" :aria-label="props.label" v-bind="$attrs" />
            <button type="button" class="sidebar-find__close" :aria-label="props.closeLabel" :title="props.closeLabel" data-sidebar-find-close @click="emit('close')"><span class="i-lucide-x" aria-hidden="true"></span></button>
        </div>
    </Transition>
</template>

<style scoped>
/*
 * 定位参照与容器宽都由使用方的头给：参照是工作台面板头右端那一格时用缺省值（贴着它往左铺，`--view-head-end-width` 是面板头量好的那一格的宽）；
 * 参照是整行头时写 `--sidebar-find-right`（按钮一组占的宽加间隔）
 * 与 `--sidebar-find-gap`（容器宽里要让出的总数）。
 */
.sidebar-find {
    position: absolute;
    z-index: 4;
    top: 50%;
    right: calc(var(--sidebar-find-right, 100% + 6px) - var(--sidebar-find-cover));
    display: flex;
    width: calc(100cqw - var(--sidebar-find-gap, calc(var(--view-head-end-width, 76px) + 12px)) + var(--sidebar-find-cover));
    height: 30px;
    align-items: center;
    gap: 6px;
    padding: 0 4px 0 10px;
    border-radius: var(--radius-button-md);
    background: var(--bg-input);
    box-shadow: 0 0 0 1px var(--border-color);
    color: var(--text-muted);
    transform: translateY(-50%);
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.sidebar-find:focus-within {
    box-shadow: 0 0 0 2px var(--accent-main);
}

.sidebar-find__input {
    width: 0;
    min-width: 0;
    flex: 1;
    background: none;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    outline: none;
}

.sidebar-find__input::placeholder {
    color: var(--text-muted);
}

.sidebar-find__close {
    display: grid;
    width: 24px;
    height: 24px;
    flex: none;
    place-items: center;
    border-radius: var(--radius-control);
    font-size: 14px;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.sidebar-find__close:is(:hover, :focus-visible) {
    background: var(--side-press);
    color: var(--text-main);
}

/* 从右往左展开盖住标题，收起时直接淡出。 */
.sidebar-find-enter-active {
    transition: clip-path var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.sidebar-find-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sidebar-find-enter-from {
    clip-path: inset(-3px -3px -3px 100%);
    opacity: 0.4;
}

.sidebar-find-enter-to {
    clip-path: inset(-3px);
}

.sidebar-find-leave-to {
    opacity: 0;
}
</style>
