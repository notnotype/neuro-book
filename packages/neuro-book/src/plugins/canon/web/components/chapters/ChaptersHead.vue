<script setup lang="ts">
/**
 * 目录的头（`ChaptersView.md` 的“头”“选卷”“查找”）：标题与章数、几枚常亮的按钮、盖在标题上的查找框、选卷的菜单。面板头给了位置就送进去，
 * 没有（并成标签条、Lab）时画在自己顶上；同一份内容，两处不会同时在。选了哪一卷、找什么、菜单里有什么由 `ChaptersView` 管。
 */
import {computed, nextTick, useTemplateRef} from "vue";

import {IconButton} from "@notnotype/nb-ui/components";

import SidebarFind from "nbook/ui/sidebar/SidebarFind.vue";

import {useCanonText} from "../../text";
import {volumeLabel} from "./chapters-outline";
import ChaptersVolumePicker from "./ChaptersVolumePicker.vue";

/** 面板头里的位置；`handle` 是面板头自己的标题按钮，选卷的菜单贴着它。 */
export interface ChaptersHeadPlace {
    readonly title: HTMLElement;
    readonly after: HTMLElement;
    readonly end: HTMLElement;
    readonly handle: HTMLElement;
}

const props = defineProps<{
    at: ChaptersHeadPlace | null;
    /** 目录读到了：有章数、能查找、能选卷。 */
    ready: boolean;
    total: number;
    volumes: readonly {readonly key: string; readonly title: string; readonly count: number}[];
    /** 选中的卷；null 是全部。 */
    volume: string | null;
    /** 全书查找；没有搜索插件时为 null。 */
    search: {readonly shortcut: string} | null;
    /** 能不能新建；`reason` 是此刻不能写的原因。没有写入口时为 null。 */
    create: {readonly reason: string | null} | null;
    more: boolean;
    menu: "create" | "more" | null;
    finding: boolean;
    /** 目录的宽；还没量到时是 null。 */
    width: number | null;
    /** 窄到只留“更多”。 */
    compact: boolean;
}>();
const query = defineModel<string>("query", {required: true});
const picking = defineModel<boolean>("picking", {required: true});
const emit = defineEmits<{
    (event: "pick", volume: string | null): void;
    (event: "find", open: boolean): void;
    (event: "submit"): void;
    (event: "down"): void;
    (event: "search"): void;
    (event: "create", mouse: MouseEvent): void;
    (event: "more", mouse: MouseEvent): void;
}>();

const text = useCanonText();

const heading = useTemplateRef<HTMLElement>("heading");
const volumeNow = computed(() => props.volumes.find((item) => item.key === props.volume) ?? null);
/** 只有一卷时没有可选的。 */
const pickable = computed(() => props.ready && props.volumes.length > 1);
/** 画在自己顶上时标题自己是按钮；面板头里外层已经是按钮，这里只是字。 */
const pressable = computed(() => props.at === null && pickable.value);
const searchTitle = computed(() => (props.search === null || props.search.shortcut === "" ? text("chapterOutline.findInBook") : `${text("chapterOutline.findInBook")} (${props.search.shortcut})`));

/** “更多”左边的几枚。 */
const leading = computed(() => (props.compact ? 0 : [props.ready, props.search !== null, props.create !== null].filter(Boolean).length));
/** 一枚按钮连同间距的宽。 */
const TOOL_STEP = 28;
/** 窄于它时，标题的位置放不下查找框的提示文字：查找框连左边几枚按钮一起盖住，它自己有关闭。 */
const FIND_COVERS = 300;
const covered = computed(() => props.finding && props.width !== null && props.width < FIND_COVERS);

const findBox = useTemplateRef<InstanceType<typeof SidebarFind>>("findBox");
const findButton = useTemplateRef<{$el: HTMLElement}>("findButton");
const moreButton = useTemplateRef<{$el: HTMLElement}>("moreButton");
defineExpose({focusFind: () => findBox.value?.focus()});
function closeFind(): void {
    emit("find", false);
    // 焦点回到打开它的按钮；窄栏里没有这一枚，还给“更多”。查找框盖着的按钮不可聚焦，等它们画回来。
    void nextTick(() => (findButton.value ?? moreButton.value)?.$el.focus({preventScroll: true}));
}
</script>

<template>
    <header v-show="props.at === null" class="chapters-head" :style="{'--chapters-tools': leading + 1}">
        <Teleport :to="props.at?.title ?? 'body'" :disabled="props.at === null">
            <component
                :is="pressable ? 'button' : 'span'"
                ref="heading"
                class="chapters-head__heading"
                :class="{'nb-ui-focus-ring': pressable}"
                v-bind="pressable ? {'type': 'button', 'aria-haspopup': 'dialog', 'aria-expanded': picking} : {}"
                data-chapters-heading
                @click="pressable && (picking = !picking)"
            >
                <span class="chapters-head__title" :class="{'chapters-head__title--volume': volumeNow !== null}" :title="volumeNow === null ? undefined : volumeLabel(volumeNow.title)" data-chapters-title>{{ volumeNow === null ? text("chapterOutline.title") : volumeLabel(volumeNow.title) }}</span>
                <span v-if="props.ready && volumeNow === null" class="chapters-head__count" data-chapters-count>{{ text("chapterOutline.count", {count: props.total}) }}</span>
                <span v-if="pickable" class="chapters-head__pick i-lucide-chevron-down" aria-hidden="true"></span>
            </component>
        </Teleport>
        <Teleport :to="props.at?.after ?? 'body'" :disabled="props.at === null">
            <IconButton v-if="volumeNow !== null" size="xs" icon-class="i-lucide-x" :aria-label="text('chapterOutline.volumeClear')" :title="text('chapterOutline.volumeClear')" class="chapters-head__tool" data-chapters-volume-clear @click="emit('pick', null)" />
        </Teleport>
        <span class="flex-1"></span>
        <Teleport :to="props.at?.end ?? 'body'" :disabled="props.at === null">
            <template v-if="!props.compact">
                <IconButton
                    v-if="props.ready"
                    ref="findButton"
                    size="xs"
                    icon-class="i-lucide-funnel"
                    :aria-pressed="props.finding"
                    :aria-label="text('chapterOutline.find')"
                    :title="text('chapterOutline.findHint')"
                    class="nbook-toggle chapters-head__tool"
                    :data-covered="covered ? '' : undefined"
                    data-chapters-find
                    @click="props.finding ? closeFind() : emit('find', true)"
                />
                <IconButton
                    v-if="props.search !== null"
                    size="xs"
                    icon-class="i-lucide-search"
                    :aria-label="text('chapterOutline.findInBook')"
                    :title="searchTitle"
                    class="chapters-head__tool"
                    :data-covered="covered ? '' : undefined"
                    data-chapters-search
                    @click="emit('search')"
                />
                <!-- 空书也留着“新建”：可以先建卷。 -->
                <IconButton
                    v-if="props.create !== null"
                    size="xs"
                    icon-class="i-lucide-plus"
                    aria-haspopup="menu"
                    :aria-expanded="props.menu === 'create'"
                    :disabled="props.create.reason !== null"
                    :aria-label="text('chapterOutline.create')"
                    :title="props.create.reason ?? text('chapterOutline.create')"
                    class="chapters-head__tool"
                    :data-covered="covered ? '' : undefined"
                    data-chapters-create
                    @click="emit('create', $event)"
                />
            </template>
            <IconButton
                v-if="props.more"
                ref="moreButton"
                size="xs"
                icon-class="i-lucide-ellipsis"
                aria-haspopup="menu"
                :aria-expanded="props.menu === 'more'"
                :aria-label="text('chapterOutline.more')"
                :title="text('chapterOutline.more')"
                class="chapters-head__tool"
                data-chapters-more
                @click="emit('more', $event)"
            />
            <!-- 查找框盖在标题的位置上。送进面板头时挂在右端那一格，按整行头的宽往左铺。 -->
            <SidebarFind
                ref="findBox"
                v-model="query"
                :open="props.finding"
                :cover="covered ? leading * TOOL_STEP : 0"
                :label="text('chapterOutline.find')"
                :placeholder="text('chapterOutline.findPlaceholder')"
                :close-label="text('chapterOutline.findClose')"
                data-chapters-find-input
                @close="closeFind"
                @submit="emit('submit')"
                @down="emit('down')"
            />
        </Teleport>
        <ChaptersVolumePicker v-if="pickable" v-model:open="picking" :volumes="props.volumes" :total="props.total" :picked="props.volume" :anchor="props.at?.handle ?? heading" @pick="(volume) => emit('pick', volume)" />
    </header>
</template>

<style scoped>
.chapters-head {
    position: relative;
    display: flex;
    height: 48px;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-1);
    padding-inline: 16px var(--space-4);
    container-type: inline-size;
    /* 画在自己顶上时，查找框的左右留白按这一行头算（SidebarFind.md）。 */
    --sidebar-find-right: calc(var(--chapters-tools) * 28px + 6px);
    --sidebar-find-gap: calc(var(--chapters-tools) * 28px - 8px);
}

.chapters-head__heading {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 7px;
    border-radius: var(--radius-control);
    white-space: nowrap;
}

.chapters-head__title {
    flex: none;
    color: var(--text-main);
    font-family: var(--font-display);
    /* 目录的标题比别的头大一号（定稿 17px），字阶里没有这一档。 */
    font-size: 17px;
    font-weight: var(--weight-strong);
    line-height: 24px;
}

/* 卷名长短不定：放不下时省略号，全名在悬停提示里。 */
.chapters-head__title--volume {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
}

.chapters-head__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-normal);
}

.chapters-head__pick {
    width: 12px;
    height: 12px;
    flex: none;
    margin-inline-start: calc(-1 * var(--space-1));
    color: var(--text-muted);
}

/* 27 一枚、隔 1，步距是 `TOOL_STEP`：装它们的那一格（自己的头与工作台面板头）间距都是 `--space-1`，多出的 3px 收回来。 */
.chapters-head__tool {
    width: 27px;
    height: 27px;
    border-radius: 8px;
    font-size: 15px;
}

.chapters-head__tool + .chapters-head__tool {
    margin-inline-start: calc(1px - var(--space-1));
}

/* 图标比标题退后一档；按下的开关用它自己的强调色。 */
.chapters-head__tool:not([aria-pressed="true"], :hover) {
    color: var(--text-muted);
}

/* 占着位置、不可见也不可聚焦：查找框收起时它们还在原处。 */
.chapters-head__tool[data-covered] {
    visibility: hidden;
}
</style>
