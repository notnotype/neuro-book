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

/* 与行里的文字同一行高、同一条左边线：换成输入框时行不跳。左边只伸出 3px，焦点框不压住章号；内边距小，圆角跟着收。 */
.outline-name :deep(input[data-outline-name]) {
    height: 22px;
    min-height: 0;
    margin-block: -1px;
    margin-inline-start: -3px;
    width: calc(100% + 3px);
    padding-inline: 2px;
    border-radius: min(var(--radius-control), 5px);
    font-size: inherit;
}

.outline-name :deep(input[data-outline-name][aria-invalid="true"]) {
    border-color: var(--status-danger);
}

.outline-name__error {
    display: block;
    padding-top: 3px;
    color: var(--status-danger);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal, 400);
    line-height: 1.4;
    white-space: normal;
}
</style>
