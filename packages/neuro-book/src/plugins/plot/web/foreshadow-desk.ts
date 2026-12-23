/**
 * 伏笔的摆弄（docs/specs/plot/author-ui.md 输出 10–11）：账本的行摆成丝弦、每行的状态文字、编辑抽屉打开着哪一条、待排的建议章与落轴、
 * 新建。只管状态，不画东西；抽屉与新建窗口由 `ForeshadowEditing` 画。账本页与章节编排的跨章伏笔共用。
 *
 * 抽屉绑定打开时的读取快照（`useBoundPopover`）：换线、换位置、切按计划读或那一条不在了就收起；世界版本变了只标出来，不丢作者的改动。
 */

import {computed, shallowRef} from "vue";

import type {ChapterItem} from "@notnotype/nb-canon/schema";

import type {AuthorName} from "../core/author/knowing";
import type {AuthorLedgerNode, AuthorLedgerRow} from "../core/author/ledger";
import {suggestedChapter, timelineLane, unplacedItems} from "./foreshadow-timeline";
import type {TimelineLane, UnplacedItem} from "./foreshadow-timeline";
import {chapterIdAt} from "./foreshadow-writes";
import type {EntryOption, ForeshadowWriter, NewForeshadow} from "./foreshadow-writes";
import {chapterIndex} from "./labels";
import {usePlotText} from "./text";
import {formatCanonFailure, useBoundPopover} from "./write-queue";
import type {PopoverSnapshot} from "./write-queue";

export interface ForeshadowDeskOptions {
    readonly rows: () => readonly AuthorLedgerRow[];
    readonly names: () => Readonly<Record<string, AuthorName>>;
    readonly chapters: () => readonly ChapterItem[];
    /** 所选位置所在章的序号；0 是还没到第一章。 */
    readonly now: () => number;
    /** 当前读取的快照；还没读到时为 null，不能打开抽屉。 */
    readonly snapshot: () => PopoverSnapshot | null;
    readonly blockedReason: () => string;
    readonly writer: () => ForeshadowWriter;
    /** 读答案、敏感物件、一般关联的候选条目（第一次打开抽屉时调）。 */
    readonly loadEntries: () => Promise<readonly EntryOption[]>;
}

/** 一行的状态文字：放弃、收了、久没提、还没埋、上次提到。 */
export interface LaneStatus {
    readonly text: string;
    readonly warning: boolean;
    readonly success: boolean;
}

/** 新建窗口交来的：在建条目之外另带埋在第几章；null 是先放待排。 */
export type ForeshadowCreateInput = NewForeshadow & {readonly chapter: number | null};

const KINDS = {setupPayoff: "ledger.kind.setupPayoff", mystery: "ledger.kind.mystery", prophecy: "ledger.kind.prophecy", motif: "ledger.kind.motif"} as const;

export function useForeshadowDesk(options: ForeshadowDeskOptions) {
    const text = usePlotText();

    const index = computed(() => chapterIndex(options.chapters()));
    const total = computed(() => options.chapters().reduce((max, chapter) => Math.max(max, chapter.index), 0));
    /** 刚建的伏笔在下一次读到之前名字表里还没有它。 */
    const createdNames = shallowRef<Readonly<Record<string, string>>>({});
    const nameOf = (id: string): string => options.names()[id]?.name ?? createdNames.value[id] ?? id;
    const kindLabel = (kind: string | null): string => (kind !== null && kind in KINDS ? text(KINDS[kind as keyof typeof KINDS]) : "");
    const lanes = computed(() => options.rows().map((row) => timelineLane(row, index.value, options.now())));

    /** 每行状态：放弃、收了、久没提、还没埋（有打算写的写哪章埋）、上次提到。 */
    const status = (lane: TimelineLane): LaneStatus => {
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
    const drawer = useBoundPopover<{readonly row: string; readonly node: AuthorLedgerNode | null}>(
        options.snapshot,
        (target) => options.rows().some((row) => row.id === target.row),
    );
    const drawerRow = computed<AuthorLedgerRow | null>(() => {
        const target = drawer.target.value;
        return target === null ? null : (options.rows().find((row) => row.id === target.row) ?? null);
    });
    const entries = shallowRef<readonly EntryOption[]>([]);
    let entriesLoaded = false;

    /** 打开一行（`bead` 为 null 停在属性页）或一颗珠子（停在节点页、选中它的第一个节点）。 */
    const select = (laneId: string, beadKey: string | null): void => {
        const lane = lanes.value.find((item) => item.id === laneId);
        const snapshot = options.snapshot();
        if (snapshot === null || lane === undefined) return;
        const bead = beadKey === null ? undefined : lane.beads.find((item) => item.key === beadKey);
        if (!entriesLoaded) {
            entriesLoaded = true;
            void options.loadEntries().then((items) => (entries.value = items));
        }
        drawer.show({row: laneId, node: bead?.nodes[0] ?? null}, null, snapshot);
    };

    /* ---------- 待排与新建 ---------- */
    const unplaced = computed(() => unplacedItems(options.rows()).map((item) => ({...item, suggested: suggestedChapter(item, index.value, options.now(), total.value)})));
    const place = async (rowId: string, role: UnplacedItem["role"], chapter: number): Promise<string | null> => {
        const res = await options.writer().addNode({id: rowId, name: nameOf(rowId)}, {beat: null, telling: null, chapter: chapterIdAt(options.chapters(), chapter), role, note: ""});
        return res.ok ? null : formatCanonFailure(res.failure);
    };
    const createOpen = shallowRef(false);
    const createLater = shallowRef(false);
    const openCreate = (later: boolean): void => {
        if (options.blockedReason() !== "") return;
        createLater.value = later;
        createOpen.value = true;
    };
    const create = async (input: ForeshadowCreateInput): Promise<string | null> => {
        const res = await options.writer().create(input);
        if (!res.ok) return formatCanonFailure(res.failure);
        createdNames.value = {...createdNames.value, [res.value.id]: input.name};
        if (input.chapter === null) return null;
        const node = await options.writer().addNode({id: res.value.id, name: input.name}, {beat: null, telling: null, chapter: chapterIdAt(options.chapters(), input.chapter), role: "plant", note: ""}, res.value.version);
        return node.ok ? null : formatCanonFailure(node.failure);
    };

    return {options, index, total, nameOf, kindLabel, lanes, status, drawer, drawerRow, entries, select, unplaced, place, createOpen, createLater, openCreate, create};
}

export type ForeshadowDesk = ReturnType<typeof useForeshadowDesk>;
