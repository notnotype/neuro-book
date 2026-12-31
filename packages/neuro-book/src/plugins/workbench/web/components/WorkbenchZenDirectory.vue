<script setup lang="ts">
/** 禅模式左边的目录抽屉（同名 .md）：只画外框与头，目录还是章节视图那一份，由外壳送进 `body` 交出去的空位。 */
import {IconButton} from "@notnotype/nb-ui/components";
import {NB_Z_INDEX} from "@notnotype/nb-ui/theme";
import {onBeforeUnmount, ref, watchPostEffect} from "vue";

import {useWorkbenchText} from "../text";
import type {ViewHeadAlign} from "../../shared/contracts";
import type {PanelHeadSlots} from "../views/view-head";

defineOptions({name: "WorkbenchZenDirectory"});

const props = defineProps<{
    open: boolean;
    label: string;
    /** 同 `WorkbenchSceneFloat` 的 `viewHead`。 */
    viewHead: ViewHeadAlign | null;
}>();

const emit = defineEmits<{
    (event: "close"): void;
    (event: "body", element: HTMLElement | null): void;
    (event: "head-slots", slots: PanelHeadSlots | null): void;
}>();

const text = useWorkbenchText();
const body = ref<HTMLElement | null>(null);
const start = ref<HTMLElement | null>(null);
const title = ref<HTMLElement | null>(null);
const afterTitle = ref<HTMLElement | null>(null);
const end = ref<HTMLElement | null>(null);

watchPostEffect(() => emit("body", body.value));
watchPostEffect(() => {
    if (props.viewHead === null || end.value === null) {
        emit("head-slots", null);
        return;
    }
    const owned = props.viewHead !== "end";
    emit("head-slots", {start: owned ? start.value : null, title: owned ? title.value : null, ...(owned && afterTitle.value !== null ? {afterTitle: afterTitle.value} : {}), end: end.value, handle: null});
});
onBeforeUnmount(() => {
    emit("head-slots", null);
    emit("body", null);
});
</script>

<template>
    <aside class="zen-directory" :aria-label="props.label" :inert="!props.open" :style="{zIndex: NB_Z_INDEX.sidePanel}" data-zen-directory :data-open="props.open ? '' : undefined">
        <div class="zen-directory__head">
            <h2 class="zen-directory__title">
                <span ref="start" class="contents"></span>
                <span v-show="props.viewHead !== null && props.viewHead !== 'end'" ref="title" class="zen-directory__slot"></span>
                <template v-if="props.viewHead === null || props.viewHead === 'end'">{{ props.label }}</template>
            </h2>
            <span ref="afterTitle" class="zen-directory__slot zen-directory__after"></span>
            <span ref="end" class="zen-directory__slot zen-directory__end"></span>
            <IconButton size="xs" icon-class="i-lucide-panel-left" class="zen-directory__close" :aria-label="text('shell.zen.closeDirectory')" :title="text('shell.zen.closeDirectory')" data-zen-directory-close @click="emit('close')" />
        </div>
        <div ref="body" class="zen-directory__body" data-zen-directory-body></div>
    </aside>
</template>

<style scoped>
.zen-directory {
    position: fixed;
    top: 56px;
    bottom: 12px;
    left: 12px;
    display: flex;
    flex-direction: column;
    width: min(276px, calc(100vw - 24px));
    overflow: hidden;
    border-radius: 14px;
    background: var(--bg-sidebar);
    box-shadow: var(--elevation-drawer, var(--elevation-dialog));
    color: var(--text-main);
    font-family: var(--font-ui);
    opacity: 0;
    pointer-events: none;
    transform: translateX(calc(-100% - 20px));
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.zen-directory[data-open] {
    opacity: 1;
    pointer-events: auto;
    transform: none;
}

.zen-directory__head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 1px;
    height: 48px;
    padding-inline: 16px 7px;
    container-type: inline-size;
}

.zen-directory__title {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.zen-directory__slot {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-1);
}

.zen-directory__after,
.zen-directory__end {
    flex: none;
}

/* 同 `WorkbenchSceneFloat`：视图的搜索框从这里往左盖住标题，右边的关闭留着。 */
.zen-directory__end {
    --acv-list-search-width: calc(100cqi - (24px + var(--space-1)));
    position: relative;
}

.zen-directory__after:empty,
.zen-directory__end:empty {
    display: none;
}

/* 头上的几枚按定稿大一号。 */
.zen-directory__end :deep(button) {
    width: 27px;
    height: 27px;
    border-radius: 8px;
}

.zen-directory__close {
    width: 27px;
    height: 27px;
    border-radius: 8px;
}

/* 抽屉里只为换章：目录底下只留“定位到当前章”，显示方式在“更多”里。 */
.zen-directory__body {
    --chapters-density-display: none;
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}
</style>
