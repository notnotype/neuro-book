<script setup lang="ts">
/** 侧栏分节头里换看法的一小排字（同名 .md）：没有底槽也没有选块，选中的加粗、换强调色，占宽不变。 */
import {computed, useTemplateRef} from "vue";

defineOptions({name: "SidebarModes"});

const props = defineProps<{
    label: string;
    options: readonly {readonly value: string; readonly label: string}[];
}>();
const picked = defineModel<string>({required: true});

const root = useTemplateRef<HTMLElement>("root");
const at = computed(() => props.options.findIndex((option) => option.value === picked.value));

/** 单选组的键盘：左右、上下换一项并选中，焦点跟着走。 */
function onKeydown(event: KeyboardEvent): void {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (Math.max(0, at.value) + step + props.options.length) % props.options.length;
    picked.value = props.options[next]!.value;
    root.value?.querySelectorAll<HTMLElement>("[role='radio']")[next]?.focus();
}
</script>

<template>
    <div ref="root" class="sidebar-modes" role="radiogroup" :aria-label="props.label" data-no-drag @keydown="onKeydown">
        <button
            v-for="(option, index) in props.options"
            :key="option.value"
            type="button"
            role="radio"
            class="sidebar-modes__item nb-ui-focus-ring-inset"
            :aria-checked="option.value === picked"
            :tabindex="index === Math.max(0, at) ? 0 : -1"
            :title="option.label"
            :aria-label="option.label"
            :data-value="option.value"
            @click="picked = option.value"
        ><span class="sidebar-modes__label" :data-label="option.label">{{ option.label }}</span></button>
    </div>
</template>

<style scoped>
.sidebar-modes {
    display: flex;
    min-width: 0;
}

.sidebar-modes__item {
    min-width: 0;
    height: 26px;
    padding-inline: 4px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    transition: color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.sidebar-modes__item:hover {
    color: var(--text-main);
}

.sidebar-modes__item[aria-checked="true"] {
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}

/* 粗体的宽一直占着：换选中时旁边的字不挪。窄到放不下时文字截断。 */
.sidebar-modes__label {
    display: grid;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sidebar-modes__label::after {
    height: 0;
    overflow: hidden;
    content: attr(data-label);
    font-weight: var(--weight-strong);
    visibility: hidden;
}
</style>
