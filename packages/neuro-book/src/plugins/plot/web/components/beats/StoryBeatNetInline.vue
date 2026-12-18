<script setup lang="ts">
/**
 * 因果网图画布上就地打字的那一格（w00039 t54 第八段）：建一拍、改一句话（`beat`），接上一条前因以后的“为什么”（`why`）。合同见同名
 * `.md`。只管输入与按键：提交、撤回、接着建什么都发给宿主，宿主写模型、决定焦点去哪。
 *
 * 宿主把它挂在画布的世界层里、按世界坐标摆，换版时位置变了用 `transform` 过渡滑过去；同一个元素一直挂着（宿主按正在打字的那一拍
 * 给 key），打到一半的字、光标与输入法的组字都不丢。
 */
import {onMounted, ref} from "vue";

import {Input} from "@notnotype/nb-ui/components";

const props = withDefaults(
    defineProps<{
        kind: "beat" | "why";
        modelValue: string;
        label: string;
        placeholder?: string;
        /** 一拍的第二行小字：这一拍和谁连着。 */
        meta?: string;
        /** 挂上时全选（改一句话）。 */
        selectAll?: boolean;
        /** 一拍：竖排块里的一行，还是拍卡。 */
        size?: "row" | "card";
    }>(),
    {placeholder: "", meta: "", selectAll: false, size: "row"},
);

const emit = defineEmits<{
    (event: "update:modelValue", value: string): void;
    (event: "commit"): void;
    (event: "cancel"): void;
    (event: "next", how: "effect" | "cause" | "scene"): void;
    (event: "blur"): void;
}>();

const rootRef = ref<HTMLElement | null>(null);

function focus() {
    const input = rootRef.value?.querySelector<HTMLInputElement>("input");
    if (!input) return;
    input.focus({preventScroll: true});
    if (props.selectAll) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
}
defineExpose({focus});
onMounted(focus);

function onKeydown(ev: KeyboardEvent) {
    // 输入法正在组字时回车是选字，不是提交
    if (ev.isComposing || ev.keyCode === 229) return;
    const mod = ev.ctrlKey || ev.metaKey;
    if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        emit("cancel");
        return;
    }
    if (ev.key === "Enter" && !ev.altKey && !ev.shiftKey) {
        ev.preventDefault();
        ev.stopPropagation();
        if (mod && props.kind === "beat") emit("next", "scene");
        else if (!mod) emit("commit");
        return;
    }
    if (ev.key === "Tab" && !ev.altKey && !mod) {
        ev.preventDefault();
        ev.stopPropagation();
        if (props.kind === "beat") emit("next", ev.shiftKey ? "cause" : "effect");
        else emit("commit");
    }
}

function onFocusOut(ev: FocusEvent) {
    const next = ev.relatedTarget as Node | null;
    if (next && rootRef.value?.contains(next)) return;
    emit("blur");
}
</script>

<template>
    <div ref="rootRef" class="bni" :class="[`is-${props.kind}`, `is-${props.size}`]" data-bn-inline :data-inline-kind="props.kind" @focusout="onFocusOut" @pointerdown.stop>
        <Input
            :model-value="props.modelValue"
            variant="bare"
            size="sm"
            class="bni-input"
            :placeholder="props.placeholder"
            :aria-label="props.label"
            autocomplete="off"
            data-bn-inline-input
            @update:model-value="(v: string) => emit('update:modelValue', v)"
            @keydown="onKeydown"
        />
        <span v-if="props.kind === 'beat'" class="bni-meta" aria-hidden="true">{{ props.meta }}</span>
    </div>
</template>

<style scoped>
/*
 * 一拍：和竖排块里的一行（拍卡）一样的外壳，盖住底下那一行；强调色一圈与选中同一个颜色，外面多一圈淡光，看得出光标在这里。
 * 行的左右留白、字号与字重照 StoryBeatNetSceneCard 的一行（.bns-row、.bns-text），打完提交时字不跳。
 */
.bni {
    box-sizing: border-box;
    width: 100%;
    height: 100%;
}

.bni.is-beat {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 4px 10px 0 15px;
    border-radius: calc(var(--radius-panel) - 2px);
    background: var(--bg-panel);
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 22%, transparent),
        0 6px 18px -6px color-mix(in srgb, var(--shadow-color) 30%, transparent);
}

.bni.is-beat.is-card {
    padding: 9px 11px 8px 13px;
    border-radius: var(--radius-panel);
    gap: 6px;
}

.bni-input {
    width: 100%;
    min-width: 0;
}

/* Input 没有前后缀时根就是 input，有时 input 在里面：两种都写 */
.bni.is-beat .bni-input,
.bni.is-beat .bni-input :deep(input) {
    height: 19px;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

/* 键怎么按写在图例的“按键：改”里，这里不放键帽：行只有拍卡那么宽，键帽会把“和谁连着”挤成省略号 */
.bni-meta {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    line-height: 16px;
    color: var(--text-muted);
}

/* 为什么：线中间的一枚小胶囊，与线上的“为什么”同一个样子，多一圈强调色 */
.bni.is-why {
    display: flex;
    align-items: center;
    padding: 0 8px;
    border-radius: var(--radius-pill);
    background: var(--bg-panel);
    box-shadow:
        inset 0 0 0 1.5px var(--accent-main),
        0 4px 14px -4px color-mix(in srgb, var(--shadow-color) 30%, transparent);
}

.bni.is-why .bni-input,
.bni.is-why .bni-input :deep(input) {
    height: 22px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}
</style>
