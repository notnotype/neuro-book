<script setup lang="ts">
/**
 * 双树「故事编排」工作台（docs/specs/plot/author-ui.md 输出 7–9；plan.md 3.6 & 8）。
 *
 * - 顶部共用工具栏：写章编排 / 因果梳理 两模式切换、剧情线筛选（含 `pendingWorkshopLine` 消费）、+ 新建拍、+ 新建剧情线；
 * - 模式 1（写章编排，`data-workshop-mode="write"`）：
 *   左栏承载树（前史 / `.binder` 卷→章含跳正文按钮 / 未排章灵感池 / 原章已移出）+ 中栏拍流与内联编辑 + 右栏局部因果（自动展开规则 + 手动记忆）；
 * - 模式 2（因果梳理，`data-workshop-mode="causal"`）：
 *   左抽屉互斥三类待收编（未接因 / 无根拍 / 悬尾未接，后端基于完整有效图计算）+ 主区缩进大纲（Enter/Tab/Shift+Tab/Esc、`↳ 另源于`）↔ SVG 节点连线画布 + 非阻断时间倒置修正浮层；
 * - 窄编辑区（< 760px，含 390px）：退化为单栏，左栏承载树/待收编与右栏局部因果收为可切换抽屉，无横向滚动且键盘可达；
 * - 所有写入经 `createIntentQueue` 串行排队，出队时从最新对象重建 `after` 并通过 `reads.write`（窗口 `world.write` 协调层）原子发布。
 */
import {computed, shallowRef, watch} from "vue";

import type {Placement, StoryChange, WriteRequest} from "@notnotype/nb-canon/schema";
import {Button, FloatingWindow, Field, Input, SegmentedControl, Select, Textarea} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import {ENTRY_KINDS, MAIN_LINE, PLOTLINE_COMPONENT} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotLineSummary} from "../../../core/author/lines";
import type {WorkshopBeat, WorkshopCarrierFilter} from "../../../core/author/workshop";
import type {AuthorOutputs, PlotAuthorClient} from "../../author";
import {chapterIndex, chapterLabel} from "../../labels";
import {pagedNames, useContainerWidth} from "../../page-shell";
import type {WorkshopPageState} from "../../pages";
import {usePlotText} from "../../text";
import {consumePendingWorkshopLine, pendingWorkshopLine} from "../../workshop-intent";
import {cloneJson, createIntentQueue, formatCanonFailure, rebuildAndPublish, useBoundPopover} from "../../write-queue";
import type {PopoverSnapshot} from "../../write-queue";
import ReadFailure from "../ReadFailure.vue";
import BeatEditorPopover from "./BeatEditorPopover.vue";
import type {BeatEditorTarget, BeatSavePayload} from "./BeatEditorPopover.vue";
import BeatStreamPane from "./BeatStreamPane.vue";
import CarrierTreePane from "./CarrierTreePane.vue";
import CausalCanvasView from "./CausalCanvasView.vue";
import CausalInboxDrawer from "./CausalInboxDrawer.vue";
import CausalOutlineView from "./CausalOutlineView.vue";
import type {InlineDraft} from "./CausalOutlineView.vue";
import InversionFixPopover from "./InversionFixPopover.vue";
import type {InversionFixTarget} from "./InversionFixPopover.vue";
import LocalCausalPane from "./LocalCausalPane.vue";
import {carrierFilterFromKey, carrierKeyOfBeat, placementAfter, placementBefore, shortBeatTitle} from "./workshop-model";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: WorkshopPageState;
    open: (id: string) => void;
    openChapter?: (chapter: string) => Promise<{readonly opened: boolean; readonly reason?: string}>;
}>();

const text = usePlotText();
const port = useText();
const state = props.state;
const PageHead = props.reads.PageHead;

watch(pendingWorkshopLine, (value) => {
    if (value === null) return;
    const requested = consumePendingWorkshopLine();
    if (requested !== null) state.line = requested;
}, {immediate: true});

const position = props.reads.usePosition(() => state.position);
const mode = computed(() => (state.planned ? "planned" as const : "actual" as const));

type Page = AuthorOutputs["workshop"];
interface WorkshopQuery {
    readonly position: NonNullable<typeof position.value>["position"];
    readonly mode: "actual" | "planned";
    readonly plotline?: string;
    readonly carrier?: WorkshopCarrierFilter;
}

const list = props.reads.useExternalList<WorkshopQuery, Page>(
    "workshop",
    () => (position.value === null ? null : {
        position: position.value.position,
        mode: mode.value,
        ...(state.line === null ? {} : {plotline: state.line}),
    }),
    (input, cursor, limit) => props.client.call("workshop", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    200,
);

// 大作品（主列表仍有下一页）在模式 1 切到具体承载节点时，按 carrier 向服务端精准拉取该节点拍，确保后面章不缺项。
const activeCarrierFilter = computed(() => (state.mode === "carrier" ? carrierFilterFromKey(state.carrier) : undefined));
const useScopedCarrierList = computed(() => Boolean(list.state.value?.more) && activeCarrierFilter.value !== undefined);
const scopedList = props.reads.useExternalList<WorkshopQuery, Page>(
    "workshop-carrier",
    () => (position.value === null || !useScopedCarrierList.value || activeCarrierFilter.value === undefined ? null : {
        position: position.value.position,
        mode: mode.value,
        carrier: activeCarrierFilter.value,
        ...(state.line === null ? {} : {plotline: state.line}),
    }),
    (input, cursor, limit) => props.client.call("workshop", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    200,
);

const data = computed(() => list.state.value?.data);
const allLoadedBeats = computed<readonly WorkshopBeat[]>(() => list.state.value?.items ?? []);
const allBeatsById = computed(() => {
    const map = new Map<string, WorkshopBeat>();
    for (const beat of allLoadedBeats.value) map.set(beat.id, beat);
    if (useScopedCarrierList.value) {
        for (const beat of scopedList.state.value?.items ?? []) map.set(beat.id, beat);
    }
    return map;
});

const chapters = computed(() => data.value?.chapters ?? []);
const groups = computed(() => data.value?.groups ?? []);
const chapterIdx = computed(() => chapterIndex(chapters.value));
const plotLines = computed<readonly PlotLineSummary[]>(() => data.value?.plotLines ?? []);
const plotLinesById = computed(() => new Map(plotLines.value.map((l) => [l.id, l])));
const counts = computed(() => data.value?.counts ?? {
    totalActive: 0,
    prehistory: 0,
    unscheduled: 0,
    orphaned: 0,
    byChapter: {},
    causal: {unlinked: 0, rootless: 0, dangling: 0, inverted: 0},
});
const names = computed(() => pagedNames(list.state.value));
const failure = computed(() => list.state.value?.error ?? scopedList.state.value?.error ?? null);

const streamBeats = computed<readonly WorkshopBeat[]>(() => {
    if (useScopedCarrierList.value) return scopedList.state.value?.items ?? [];
    if (state.carrier === null || state.carrier === "" || state.carrier === "all") return allLoadedBeats.value;
    return allLoadedBeats.value.filter((beat) => carrierKeyOfBeat(beat) === state.carrier);
});

const selectedBeat = computed<WorkshopBeat | null>(() =>
    state.selected === null ? null : (allBeatsById.value.get(state.selected) ?? null),
);

const currentLine = computed(() => position.value?.line ?? data.value?.line ?? MAIN_LINE);

const currentSnapshot = (): PopoverSnapshot | null => {
    const first = data.value;
    if (first === undefined || position.value === null) return null;
    return {
        version: first.version,
        inputDigest: first.inputDigest,
        line: first.line,
        position: state.position,
        mode: mode.value,
    };
};

// 宽度检测：窄于 760px（含 390px 窄编辑区）退化为单栏 + 可切换抽屉。
const NARROW_WORKSHOP = 760;
const root = shallowRef<HTMLElement | null>(null);
const width = useContainerWidth(root);
const isNarrow = computed(() => width.value > 0 && width.value < NARROW_WORKSHOP);
const narrowLeftOpen = shallowRef(false);

const hasCrossEdge = (beats: readonly WorkshopBeat[]): boolean => {
    const map = allBeatsById.value;
    for (const beat of beats) {
        const ch = beat.at.kind === "chapter" && !beat.orphaned ? beat.at.chapter : null;
        for (const id of [...beat.causal.activeCauses, ...beat.causal.activeEffects]) {
            const other = map.get(id);
            if (other === undefined) return true;
            const otherCh = other.at.kind === "chapter" && !other.orphaned ? other.at.chapter : null;
            if (ch === null || otherCh === null || ch !== otherCh) return true;
        }
    }
    return false;
};

/** 局部因果自动展开规则（`t48-r3-local-causal-default=auto`）：当前章有跨章边或未接因拍时自动展开。 */
const autoLocalCausalOpen = computed(() => {
    if (state.carrier !== null && state.carrier.startsWith("chapter:")) {
        const chId = state.carrier.slice("chapter:".length);
        const stat = counts.value.byChapter[chId];
        if (stat !== undefined) return stat.crossChapterEdges > 0 || stat.unlinked > 0;
        return false;
    }
    return streamBeats.value.some((b) => b.causal.inbox === "unlinked") || hasCrossEdge(streamBeats.value);
});

const localCausalOpen = computed(() =>
    state.localCausalManual !== null ? state.localCausalManual : autoLocalCausalOpen.value,
);

const toggleLocalCausal = (): void => {
    state.localCausalManual = !localCausalOpen.value;
};

const blockedReason = computed(() => {
    if (state.planned) return text("workshop.plannedReadOnly");
    const reason = props.reads.writeBlocked.value;
    return reason === null ? "" : port.t(reason);
});
const canWrite = computed(() => blockedReason.value === "" && props.reads.connection.value !== "no-project");

// 串行编辑意图队列：保证连续按键/快捷操作按 FIFO 顺序出队并基于最新对象重建提交。
const queue = createIntentQueue();
const queueError = computed(() => (queue.lastError.value === null ? "" : formatCanonFailure(queue.lastError.value)));

// 懒加载人物候选（用于节拍编辑器在场人物选择）。
const personOptions = shallowRef<{readonly id: string; readonly name: string}[]>([]);
let loadedPeopleVersion: number | null = null;
const ensurePersonOptions = async (): Promise<void> => {
    const version = data.value?.version ?? null;
    if (version !== null && loadedPeopleVersion === version && personOptions.value.length > 0) return;
    const res = await props.client.canonRead("findEntries", {query: "", types: [ENTRY_KINDS.person], limit: 200});
    if (!res.ok) return;
    loadedPeopleVersion = res.value.version;
    personOptions.value = res.value.items.map((item) => ({id: item.id, name: item.name}));
};

// 章节跳转轻提示
const chapterNotice = shallowRef("");
const handleOpenChapter = async (chapterId: string): Promise<void> => {
    chapterNotice.value = "";
    if (props.openChapter === undefined) {
        chapterNotice.value = text("workshop.openChapterNoFile");
        return;
    }
    const res = await props.openChapter(chapterId);
    if (!res.opened) chapterNotice.value = text("workshop.openChapterNoFile");
};

// 锚定浮层：节拍编辑 / 新建
const beatError = shallowRef("");
const beatPopover = useBoundPopover<BeatEditorTarget>(
    currentSnapshot,
    (target) => target.mode === "create" || (target.beat !== undefined && allBeatsById.value.has(target.beat.id)),
);

const openCreateBeat = (event: Event): void => {
    const snap = currentSnapshot();
    if (snap === null) return;
    beatError.value = "";
    void ensurePersonOptions();
    const anchor = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    beatPopover.show({mode: "create", defaultCarrier: state.carrier, defaultLine: state.line}, anchor, snap);
};

const openEditBeat = (beat: WorkshopBeat, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot();
    if (snap === null) return;
    beatError.value = "";
    state.selected = beat.id;
    void ensurePersonOptions();
    beatPopover.show({mode: "edit", beat}, anchor, snap);
};

const recheckBeatPopover = (): void => {
    const snap = currentSnapshot();
    const t = beatPopover.target.value;
    if (snap === null || t === null) return;
    const refreshed = t.mode === "edit" && t.beat !== undefined ? allBeatsById.value.get(t.beat.id) : undefined;
    beatPopover.rebind(snap, t.mode === "edit" && refreshed !== undefined ? {...t, beat: refreshed} : t);
    beatError.value = "";
};

// 锚定浮层：非阻断时间倒置修正
const inversionError = shallowRef("");
const inversionPopover = useBoundPopover<InversionFixTarget>(
    currentSnapshot,
    (target) => {
        const beat = allBeatsById.value.get(target.beat.id);
        return beat !== undefined && beat.causal.inversions.some((inv) => inv.causeId === target.causeId);
    },
);

const openFixInversion = (beat: WorkshopBeat, causeId: string, anchor: HTMLElement | null): void => {
    const snap = currentSnapshot();
    if (snap === null) return;
    inversionError.value = "";
    inversionPopover.show({beat, causeId}, anchor, snap);
};

const recheckInversionPopover = (): void => {
    const snap = currentSnapshot();
    const t = inversionPopover.target.value;
    if (snap === null || t === null) return;
    const refreshed = allBeatsById.value.get(t.beat.id);
    if (refreshed === undefined) {
        inversionPopover.close();
        return;
    }
    inversionPopover.rebind(snap, {beat: refreshed, causeId: t.causeId});
    inversionError.value = "";
};

// 模式 2 外部触发的行内编辑草稿（由待收编抽屉的“接前因”/“生后果”发起）
const externalDraft = shallowRef<InlineDraft | null>(null);
const promptInboxCause = (beat: WorkshopBeat): void => {
    state.selected = beat.id;
    state.causalView = "outline";
    externalDraft.value = {kind: "cause", anchorId: beat.id, primaryCause: beat.causal.activeCauses[0] ?? null};
    if (isNarrow.value) narrowLeftOpen.value = false;
};
const promptInboxEffect = (beat: WorkshopBeat): void => {
    state.selected = beat.id;
    state.causalView = "outline";
    externalDraft.value = {kind: "effect", anchorId: beat.id, primaryCause: beat.causal.activeCauses[0] ?? null};
    if (isNarrow.value) narrowLeftOpen.value = false;
};

// 工具：构造新 StoryChange 草稿对象（id 使用 `tmp:` 前缀，由内核分配正式 id）
const defaultPlacementForCarrier = (carrier: string | null): Placement => {
    const linePart = currentLine.value !== MAIN_LINE ? {line: currentLine.value} : {};
    if (carrier === "prehistory") {
        const maxOrder = streamBeats.value.reduce((acc, b) => (b.at.kind === "prehistory" ? Math.max(acc, b.at.order) : acc), 0);
        return {kind: "prehistory", order: maxOrder + 1, ...linePart};
    }
    if (carrier !== null && carrier.startsWith("chapter:")) {
        const chapter = carrier.slice("chapter:".length);
        const maxKey = streamBeats.value.reduce((acc, b) => (b.at.kind === "chapter" && b.at.chapter === chapter ? Math.max(acc, b.at.key) : acc), 0);
        return {kind: "chapter", chapter, key: maxKey + 1, ...linePart};
    }
    if (carrier === "unscheduled" || chapters.value.length === 0) return {kind: "unscheduled"};
    const lastCh = chapters.value[chapters.value.length - 1]!.id;
    const maxKey = allLoadedBeats.value.reduce((acc, b) => (b.at.kind === "chapter" && b.at.chapter === lastCh ? Math.max(acc, b.at.key) : acc), 0);
    return {kind: "chapter", chapter: lastCh, key: maxKey + 1, ...linePart};
};

const makeChangeDraft = (
    id: string,
    payload: {
        readonly text: string;
        readonly kind: "written" | "plan";
        readonly at: Placement;
        readonly lines: readonly string[];
        readonly castWho?: readonly string[];
        readonly causedBy?: readonly string[];
        readonly standalone?: boolean;
        readonly links?: StoryChange["links"];
    },
): StoryChange => {
    const castWho = payload.castWho ?? [];
    const causedBy = payload.causedBy ?? [];
    return {
        id,
        kind: payload.kind,
        text: payload.text,
        at: payload.at,
        told: [],
        involves: [...castWho],
        lines: [...payload.lines],
        links: payload.links ? [...payload.links] : [],
        patches: [],
        status: "active",
        by: {kind: "author"},
        ...(castWho.length > 0 ? {cast: castWho.map((who) => ({who, role: "present" as const}))} : {}),
        ...(causedBy.length > 0 ? {causedBy: [...causedBy]} : {}),
        ...(causedBy.length === 0 && payload.standalone === true ? {standalone: true} : {}),
    };
};

const publishNewBeat = (
    title: string,
    draftFn: () => StoryChange,
    onDone?: (ok: boolean, error: string) => void,
): void => {
    queue.clearError();
    void queue.enqueue(async () => {
        const baseVersion = props.reads.version.value ?? data.value?.version;
        if (baseVersion === null || baseVersion === undefined) {
            const failure = {code: "no-project"};
            onDone?.(false, formatCanonFailure(failure));
            return {ok: false as const, failure};
        }
        const draft = draftFn();
        const res = await props.reads.write("publish", {
            request: {
                requestId: `plot-ws-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                baseVersion,
                title,
                puts: [{ref: {kind: "change", id: draft.id}, after: draft}],
            },
        });
        onDone?.(res.ok, res.ok ? "" : formatCanonFailure(res.failure));
        return res;
    });
};

const handleQuickCreate = (content: string): void => {
    const carrier = state.carrier;
    const lineFilter = state.line;
    publishNewBeat(
        text("workshop.beatCreatedTitle", {text: shortBeatTitle(content, 20)}),
        () => makeChangeDraft("tmp:beat", {
            text: content,
            kind: "plan",
            at: defaultPlacementForCarrier(carrier),
            lines: lineFilter === null ? [] : [lineFilter],
            // 新建章内拍默认不强制填前因，自然处于中性未接因状态。
            causedBy: [],
            standalone: false,
        }),
    );
};

const handleCreateBeat = (payload: BeatSavePayload): void => {
    beatError.value = "";
    beatPopover.saving.value = true;
    publishNewBeat(
        text("workshop.beatCreatedTitle", {text: shortBeatTitle(payload.text, 20)}),
        () => makeChangeDraft("tmp:beat", payload),
        (ok, err) => {
            beatPopover.saving.value = false;
            if (ok) beatPopover.close();
            else beatError.value = err;
        },
    );
};

const handleSaveBeat = (beat: WorkshopBeat, payload: BeatSavePayload, baseline: {readonly text: string; readonly at: Placement}): void => {
    beatError.value = "";
    beatPopover.saving.value = true;
    queue.clearError();
    void queue.enqueue(async () => {
        const res = await rebuildAndPublish<StoryChange>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "change", id: beat.id},
            title: text("workshop.beatUpdatedTitle", {text: shortBeatTitle(payload.text, 20)}),
            checkBaseline: (latest) => latest.text === baseline.text && JSON.stringify(latest.at) === JSON.stringify(baseline.at),
            apply: (latest) => {
                // 保留原有非 present 参与者与 label 参与者，只同步 present.who 集合
                const preservedCast = (latest.cast ?? []).filter((m) => m.role !== "present" || m.who === undefined);
                const nextCast = [
                    ...preservedCast,
                    ...payload.castWho.map((who) => ({who, role: "present" as const})),
                ];
                const nextInvolves = Array.from(new Set([...latest.involves, ...payload.castWho]));
                const next: StoryChange = {
                    ...latest,
                    text: payload.text,
                    kind: payload.kind,
                    at: payload.at,
                    lines: [...payload.lines],
                    involves: nextInvolves,
                    ...(nextCast.length > 0 ? {cast: nextCast} : {}),
                };
                if (nextCast.length === 0) delete (next as {cast?: unknown}).cast;
                if (payload.causedBy.length > 0) {
                    (next as {causedBy?: string[]}).causedBy = [...payload.causedBy];
                    delete (next as {standalone?: boolean}).standalone;
                } else {
                    delete (next as {causedBy?: string[]}).causedBy;
                    if (payload.standalone) (next as {standalone?: boolean}).standalone = true;
                    else delete (next as {standalone?: boolean}).standalone;
                }
                return {after: next};
            },
        });
        beatPopover.saving.value = false;
        if (res.ok) beatPopover.close();
        else beatError.value = formatCanonFailure(res.failure);
        return res;
    });
};

const setBeatStandalone = (beat: WorkshopBeat, value: boolean): void => {
    queue.clearError();
    void queue.enqueue(() => rebuildAndPublish<StoryChange>({
        reads: props.reads,
        client: props.client,
        ref: {kind: "change", id: beat.id},
        title: text("workshop.causalUpdatedTitle", {text: shortBeatTitle(beat.text, 20)}),
        checkBaseline: (latest) => !value || (latest.causedBy ?? []).length === 0,
        apply: (latest) => {
            const next = cloneJson(latest);
            if (value) next.standalone = true;
            else delete next.standalone;
            return {after: next};
        },
    }));
};

const linkCause = (beat: WorkshopBeat, causeId: string): void => {
    queue.clearError();
    void queue.enqueue(() => rebuildAndPublish<StoryChange>({
        reads: props.reads,
        client: props.client,
        ref: {kind: "change", id: beat.id},
        title: text("workshop.causalUpdatedTitle", {text: shortBeatTitle(beat.text, 20)}),
        apply: (latest) => {
            const next = cloneJson(latest);
            const causes = new Set(next.causedBy ?? []);
            causes.add(causeId);
            next.causedBy = [...causes];
            delete next.standalone;
            return {after: next};
        },
    }));
};

const unlinkCause = (beat: WorkshopBeat, causeId: string): void => {
    queue.clearError();
    void queue.enqueue(() => rebuildAndPublish<StoryChange>({
        reads: props.reads,
        client: props.client,
        ref: {kind: "change", id: beat.id},
        title: text("workshop.causalUpdatedTitle", {text: shortBeatTitle(beat.text, 20)}),
        apply: (latest) => {
            const next = cloneJson(latest);
            const filtered = (next.causedBy ?? []).filter((id) => id !== causeId);
            if (filtered.length > 0) next.causedBy = filtered;
            else delete next.causedBy;
            return {after: next};
        },
    }));
};

/** 合法原子拆分未写计划：保留原计划作为前半段，同批新建 `tmp:split` 挂 `causedBy: [beat.id]`，并交接下游前因边。 */
const handleSplitPlan = (beat: WorkshopBeat, firstText: string, secondText: string): void => {
    beatError.value = "";
    beatPopover.saving.value = true;
    queue.clearError();
    void queue.enqueue(async () => {
        const read = await props.client.canonRead("object", {ref: {kind: "change", id: beat.id}});
        if (!read.ok) {
            beatPopover.saving.value = false;
            beatError.value = formatCanonFailure(read.failure);
            return read;
        }
        const raw = read.value.object as StoryChange | null;
        if (raw === null || raw.kind !== "plan" || raw.status !== "active") {
            const failure = {code: "invalid-split", detail: "only active plan can be split"};
            beatPopover.saving.value = false;
            beatError.value = formatCanonFailure(failure);
            return {ok: false as const, failure};
        }
        const first = cloneJson(raw);
        first.text = firstText;
        const secondId = "tmp:split";
        const second: StoryChange = {
            id: secondId,
            kind: "plan",
            text: secondText,
            at: placementAfter(first.at, currentLine.value),
            told: [],
            involves: [...first.involves],
            lines: [...first.lines],
            links: [],
            patches: [],
            status: "active",
            by: {kind: "author"},
            ...(first.cast !== undefined ? {cast: cloneJson(first.cast)} : {}),
            causedBy: [first.id],
        };
        const puts: WriteRequest["puts"] = [
            {ref: {kind: "change", id: first.id}, after: first},
            {ref: {kind: "change", id: secondId}, after: second},
        ];
        // 把当前已知以原计划为前因的有效下游拍交接到拆出的后半段计划
        const downstreamIds = beat.causal.activeEffects;
        for (const effectId of downstreamIds) {
            const effRead = await props.client.canonRead("object", {ref: {kind: "change", id: effectId}});
            if (!effRead.ok || effRead.value.object === null) continue;
            const eff = cloneJson(effRead.value.object as StoryChange);
            if (eff.status !== "active") continue;
            const causes = (eff.causedBy ?? []).map((id) => (id === first.id ? secondId : id));
            eff.causedBy = Array.from(new Set(causes));
            puts.push({ref: {kind: "change", id: eff.id}, after: eff});
        }
        const baseVersion = read.value.version ?? props.reads.version.value;
        if (baseVersion === null || baseVersion === undefined) {
            const failure = {code: "no-project"};
            beatPopover.saving.value = false;
            beatError.value = formatCanonFailure(failure);
            return {ok: false as const, failure};
        }
        const res = await props.reads.write("publish", {
            request: {
                requestId: `plot-split-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                baseVersion,
                title: text("workshop.beatSplitTitle", {text: shortBeatTitle(firstText, 18)}),
                puts,
            },
        });
        beatPopover.saving.value = false;
        if (res.ok) beatPopover.close();
        else beatError.value = formatCanonFailure(res.failure);
        return res;
    });
};

/** 合法原子合并两条未写计划：新建 `tmp:merged` 带双 `replaces` 边（内核遍历全部 `replaces` 判环），并交接下游因果边。 */
const handleMergePlan = (beat: WorkshopBeat, otherId: string, mergedText: string): void => {
    beatError.value = "";
    beatPopover.saving.value = true;
    queue.clearError();
    void queue.enqueue(async () => {
        const [aRead, bRead] = await Promise.all([
            props.client.canonRead("object", {ref: {kind: "change", id: beat.id}}),
            props.client.canonRead("object", {ref: {kind: "change", id: otherId}}),
        ]);
        if (!aRead.ok) {
            beatPopover.saving.value = false;
            beatError.value = formatCanonFailure(aRead.failure);
            return aRead;
        }
        if (!bRead.ok) {
            beatPopover.saving.value = false;
            beatError.value = formatCanonFailure(bRead.failure);
            return bRead;
        }
        const a = aRead.value.object as StoryChange | null;
        const b = bRead.value.object as StoryChange | null;
        if (a === null || b === null || a.kind !== "plan" || b.kind !== "plan" || a.status !== "active" || b.status !== "active") {
            const failure = {code: "invalid-merge", detail: "both targets must be active plans"};
            beatPopover.saving.value = false;
            beatError.value = formatCanonFailure(failure);
            return {ok: false as const, failure};
        }
        const mergedId = "tmp:merged";
        const mergedCauses = Array.from(new Set([...(a.causedBy ?? []), ...(b.causedBy ?? [])])).filter((id) => id !== a.id && id !== b.id);
        const mergedCast = [...(a.cast ?? []), ...(b.cast ?? [])].filter((item, idx, arr) =>
            arr.findIndex((other) => other.who === item.who && other.label === item.label && other.role === item.role && other.as === item.as) === idx,
        );
        const merged: StoryChange = {
            id: mergedId,
            kind: "plan",
            text: mergedText,
            at: cloneJson(a.at),
            told: [...cloneJson(a.told), ...cloneJson(b.told)],
            involves: Array.from(new Set([...a.involves, ...b.involves])),
            lines: Array.from(new Set([...a.lines, ...b.lines])),
            links: [{kind: "replaces", plan: a.id}, {kind: "replaces", plan: b.id}],
            patches: [...cloneJson(a.patches), ...cloneJson(b.patches)],
            status: "active",
            by: {kind: "author"},
            ...(mergedCast.length > 0 ? {cast: mergedCast} : {}),
            ...(mergedCauses.length > 0 ? {causedBy: mergedCauses} : {}),
            ...(mergedCauses.length === 0 && a.standalone === true && b.standalone === true ? {standalone: true} : {}),
        };
        const puts: WriteRequest["puts"] = [{ref: {kind: "change", id: mergedId}, after: merged}];
        const otherSummary = allBeatsById.value.get(otherId);
        const downstreamIds = Array.from(new Set([...beat.causal.activeEffects, ...(otherSummary?.causal.activeEffects ?? [])]))
            .filter((id) => id !== a.id && id !== b.id);
        for (const effectId of downstreamIds) {
            const effRead = await props.client.canonRead("object", {ref: {kind: "change", id: effectId}});
            if (!effRead.ok || effRead.value.object === null) continue;
            const eff = cloneJson(effRead.value.object as StoryChange);
            if (eff.status !== "active") continue;
            eff.causedBy = Array.from(new Set((eff.causedBy ?? []).map((id) => (id === a.id || id === b.id ? mergedId : id))));
            puts.push({ref: {kind: "change", id: eff.id}, after: eff});
        }
        const baseVersion = Math.max(aRead.value.version, bRead.value.version);
        const res = await props.reads.write("publish", {
            request: {
                requestId: `plot-merge-${crypto.randomUUID()}`,
                by: {kind: "author"},
                what: "edit",
                baseVersion,
                title: text("workshop.beatMergedTitle", {text: shortBeatTitle(mergedText, 18)}),
                puts,
            },
        });
        beatPopover.saving.value = false;
        if (res.ok) beatPopover.close();
        else beatError.value = formatCanonFailure(res.failure);
        return res;
    });
};

// 模式 2 大纲快捷编排操作（Enter / Tab / Shift+Tab）
const handleCreateSibling = (anchor: WorkshopBeat, primaryCause: string | null, content: string): void => {
    publishNewBeat(
        text("workshop.beatCreatedTitle", {text: shortBeatTitle(content, 20)}),
        () => makeChangeDraft("tmp:sib", {
            text: content,
            kind: "plan",
            at: placementAfter(anchor.at, currentLine.value),
            lines: anchor.lines.length > 0 ? anchor.lines : (state.line === null ? [] : [state.line]),
            causedBy: primaryCause === null ? [] : [primaryCause],
        }),
    );
};

const handleCreateEffect = (anchor: WorkshopBeat, content: string): void => {
    publishNewBeat(
        text("workshop.beatCreatedTitle", {text: shortBeatTitle(content, 20)}),
        () => makeChangeDraft("tmp:eff", {
            text: content,
            kind: "plan",
            at: placementAfter(anchor.at, currentLine.value),
            lines: anchor.lines.length > 0 ? anchor.lines : (state.line === null ? [] : [state.line]),
            causedBy: [anchor.id],
        }),
    );
};

const handleCreateCauseBeat = (anchor: WorkshopBeat, content: string): void => {
    queue.clearError();
    void queue.enqueue(async () => {
        const causeId = "tmp:cause";
        const causeDraft = makeChangeDraft(causeId, {
            text: content,
            kind: "plan",
            at: placementBefore(anchor.at, currentLine.value),
            lines: anchor.lines.length > 0 ? anchor.lines : (state.line === null ? [] : [state.line]),
        });
        return rebuildAndPublish<StoryChange>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "change", id: anchor.id},
            title: text("workshop.causalUpdatedTitle", {text: shortBeatTitle(content, 20)}),
            apply: (latest) => {
                const next = cloneJson(latest);
                next.causedBy = Array.from(new Set([...(next.causedBy ?? []), causeId]));
                delete next.standalone;
                return {
                    after: next,
                    extraPuts: [{ref: {kind: "change", id: causeId}, after: causeDraft}],
                };
            },
        });
    });
};

const handleMarkConcluded = (beat: WorkshopBeat): void => {
    const content = text("workshop.concludedText", {text: shortBeatTitle(beat.text, 20)});
    handleCreateEffect(beat, content);
};

// 时间倒置三项非阻断修正
const handleMoveSelfAfter = (target: InversionFixTarget): void => {
    const cause = allBeatsById.value.get(target.causeId);
    if (cause === undefined) return;
    inversionError.value = "";
    inversionPopover.saving.value = true;
    queue.clearError();
    void queue.enqueue(async () => {
        const res = await rebuildAndPublish<StoryChange>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "change", id: target.beat.id},
            title: text("workshop.beatMovedTitle", {text: shortBeatTitle(target.beat.text, 18)}),
            apply: (latest) => ({after: {...latest, at: placementAfter(cause.at, currentLine.value)}}),
        });
        inversionPopover.saving.value = false;
        if (res.ok) inversionPopover.close();
        else inversionError.value = formatCanonFailure(res.failure);
        return res;
    });
};

const handleMoveCauseBefore = (target: InversionFixTarget): void => {
    const cause = allBeatsById.value.get(target.causeId);
    if (cause === undefined) return;
    inversionError.value = "";
    inversionPopover.saving.value = true;
    queue.clearError();
    void queue.enqueue(async () => {
        const res = await rebuildAndPublish<StoryChange>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "change", id: cause.id},
            title: text("workshop.beatMovedTitle", {text: shortBeatTitle(cause.text, 18)}),
            apply: (latest) => ({after: {...latest, at: placementBefore(target.beat.at, currentLine.value)}}),
        });
        inversionPopover.saving.value = false;
        if (res.ok) inversionPopover.close();
        else inversionError.value = formatCanonFailure(res.failure);
        return res;
    });
};

const handleRemoveInversionEdge = (target: InversionFixTarget): void => {
    inversionError.value = "";
    inversionPopover.saving.value = true;
    queue.clearError();
    void queue.enqueue(async () => {
        const res = await rebuildAndPublish<StoryChange>({
            reads: props.reads,
            client: props.client,
            ref: {kind: "change", id: target.beat.id},
            title: text("workshop.causalUpdatedTitle", {text: shortBeatTitle(target.beat.text, 18)}),
            apply: (latest) => {
                const next = cloneJson(latest);
                const filtered = (next.causedBy ?? []).filter((id) => id !== target.causeId);
                if (filtered.length > 0) next.causedBy = filtered;
                else delete next.causedBy;
                return {after: next};
            },
        });
        inversionPopover.saving.value = false;
        if (res.ok) inversionPopover.close();
        else inversionError.value = formatCanonFailure(res.failure);
        return res;
    });
};

// 新建剧情线窗口
const createLineOpen = shallowRef(false);
const createLineSaving = shallowRef(false);
const createLineError = shallowRef("");
const newLineName = shallowRef("");
const newLineTier = shallowRef<"main" | "side">("side");
const newLineTheme = shallowRef("");
const newLineBrief = shallowRef("");
const createLineWindow = shallowRef<{raise: () => void} | null>(null);

/** 与打开时的初值比较：改过任一项就算有没保存的改动，关窗先问“放弃没保存的修改？”。 */
const createLineDirty = computed(
    () => newLineName.value !== "" || newLineTier.value !== "side" || newLineTheme.value !== "" || newLineBrief.value !== "",
);

const openCreateLine = (): void => {
    if (createLineOpen.value) {
        createLineWindow.value?.raise();
        return;
    }
    createLineError.value = "";
    newLineName.value = "";
    newLineTier.value = "side";
    newLineTheme.value = "";
    newLineBrief.value = "";
    createLineOpen.value = true;
};

const submitCreateLine = async (): Promise<void> => {
    createLineError.value = "";
    const name = newLineName.value.trim();
    if (name === "") {
        createLineError.value = text("workshop.lineNameRequired");
        return;
    }
    const baseVersion = props.reads.version.value ?? data.value?.version;
    if (baseVersion === null || baseVersion === undefined) return;
    createLineSaving.value = true;
    const fields: Record<string, unknown> = {
        层级: newLineTier.value,
        状态: "active",
        主题: newLineTheme.value.trim() === "" ? null : newLineTheme.value.trim(),
        核心人物: [],
        简介: newLineBrief.value.trim() === "" ? null : newLineBrief.value.trim(),
    };
    const res = await props.reads.write("editEntries", {
        input: {
            requestId: `plot-line-${crypto.randomUUID()}`,
            by: {kind: "author"},
            what: "edit",
            intent: "creative",
            position: position.value?.position ?? {kind: "initial"},
            baseVersion,
            title: text("workshop.lineCreatedTitle", {name}),
            ops: [{
                op: "create",
                id: "tmp:line",
                entry: {
                    name,
                    kind: ENTRY_KINDS.plotline,
                    parent: null,
                    components: [{type: PLOTLINE_COMPONENT, fields}],
                },
            }],
        },
    });
    createLineSaving.value = false;
    if (res.ok) createLineOpen.value = false;
    else createLineError.value = formatCanonFailure(res.failure);
};

// 工具栏选项与标题
const modeOptions = computed(() => [
    {value: "carrier", label: text("workshop.modeCarrier")},
    {value: "causal", label: text("workshop.modeCausal")},
]);
const causalViewOptions = computed(() => [
    {value: "outline", label: text("workshop.viewOutline")},
    {value: "canvas", label: text("workshop.viewCanvas")},
]);
const ALL_LINES = "__all__";
const lineFilterOptions = computed(() => [
    {value: ALL_LINES, label: text("workshop.allLines")},
    ...plotLines.value.map((l) => ({value: l.id, label: l.name})),
]);
const lineTierOptions = computed(() => [
    {value: "main", label: text("workshop.lineTierMain")},
    {value: "side", label: text("workshop.lineTierSide")},
]);

const streamHeading = computed(() => {
    if (state.carrier === null || state.carrier === "" || state.carrier === "all") return text("workshop.allCarriers");
    if (state.carrier === "prehistory") return text("workshop.prehistory");
    if (state.carrier === "unscheduled") return text("workshop.unscheduled");
    if (state.carrier === "orphaned") return text("workshop.orphaned");
    if (state.carrier.startsWith("chapter:")) {
        const chId = state.carrier.slice("chapter:".length);
        const found = chapters.value.find((c) => c.id === chId);
        const label = chapterLabel(chId, chapterIdx.value, text);
        return found?.title ? `${label} · ${found.title}` : label;
    }
    return text("workshop.allCarriers");
});

const selectCarrier = (key: string | null): void => {
    state.carrier = key;
    if (isNarrow.value) narrowLeftOpen.value = false;
};

const remaining = computed(() => {
    const active = useScopedCarrierList.value ? scopedList.state.value : list.state.value;
    const total = active?.data?.total;
    return total === undefined ? null : Math.max(0, total - (active?.items.length ?? 0));
});
const hasMore = computed(() => Boolean((useScopedCarrierList.value ? scopedList.state.value : list.state.value)?.more));
const loadMore = (): void => {
    if (useScopedCarrierList.value) scopedList.more();
    else list.more();
};
</script>

<template>
    <div
        ref="root"
        class="flex min-h-full w-full min-w-0 flex-col overflow-x-hidden"
        data-plot-page="workshop"
        :data-workshop-mode="state.mode === 'carrier' ? 'write' : 'causal'"
        :data-local-causal-open="localCausalOpen ? 'true' : 'false'"
        :data-causal-view="state.causalView"
        :data-workshop-narrow="isNarrow ? 'true' : 'false'"
    >
        <PageHead
            :title="text('editorPages.workshop.title')"
            :position="state.position"
            :planned="state.planned"
            wide
            @update:position="(value: string) => (state.position = value)"
            @update:planned="(value: boolean) => (state.planned = value)"
        />

        <!-- 共用工具栏：两模式切换、剧情线筛选、新建拍、新建剧情线 -->
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--divider)] px-5 py-2.5 max-[480px]:px-3" data-workshop-toolbar>
            <div class="flex flex-wrap items-center gap-2">
                <Button
                    v-if="isNarrow"
                    size="sm"
                    variant="ghost"
                    :aria-label="text('workshop.toggleLeftDrawer')"
                    :aria-expanded="narrowLeftOpen"
                    data-toggle-left-drawer
                    @click="narrowLeftOpen = !narrowLeftOpen"
                >
                    <span class="i-lucide-panel-left size-3.5" aria-hidden="true" />
                    <span>{{ state.mode === "carrier" ? text("workshop.carrierTree") : text("workshop.inboxTitle") }}</span>
                </Button>

                <SegmentedControl
                    size="sm"
                    :aria-label="text('workshop.modeLabel')"
                    :options="modeOptions"
                    :model-value="state.mode"
                    data-workshop-mode-switch
                    @update:model-value="(v) => (state.mode = v as 'carrier' | 'causal')"
                />

                <SegmentedControl
                    v-if="state.mode === 'causal'"
                    size="sm"
                    :aria-label="text('workshop.viewLabel')"
                    :options="causalViewOptions"
                    :model-value="state.causalView"
                    data-causal-view-switch
                    @update:model-value="(v) => (state.causalView = v as 'outline' | 'canvas')"
                />

                <Select
                    size="sm"
                    class="w-40 max-[480px]:w-32"
                    :aria-label="text('workshop.lineFilterLabel')"
                    :options="lineFilterOptions"
                    :model-value="state.line ?? ALL_LINES"
                    data-workshop-line-filter
                    @update:model-value="(v: string) => (state.line = v === ALL_LINES ? null : v)"
                />
            </div>

            <div class="flex flex-wrap items-center gap-2">
                <span v-if="queue.busy.value" role="status" class="text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]" data-queue-status>
                    {{ text("workshop.queuePending", {count: queue.pending.value}) }}
                </span>

                <Button
                    v-if="state.mode === 'carrier'"
                    size="sm"
                    variant="ghost"
                    :aria-label="text('workshop.toggleLocalCausal')"
                    :aria-expanded="localCausalOpen"
                    data-toggle-local-causal
                    @click="toggleLocalCausal"
                >
                    <span class="i-lucide-panel-right size-3.5" aria-hidden="true" />
                    <span class="max-[480px]:hidden">{{ text("workshop.localCausal") }}</span>
                </Button>

                <Button
                    size="sm"
                    variant="secondary"
                    :disabled="!canWrite"
                    :title="blockedReason || undefined"
                    data-workshop-new-line
                    @click="openCreateLine"
                >+ {{ text("workshop.newLine") }}</Button>

                <Button
                    size="sm"
                    variant="primary"
                    :disabled="!canWrite"
                    :title="blockedReason || undefined"
                    data-workshop-new-beat
                    @click="openCreateBeat"
                >+ {{ text("workshop.newBeat") }}</Button>
            </div>
        </div>

        <div class="flex min-h-0 min-w-0 flex-1 flex-col px-5 py-4 max-[480px]:px-3">
            <p v-if="props.reads.connection.value === 'no-project'" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                {{ text("page.unbound") }}
            </p>
            <template v-else>
                <p v-if="queueError !== ''" role="alert" class="mb-3 flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-danger)] px-3 py-1.5 text-[length:var(--text-xs)] text-[var(--status-danger)]" data-workshop-queue-error>
                    <span>{{ queueError }}</span>
                    <button type="button" class="cursor-pointer px-1" @click="queue.clearError()">×</button>
                </p>

                <p v-if="list.state.value === null || (list.state.value.loading && data === undefined)" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">
                    {{ text("page.loading") }}
                </p>

                <!-- 窄屏折叠抽屉（390px 单栏退化） -->
                <template v-else>
                    <div
                        v-if="isNarrow && narrowLeftOpen"
                        class="mb-4 rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3"
                        data-narrow-left-drawer
                    >
                        <CarrierTreePane
                            v-if="state.mode === 'carrier'"
                            :chapters="chapters"
                            :groups="groups"
                            :counts="counts"
                            :selected="state.carrier"
                            :chapter-notice="chapterNotice"
                            @select="selectCarrier"
                            @open-chapter="(id) => void handleOpenChapter(id)"
                        />
                        <CausalInboxDrawer
                            v-else
                            :beats="allLoadedBeats"
                            :counts="counts.causal"
                            :selected-id="state.selected"
                            :chapters="chapterIdx"
                            :can-write="canWrite"
                            :blocked-reason="blockedReason"
                            @select="(id) => { state.selected = id; narrowLeftOpen = false; }"
                            @mark-standalone="(beat) => setBeatStandalone(beat, true)"
                            @prompt-cause="promptInboxCause"
                            @prompt-effect="promptInboxEffect"
                            @mark-concluded="handleMarkConcluded"
                        />
                    </div>

                    <!-- 模式 1：写章编排 -->
                    <div
                        v-if="state.mode === 'carrier'"
                        class="grid min-w-0 flex-1 items-start gap-5"
                        :class="isNarrow ? 'grid-cols-1' : localCausalOpen ? 'grid-cols-[220px_minmax(0,1fr)_250px]' : 'grid-cols-[220px_minmax(0,1fr)]'"
                    >
                        <div v-if="!isNarrow" class="sticky top-2 max-h-[calc(100vh-140px)] overflow-y-auto pr-1">
                            <CarrierTreePane
                                :chapters="chapters"
                                :groups="groups"
                                :counts="counts"
                                :selected="state.carrier"
                                :chapter-notice="chapterNotice"
                                @select="selectCarrier"
                                @open-chapter="(id) => void handleOpenChapter(id)"
                            />
                        </div>

                        <div class="min-w-0">
                            <BeatStreamPane
                                :beats="streamBeats"
                                :all-beats-by-id="allBeatsById"
                                :plot-lines-by-id="plotLinesById"
                                :names="names"
                                :chapters="chapterIdx"
                                :selected-id="state.selected"
                                :heading="streamHeading"
                                :can-write="canWrite"
                                :blocked-reason="blockedReason"
                                :show-place-badge="state.carrier === null || state.carrier === 'all' || state.carrier === 'orphaned'"
                                @select="(id) => (state.selected = id)"
                                @edit="openEditBeat"
                                @quick-create="handleQuickCreate"
                                @toggle-standalone="(beat) => setBeatStandalone(beat, !beat.standalone)"
                                @fix-inversion="openFixInversion"
                                @open-entry="props.open"
                            />
                            <Button v-if="hasMore" class="mt-3" size="sm" variant="ghost" data-workshop-more @click="loadMore">
                                {{ remaining === null ? text("page.moreUnknown") : text("page.more", {count: remaining}) }}
                            </Button>
                        </div>

                        <div
                            v-if="localCausalOpen"
                            :class="isNarrow ? 'rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3' : 'sticky top-2 max-h-[calc(100vh-140px)] overflow-y-auto border-l border-[var(--divider)] pl-4'"
                        >
                            <LocalCausalPane
                                :beats="streamBeats"
                                :all-beats-by-id="allBeatsById"
                                :all-beats="allLoadedBeats"
                                :selected="selectedBeat"
                                :chapters="chapterIdx"
                                :can-write="canWrite"
                                :blocked-reason="blockedReason"
                                @select-beat="(id: string) => (state.selected = id)"
                                @mark-standalone="(beat: WorkshopBeat, val: boolean) => setBeatStandalone(beat, val)"
                                @link-cause="linkCause"
                                @unlink-cause="unlinkCause"
                            />
                        </div>
                    </div>

                    <!-- 模式 2：因果梳理 -->
                    <div
                        v-else
                        class="grid min-w-0 flex-1 items-start gap-5"
                        :class="isNarrow ? 'grid-cols-1' : 'grid-cols-[260px_minmax(0,1fr)]'"
                    >
                        <div v-if="!isNarrow" class="sticky top-2 max-h-[calc(100vh-140px)] overflow-y-auto border-r border-[var(--divider)] pr-4">
                            <CausalInboxDrawer
                                :beats="allLoadedBeats"
                                :counts="counts.causal"
                                :selected-id="state.selected"
                                :chapters="chapterIdx"
                                :can-write="canWrite"
                                :blocked-reason="blockedReason"
                                @select="(id) => (state.selected = id)"
                                @mark-standalone="(beat) => setBeatStandalone(beat, true)"
                                @prompt-cause="promptInboxCause"
                                @prompt-effect="promptInboxEffect"
                                @mark-concluded="handleMarkConcluded"
                            />
                        </div>

                        <div class="min-w-0">
                            <CausalOutlineView
                                v-if="state.causalView === 'outline'"
                                :beats="allLoadedBeats"
                                :all-beats="allLoadedBeats"
                                :all-beats-by-id="allBeatsById"
                                :plot-lines-by-id="plotLinesById"
                                :chapters="chapterIdx"
                                :selected-id="state.selected"
                                :can-write="canWrite"
                                :blocked-reason="blockedReason"
                                :external-draft="externalDraft"
                                @select="(id) => (state.selected = id)"
                                @edit="openEditBeat"
                                @create-sibling="handleCreateSibling"
                                @create-effect="handleCreateEffect"
                                @add-cause-link="linkCause"
                                @create-cause-beat="handleCreateCauseBeat"
                                @fix-inversion="openFixInversion"
                                @clear-external-draft="externalDraft = null"
                            />
                            <CausalCanvasView
                                v-else
                                :beats="allLoadedBeats"
                                :all-beats-by-id="allBeatsById"
                                :plot-lines-by-id="plotLinesById"
                                :chapters="chapterIdx"
                                :selected-id="state.selected"
                                @select="(id) => (state.selected = id)"
                                @edit="openEditBeat"
                                @fix-inversion="openFixInversion"
                            />
                            <Button v-if="list.state.value?.more" class="mt-3" size="sm" variant="ghost" data-workshop-more @click="list.more()">
                                {{ remaining === null ? text("page.moreUnknown") : text("page.more", {count: remaining}) }}
                            </Button>
                        </div>
                    </div>
                </template>
                <!-- 失败的那一条放在内容后面、吸在视口底部：出现时已经画出的内容不移动（canon/author-ui.md 输出 26）；没读到过时它就在内容的位置上。 -->
                <ReadFailure v-if="failure !== null" class="mt-3" :failure="failure" @retry="props.reads.retry()" />
            </template>
        </div>

        <BeatEditorPopover
            :open="beatPopover.open.value"
            :anchor="beatPopover.anchor.value"
            :target="beatPopover.target.value"
            :client="props.client"
            :chapters="chapters"
            :plot-lines="plotLines"
            :all-beats="allLoadedBeats"
            :person-options="personOptions"
            :line="currentLine"
            :stale="beatPopover.stale.value"
            :busy="beatPopover.saving.value"
            :error="beatError"
            :can-write="canWrite"
            :blocked-reason="blockedReason"
            @update:open="(v: boolean) => { if (!v) beatPopover.close(); }"
            @recheck="recheckBeatPopover"
            @create="handleCreateBeat"
            @save="handleSaveBeat"
            @split-plan="handleSplitPlan"
            @merge-plan="handleMergePlan"
        />

        <InversionFixPopover
            :open="inversionPopover.open.value"
            :anchor="inversionPopover.anchor.value"
            :target="inversionPopover.target.value"
            :cause="inversionPopover.target.value !== null ? (allBeatsById.get(inversionPopover.target.value.causeId) ?? null) : null"
            :chapters="chapterIdx"
            :stale="inversionPopover.stale.value"
            :busy="inversionPopover.saving.value"
            :error="inversionError"
            :can-write="canWrite"
            :blocked-reason="blockedReason"
            @update:open="(v: boolean) => { if (!v) inversionPopover.close(); }"
            @recheck="recheckInversionPopover"
            @move-self-after="handleMoveSelfAfter"
            @move-cause-before="handleMoveCauseBefore"
            @remove-edge="handleRemoveInversionEdge"
        />

        <FloatingWindow
            ref="createLineWindow"
            :open="createLineOpen"
            size="sm"
            :title="text('workshop.newLineTitle')"
            :busy="createLineSaving"
            :dirty="createLineDirty"
            @update:open="(v: boolean) => (createLineOpen = v)"
        >
            <div class="flex flex-col gap-3 text-[length:var(--text-sm)]" data-workshop-create-line-dialog>
                <p v-if="createLineError !== ''" role="alert" class="rounded-[var(--radius-control)] border border-[var(--status-danger)] px-2.5 py-1.5 text-[length:var(--text-xs)] text-[var(--status-danger)]">
                    {{ createLineError }}
                </p>
                <Field :label="text('workshop.lineNameLabel')">
                    <Input size="sm" :disabled="createLineSaving" :placeholder="text('workshop.lineNamePlaceholder')" :model-value="newLineName" data-new-line-name @update:model-value="(v: string) => (newLineName = v)" />
                </Field>
                <Field :label="text('workshop.lineTierLabel')">
                    <Select size="sm" :disabled="createLineSaving" :options="lineTierOptions" :model-value="newLineTier" data-new-line-tier @update:model-value="(v: string) => (newLineTier = v as 'main' | 'side')" />
                </Field>
                <Field :label="text('workshop.lineThemeLabel')">
                    <Input size="sm" :disabled="createLineSaving" :placeholder="text('workshop.lineThemePlaceholder')" :model-value="newLineTheme" @update:model-value="(v: string) => (newLineTheme = v)" />
                </Field>
                <Field :label="text('workshop.lineBriefLabel')">
                    <Textarea :rows="2" :disabled="createLineSaving" :model-value="newLineBrief" @update:model-value="(v: string) => (newLineBrief = v)" />
                </Field>
            </div>
            <template #footer="{cancel}">
                <Button variant="ghost" :disabled="createLineSaving" @click="cancel()">{{ text("edit.cancel") }}</Button>
                <Button variant="primary" :disabled="createLineSaving" data-new-line-submit @click="void submitCreateLine()">{{ text("workshop.saveBeat") }}</Button>
            </template>
        </FloatingWindow>
    </div>
</template>
