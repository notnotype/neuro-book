<script setup lang="ts">
/** 目录行里起名的一格（`ChaptersView.md` 的“改动”）：字、毛病与提交都在 `ChaptersView`，这里只管焦点与按键。 */
import {inject, onMounted, shallowRef, useId} from "vue";

import {Input} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";
import {chaptersTreeKey} from "./chapters-tree";

const props = defineProps<{kind: "chapter" | "volume"; creating: boolean}>();

const tree = inject(chaptersTreeKey)!;
const text = useCanonText();
const errorId = useId();
const box = shallowRef<HTMLElement | null>(null);
const labels = {chapter: "chapterOutline.chapterName", volume: "chapterOutline.volumeName"} as const;

onMounted(() => {
    const input = box.value?.querySelector("input");
    input?.focus({preventScroll: true});
    input?.select();
    box.value?.scrollIntoView?.({block: "nearest"});
});

function onKeydown(event: KeyboardEvent): void {
    // 输入法组字时的 Enter、Escape 归输入法。
    if (event.isComposing) return;
    if (event.key === "Enter") tree.commitName("enter");
    else if (event.key === "Escape") tree.cancelName();
    else return;
    event.preventDefault();
}

/** 切到别的窗口也会失焦，但输入框仍是页面的焦点元素：名字留着，回来接着写。 */
function onFocusout(event: FocusEvent): void {
    if (event.target !== document.activeElement) tree.commitName("blur");
}
</script>

<template>
    <span ref="box" class="outline-name" @keydown.stop="onKeydown" @focusout="onFocusout" @click.stop @dblclick.stop @contextmenu.stop>
        <Input
            size="sm"
            :model-value="tree.name.value"
            :readonly="tree.naming.value"
            :placeholder="props.creating ? tree.placeholder.value : ''"
            :aria-label="text(labels[props.kind])"
            :aria-invalid="tree.nameError.value === null ? undefined : 'true'"
            :aria-describedby="tree.nameError.value === null ? undefined : errorId"
            autocomplete="off"
            data-outline-name
            @update:model-value="(value: string) => { tree.name.value = value; }"
        />
        <span v-if="tree.nameError.value !== null" :id="errorId" role="alert" class="outline-name__error" data-outline-name-error>{{ tree.nameError.value }}</span>
    </span>
</template>

<style scoped>
.outline-name {
    display: block;
    min-width: 0;
}

/*
 * 在行里直接改字，不像一格表单：字号、字重、行高与左边线都是行里原来的，框紧贴着字，不压住章号。一条细边加一圈淡光晕，不用表单控件那道
 * 2px 的实线环（`--focus-ring`，带 `!important`，所以这里也要带）；焦点另有光标与全选的底色看得出。
 */
.outline-name :deep(input[data-outline-name]) {
    display: block;
    height: 24px;
    min-height: 0;
    margin-block: -2px;
    margin-inline-start: -3px;
    width: calc(100% + 3px);
    padding: 0 2px;
    border: 1px solid color-mix(in srgb, var(--accent-main) 65%, var(--border-color));
    border-radius: min(var(--radius-control), 5px);
    background: var(--bg-panel);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent-main) 16%, transparent) !important;
    color: var(--text-main);
    font-size: inherit;
    font-weight: inherit;
    line-height: 20px;
}

.outline-name :deep(input[data-outline-name]::selection) {
    background: color-mix(in srgb, var(--accent-main) 24%, transparent);
    color: inherit;
}

.outline-name :deep(input[data-outline-name][aria-invalid="true"]) {
    border-color: color-mix(in srgb, var(--status-danger) 75%, var(--border-color));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--status-danger) 15%, transparent) !important;
}

.outline-name__error {
    display: block;
    padding-top: 5px;
    color: var(--status-danger);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal, 400);
    line-height: 1.4;
    white-space: normal;
}
</style>
