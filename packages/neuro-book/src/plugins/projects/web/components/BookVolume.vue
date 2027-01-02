<script setup lang="ts">
/** 书籍信息窗口里的书（同名 .md）：作者的封面图，或按书名与主题色画的精装布面。 */
import {computed, ref, watch} from "vue";

defineOptions({name: "BookVolume"});

const props = withDefaults(defineProps<{
    title: string;
    /** 布面取这一色，压进深蓝。 */
    color: string;
    src?: string | null;
    /** `mini` 是左栏的小封面，`page` 是书籍信息页上的，`full` 撑满父元素（打开时飞过来的那本）。 */
    size?: "mini" | "page" | "full";
    /** `full` 时相对 `page` 那一档的倍数：书脊、金线与书名跟着放大。 */
    scale?: number;
}>(), {src: null, size: "page", scale: 1});

const failed = ref(false);
watch(() => props.src, () => {
    failed.value = false;
});
/**
 * 竖排的书名按字数分三档：字少时字大，长了就小一档、多排几列，都落在金线框里；再长截断。拉丁字母横躺着排，占的地方约是汉字的一半。
 */
const TITLE_STEPS = [{upTo: 10, step: "large"}, {upTo: 18, step: "medium"}] as const;
const TITLE_MAX = 27;
/** 小书封只有一列、放得下四个字：多的不排，免得最后一个字只露半截；书名在旁边写着。 */
const MINI_MAX = 4;
const LATIN_WIDTH = 0.55;
const lettering = computed(() => {
    const mini = props.size === "mini";
    let width = 0;
    let shown = "";
    for (const letter of props.title) {
        width += letter.charCodeAt(0) < 0x2e80 ? LATIN_WIDTH : 1;
        if (width > (mini ? MINI_MAX : TITLE_MAX)) return {step: "small", text: mini ? shown : `${shown}…`};
        shown += letter;
    }
    return {step: TITLE_STEPS.find(({upTo}) => width <= upTo)?.step ?? "small", text: props.title};
});
const image = computed(() => (props.src !== null && props.src !== "" && !failed.value ? props.src : null));
</script>

<template>
    <span class="book-volume" :class="[`book-volume--${size}`, image === null ? 'book-volume--cloth' : 'book-volume--image']" :style="{'--book-volume-color': color, '--k': size === 'full' ? String(scale) : '1'}" data-book-volume>
        <img v-if="image !== null" :src="image" alt="" @error="failed = true">
        <span v-else class="book-volume__title" :data-step="lettering.step">{{ lettering.text }}</span>
    </span>
</template>

<style scoped>
/* 布面与烫金不随主题变，像真书。书名竖排，放不下就截在框里。 */
.book-volume {
    position: relative;
    display: grid;
    width: 110px;
    height: 156px;
    flex: none;
    overflow: hidden;
    place-items: center;
    border-radius: calc(3px * var(--k)) calc(7px * var(--k)) calc(7px * var(--k)) calc(3px * var(--k));
    background:
        linear-gradient(90deg, rgb(0 0 0 / 0.3) 0 calc(4px * var(--k)), rgb(255 255 255 / 0.18) calc(5px * var(--k)) calc(6px * var(--k)), rgb(0 0 0 / 0.08) calc(7px * var(--k)) calc(11px * var(--k)), transparent calc(14px * var(--k))),
        radial-gradient(120% 80% at 75% 8%, rgb(255 255 255 / 0.16), transparent 58%),
        color-mix(in srgb, var(--book-volume-color) 50%, #1c2231);
    box-shadow:
        inset 0 0 0 0.5px rgb(255 255 255 / 0.14),
        0 1px 2px rgb(0 0 0 / 0.2),
        0 10px 22px -8px color-mix(in srgb, var(--shadow-color) 36%, transparent);
    user-select: none;
}

.book-volume--cloth::before {
    position: absolute;
    inset: calc(9px * var(--k)) calc(9px * var(--k)) calc(9px * var(--k)) calc(15px * var(--k));
    border: calc(1px * var(--k)) solid rgb(235 212 168 / 0.55);
    border-radius: calc(2px * var(--k));
    content: "";
    pointer-events: none;
}

.book-volume img {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.book-volume--image::after {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, rgb(0 0 0 / 0.26) 0 calc(3px * var(--k)), rgb(255 255 255 / 0.22) calc(4px * var(--k)) calc(5px * var(--k)), rgb(0 0 0 / 0.06) calc(6px * var(--k)) calc(10px * var(--k)), transparent calc(14px * var(--k)));
    content: "";
    pointer-events: none;
}

.book-volume__title {
    max-height: 76%;
    padding-left: calc(6px * var(--k));
    overflow: hidden;
    color: #f6efe0;
    font: 600 calc(19px * var(--k)) / 1.25 var(--font-prose);
    letter-spacing: 0.16em;
    text-shadow: 0 1px 2px rgb(0 0 0 / 0.22);
    overflow-wrap: anywhere;
    writing-mode: vertical-rl;
}

.book-volume__title[data-step="medium"] {
    font-size: calc(15px * var(--k));
}

.book-volume__title[data-step="small"] {
    font-size: calc(13px * var(--k));
}

.book-volume--mini {
    width: 34px;
    height: 48px;
    border-radius: 2px 4px 4px 2px;
    box-shadow:
        inset 0 0 0 0.5px rgb(255 255 255 / 0.14),
        0 1px 2px rgb(0 0 0 / 0.2),
        0 3px 8px -3px rgb(0 0 0 / 0.3);
}

.book-volume--mini.book-volume--cloth::before {
    inset: 4px 4px 4px 7px;
    border-width: 0.75px;
}

.book-volume--mini .book-volume__title {
    max-height: 74%;
    padding-left: 3px;
    font-size: 7.5px;
    letter-spacing: 0.04em;
    white-space: nowrap;
}

.book-volume--full {
    width: 100%;
    height: 100%;
    border-radius: calc(2px * var(--k)) calc(4px * var(--k)) calc(4px * var(--k)) calc(2px * var(--k));
    box-shadow:
        inset 0 0 0 1px rgb(255 255 255 / 0.12),
        0 24px 50px -16px rgb(20 16 10 / 0.45);
}

.book-volume--full.book-volume--cloth::before {
    border-width: calc(0.7px * var(--k));
}
</style>
