<script setup lang="ts">
/**
 * 章节编排侧栏（w00039 t54 第十段之二）：竖向 `Splitter` 分两区——“还没讲的拍”与“视角”。
 *
 * - “还没讲的拍”承袭第十段的紧凑两行列表与键盘流，补齐“排入第 N 章”按钮与“只看定了”轻筛选开关；
 * - “视角”承袭旧版侧栏的视角区，区头提供“新建视角”，每行悬停可跳至首段、上下调次序、打开编辑视角窗口。
 */
import {computed, nextTick, ref} from "vue";

import {Splitter, type SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {Button, IconButton, Input, Switch} from "@notnotype/nb-ui/components";

import type {PovSummary} from "../../beats/story-beat-arrange-model";
import type {Beat, BeatIndex} from "../../beats/story-beat-model";
import {bt} from "../../beats/beat-text";

export interface PoolRowInfo {
    readonly meta: string;
    readonly idea: boolean;
    readonly unplaced: boolean;
    /** 第一个没隐藏的标签的颜色；没有时为 null，圆点那一格仍留着。 */
    readonly tagHue: string | null;
    /** 没隐藏的标签的名字，用“、”连着；没有时为空串。颜色之外靠它认标签。 */
    readonly tagNames: string;
}

export type PoolFilter = "all" | "settled";

const props = defineProps<{
    idx: BeatIndex;
    untold: readonly Beat[];
    info: (beat: Beat) => PoolRowInfo;
    perspectives: readonly PovSummary[];
    /** 当前章短名（例如“第 4 章”），用于行里的“排入第 4 章”；空书时为 null。 */
    currentChapterShort: string | null;
    selectedId: string | null;
    dropping: boolean;
    over: boolean;
    recent: ReadonlySet<string>;
    lifted: string | null;
    /** 当前正在编辑的视角 ID（用于在列表里标出当前行）。 */
    editingPovId?: string | null;
}>();

const emit = defineEmits<{
    (event: "select", beatId: string): void;
    (event: "open", beatId: string): void;
    (event: "tell", beatId: string): void;
    (event: "pick", beatId: string): void;
    (event: "menu", beatId: string, x: number, y: number): void;
    (event: "jump-pov", pov: PovSummary): void;
    (event: "new-pov"): void;
    (event: "edit-pov", povId: string): void;
    (event: "move-pov", povId: string, delta: -1 | 1): void;
}>();

// ---------------------------------------------------------------------------
// 竖向两区折叠（严格采用 nb-layout Splitter 分区用法，承袭旧版侧栏分区）
// ---------------------------------------------------------------------------

const SECTION_HEADER_H = 34;
const poolOpen = ref(true);
const povOpen = ref(true);
const isMotionActive = ref(false);
const sectionRestorePx = ref<Record<"pool" | "pov", number>>({pool: 460, pov: 220});

const splitPanels = computed<SplitterPanelConfig[]>(() => [
    {
        id: "pool",
        label: bt("untoldBeats"),
        sizing: "weight",
        defaultSizePx: sectionRestorePx.value.pool,
        minSizePx: 112,
        collapse: {collapsedSize: SECTION_HEADER_H, collapsed: !poolOpen.value, locked: !poolOpen.value},
    },
    {
        id: "pov",
        label: bt("pov2"),
        sizing: "weight",
        defaultSizePx: sectionRestorePx.value.pov,
        minSizePx: 96,
        collapse: {collapsedSize: SECTION_HEADER_H, collapsed: !povOpen.value, locked: !povOpen.value},
    },
]);

function toggleSection(which: "pool" | "pov") {
    if (which === "pool") poolOpen.value = !poolOpen.value;
    else povOpen.value = !povOpen.value;
}

function onSplitEnd(sizesPx: readonly number[] | undefined) {
    if (!sizesPx) return;
    const poolPx = sizesPx[0];
    const povPx = sizesPx[1];
    if (poolOpen.value && typeof poolPx === "number" && poolPx >= 112) sectionRestorePx.value.pool = poolPx;
    if (povOpen.value && typeof povPx === "number" && povPx >= 96) sectionRestorePx.value.pov = povPx;
}

// ---------------------------------------------------------------------------
// 还没讲的拍：轻筛选 + 按世界线分组 + 组末“没先后”
// ---------------------------------------------------------------------------

const filter = ref<PoolFilter>("all");

const filteredUntold = computed(() => (filter.value === "settled" ? props.untold.filter((b) => b.certainty === "settled") : props.untold));

interface PoolGroup {
    readonly key: string;
    readonly title: string | null;
    readonly placed: readonly Beat[];
    readonly unplaced: readonly Beat[];
}

const groups = computed<PoolGroup[]>(() => {
    const byWorld = new Map<string, Beat[]>();
    for (const b of filteredUntold.value) {
        const list = byWorld.get(b.worldId);
        if (list) list.push(b);
        else byWorld.set(b.worldId, [b]);
    }
    const many = byWorld.size > 1;
    return [...byWorld].map(([w, list]) => ({
        key: w,
        title: many ? (props.idx.worldById.get(w)?.name ?? w) : null,
        placed: list.filter((b) => b.at !== null),
        unplaced: list.filter((b) => b.at === null),
    }));
});

/** 缓存每条未讲拍的渲染元信息，避免主画布横向滚动改当前章时重复计算几百条时间格式化。 */
const EMPTY_INFO: PoolRowInfo = {meta: "", idea: false, unplaced: false, tagHue: null, tagNames: ""};
const infoById = computed<ReadonlyMap<string, PoolRowInfo>>(() => {
    const map = new Map<string, PoolRowInfo>();
    for (const b of filteredUntold.value) map.set(b.id, props.info(b));
    return map;
});
const rowInfo = (id: string): PoolRowInfo => infoById.value.get(id) ?? EMPTY_INFO;
/** 第二行小字：标签名排在最前，栏窄时先截掉后面的场与时间，圆点的意思总读得到。 */
const metaLine = (id: string): string => [rowInfo(id).tagNames, rowInfo(id).meta].filter(Boolean).join(" · ");

/**
 * 只在悬停、聚焦或选中的那一行挂载“排入第 N 章”按钮，避免长书滚动改当前章时整列几百个按钮同步重绘。触屏没有悬停，靠点一下选中出来；
 * 手指滑过列表也会发 pointerenter，不算悬停，免得滚动时按钮一路闪。
 */
const hoveredId = ref<string | null>(null);
const focusedId = ref<string | null>(null);
const showQuickTell = (id: string) => Boolean(props.currentChapterShort) && (hoveredId.value === id || focusedId.value === id || props.selectedId === id);
function onRowEnter(ev: PointerEvent, id: string) {
    if (ev.pointerType !== "touch") hoveredId.value = id;
}
function onRowLeave(id: string) {
    if (hoveredId.value === id) hoveredId.value = null;
}
/** 焦点从行移到行里的按钮不算离开：这时撤掉按钮，点击还没到它就没了。 */
function onRowBlur(ev: FocusEvent, id: string) {
    if (ev.relatedTarget instanceof Node && (ev.currentTarget as HTMLElement).contains(ev.relatedTarget)) return;
    if (focusedId.value === id) focusedId.value = null;
}

const order = computed(() => groups.value.flatMap((g) => [...g.placed, ...g.unplaced].map((b) => b.id)));
const listRef = ref<HTMLElement | null>(null);
const tabStop = computed(() => (props.selectedId && order.value.includes(props.selectedId) ? props.selectedId : (order.value[0] ?? null)));

function rowEl(beatId: string): HTMLElement | null {
    return listRef.value?.querySelector<HTMLElement>(`[data-ba-pool-row="${CSS.escape(beatId)}"]`) ?? null;
}

function ensureBeatShown(beatId: string) {
    if (!poolOpen.value) toggleSection("pool");
    if (filter.value === "settled") {
        const b = props.untold.find((x) => x.id === beatId);
        if (b && b.certainty !== "settled") filter.value = "all";
    }
}

function focusRow(beatId: string | null) {
    if (beatId) ensureBeatShown(beatId);
    void nextTick(() => {
        const id = beatId ?? tabStop.value;
        if (!id) return;
        const el = rowEl(id);
        el?.focus({preventScroll: true});
        el?.scrollIntoView({block: "nearest"});
    });
}

function scrollTo(beatId: string) {
    ensureBeatShown(beatId);
    void nextTick(() => rowEl(beatId)?.scrollIntoView({block: "nearest", behavior: "smooth"}));
}

function setFilter(next: PoolFilter) {
    filter.value = next;
}

defineExpose({focusRow, scrollTo, setFilter});

function onKeydown(ev: KeyboardEvent, beatId: string) {
    const list = order.value;
    const i = list.indexOf(beatId);
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        ev.stopPropagation();
        const next = list[Math.max(0, Math.min(list.length - 1, i + (ev.key === "ArrowDown" ? 1 : -1)))];
        if (next) {
            emit("select", next);
            focusRow(next);
        }
        return;
    }
    if (ev.key === "Enter" && ev.altKey) {
        ev.preventDefault();
        ev.stopPropagation();
        emit("open", beatId);
        return;
    }
    if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        emit("tell", beatId);
        return;
    }
    if ((ev.key === "t" || ev.key === "T") && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        ev.stopPropagation();
        emit("pick", beatId);
        return;
    }
    if (ev.key === " ") {
        ev.preventDefault();
        ev.stopPropagation();
        emit("select", beatId);
    }
}

function onContext(ev: MouseEvent, beatId: string) {
    ev.preventDefault();
    emit("select", beatId);
    emit("menu", beatId, ev.clientX, ev.clientY);
}

// ---------------------------------------------------------------------------
// 视角区（超过 8 个视角时带轻量搜索；支持新建、编辑、跳转与上下调次序）
// ---------------------------------------------------------------------------

const povQuery = ref("");
const showPovSearch = computed(() => props.perspectives.length > 8);
const isPovFiltered = computed(() => povQuery.value.trim().length > 0);
const filteredPovs = computed(() => {
    const q = povQuery.value.trim().toLowerCase();
    if (!q) return props.perspectives;
    return props.perspectives.filter((p) => p.perspective.name.toLowerCase().includes(q));
});
</script>

<template>
    <aside class="sbas" :aria-label="bt('arrangeSidePanel')" data-ba-side data-ba-region="side">
        <Splitter
            direction="vertical"
            :panels="splitPanels"
            class="sbas-split"
            @gesture-end="(ev) => onSplitEnd(ev.sizesPx)"
            @motion-start="isMotionActive = true"
            @motion-end="isMotionActive = false"
        >
            <!-- 上区：还没讲的拍 -->
            <template #panel-pool>
                <section class="sbas-sec is-pool" :class="{'is-dropping': dropping, 'is-over': over, 'is-collapsed': !poolOpen}" :aria-label="bt('untoldBeats')" data-ba-pool>
                    <header class="sbas-sec-head">
                        <Button
                            size="xs"
                            variant="ghost"
                            focus-ring="inset"
                            class="sbas-sec-toggle"
                            :icon-class="poolOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                            :aria-expanded="poolOpen"
                            data-ba-side-toggle="pool"
                            @click="toggleSection('pool')"
                        >
                            <span class="sbas-sec-title">{{ bt("untoldBeats") }}</span>
                            <span class="sbas-sec-count" data-ba-pool-count>{{ filteredUntold.length }}</span>
                        </Button>
                        <Switch
                            v-if="poolOpen && untold.length > 0"
                            :model-value="filter === 'settled'"
                            size="sm"
                            label-position="start"
                            label-tone="secondary"
                            :label="bt('settledOnly')"
                            class="sbas-filter"
                            data-ba-pool-filter
                            @update:model-value="(on: boolean) => setFilter(on ? 'settled' : 'all')"
                        />
                    </header>

                    <div v-show="poolOpen || isMotionActive" class="sbas-pool-body" :inert="!poolOpen || undefined">
                        <div ref="listRef" class="sbas-list" role="list">
                            <p v-if="untold.length === 0" class="sbas-empty">{{ bt("everyBeatHasBeenTold") }}</p>
                            <p v-else-if="filteredUntold.length === 0" class="sbas-empty">{{ bt("noSettledBeatsAreLeftUntold") }}</p>
                            <template v-for="g in groups" :key="g.key">
                                <div v-if="g.title" class="sbas-group">{{ g.title }}</div>
                                <div
                                    v-for="b in g.placed"
                                    :key="b.id"
                                    class="sbas-row"
                                    :class="{
                                        'is-selected': selectedId === b.id,
                                        'is-idea': rowInfo(b.id).idea,
                                        'is-recent': recent.has(b.id),
                                        'is-lifted': lifted === b.id,
                                    }"
                                    :style="{'--row-tag-hue': rowInfo(b.id).tagHue ?? undefined}"
                                    role="listitem"
                                    :tabindex="tabStop === b.id ? 0 : -1"
                                    :aria-selected="selectedId === b.id"
                                    :data-ba-pool-row="b.id"
                                    :data-ba-pool-certainty="b.certainty"
                                    @pointerenter="onRowEnter($event, b.id)"
                                    @pointerleave="onRowLeave(b.id)"
                                    @focusin="focusedId = b.id"
                                    @focusout="onRowBlur($event, b.id)"
                                    @click="emit('select', b.id)"
                                    @dblclick="emit('open', b.id)"
                                    @keydown="onKeydown($event, b.id)"
                                    @contextmenu="onContext($event, b.id)"
                                >
                                    <span class="sbas-tag-slot" aria-hidden="true"><span v-if="rowInfo(b.id).tagHue" class="sbas-tag-dot" data-ba-pool-tag-dot /></span>
                                    <div class="sbas-row-content">
                                        <span class="sbas-text">{{ b.text }}</span>
                                        <div class="sbas-row-foot">
                                            <span class="sbas-meta" :title="metaLine(b.id) || undefined" data-ba-pool-meta>{{ metaLine(b.id) }}</span>
                                            <Button
                                                v-if="showQuickTell(b.id)"
                                                size="xs"
                                                variant="ghost"
                                                focus-ring="inset"
                                                class="sbas-quick-tell"
                                                tabindex="-1"
                                                :title="bt('tellInEnter', {currentChapterShort: currentChapterShort ?? ''})"
                                                data-ba-nodrag
                                                :data-ba-pool-quick-tell="b.id"
                                                @click.stop="emit('tell', b.id)"
                                                >{{ bt("placeIn", {currentChapterShort: currentChapterShort ?? ''}) }}</Button
                                            >
                                        </div>
                                    </div>
                                </div>

                                <template v-if="g.unplaced.length > 0">
                                    <div class="sbas-sub">{{ bt("noOrder2") }}</div>
                                    <div
                                        v-for="b in g.unplaced"
                                        :key="b.id"
                                        class="sbas-row is-unplaced"
                                        :class="{
                                            'is-selected': selectedId === b.id,
                                            'is-idea': rowInfo(b.id).idea,
                                            'is-recent': recent.has(b.id),
                                            'is-lifted': lifted === b.id,
                                        }"
                                        :style="{'--row-tag-hue': rowInfo(b.id).tagHue ?? undefined}"
                                        role="listitem"
                                        :tabindex="tabStop === b.id ? 0 : -1"
                                        :aria-selected="selectedId === b.id"
                                        :data-ba-pool-row="b.id"
                                        :data-ba-pool-certainty="b.certainty"
                                        @pointerenter="onRowEnter($event, b.id)"
                                        @pointerleave="onRowLeave(b.id)"
                                        @focusin="focusedId = b.id"
                                        @focusout="onRowBlur($event, b.id)"
                                        @click="emit('select', b.id)"
                                        @dblclick="emit('open', b.id)"
                                        @keydown="onKeydown($event, b.id)"
                                        @contextmenu="onContext($event, b.id)"
                                    >
                                        <span class="sbas-tag-slot" aria-hidden="true"><span v-if="rowInfo(b.id).tagHue" class="sbas-tag-dot" data-ba-pool-tag-dot /></span>
                                        <div class="sbas-row-content">
                                            <span class="sbas-text">{{ b.text }}</span>
                                            <div class="sbas-row-foot">
                                                <span class="sbas-meta" :title="metaLine(b.id) || undefined" data-ba-pool-meta>{{ metaLine(b.id) }}</span>
                                                <Button
                                                    v-if="showQuickTell(b.id)"
                                                    size="xs"
                                                    variant="ghost"
                                                    focus-ring="inset"
                                                    class="sbas-quick-tell"
                                                    tabindex="-1"
                                                    :title="bt('tellInEnter', {currentChapterShort: currentChapterShort ?? ''})"
                                                    data-ba-nodrag
                                                    :data-ba-pool-quick-tell="b.id"
                                                    @click.stop="emit('tell', b.id)"
                                                    >{{ bt("placeIn", {currentChapterShort: currentChapterShort ?? ''}) }}</Button
                                                >
                                            </div>
                                        </div>
                                    </div>
                                </template>
                            </template>
                        </div>

                        <Transition name="sbas-drop-fade">
                            <div v-if="dropping" class="sbas-drop" :class="{'is-over': over}" data-ba-pool-drop aria-hidden="true">
                                <template v-if="over">
                                    <span class="i-lucide-undo-2 sbas-drop-ico" />
                                    <span>{{ bt("releaseToUntellItAndPut") }}</span>
                                </template>
                                <span v-else class="sbas-drop-hint">
                                    <span class="i-lucide-undo-2 sbas-drop-hint-ico" />
                                    {{ bt("dragHereToUntell") }}
                                </span>
                            </div>
                        </Transition>
                    </div>
                </section>
            </template>

            <!-- 下区：视角 -->
            <template #panel-pov>
                <section class="sbas-sec is-pov" :class="{'is-collapsed': !povOpen}" :aria-label="bt('pov2')" data-ba-pov-sec>
                    <header class="sbas-sec-head">
                        <Button
                            size="xs"
                            variant="ghost"
                            focus-ring="inset"
                            class="sbas-sec-toggle"
                            :icon-class="povOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                            :aria-expanded="povOpen"
                            data-ba-side-toggle="pov"
                            @click="toggleSection('pov')"
                        >
                            <span class="sbas-sec-title">{{ bt("pov2") }}</span>
                            <span class="sbas-sec-count" data-ba-pov-count>{{ perspectives.length }}</span>
                        </Button>
                        <Button
                            size="xs"
                            variant="ghost"
                            focus-ring="inset"
                            class="sbas-pov-new"
                            icon-class="i-lucide-plus"
                            :title="bt('newPov')"
                            data-ba-pov-new
                            @click.stop="emit('new-pov')"
                            >{{ bt("newPov") }}</Button
                        >
                    </header>

                    <div v-show="povOpen || isMotionActive" class="sbas-pov-body" :inert="!povOpen || undefined">
                        <div v-if="showPovSearch" class="sbas-pov-search">
                            <Input v-model="povQuery" size="sm" :placeholder="bt('findAPov')" :aria-label="bt('findAPov2')" clearable data-ba-pov-search />
                        </div>
                        <div class="sbas-pov-list" role="list">
                            <p v-if="perspectives.length === 0" class="sbas-empty">{{ bt("noPovsYet") }}</p>
                            <p v-else-if="filteredPovs.length === 0" class="sbas-empty">{{ bt("noMatchingPovs") }}</p>
                            <div
                                v-for="(p, pi) in filteredPovs"
                                :key="p.perspective.id"
                                class="sbas-pov-row"
                                :class="{
                                    'is-unused': p.count === 0,
                                    'is-editing': editingPovId === p.perspective.id,
                                }"
                                role="listitem"
                                :data-ba-pov-row="p.perspective.id"
                                @dblclick="emit('edit-pov', p.perspective.id)"
                            >
                                <span class="sbas-pov-dot" :style="{background: p.perspective.hue}" aria-hidden="true" />
                                <span class="sbas-pov-name">{{ p.perspective.name }}</span>
                                <span class="sbas-pov-span">{{ p.spanText }}</span>
                                <div class="sbas-pov-ops">
                                    <IconButton
                                        v-if="p.firstTellingId"
                                        size="xs"
                                        focus-ring="inset"
                                        icon-class="i-lucide-corner-up-right"
                                        :aria-label="bt('jumpToWhereThisPovFirst')"
                                        :title="bt('jumpToWhereFirstAppearsCh', {name: p.perspective.name, firstOrder: p.firstOrder ?? ''})"
                                        :data-ba-pov-jump="p.perspective.id"
                                        @click.stop="emit('jump-pov', p)"
                                    />
                                    <IconButton
                                        v-if="!isPovFiltered && perspectives.length > 1"
                                        size="xs"
                                        focus-ring="inset"
                                        icon-class="i-lucide-arrow-up"
                                        :aria-label="bt('movePovUp')"
                                        :title="bt('movePovUp')"
                                        :disabled="pi === 0"
                                        :data-ba-pov-up="p.perspective.id"
                                        @click.stop="emit('move-pov', p.perspective.id, -1)"
                                    />
                                    <IconButton
                                        v-if="!isPovFiltered && perspectives.length > 1"
                                        size="xs"
                                        focus-ring="inset"
                                        icon-class="i-lucide-arrow-down"
                                        :aria-label="bt('movePovDown')"
                                        :title="bt('movePovDown')"
                                        :disabled="pi === filteredPovs.length - 1"
                                        :data-ba-pov-down="p.perspective.id"
                                        @click.stop="emit('move-pov', p.perspective.id, 1)"
                                    />
                                    <IconButton
                                        size="xs"
                                        focus-ring="inset"
                                        icon-class="i-lucide-pencil"
                                        :aria-label="bt('editPov')"
                                        :title="bt('edit2', {name: p.perspective.name})"
                                        :data-ba-pov-edit="p.perspective.id"
                                        @click.stop="emit('edit-pov', p.perspective.id)"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            </template>
        </Splitter>
    </aside>
</template>

<style scoped>
.sbas {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: color-mix(in srgb, var(--bg-subtle) 42%, var(--panel-surface));
    border-left: 1px solid var(--divider);
    overflow: hidden;
}
:root[data-nb-appearance="dark"] .sbas {
    background: color-mix(in srgb, var(--bg-sidebar) 50%, var(--panel-surface));
}
.sbas-split {
    flex: 1 1 auto;
    min-height: 0;
}

.sbas-sec {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
}
.sbas-sec-head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 4px 6px;
    min-height: 34px;
    padding: 4px 8px 4px 4px;
    border-bottom: 1px solid var(--divider);
    background: transparent;
}
.sbas-sec-toggle {
    flex: 1 1 auto;
    min-width: 0;
    justify-content: flex-start;
    font-weight: var(--weight-medium);
}
.sbas-sec-title {
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}
.sbas-sec-count {
    margin-left: 4px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.sbas-filter {
    flex-shrink: 0;
    margin-left: auto;
}

/* 一行放不下标题、拍数与筛选时（侧栏拖窄、拍数到三位数），筛选换到下一行，谁也不收窄 */
.sbas-sec.is-pool .sbas-sec-head {
    flex-wrap: wrap;
}

/* ---- 还没讲的拍 ---- */
.sbas-pool-body {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
.sbas-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 6px 8px 16px;
    display: flex;
    flex-direction: column;
    gap: 3px;
}
.sbas-empty {
    margin: 18px 8px;
    text-align: center;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
.sbas-group {
    margin: 8px 2px 2px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
}
.sbas-group:first-child {
    margin-top: 2px;
}
.sbas-sub {
    margin: 6px 2px 2px;
    padding-top: 4px;
    border-top: 1px dashed var(--divider);
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.sbas-row {
    position: relative;
    display: flex;
    align-items: stretch;
    gap: 6px;
    padding: 6px 8px 4px;
    border-radius: var(--radius-control);
    border: 1px solid transparent;
    background: var(--bg-panel);
    cursor: grab;
    outline: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}
.sbas-row.is-unplaced {
    border-style: dashed;
    border-color: color-mix(in srgb, var(--border-color) 85%, transparent);
    background: color-mix(in srgb, var(--bg-subtle) 50%, var(--bg-panel));
}
.sbas-row:hover {
    border-color: var(--border-color);
    background: color-mix(in srgb, var(--text-main) 2.5%, var(--bg-panel));
}
.sbas-row.is-selected {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 7%, var(--bg-panel));
}
.sbas-row:focus-visible {
    box-shadow: inset 0 0 0 2px var(--accent-main);
}
.sbas-row.is-lifted {
    opacity: 0.38;
}
.sbas-row.is-recent {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 9%, var(--bg-panel));
}

/* 标签圆点那一格每行都留着，有没有标签文字都从同一处起；高是一句话的一行，圆点对第一行；宋体的字面在行盒里偏上约 1 像素，跟着上移 */
.sbas-tag-slot {
    display: flex;
    flex: none;
    align-items: center;
    width: 6px;
    height: 1lh;
    margin-top: -1px;
    font-size: var(--text-sm);
    line-height: 1.38;
}
/* 和讲述卡、因果网卡的标签圆点同一画法 */
.sbas-tag-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--row-tag-hue);
}
.sbas-row-content {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 auto;
}
.sbas-text {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    line-height: 1.38;
    color: var(--text-main);
    word-break: break-word;
}
.sbas-row.is-idea .sbas-text {
    color: var(--text-secondary);
}
/* 第二行：没有小字时也留着，按钮出现与消失都不改行高；按钮比这一行高，上下各伸出 3px，落在行内边距与行间里 */
.sbas-row-foot {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 18px;
}
.sbas-meta {
    flex: 1 1 0;
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* “排入第 N 章”在第二行右端，占位置、不盖字：让出位置的是小字的末尾，一句话不动 */
.sbas-quick-tell {
    flex: none;
    margin-right: -4px;
    animation: sbas-quick-tell-in var(--motion-fast) var(--ease-layout);
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

@keyframes sbas-quick-tell-in {
    from {
        opacity: 0;
    }
}

/* 拖回侧栏“不讲了”虚线落点层：仅在画布拖行时轻描虚框与顶部小提示、不盖住下方列表；指针进入侧栏后再整区铺开遮罩 */
.sbas-drop {
    position: absolute;
    inset: 4px;
    z-index: 10;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    padding-top: 8px;
    gap: 6px;
    border: 1.5px dashed color-mix(in srgb, var(--accent-main) 55%, var(--border-color));
    border-radius: var(--radius-panel);
    background: transparent;
    color: var(--accent-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    pointer-events: none;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}
.sbas-drop.is-over {
    inset: 0;
    justify-content: center;
    padding-top: 0;
    border-color: var(--accent-main);
    border-radius: 0;
    background: color-mix(in srgb, var(--accent-main) 12%, var(--bg-panel));
}
.sbas-drop-hint {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 9px;
    border-radius: var(--radius-pill);
    border: 1px solid color-mix(in srgb, var(--accent-main) 35%, var(--border-color));
    background: var(--bg-panel);
    color: var(--accent-main);
    font-size: var(--text-2xs);
    box-shadow: var(--elevation-raised);
}
.sbas-drop-hint-ico {
    width: 12px;
    height: 12px;
}
.sbas-drop-ico {
    width: 18px;
    height: 18px;
}
.sbas-drop-fade-enter-active,
.sbas-drop-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sbas-drop-fade-enter-from,
.sbas-drop-fade-leave-to {
    opacity: 0;
}

/* ---- 视角区（承袭旧版 .sas-pov-row） ---- */
.sbas-pov-body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
.sbas-pov-search {
    flex-shrink: 0;
    padding: 6px 8px 4px;
}
.sbas-pov-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 6px 10px;
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.sbas-pov-new {
    flex-shrink: 0;
    color: var(--accent-main);
    font-size: var(--text-2xs);
}
.sbas-pov-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
    padding: 4px 8px;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.sbas-pov-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}
.sbas-pov-row.is-editing {
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
}
.sbas-pov-row.is-unused {
    opacity: 0.6;
}
.sbas-pov-dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    border-radius: 50%;
}
.sbas-pov-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}
.sbas-pov-span {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.sbas-pov-ops {
    position: absolute;
    right: 4px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    gap: 1px;
    padding-left: 14px;
    background: linear-gradient(90deg, transparent, var(--sidebar-surface, var(--bg-panel)) 26%);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sbas-pov-row.is-editing .sbas-pov-ops {
    background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--accent-main) 10%, var(--sidebar-surface, var(--bg-panel))) 26%);
}
.sbas-pov-row:hover .sbas-pov-ops,
.sbas-pov-row:focus-within .sbas-pov-ops {
    opacity: 1;
    pointer-events: auto;
}

@media (prefers-reduced-motion: reduce) {
    .sbas-row,
    .sbas-drop,
    .sbas-drop-fade-enter-active,
    .sbas-drop-fade-leave-active,
    .sbas-pov-row,
    .sbas-pov-ops {
        transition: none;
    }

    .sbas-quick-tell {
        animation: none;
    }
}
</style>
