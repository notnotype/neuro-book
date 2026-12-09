<script setup lang="ts">
/** 章节加载中的占位：与正文同列宽的几行骨架，放进滚动形态的纸面里。 */
import {Skeleton} from "@notnotype/nb-ui/components";

import {useReaderText} from "../text";

const {t} = useReaderText();
</script>

<template>
    <div class="nbr-skeleton">
        <span class="nbr-skeleton__label">{{ t("stage.loading") }}</span>
        <Skeleton shape="text" width="32%" height="14px" />
        <Skeleton shape="text" width="58%" height="28px" />
        <Skeleton shape="text" width="40%" height="12px" />
        <div class="nbr-skeleton__gap" />
        <Skeleton shape="text" width="100%" height="16px" />
        <Skeleton shape="text" width="96%" height="16px" />
        <Skeleton shape="text" width="92%" height="16px" />
        <Skeleton shape="text" width="78%" height="16px" />
        <div class="nbr-skeleton__gap" />
        <Skeleton shape="text" width="100%" height="16px" />
        <Skeleton shape="text" width="94%" height="16px" />
        <Skeleton shape="text" width="88%" height="16px" />
        <div class="nbr-skeleton__gap" />
        <Skeleton shape="block" width="100%" height="88px" />
    </div>
</template>

<style scoped>
.nbr-skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.nbr-skeleton__gap {
    height: var(--space-4);
}

/* 只给读屏的文字：视觉上隐藏、仍在无障碍树里。 */
.nbr-skeleton__label {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
}
</style>
