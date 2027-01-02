<script setup lang="ts">
/** 书籍信息窗口里的一行（同名 .md）：左边标题与说明，右边值或控件；`link` 时整行可点，末尾一枚箭头。 */
import {computed} from "vue";

defineOptions({name: "BookRow"});

const props = withDefaults(defineProps<{
    title?: string;
    description?: string;
    /** 右边的一句值。 */
    value?: string;
    /** 值用强调色。 */
    accent?: boolean;
    /** 整行是一个按钮：点它发 `open`。 */
    link?: boolean;
    /** 标题前的图标类名。 */
    icon?: string;
    /** 图标的颜色；缺省是强调色。 */
    iconColor?: string;
    /** 控件排到标题下面，占整行。 */
    stack?: boolean;
    /** 左边点一枚强调色圆点：这一行是另设过的。 */
    marked?: boolean;
    /** 标题是哪个控件的标签。 */
    for?: string;
    /** 说明写的是出错或刚做成的事。 */
    tone?: "muted" | "danger" | "success";
}>(), {title: "", description: "", value: "", accent: false, link: false, icon: "", iconColor: "", stack: false, marked: false, for: undefined, tone: "muted"});

const emit = defineEmits<{(event: "open"): void}>();

defineSlots<{
    /** 右边的控件。 */
    default?(): unknown;
}>();

const tag = computed(() => (props.link ? "button" : "div"));
</script>

<template>
    <component
        :is="tag"
        class="book-row"
        :class="{'book-row--link nb-ui-focus-ring-inset': link, 'book-row--stack': stack, 'book-row--marked': marked, 'book-row--field': props.for !== undefined}"
        :type="link ? 'button' : undefined"
        @click="link && emit('open')"
    >
        <span v-if="icon !== ''" class="book-row__icon" :style="iconColor === '' ? undefined : {'--book-row-icon': iconColor}" aria-hidden="true"><span :class="icon"></span></span>
        <span class="book-row__text">
            <component :is="props.for === undefined ? 'span' : 'label'" v-if="title !== ''" class="book-row__title" :for="props.for">{{ title }}</component>
            <span v-if="description !== ''" class="book-row__description" :data-tone="tone" :title="link ? description : undefined">{{ description }}</span>
        </span>
        <span v-if="value !== '' || link || $slots.default !== undefined" class="book-row__side">
            <span v-if="value !== ''" class="book-row__value" :class="{'book-row__value--accent': accent}" :title="value">{{ value }}</span>
            <slot />
            <span v-if="link" class="i-lucide-chevron-right book-row__chevron" aria-hidden="true"></span>
        </span>
    </component>
</template>

<style scoped>
/* 窄到放不下时右边整块换到下一行，不把标题挤成一字一行。 */
.book-row {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 43px;
    padding: 10px 16px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
}

/* 行间线左右各缩进一档，不通到卡片边上。 */
.book-row + .book-row::before {
    position: absolute;
    inset: 0 16px auto;
    height: 1px;
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    content: "";
}

.book-row--link {
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.book-row--link:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.book-row:first-child {
    border-start-start-radius: 11px;
    border-start-end-radius: 11px;
}

.book-row:last-child {
    border-end-start-radius: 11px;
    border-end-end-radius: 11px;
}

.book-row--marked {
    padding-inline-start: 22px;
}

.book-row--marked::after {
    position: absolute;
    top: 17px;
    left: 9px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--accent-main);
    content: "";
}

.book-row--stack {
    flex-direction: column;
    align-items: stretch;
    gap: 9px;
    padding-block: 12px 13px;
}

.book-row__icon {
    display: grid;
    width: 28px;
    height: 28px;
    flex: none;
    place-items: center;
    border-radius: 7px;
    background: color-mix(in srgb, var(--book-row-icon, var(--accent-main)) 13%, transparent);
    color: var(--book-row-icon, var(--accent-main));
    font-size: 14.5px;
}

:root[data-nb-appearance="dark"] .book-row__icon {
    background: color-mix(in srgb, var(--book-row-icon, var(--accent-main)) 20%, transparent);
}

.book-row__text {
    display: block;
    min-width: 0;
    flex: 1 1 140px;
}

.book-row__title {
    display: block;
    color: var(--text-main);
    font-size: 13.5px;
    font-weight: 450;
    line-height: 1.4;
}

.book-row__description {
    display: block;
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.45;
    overflow-wrap: anywhere;
}

/* 能点进去的行，说明只是提示里面有什么：写不下就截断，各行一样高。 */
.book-row--link .book-row__description {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-row__description[data-tone="danger"] {
    color: var(--status-danger);
}

.book-row__description[data-tone="success"] {
    color: var(--status-success);
}

/* 右边是输入框的行：标题与说明各占一整行正文高，和 32px 的输入框对得上。 */
.book-row--field .book-row__title,
.book-row--field .book-row__description {
    margin-top: 0;
    line-height: 21px;
}

/* 不让：说明长时折行，值照样写全。 */
.book-row__side {
    display: flex;
    max-width: 72%;
    min-width: 0;
    flex: none;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
}

.book-row--stack .book-row__side {
    max-width: none;
    justify-content: flex-start;
}

.book-row__value {
    min-width: 0;
    max-width: 260px;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-row__value--accent {
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.book-row__chevron {
    flex: none;
    color: var(--text-muted);
    font-size: 15px;
    opacity: 0.75;
}
</style>
