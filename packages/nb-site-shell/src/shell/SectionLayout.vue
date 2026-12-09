<script setup lang="ts">
import {onBeforeUnmount, onMounted, shallowRef, useTemplateRef} from "vue";
import type {HTMLAttributes} from "vue";

const props = withDefaults(defineProps<{navLabel: string; wide?: boolean} & /* @vue-ignore */ HTMLAttributes>(), {wide: false});

const links = useTemplateRef<HTMLElement>("links");
const main = useTemplateRef<HTMLElement>("main");

// ---- 手机宽时：当前项滚进横排，能滑的一边渐隐 ----

const fadeStart = shallowRef(false);
const fadeEnd = shallowRef(false);

function updateFade(): void {
    const row = links.value;
    if (row === null) return;
    // 留 1 像素余量：缩放时滚动位置是小数。
    fadeStart.value = row.scrollLeft > 1;
    fadeEnd.value = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
}

let revealed: Element | null = null;
let revealedRowWidth = 0;

/**
 * 只动这一排的 `scrollLeft`：`scrollIntoView` 会连页面一起纵向滚。滚到的位置要让当前项整个在渐隐之外，所以两边至少留出渐隐的
 * 宽度（滚到头的那一边浏览器自己截住，那里也没有渐隐）。
 *
 * 只在当前项换了个元素、或这一排的内容总宽变了时滚：晚到的导航组画出来后，原来贴着末尾的当前项会落进新出现的渐隐里。
 * 用户自己滑开后，导航里不改宽度的变化不把他拉回来。
 */
function revealCurrent(behavior: ScrollBehavior): void {
    const row = links.value;
    if (row === null) return;
    const item = row.querySelector<HTMLElement>('[aria-current="page"]');
    if (item === revealed && row.scrollWidth === revealedRowWidth) return;
    revealed = item;
    revealedRowWidth = row.scrollWidth;
    if (item === null || row.scrollWidth <= row.clientWidth) return;
    const style = getComputedStyle(row);
    const margin = Math.max(Number.parseFloat(style.paddingLeft) || 0, Number.parseFloat(style.getPropertyValue("--nb-site-fade-width")) || 0);
    const rowBox = row.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    let delta = 0;
    if (itemBox.left < rowBox.left + margin) delta = itemBox.left - rowBox.left - margin;
    else if (itemBox.right > rowBox.right - margin) delta = itemBox.right - rowBox.right + margin;
    if (delta !== 0) row.scrollTo({left: row.scrollLeft + delta, behavior});
}

let mutations: MutationObserver | undefined;
let resizes: ResizeObserver | undefined;

onMounted(() => {
    const row = links.value;
    if (row === null) return;
    revealCurrent("auto");
    updateFade();
    // 看 DOM 而不是路由：当前项由调用方标，晚到的导航组（异步组件）画出来时也在这里接住。
    mutations = new MutationObserver(() => {
        revealCurrent(window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
        updateFade();
    });
    mutations.observe(row, {subtree: true, childList: true, attributes: true, attributeFilter: ["aria-current"]});
    resizes = new ResizeObserver(updateFade);
    resizes.observe(row);
});

onBeforeUnmount(() => {
    mutations?.disconnect();
    resizes?.disconnect();
});

defineExpose({
    scrollToTop(): void {
        if (main.value !== null) main.value.scrollTop = 0;
        window.scrollTo({top: 0});
    },
});
</script>

<template>
    <div class="nb-site-section" data-nb-site-section-layout>
        <nav class="nb-site-section__rail" :aria-label="props.navLabel">
            <div v-if="$slots.brand" class="nb-site-section__brand">
                <slot name="brand" />
            </div>
            <div
                ref="links"
                class="nb-site-section__links"
                data-nb-site-section-links
                :data-nb-site-fade-start="fadeStart ? '' : undefined"
                :data-nb-site-fade-end="fadeEnd ? '' : undefined"
                @scroll.passive="updateFade"
            >
                <slot name="nav" />
            </div>
            <div v-if="$slots.foot" class="nb-site-section__foot">
                <slot name="foot" />
            </div>
        </nav>

        <main ref="main" class="nb-site-section__main" data-nb-site-section-main>
            <div
                class="nb-site-section__page"
                :class="{'nb-site-section__page--wide': props.wide}"
                data-nb-site-section-page
                :data-nb-site-wide="props.wide ? '' : undefined"
            >
                <slot />
            </div>
        </main>
    </div>
</template>

<style scoped>
.nb-site-section {
    display: grid;
    grid-template-columns: var(--nb-site-section-rail-width, 232px) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    height: var(--nb-site-section-height, 100svh);
    overflow: hidden;
    background-color: var(--bg-main);
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.nb-site-section__rail {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-height: 0;
    padding: 24px 14px 16px;
    border-right: var(--border-w) solid var(--divider);
    background-color: var(--bg-sidebar);
    user-select: none;
}

.nb-site-section__brand {
    display: flex;
    align-items: center;
    min-height: var(--control-h-md);
    padding: 0 10px;
    margin-bottom: 20px;
}

.nb-site-section__links {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 20px;
    min-height: 0;
    overflow-y: auto;
}

.nb-site-section__foot {
    display: grid;
    /* 缺省的列按内容的最小宽度撑开，长用户名会把账号按钮顶出侧栏。 */
    grid-template-columns: minmax(0, 1fr);
    gap: 4px;
    padding-top: 12px;
    border-top: var(--border-w) solid var(--divider);
}

.nb-site-section__main {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
}

.nb-site-section__page {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-height: 100%;
    max-width: calc(856px + 96px);
    margin-inline: auto;
    padding: 24px 48px 56px;
}

/*
 * 宽档放的是数据密的工具页：内容列取 1112 像素与“内容区宽减 32 像素”中较小的一个，窗口不宽时把留白让给表格与成排的数字。
 * 靠 `max-width` 加固定的内边距得到，不设断点，内容列随窗口单调变化。下面两个窄窗口的媒体块盖过这里的内边距。
 */
.nb-site-section__page--wide {
    max-width: calc(1112px + 32px);
    padding-inline: 16px;
}

@media (max-width: 960px) {
    .nb-site-section {
        grid-template-columns: 208px minmax(0, 1fr);
    }

    .nb-site-section__page {
        padding: 24px 28px 48px;
    }
}

@media (max-width: 720px) {
    .nb-site-section {
        display: block;
        height: auto;
        min-height: 100svh;
        overflow: visible;
    }

    .nb-site-section__rail {
        position: sticky;
        top: 0;
        z-index: 5;
        display: grid;
        /* 品牌取它的自然宽度、账号区让步：反过来时长用户名盖到品牌上。 */
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-rows: 54px auto;
        column-gap: 8px;
        align-items: center;
        padding: 0 16px;
        border-right: none;
        border-bottom: var(--border-w) solid var(--divider);
    }

    .nb-site-section__brand {
        grid-column: 1;
        grid-row: 1;
        padding: 0;
        margin-bottom: 0;
    }

    .nb-site-section__foot {
        display: flex;
        grid-column: 2;
        grid-row: 1;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        min-width: 0;
        padding-top: 0;
        border-top: none;
    }

    .nb-site-section__links {
        /* 渐隐的宽度；脚本把当前项滚进来时按它留边。 */
        --nb-site-fade-width: 32px;
        grid-column: 1 / -1;
        grid-row: 2;
        flex-direction: row;
        gap: 2px;
        margin: 0 -16px;
        padding: 6px 16px 8px;
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
        /* 遮罩里的 black 只取它的不透明度，不是颜色。 */
        mask-image: linear-gradient(to right, transparent, black var(--nb-site-fade-start, 0px), black calc(100% - var(--nb-site-fade-end, 0px)), transparent);
    }

    .nb-site-section__links[data-nb-site-fade-start] {
        --nb-site-fade-start: var(--nb-site-fade-width);
    }

    .nb-site-section__links[data-nb-site-fade-end] {
        --nb-site-fade-end: var(--nb-site-fade-width);
    }

    .nb-site-section__main {
        overflow: visible;
    }

    .nb-site-section__page {
        max-width: none;
        padding: 20px 16px 40px;
    }
}
</style>
