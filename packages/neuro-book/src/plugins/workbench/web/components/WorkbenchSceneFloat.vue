<script setup lang="ts">
/** 场景右侧按需视图的轻浮窗（同名 .md）：只画窗与头，视图的内容由外壳送进 `body` 交出去的那个空位。 */
import {FloatingShell, IconButton} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref, watchPostEffect} from "vue";

import {useWorkbenchText} from "../text";
import type {ViewHeadAlign} from "../../shared/contracts";
import type {PanelHeadSlots} from "../views/view-head";

defineOptions({name: "WorkbenchSceneFloat"});

const props = defineProps<{
    open: boolean;
    label: string;
    /** 视图接管标题区的方式（`ViewHeadAlign`）；null 是没有接管，`"end"` 时标题照样由窗写。 */
    viewHead: ViewHeadAlign | null;
    dockable: boolean;
    position: {readonly x: number; readonly y: number} | null;
    topInset: number;
    /** 右下角收着的写作搭子占的高度：没拖动过时窗停在它上面。 */
    cornerReserve: number;
}>();

const emit = defineEmits<{
    (event: "close"): void;
    (event: "dock"): void;
    (event: "update:position", position: {x: number; y: number}): void;
    (event: "body", element: HTMLElement | null): void;
    (event: "head-slots", slots: PanelHeadSlots | null): void;
}>();

const text = useWorkbenchText();

/** 标题由视图画。 */
const viewTitle = computed(() => props.viewHead !== null && props.viewHead !== "end");

const body = ref<HTMLElement | null>(null);
const start = ref<HTMLElement | null>(null);
const title = ref<HTMLElement | null>(null);
const afterTitle = ref<HTMLElement | null>(null);
const end = ref<HTMLElement | null>(null);
const handle = ref<HTMLElement | null>(null);

watchPostEffect(() => emit("body", body.value));
watchPostEffect(() => {
    if (props.viewHead === null || end.value === null || handle.value === null || (viewTitle.value && (start.value === null || title.value === null))) {
        emit("head-slots", null);
        return;
    }
    emit("head-slots", viewTitle.value
        ? {start: start.value, title: title.value, ...(afterTitle.value !== null ? {afterTitle: afterTitle.value} : {}), end: end.value, handle: handle.value}
        : {start: null, title: null, end: end.value, handle: handle.value});
});
onBeforeUnmount(() => {
    emit("head-slots", null);
    emit("body", null);
});

function onEscape(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    event.preventDefault();
    emit("close");
}
</script>

<template>
    <FloatingShell
        :mode="props.open ? 'float' : 'collapsed'"
        :position="props.position"
        :top-inset="props.topInset"
        :width="372"
        :float-bottom="Math.max(18, props.cornerReserve)"
        :height="`min(660px, calc(100vh - ${String(props.topInset + 14 + Math.max(18, props.cornerReserve))}px))`"
        :label="props.label"
        data-scene-float
        :data-open="props.open ? '' : undefined"
        @update:position="(next: {x: number; y: number}) => emit('update:position', next)"
        @keydown.esc="onEscape"
    >
        <template #header>
            <div ref="handle" class="scene-float__head">
                <h2 class="scene-float__title">
                    <span ref="start" class="contents"></span>
                    <span v-show="viewTitle" ref="title" class="scene-float__slot"></span>
                    <template v-if="!viewTitle">{{ props.label }}</template>
                </h2>
                <span v-show="viewTitle" ref="afterTitle" class="scene-float__after" data-no-drag></span>
                <div class="scene-float__actions" data-no-drag>
                    <span ref="end" class="scene-float__end"></span>
                    <IconButton
                        v-if="props.dockable"
                        size="xs"
                        icon-class="i-lucide-panel-right"
                        :aria-label="text('shell.sceneFloat.dock')"
                        :title="text('shell.sceneFloat.dock')"
                        data-scene-float-dock
                        @click="emit('dock')"
                    />
                    <IconButton size="xs" icon-class="i-lucide-x" :aria-label="text('shell.sceneFloat.close')" :title="text('shell.sceneFloat.close')" data-scene-float-close @click="emit('close')" />
                </div>
            </div>
        </template>
        <div ref="body" class="scene-float__body" data-scene-float-body></div>
        <!-- 关着时不留胶囊：重新打开在标题栏。 -->
        <template #collapsed><span hidden></span></template>
    </FloatingShell>
</template>

<style scoped>
.scene-float__head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: 46px;
    padding-inline: 16px var(--space-4);
    container-type: inline-size;
}

.scene-float__title {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.scene-float__slot {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-3);
}

.scene-float__after {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
}

.scene-float__after:empty {
    display: none;
}

.scene-float__actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
}

/* 视图送进来的搜索框从这里往左盖住标题，右边两枚窗的按钮留着：减掉的是它们连同间距的宽。 */
.scene-float__end {
    --acv-list-search-width: calc(100cqi - 2 * (24px + var(--space-1)));
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-1);
}

.scene-float__end:empty {
    display: none;
}

.scene-float__body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}
</style>
