<script setup lang="ts">
/**
 * 伏笔脉络轴整块（docs/specs/plot/author-ui.md 输出 10–11）：工具条、脉络轴、四态、右下角待排浮笺、悬浮抽屉与新建窗口。受控视图：
 * 账本的行、名字、章表与读取状态由宿主给，看法、需留心、搜索、卷是 v-model；写入经宿主给的 `writer`。页面（`LedgerPage`）接上读取层，
 * Lab 直接喂样本。
 *
 * 工具条经 `head` 插槽交给宿主摆（页面放进 canon 的页头，与标题合成一块）；不给插槽时自己画在上沿。
 *
 * 抽屉绑定打开时的读取快照（`useBoundPopover`）：换线、换位置、切按计划读或那一条不在了就收起；世界版本变了只标出来，不丢作者的改动。
 * 背衬铺在整块上（抽屉在 body 上，压在背衬上面），点空白走抽屉自己的收起（有没保存的改动先问）。
 */
import {computed, nextTick, shallowRef, watch} from "vue";

import type {BinderNode, ChapterItem} from "@notnotype/nb-canon/schema";
import {Button} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import type {AuthorName} from "../../core/author/knowing";
import type {AuthorLedgerNode, AuthorLedgerRow} from "../../core/author/ledger";
import {laneMatches, suggestedChapter, timelineGroups, timelineLane, timelineVolumes, unplacedItems} from "../foreshadow-timeline";
import type {TimelineLane, TimelineLens, UnplacedItem} from "../foreshadow-timeline";
import {chapterIdAt} from "../foreshadow-writes";
import type {EntryOption, ForeshadowWriter} from "../foreshadow-writes";
import {chapterIndex} from "../labels";
import {usePlotText} from "../text";
import {formatCanonFailure, useBoundPopover} from "../write-queue";
import type {PopoverSnapshot} from "../write-queue";
import ForeshadowCreateWindow from "./ForeshadowCreateWindow.vue";
import type {CreateForeshadowInput} from "./ForeshadowCreateWindow.vue";
import ForeshadowDrawer from "./ForeshadowDrawer.vue";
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
const index = computed(() => chapterIndex(props.chapters));
const total = computed(() => props.chapters.reduce((max, chapter) => Math.max(max, chapter.index), 0));
/** 刚建的伏笔在下一次读到之前名字表里还没有它。 */
const createdNames = shallowRef<Readonly<Record<string, string>>>({});
const nameOf = (id: string): string => props.names[id]?.name ?? createdNames.value[id] ?? id;
const volumes = computed(() => timelineVolumes(props.binder, index.value));
const range = computed(() => {
    const volume = props.volume === null ? undefined : volumes.value[props.volume];
    return volume === undefined ? {from: 1, to: Math.max(1, total.value)} : {from: volume.from, to: volume.to};
});
const KINDS = {setupPayoff: "ledger.kind.setupPayoff", mystery: "ledger.kind.mystery", prophecy: "ledger.kind.prophecy", motif: "ledger.kind.motif"} as const;
const kindLabel = (kind: string | null): string => (kind !== null && kind in KINDS ? text(KINDS[kind as keyof typeof KINDS]) : "");
const allLanes = computed(() => props.rows.map((row) => timelineLane(row, index.value, props.now)));
const lanes = computed(() => allLanes.value.filter((lane) => laneMatches(lane.row, props.query, nameOf, kindLabel)));
const groups = computed(() => timelineGroups(lanes.value, props.lens, props.names));
const attentionCount = computed(() => allLanes.value.filter((lane) => lane.attention).length);

/** 每行状态：放弃、收了、久没提、还没埋（有打算写的写哪章埋）、上次提到。 */
const status = (lane: TimelineLane): {readonly text: string; readonly warning: boolean; readonly success: boolean} => {
    const row = lane.row;
    if (row.dropped) return {text: text("timeline.status.dropped"), warning: false, success: false};
    if (row.stage === "paidOff") {
        const paid = [...lane.beads].reverse().find((bead) => bead.written && bead.role === "payoff");
        return {text: paid === undefined ? text("timeline.status.paidUnknown") : text("timeline.status.paid", {index: paid.index}), warning: false, success: true};
    }
    if (row.silence?.long === true) return {text: text("timeline.status.stale", {count: row.silence.chapters}), warning: true, success: false};
    if (row.stage === "unplanted") {
        const plant = lane.beads.find((bead) => !bead.written);
        return {text: plant === undefined ? text("timeline.status.unplanted") : text("timeline.status.plannedPlant", {index: plant.index}), warning: false, success: false};
    }
    const last = row.lastMentioned === null ? undefined : index.value.get(row.lastMentioned);
    return {text: last === undefined ? text("timeline.status.unplanted") : text("timeline.status.recent", {index: last}), warning: false, success: false};
};

/* ---------- 抽屉 ---------- */
interface DrawerTarget {
    readonly row: string;
    readonly node: AuthorLedgerNode | null;
}
const drawer = useBoundPopover<DrawerTarget>(() => props.snapshot, (target) => props.rows.some((row) => row.id === target.row));
const drawerRow = computed<AuthorLedgerRow | null>(() => {
    const target = drawer.target.value;
    return target === null ? null : (props.rows.find((row) => row.id === target.row) ?? null);
});
const drawerEl = shallowRef<InstanceType<typeof ForeshadowDrawer> | null>(null);
const entries = shallowRef<readonly EntryOption[]>([]);
let entriesLoaded = false;

/** 打开一行（`bead` 为 null 停在属性页）或一颗珠子（停在节点页、选中它的第一个节点）。 */
const select = (laneId: string, beadKey: string | null): void => {
    const lane = allLanes.value.find((item) => item.id === laneId);
    if (props.snapshot === null || lane === undefined) return;
    const bead = beadKey === null ? undefined : lane.beads.find((item) => item.key === beadKey);
    if (!entriesLoaded) {
        entriesLoaded = true;
        void props.loadEntries().then((items) => (entries.value = items));
    }
    drawer.show({row: laneId, node: bead?.nodes[0] ?? null}, null, props.snapshot);
};
/** 收起后把焦点还给那一行的名字（抽屉没有触发器，不还的话焦点落在 body 上）。 */
let lastOpened: string | null = null;
watch(() => drawer.target.value?.row ?? null, (id) => {
    if (id !== null) lastOpened = id;
});
const onDrawerClosed = async (): Promise<void> => {
    const id = lastOpened;
    await nextTick();
    if (id === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    document.querySelector<HTMLElement>(`[data-fs-lane-id="${CSS.escape(id)}"] [data-fs-lane-name]`)?.focus();
};

/* ---------- 待排与新建 ---------- */
const unplaced = computed(() => unplacedItems(props.rows).map((item) => ({...item, suggested: suggestedChapter(item, index.value, props.now, total.value)})));
const place = async (rowId: string, role: UnplacedItem["role"], chapter: number): Promise<string | null> => {
    const res = await props.writer.addNode({id: rowId, name: nameOf(rowId)}, {beat: null, telling: null, chapter: chapterIdAt(props.chapters, chapter), role, note: ""});
    return res.ok ? null : formatCanonFailure(res.failure);
};
const createOpen = shallowRef(false);
const createLater = shallowRef(false);
const openCreate = (later: boolean): void => {
    if (props.blockedReason !== "") return;
    createLater.value = later;
    createOpen.value = true;
};
const create = async (input: CreateForeshadowInput): Promise<string | null> => {
    const res = await props.writer.create(input);
    if (!res.ok) return formatCanonFailure(res.failure);
    createdNames.value = {...createdNames.value, [res.value.id]: input.name};
    if (input.chapter === null) return null;
    const node = await props.writer.addNode({id: res.value.id, name: input.name}, {beat: null, telling: null, chapter: chapterIdAt(props.chapters, input.chapter), role: "plant", note: ""}, res.value.version);
    return node.ok ? null : formatCanonFailure(node.failure);
};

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

        <Transition name="fs-veil">
            <div v-if="drawer.open.value" class="fs-veil" aria-hidden="true" data-fs-veil @click="drawerEl?.requestClose()" />
        </Transition>

        <ForeshadowDrawer
            ref="drawerEl"
            :open="drawer.open.value"
            :row="drawerRow"
            :focus-node="drawer.target.value?.node ?? null"
            :names="names"
            :chapters="chapters"
            :entries="entries"
            :blocked-reason="blockedReason"
            :stale="drawer.stale.value"
            :base-version="drawer.snapshot.value?.version ?? null"
            :writer="writer"
            @update:open="(value: boolean) => { if (!value) drawer.close(); }"
            @closed="onDrawerClosed"
            @open-entry="(id: string) => { drawer.close(); emit('open-entry', id); }"
            @open-chapter="(chapter: string) => { drawer.close(); emit('open-chapter', chapter); }"
        />
        <ForeshadowCreateWindow
            :open="createOpen"
            :total="total"
            :suggested="Math.max(1, Math.min(total, now + 1))"
            :later="createLater"
            :submit="create"
            @update:open="(value: boolean) => (createOpen = value)"
        />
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
.fs-veil {
    position: absolute;
    inset: 0;
    z-index: 30;
    background: color-mix(in srgb, var(--overlay-bg) 55%, transparent);
}
.fs-veil-enter-active,
.fs-veil-leave-active,
.fs-swap-enter-active,
.fs-swap-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.fs-veil-enter-from,
.fs-veil-leave-to,
.fs-swap-enter-from,
.fs-swap-leave-to {
    opacity: 0;
}
</style>
