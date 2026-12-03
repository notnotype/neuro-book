<script setup lang="ts">
/**
 * 首屏静态工作台关键帧（Zero CLS）：
 * 在 `HomepageDesk`（含 TipTap / nb-agent-ui / Monaco 运行时）异步加载前，以像素级同构的高清工作台静帧填满书桌位置，
 * 避免首屏加载数百 KB 编辑器代码；用户滚近书桌、宽屏空闲或点击“开启交互试写”时无缝切入真实活工作台。
 */
import DESK_DAY from "./assets/desk-preview-day.webp";
import DESK_NIGHT from "./assets/desk-preview-night.webp";

withDefaults(defineProps<{
    night?: boolean;
    loading?: boolean;
    narrow?: boolean;
}>(), {night: true, loading: false, narrow: false});

const emit = defineEmits<{
    (event: "activate"): void;
}>();
</script>

<template>
    <div
        class="df"
        :class="{'df--day': !night, 'df--narrow': narrow}"
        data-desk-facade
        @pointerenter="emit('activate')"
    >
        <img
            class="df__img"
            :src="night ? DESK_NIGHT : DESK_DAY"
            alt="NeuroBook 长篇小说写作工作台预览：左侧作品大纲、中央富文本 Markdown 正文、右侧星璃写作搭档"
            width="1274"
            height="660"
            decoding="async"
            fetchpriority="high"
        />
        <div v-if="narrow || loading" class="df__overlay">
            <button
                type="button"
                class="df__btn"
                :disabled="loading"
                data-desk-activate
                @click="emit('activate')"
            >
                <span class="i-lucide-pen-line" aria-hidden="true"></span>
                <span>{{ loading ? "正在唤醒活书桌工作台…" : "点击载入可交互试写工作台" }}</span>
            </button>
        </div>
    </div>
</template>

<style scoped>
.df {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 10px;
    overflow: hidden;
    background: #1a1216;
    box-shadow: 0 24px 64px rgb(0 0 0 / 0.52);
}

.df--day {
    background: #f6efe2;
    box-shadow: 0 22px 54px rgb(68 46 22 / 0.2);
}

.df__img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    user-select: none;
    pointer-events: none;
}

.df--narrow .df__img {
    object-position: 30% top;
}

.df__overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(180deg, rgb(14 9 12 / 0.14), rgb(14 9 12 / 0.56));
    pointer-events: auto;
}

.df--day .df__overlay {
    background: linear-gradient(180deg, rgb(246 239 227 / 0.12), rgb(246 239 227 / 0.58));
}

.df__btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 38px;
    padding: 0 18px;
    border-radius: 999px;
    border: 1px solid rgb(225 178 133 / 0.62);
    background: rgb(22 14 17 / 0.9);
    color: #f7ead1;
    font-family: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
    font-size: 13.5px;
    letter-spacing: 0.04em;
    cursor: pointer;
    box-shadow: 0 10px 26px rgb(0 0 0 / 0.42);
    transition: border-color 160ms ease, background 160ms ease;
}

.df__btn:hover:not(:disabled) {
    border-color: #f3d79e;
    background: rgb(36 22 26 / 0.96);
}

.df--day .df__btn {
    border-color: rgb(154 107 59 / 0.54);
    background: rgb(252 248 240 / 0.94);
    color: #4b2d0d;
    box-shadow: 0 10px 26px rgb(68 46 22 / 0.18);
}

.df__btn:disabled {
    cursor: progress;
    opacity: 0.92;
}

.df__btn:focus-visible {
    outline: 2px solid #e6bf78;
    outline-offset: 2px;
}
</style>
