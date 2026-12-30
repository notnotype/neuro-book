<script setup lang="ts">
/** 草稿里的一格（同名 .md）：看着是一段字，点进去就能改。作者写过的带“手定”，点它交还；星璃的另一种写法摆在下面，由作者采用或划掉。 */
import {Button, Textarea, Tooltip} from "@notnotype/nb-ui/components";
import {computed, ref, useId} from "vue";

import type {DraftField} from "../draft";
import {useBookOpeningText} from "../text";

defineOptions({name: "DraftField"});

const props = withDefaults(defineProps<{
    label: string;
    hint: string;
    field: DraftField;
    /** 定位用的名字，写进 `data-field`。 */
    name: string;
    maxlength?: number;
    /** 书名那样的大字。 */
    display?: boolean;
    problem?: string | null;
}>(), {maxlength: 500, display: false, problem: null});
const emit = defineEmits<{write: [text: string]; release: []; take: []; drop: []}>();
const text = useBookOpeningText();
const id = useId();
const root = ref<HTMLElement | null>(null);
/** 手填的空格子不标“手定”：标记只在有字、又是作者写的时候有意义。 */
const mine = computed(() => props.field.by === "human" && props.field.text.trim() !== "");

defineExpose({focus: () => root.value?.querySelector("textarea")?.focus()});
</script>

<template>
    <div ref="root" class="field" :class="{display}" :data-field="name">
        <div class="head">
            <label :for="id" class="label">{{ label }}</label>
            <Tooltip v-if="mine" :text="text('field.release')">
                <button type="button" class="mine nb-ui-focus-ring-offset" data-field-release @click="emit('release')">
                    <span class="i-lucide-feather" aria-hidden="true"></span>{{ text("field.mine") }}
                </button>
            </Tooltip>
        </div>
        <Textarea
            :id="id"
            class="words"
            variant="bare"
            autosize
            :rows="1"
            :min-rows="1"
            :max-rows="8"
            :line-height="display ? '1.4' : '1.7'"
            :model-value="field.text"
            :placeholder="hint"
            :maxlength="maxlength"
            :invalid="problem !== null"
            @update:model-value="emit('write', display ? $event.replaceAll('\n', '') : $event)"
        />
        <p v-if="problem !== null" class="problem" role="alert">{{ problem }}</p>
        <div v-if="field.offer !== null" class="offer" data-field-offer>
            <p class="offer-text"><span class="offer-name">{{ text("field.offer") }}</span>{{ field.offer }}</p>
            <div class="offer-actions">
                <Button size="sm" variant="ghost" @click="emit('drop')">{{ text("field.drop") }}</Button>
                <Button size="sm" variant="secondary" @click="emit('take')">{{ text("field.take") }}</Button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.field {
    display: grid;
    gap: var(--space-2);
}

.head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 24px;
}

.label {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.mine {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-spring);
}

.mine:hover {
    color: var(--text-main);
}

.field :deep(textarea.words) {
    font-size: var(--text-md);
}

.display :deep(textarea.words) {
    font-family: var(--font-display);
    font-size: 28px;
}

.field :deep(textarea.words:focus-visible) {
    box-shadow: 0 1px 0 var(--border-accent);
}

.problem {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.offer {
    display: grid;
    gap: var(--space-4);
    margin-top: var(--space-2);
    padding: var(--space-5);
    border-radius: var(--radius-control-lg);
    background: var(--accent-bg);
}

.offer-text {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.7;
}

.offer-name {
    display: block;
    color: var(--accent-text);
    font-size: var(--text-xs);
}

.offer-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-4);
}
</style>
