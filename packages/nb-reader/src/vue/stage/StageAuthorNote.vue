<script setup lang="ts">
/** 作者的话：章末一段小字，前面一条渐隐短线。滚动、分页末页与对开右页的末尾各有一个版本，只是外边距与宽度不同。 */
import {useReaderText} from "../text";

defineProps<{
    readonly note: string;
    /** scroll：滚动章末；compact：单页末页；spread：对开的“本章完”页 */
    readonly variant: "scroll" | "compact" | "spread";
    readonly isMobile: boolean;
    /** 离屏测量用：不带定位属性，免得页面上出现两份同名定位点。 */
    readonly measure?: boolean;
}>();

const {t} = useReaderText();
</script>

<template>
    <aside class="nbr-note" :class="[`nbr-note--${variant}`, {'nbr-note--mobile': isMobile}]" :data-reader-author-note="measure ? undefined : ''">
        <p class="nbr-note__label">{{ t("stage.authorNote") }}</p>
        <p class="nbr-note__body">{{ note }}</p>
    </aside>
</template>

<style scoped>
.nbr-note {
    margin: 40px var(--nbr-gutter-w) 0 0;
    padding: var(--space-5) 0 0;
    border: 0;
    background-color: transparent;
    background-image: linear-gradient(to right, color-mix(in srgb, var(--page-ink) 34%, transparent), var(--page-rule));
    background-size: 3.5em var(--border-w);
    background-position: left top;
    background-repeat: no-repeat;
}

.nbr-note--compact {
    margin: 0 0 var(--space-5);
    padding: var(--space-4) 0 0;
}

.nbr-note--spread {
    margin: 0;
    max-width: 32em;
}

/* 手机的纸面没有气泡轨道的右留白。 */
.nbr-note--mobile.nbr-note--scroll {
    margin-right: 0;
}

.nbr-note__label {
    margin: 0 0 var(--space-2);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: var(--leading-ui);
    letter-spacing: 0.06em;
    color: color-mix(in srgb, var(--page-ink) 74%, var(--page-surface));
    user-select: none;
}

.nbr-note__body {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-reading);
    color: var(--text-secondary);
    user-select: text;
}
</style>
