<script setup lang="ts">
/**
 * 伏笔脉络轴整块（docs/specs/plot/author-ui.md 输出 10–11）：工具条、脉络轴、四态、右下角待排浮笺、悬浮抽屉与新建窗口。受控视图：
 * 账本的行、名字、章表与读取状态由宿主给，看法、需留心、搜索、卷是 v-model；写入经宿主给的 `writer`。页面（`LedgerPage`）接上读取层，
 * Lab 直接喂样本。
 *
 * 工具条经 `head` 插槽交给宿主摆（页面放进 canon 的页头，与标题合成一块）；不给插槽时自己画在上沿。
 *
 * 丝弦、每行状态、抽屉与新建的状态在 `foreshadow-desk.ts`，抽屉、背衬与新建窗口由 `ForeshadowEditing` 画；章节编排的跨章伏笔用同一套。
 */
import {computed} from "vue";

import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";
import {Button} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {AuthorName} from "../../core/author/knowing";
import type {AuthorLedgerRow} from "../../core/author/ledger";
import {useForeshadowDesk} from "../foreshadow-desk";
import {laneMatches, timelineGroups, timelineVolumes} from "../foreshadow-timeline";
import type {TimelineLens} from "../foreshadow-timeline";
import type {EntryOption, ForeshadowWriter} from "../foreshadow-writes";
import {usePlotText} from "../text";
import type {PopoverSnapshot} from "../write-queue";
import ForeshadowEditing from "./ForeshadowEditing.vue";
import ForeshadowIdeas from "./ForeshadowIdeas.vue";
import ForeshadowTimeline from "./ForeshadowTimeline.vue";
import ForeshadowToolbar from "./ForeshadowToolbar.vue";
import ReadFailure from "./ReadFailure.vue";

const props = withDefaults(defineProps<{
    rows: readonly AuthorLedgerRow[];
    names: Readonly<Record<string, AuthorName>>;
    chapters: readonly ChapterItem[];
    /** 活页夹的分组（顶层分组画成卷）。 */
    binder?: readonly BinderNode[];
    /** 所选位置所在章的序号；0 是还没到第一章。 */
    now: number;
    /** 还没读到过。 */
    loading?: boolean;
    failure?: CanonFailure | null;
    /** 当前读取的快照（版本、输入摘要、线、位置、模式）；还没读到时为 null，不能打开抽屉。 */
    snapshot: PopoverSnapshot | null;
    blockedReason?: string;
    lens: TimelineLens;
    attention: boolean;
    query: string;
    volume: number | null;
    writer: ForeshadowWriter;
    /** 读答案、敏感物件、一般关联的候选条目（第一次打开抽屉时调）。 */
    loadEntries: () => Promise<readonly EntryOption[]>;
}>(), {
    binder: () => [],
    loading: false,
    failure: null,
    blockedReason: "",
});

const emit = defineEmits<{
    (event: "update:lens", value: TimelineLens): void;
    (event: "update:attention", value: boolean): void;
    (event: "update:query", value: string): void;
    (event: "update:volume", value: number | null): void;
    (event: "open-entry", id: string): void;
    (event: "open-chapter", chapter: string): void;
    (event: "retry"): void;
}>();

defineSlots<{
    /** 工具条的位置；`toolbar` 是绑好的 `ForeshadowToolbar` 属性与监听。 */
    head?(scope: {readonly toolbar: InstanceType<typeof ForeshadowToolbar>["$props"]}): unknown;
}>();

const text = usePlotText();

/* ---------- 轴 ---------- */
const desk = useForeshadowDesk({
    rows: () => props.rows,
    names: () => props.names,
    chapters: () => props.chapters,
    now: () => props.now,
    snapshot: () => props.snapshot,
    blockedReason: () => props.blockedReason,
    writer: () => props.writer,
    loadEntries: () => props.loadEntries(),
});
const {index, total, nameOf, kindLabel, lanes: allLanes, status, drawer, select, unplaced, place, openCreate} = desk;
const volumes = computed(() => timelineVolumes(props.binder, index.value));
const range = computed(() => {
    const volume = props.volume === null ? undefined : volumes.value[props.volume];
    return volume === undefined ? {from: 1, to: Math.max(1, total.value)} : {from: volume.from, to: volume.to};
});
const lanes = computed(() => allLanes.value.filter((lane) => laneMatches(lane.row, props.query, nameOf, kindLabel)));
const groups = computed(() => timelineGroups(lanes.value, props.lens, props.names));
const attentionCount = computed(() => allLanes.value.filter((lane) => lane.attention).length);

const toolbar = computed((): InstanceType<typeof ForeshadowToolbar>["$props"] => ({
    lens: props.lens,
    attention: props.attention,
    query: props.query,
    volume: props.volume,
    volumes: volumes.value,
    total: total.value,
    attentionCount: attentionCount.value,
    blockedReason: props.blockedReason,
    "onUpdate:lens": (value: TimelineLens) => emit("update:lens", value),
    "onUpdate:attention": (value: boolean) => emit("update:attention", value),
    "onUpdate:query": (value: string) => emit("update:query", value),
    "onUpdate:volume": (value: number | null) => emit("update:volume", value),
    onCreate: () => openCreate(false),
}));

const clearFilters = (): void => {
    emit("update:query", "");
    emit("update:attention", false);
};

/** Lab 与测试用：直接打开某一行的抽屉或新建窗口。 */
defineExpose({select, openCreate});
</script>

<template>
    <div class="relative flex h-full min-h-0 flex-col bg-[var(--panel-surface)]" data-fs-board>
        <slot name="head" :toolbar="toolbar">
            <header class="shrink-0 border-b border-[var(--divider)] px-6 py-3">
                <ForeshadowToolbar v-bind="toolbar" />
            </header>
        </slot>

        <div class="relative min-h-0 flex-1" data-fs-stage>
            <Transition name="fs-swap" mode="out-in">
                <div v-if="loading && rows.length === 0" key="loading" role="status" aria-busy="true" class="fs-center">
                    <span class="i-lucide-loader-circle size-5 animate-spin text-[var(--text-muted)]" aria-hidden="true" />
                    <span>{{ text("page.loading") }}</span>
                </div>
                <div v-else-if="failure !== null && rows.length === 0" key="failure" class="fs-center">
                    <ReadFailure :failure="failure" @retry="emit('retry')" />
                </div>
                <div v-else-if="rows.length === 0" key="empty" class="fs-center" data-fs-empty>
                    <span class="i-lucide-spline size-6 text-[var(--text-muted)]" aria-hidden="true" />
                    <p>{{ text("timeline.empty") }}</p>
                    <Button size="sm" variant="secondary" :disabled="blockedReason !== ''" :title="blockedReason || undefined" @click="openCreate(false)">
                        <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                        <span>{{ text("ledger.create") }}</span>
                    </Button>
                </div>
                <div v-else-if="lanes.length === 0" key="filtered" class="fs-center" data-fs-filtered>
                    <p>{{ text("timeline.filtered") }}</p>
                    <Button size="sm" variant="secondary" @click="clearFilters">{{ text("timeline.clearFilter") }}</Button>
                </div>
                <ForeshadowTimeline
                    v-else
                    key="timeline"
                    :groups="groups"
                    :lens="lens"
                    :names="names"
                    :from="range.from"
                    :to="range.to"
                    :volumes="volumes"
                    :now="now"
                    :selected="drawer.open.value ? (drawer.target.value?.row ?? null) : null"
                    :attention="attention"
                    :status="status"
                    :kind-label="kindLabel"
                    @select="select"
                />
            </Transition>
            <!-- 有数据又失败了（重读失败）：读到的照常画，失败的那一条浮在底部，不推动脉络轴。 -->
            <ReadFailure v-if="failure !== null && rows.length > 0" class="absolute inset-x-6 bottom-16 z-20" :failure="failure" @retry="emit('retry')" />
            <!-- 工作台右下角收着写作搭子时（--workbench-corner-reserve，见 WorkbenchShell.md）往上让，不被胶囊盖住。 -->
            <div v-if="rows.length > 0" class="absolute right-5 bottom-[calc(16px+var(--workbench-corner-reserve,0px))] z-20">
                <ForeshadowIdeas :items="unplaced" :names="names" :total="total" :blocked-reason="blockedReason" :place="place" @create-idea="openCreate(true)" />
            </div>
        </div>

        <ForeshadowEditing :desk="desk" @open-entry="(id: string) => emit('open-entry', id)" @open-chapter="(chapter: string) => emit('open-chapter', chapter)" />
    </div>
</template>

<style scoped>
.fs-center {
    display: flex;
    height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px;
    color: var(--text-muted);
    font-size: var(--text-sm);
}
.fs-swap-enter-active,
.fs-swap-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.fs-swap-enter-from,
.fs-swap-leave-to {
    opacity: 0;
}
</style>
