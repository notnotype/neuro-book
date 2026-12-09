<script setup lang="ts">
/**
 * 手机收栏后的极简读数：滚动模式贴底一条 2px 进度线，分页模式右下角一行页码。
 * 绝对定位、不推动正文，栏展开时淡出（栏自己有进度入口）。桌面的读数在顶栏底边与页码行里，不在这里。
 */
import {Progress} from "@notnotype/nb-ui/components";

defineProps<{
    readonly mode: "scroll" | "paged";
    /** 滚动进度，0 到 100。 */
    readonly progress: number;
    /** 分页读数，例如“第 3 / 8 页”。 */
    readonly pageIndicator: string;
    readonly barsOpen: boolean;
}>();
</script>

<template>
    <!--
        进度线用 Progress 的最细档外包 2px 高的裁切容器：nb-ui 还没有发丝线档（w00063 t20），
        档位合入后换成它并去掉外层裁切。
    -->
    <div v-if="mode === 'scroll'" class="nbr-hairline" :class="{'is-hidden': barsOpen}" aria-hidden="true" data-reader-mobile-progress-line>
        <Progress size="sm" :model-value="progress" />
    </div>
    <div v-else class="nbr-page-readout" :class="{'is-hidden': barsOpen}" :aria-hidden="barsOpen || undefined" data-reader-mobile-page-indicator>
        {{ pageIndicator }}
    </div>
</template>

<style scoped>
.nbr-hairline {
    position: absolute;
    inset: auto 0 0 0;
    z-index: 5;
    display: flex;
    align-items: center;
    height: 2px;
    overflow: hidden;
    pointer-events: none;
    opacity: 0.72;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nbr-page-readout {
    position: absolute;
    right: calc(18px + env(safe-area-inset-right));
    bottom: calc(10px + env(safe-area-inset-bottom));
    z-index: 5;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    color: var(--text-muted);
    pointer-events: none;
    user-select: none;
    opacity: 1;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nbr-hairline.is-hidden,
.nbr-page-readout.is-hidden {
    opacity: 0;
}
</style>
