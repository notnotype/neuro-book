<script setup lang="ts">
/** 目录顶上的卷签（`ChaptersView.md` 的“卷签”）：一排字加一道墨线，没有底槽；卷多时右端多一个列全的菜单。选哪一卷由 `ChaptersView` 管。 */
import {onMounted, shallowRef, useTemplateRef, watch} from "vue";

import {useCanonText} from "../../text";

const props = defineProps<{
    /** `key` 为 null 是“全部”。 */
    tabs: readonly {readonly key: string | null; readonly label: string; readonly count: number; readonly title?: string | undefined}[];
    picked: string | null;
    menu: boolean;
    menuOpen: boolean;
}>();
const emit = defineEmits<{
    (event: "pick", key: string | null): void;
    (event: "menu", mouse: MouseEvent): void;
}>();

const text = useCanonText();

/** 墨线：滑到选中的那一签；签放不下时把它带到中间。 */
const strip = useTemplateRef<HTMLElement>("strip");
const ink = shallowRef<{readonly left: number; readonly width: number} | null>(null);
/** 签两侧各有这么多内边距：墨线只画在字下面。 */
const TAB_PADDING = 6;
function measure(center: boolean): void {
    const box = strip.value;
    const tab = box?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? null;
    if (box === null || tab === null) {
        ink.value = null;
        return;
    }
    ink.value = {left: tab.offsetLeft + TAB_PADDING, width: Math.max(0, tab.offsetWidth - TAB_PADDING * 2)};
    if (center) box.scrollLeft = tab.offsetLeft - box.clientWidth / 2 + tab.offsetWidth / 2;
}
watch([() => props.picked, () => props.tabs], ([now], [previous]) => measure(now !== previous), {flush: "post"});
onMounted(() => {
    measure(false);
    // 字体晚到时签宽会变。
    void document.fonts?.ready.then(() => measure(false));
});
/** 滚轮竖着转也能横滑：一排签没有滚动条。 */
function onWheel(event: WheelEvent): void {
    const box = strip.value;
    if (box === null || box.scrollWidth <= box.clientWidth || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.preventDefault();
    box.scrollLeft += event.deltaY;
}
</script>

<template>
    <div class="chapters-volumes" data-chapters-volumes>
        <div ref="strip" class="chapters-volumes__strip" role="group" :aria-label="text('chapterOutline.volumes')" @wheel="onWheel">
            <button
                v-for="tab in props.tabs"
                :key="tab.key ?? ''"
                type="button"
                class="chapters-volumes__tab nb-ui-focus-ring-inset"
                :aria-pressed="tab.key === props.picked"
                :title="tab.title"
                data-chapters-volume
                @click="emit('pick', tab.key)"
            >{{ tab.label }}<span class="chapters-volumes__count">{{ tab.count }}</span></button>
            <span v-if="ink !== null" class="chapters-volumes__ink" :style="{transform: `translateX(${String(ink.left)}px) scaleX(${String(ink.width)})`}" aria-hidden="true"></span>
        </div>
        <button v-if="props.menu" type="button" class="chapters-volumes__all nb-ui-focus-ring-inset" aria-haspopup="menu" :aria-expanded="props.menuOpen" :aria-label="text('chapterOutline.volumeMenu')" data-chapters-volume-menu @click="emit('menu', $event)">{{ text("chapterOutline.volume") }}<span class="i-lucide-chevron-down size-3" aria-hidden="true"></span></button>
    </div>
</template>

<style scoped>
.chapters-volumes {
    display: flex;
    flex: none;
    padding-inline-end: 10px;
}

.chapters-volumes__strip {
    position: relative;
    display: flex;
    height: 30px;
    min-width: 0;
    flex: 1;
    gap: 2px;
    overflow-x: auto;
    mask-image: linear-gradient(90deg, transparent, black 10px calc(100% - 18px), transparent);
    padding-inline: 10px;
    scrollbar-width: none;
}

.chapters-volumes__strip::-webkit-scrollbar {
    display: none;
}

.chapters-volumes__tab {
    height: 28px;
    flex: none;
    padding-inline: 6px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition: color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
    white-space: nowrap;
}

.chapters-volumes__tab:is(:hover, [aria-pressed="true"]) {
    color: var(--text-main);
}

.chapters-volumes__count {
    margin-inline-start: 4px;
    color: var(--text-muted);
}

.chapters-volumes__ink {
    position: absolute;
    bottom: 1px;
    left: 0;
    width: 1px;
    height: 2px;
    background: var(--text-main);
    pointer-events: none;
    transform-origin: 0 0;
    transition: transform var(--motion-move) var(--ease-layout);
}

.chapters-volumes__all {
    display: flex;
    height: 28px;
    flex: none;
    align-items: center;
    gap: 3px;
    padding-inline: 7px 4px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-xs);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.chapters-volumes__all:is(:hover, [aria-expanded="true"]) {
    background: var(--side-press);
    color: var(--text-main);
}
</style>
