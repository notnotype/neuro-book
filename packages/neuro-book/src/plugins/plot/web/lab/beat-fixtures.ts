/**
 * 因果网图与章节编排的夹具。零件的必填属性多是带 `Map`、`Set`、函数的派生数据，写不成场景的 JSON 输入：夹具从样本（`beat-parts.ts`）
 * 补上它们，场景只登记能在 Lab 里改的那些。宿主也只扮演产品里那一层该做的：给定位的零件一个相对定位的容器、给编辑窗口一个停靠位、
 * 给穿线一张真的排着卡片的画布。
 */
import {computed, defineComponent, h, onMounted, onUnmounted, reactive, ref, shallowRef} from "vue";
import type {Component, PropType, VNodeChild} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import {useLabSubject} from "nbook/plugins/lab/web/scene-kit";
import type {LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {CanonReads, WorldConnection} from "nbook/plugins/canon/shared/reads";

import {useRealBeatEditHost} from "../beats/beat-edit-host";
import {computeTagThread} from "../beats/story-beat-arrange-model";
import {EMPTY_QUERY} from "../beats/story-beat-find";
import {buildBeatIndex, buildWorldView, solveBeatTimes} from "../beats/story-beat-model";
import StoryBeatArrangeCard from "../components/beats/StoryBeatArrangeCard.vue";
import StoryBeatArrangeHLanes from "../components/beats/StoryBeatArrangeHLanes.vue";
import StoryBeatNetFind from "../components/beats/StoryBeatNetFind.vue";
import {cardOf} from "./beat-parts";
import type {PlotText} from "../text";
import type {BeatParts} from "./beat-parts";
import {sampleBeatsStore, sampleReads} from "./beat-sample";
import type {BeatSampleKind} from "./beat-sample";
import {providePlotText} from "./plot-text";

/** 登记场景时用：从组件 C 的属性里去掉夹具自己补的 K，场景输入就只剩能写成 JSON 的那些。 */
export type BeatPartOf<C, K extends PropertyKey> = C extends abstract new (...args: never[]) => {$props: infer P; $slots: infer S}
    ? abstract new () => {$props: Omit<P, K>; $slots: S}
    : never;

const fixtureProps = {
    scene: {type: String, required: true},
    input: {type: Object as PropType<LabSceneInput>, default: undefined},
} as const;

type Props = Record<string, unknown>;

/** 场景的输入与事件；这里的组件是擦掉类型的，场景输入的形状由登记处按组件检查过。 */
function useSubject(props: {readonly input?: LabSceneInput}, events: readonly string[]) {
    return useLabSubject<abstract new () => {$props: Record<string, never>}>(() => props.input, events as never);
}

/** 组件的根是绝对定位的：产品里它在画布里，这里给一个占满舞台的相对定位容器。 */
const onCanvas = (child: VNodeChild): VNodeChild => h("div", {class: "relative h-full w-full overflow-hidden"}, [child]);

export interface PartFixtureOptions {
    readonly events?: readonly string[];
    /** 挂到零件根上；位置由宿主给的零件（全书轨）按场景给。 */
    readonly class?: string | ((scene: string) => string);
    /** 产品里由宿主按固定尺寸排的节点（拍卡、一场戏、引用节点）：用画布的同一份常量。 */
    readonly size?: {readonly w: number; readonly h: number};
    /** 按场景给运行期属性。 */
    readonly runtime?: (scene: string, text: PlotText) => Props;
    /** 绝对定位的零件。 */
    readonly positioned?: boolean;
    readonly slots?: Readonly<Record<string, (slotProps: never) => VNodeChild>>;
}

export function partFixture(component: Component, options: PartFixtureOptions = {}): Component {
    return defineComponent({
        name: "BeatPartFixture",
        props: fixtureProps,
        setup(props) {
            const text = providePlotText(props.scene);
            const subject = useSubject(props, options.events ?? []);
            const size = options.size === undefined ? undefined : {width: `${String(options.size.w)}px`, maxWidth: "100%", height: `${String(options.size.h)}px`};
            return () => {
                const node = h(component, {...options.runtime?.(props.scene, text), ...subject.bindings.value, class: typeof options.class === "function" ? options.class(props.scene) : options.class, style: size, "data-lab-subject": ""}, (options.slots ?? {}) as never);
                return options.positioned === true ? onCanvas(node) : node;
            };
        },
    });
}

const sampleKindOf = (scene: string): BeatSampleKind => {
    const base = scene.replace(/-english$/u, "");
    return base === "empty" || base === "failed" || base === "stale" ? base : base === "loading" ? "pending" : "sample";
};

/** 两张完整的视图（`StoryBeatNet`、`StoryBeatArrange`）：接真的共享 store，读到快照再挂，和页面一样。 */
export function surfaceFixture(component: Component, events: readonly string[]): Component {
    return defineComponent({
        name: "BeatSurfaceFixture",
        props: fixtureProps,
        setup(props) {
            providePlotText(props.scene);
            const store = sampleBeatsStore(sampleKindOf(props.scene));
            void store.ensureLoaded();
            onUnmounted(() => store.dispose());
            const subject = useSubject(props, events);
            return () => (store.snapshot.value === null ? null : h(component, {...subject.bindings.value, store, class: "h-full w-full", "data-lab-subject": ""}));
        },
    });
}

/** 两张编辑器页：连接与读取的各种状态由场景决定，页面自己去读。 */
export function pageFixture(component: Component, opens?: string): Component {
    return defineComponent({
        name: "BeatPageFixture",
        props: fixtureProps,
        setup(props) {
            providePlotText(props.scene);
            const connection: WorldConnection = props.scene === "no-project" ? "no-project" : props.scene === "offline" ? "connecting" : "online";
            const blocked: CanonReads["writeBlocked"]["value"] = props.scene === "read-only" ? {"zh-CN": "别的窗口正在改这个世界", "en-US": "Another window is editing this world"} : null;
            const {reads} = sampleReads(connection, blocked);
            const store = sampleBeatsStore(sampleKindOf(props.scene), reads);
            // 读到一次以后再读失败：页面留着旧快照，顶上一条横幅。
            if (props.scene === "stale") void store.ensureLoaded().then(() => store.ensureLoaded(true));
            onUnmounted(() => store.dispose());
            const subject = useSubject(props, []);
            // 页签状态由工作台持有、页面直接改它：给一份自己的响应式副本，登记的输入不被改动。
            const state = reactive({...((props.input?.props?.state ?? {}) as Props)});
            return () => h(component, {...subject.bindings.value, state, reads, beatsStore: store, ...(opens === undefined ? {} : {[opens]: () => undefined}), class: "h-full w-full", "data-lab-subject": ""});
        },
    });
}

/** 编辑一拍（整个窗口，或只有时间一栏）：数据与读写都走产品的 `useRealBeatEditHost`；写入在 Lab 里一律被拒，能看到拒绝的原因。 */
function useSampleEditHost(beatId: string) {
    const store = sampleBeatsStore();
    void store.ensureLoaded();
    onUnmounted(() => store.dispose());
    const state = computed(() => (store.snapshot.value === null ? null : store.beatState(MAIN_LINE)));
    const idx = computed(() => (state.value === null ? null : buildBeatIndex(state.value)));
    const view = computed(() => (idx.value === null ? null : buildWorldView(idx.value, MAIN_LINE)));
    const times = computed(() => (idx.value === null || view.value === null ? null : solveBeatTimes(idx.value, view.value)));
    return useRealBeatEditHost({store, origin: "causal-net", worldId: ref(MAIN_LINE), beatId: ref(beatId), state, idx, view, times, onStartPick: () => undefined, onGoBeat: () => undefined});
}

const EDIT_HANDLERS = [
    "text", "description", "certainty", "booked", "opening", "ending", "standalone", "order", "takeOut", "joinScene", "participants", "place", "tags",
    "tagCreateAttach", "tagUpdate", "tagDelete", "timeAdd", "timeRemove", "timeEdge", "pick", "why", "unlink", "go", "tellingGo", "tellingPerspective", "tellingRemove", "tellingAdd",
] as const;

/** 窗口停靠的那一块：产品里是画布右侧的一条，窄的时候在底部占满宽；窗口按它的宽高收。 */
function useEditDock(width: number) {
    const dock = ref<HTMLElement | null>(null);
    const id = `lab-beat-dock-${String(Math.random()).slice(2)}`;
    const room = ref<{readonly width: number; readonly maxHeight: number} | null>(null);
    let observer: ResizeObserver | null = null;
    onMounted(() => {
        const element = dock.value;
        if (element === null) return;
        const measure = (): void => {
            room.value = {width: Math.min(width, element.clientWidth), maxHeight: Math.max(240, element.clientHeight)};
        };
        measure();
        observer = new ResizeObserver(measure);
        observer.observe(element);
    });
    onUnmounted(() => observer?.disconnect());
    /** 停靠位先挂上、量过，窗口才有地方传送。 */
    const render = (child: (room: {readonly width: number; readonly maxHeight: number; readonly dock: string}) => VNodeChild): VNodeChild =>
        h("div", {class: "relative h-full w-full overflow-hidden p-3"}, [
            h("div", {ref: dock, id, class: "relative h-full w-full", style: {transform: "translateZ(0)"}, "data-lab-subject": ""}),
            room.value === null ? null : child({...room.value, dock: `#${id}`}),
        ]);
    return render;
}

const EDIT_WIDTH = 432;

export function editFixture(component: Component, beatOf: (scene: string) => string, pickParts: BeatParts): Component {
    return defineComponent({
        name: "BeatEditFixture",
        props: fixtureProps,
        setup(props) {
            providePlotText(props.scene);
            const host = useSampleEditHost(beatOf(props.scene));
            const subject = useSubject(props, ["close"]);
            const dock = useEditDock(EDIT_WIDTH);
            const handlers = host.handlers as unknown as Readonly<Record<string, (...args: unknown[]) => void>>;
            const listeners = Object.fromEntries(EDIT_HANDLERS.map((name) => [`on${name[0]!.toUpperCase()}${name.slice(1)}`, (...args: unknown[]) => handlers[name]?.(...args)]));
            return () => dock((room) => h(component, {
                ...listeners,
                data: host.panel.value,
                tellings: host.tellings.value,
                perspectives: host.perspectives.value,
                fieldErrors: host.fieldErrors.value,
                parse: host.parse,
                preview: host.preview,
                ...subject.bindings.value,
                ...room,
            }, {
                pick: () => h(StoryBeatNetFind, {idx: pickParts.idx, index: pickParts.findIndex, query: EMPTY_QUERY, count: null, selectedId: beatOf(props.scene), pick: samplePick(pickParts)}),
            }));
        },
    });
}

/** 挑一拍：和产品一样按查找的分组给出能接的几拍。 */
export function samplePick(parts: BeatParts) {
    const ids = ["b-warn", "b-chart", "b-fire"];
    return {
        label: "接前因",
        icon: "i-lucide-corner-down-right",
        target: "陆停承认那封信是他藏的",
        text: "",
        groups: [{id: "s", label: "能接的拍", items: ids.map((id) => ({id, label: parts.idx.beatById.get(id)!.text}))}],
        activeId: ids[0]!,
        count: ids.length,
    };
}

export function timeFieldFixture(component: Component, beatOf: (scene: string) => string): Component {
    return defineComponent({
        name: "BeatTimeFieldFixture",
        props: fixtureProps,
        setup(props) {
            providePlotText(props.scene);
            const host = useSampleEditHost(beatOf(props.scene));
            const subject = useSubject(props, []);
            return () => (host.panel.value === null ? null : h(component, {
                rows: host.panel.value.timeRows,
                result: host.panel.value.timeResult,
                parse: host.parse,
                preview: host.preview,
                onAdd: host.handlers.timeAdd,
                onRemove: host.handlers.timeRemove,
                onEdge: host.handlers.timeEdge,
                ...subject.bindings.value,
                class: "w-full",
                "data-lab-subject": "",
            }));
        },
    });
}

/** 视角编辑窗口；人物与地点的候选由场景给。 */
export function povEditFixture(component: Component, parts: BeatParts): Component {
    return defineComponent({
        name: "BeatPovEditFixture",
        props: fixtureProps,
        setup(props) {
            providePlotText(props.scene);
            const subject = useSubject(props, ["close", "create", "save", "delete", "merge"]);
            return () => h(component, {idx: parts.idx, chapters: parts.data.chapters, width: EDIT_WIDTH, ...subject.bindings.value});
        },
    });
}

const NONE: ReadonlySet<string> = new Set();

function cardProps(parts: BeatParts, key: string, extra: Props = {}): InstanceType<typeof StoryBeatArrangeCard>["$props"] {
    const card = [...parts.data.cards.values()].flat().find((item) => item.key === key)!;
    return {
        card,
        decor: parts.decor.cards.get(key)!,
        rowDecors: parts.decor.rows,
        indexInChapter: (parts.data.cards.get(card.chapterId) ?? []).indexOf(card),
        selectedKind: null, selectedId: null, tabStopKind: null, tabStopId: null,
        holeIds: NONE, liftedIds: NONE, recentIds: NONE,
        prevLink: parts.continuations.prevByCardKey.get(key) ?? null,
        nextLink: parts.continuations.nextByCardKey.get(key) ?? null,
        sceneUntold: card.sceneId === null ? [] : parts.sceneUntold.get(card.sceneId) ?? [],
        untoldExpanded: false,
        ...extra,
    };
}

/** 一张讲述卡：场景指哪条讲述，画它所在的那张卡。 */
export function cardRuntime(parts: BeatParts, tellingId: string): Props {
    const {holeIds: _hole, liftedIds: _lifted, recentIds: _recent, ...rest} = cardProps(parts, cardOf(parts, tellingId).key);
    return {...rest, holeIds: NONE, liftedIds: NONE, recentIds: NONE};
}

function laneProps(parts: BeatParts): Props {
    return {
        idx: parts.idx, data: parts.data, decor: parts.decor, lanes: parts.lanes, lifecycles: parts.lifecycles, continuations: parts.continuations,
        sceneUntoldMap: parts.sceneUntold, chapterCounts: parts.chapterCounts, expandedUntoldCards: NONE, holeIds: NONE, liftedIds: NONE, recentIds: NONE,
        expandedCards: NONE, collapsedCards: NONE, threadCardKeys: null,
    };
}

/** 横向滚动的画布：泳道按滚动位置与可视宽高只挂看得见的列，所以量真的容器。 */
function useBoard() {
    const element = shallowRef<HTMLElement | null>(null);
    const size = reactive({scrollX: 0, scrollY: 0, viewW: 0, viewH: 0});
    const measure = (): void => {
        const board = element.value;
        if (board !== null) Object.assign(size, {scrollX: board.scrollLeft, scrollY: board.scrollTop, viewW: board.clientWidth, viewH: board.clientHeight});
    };
    let observer: ResizeObserver | null = null;
    onMounted(() => {
        measure();
        if (element.value === null) return;
        observer = new ResizeObserver(measure);
        observer.observe(element.value);
    });
    onUnmounted(() => observer?.disconnect());
    const render = (child: VNodeChild): VNodeChild => h("div", {ref: element, class: "h-full w-full overflow-auto", onScroll: measure}, [child]);
    return {element, size, render};
}

/** 多视角泳道；`thread` 的场景亮着一条标签的穿线。 */
export function lanesFixture(component: Component, parts: BeatParts, events: readonly string[]): Component {
    const thread = computeTagThread(parts.idx, parts.data, "l-old");
    return defineComponent({
        name: "BeatLanesFixture",
        props: fixtureProps,
        setup(props) {
            providePlotText(props.scene);
            const subject = useSubject(props, events);
            const board = useBoard();
            return () => board.render(h(component, {
                ...laneProps(parts),
                ...(props.scene === "thread" && thread !== null ? {threadCardKeys: new Set(thread.refs.map((item) => item.cardKey)), threadHue: thread.hue} : {}),
                ...subject.bindings.value,
                ...board.size,
                "data-lab-subject": "",
            }));
        },
    });
}

/** 穿线层：连线量的是画布里真的卡片，所以底下排着整本书的卡（场景 `lanes` 用多视角泳道，其余是纵向一列）。 */
export function threadFixture(component: Component, parts: BeatParts): Component {
    const thread = computeTagThread(parts.idx, parts.data, "l-old");
    if (thread === null) throw new Error("剧情样本里没有标签 l-old 的穿线");
    const threadCards = new Set(thread.refs.map((item) => item.cardKey));
    const cards = (selected: string | null): VNodeChild[] => parts.data.chapters.map((chapter) => h("section", {key: chapter.id, class: "flex flex-col px-10 py-3"}, [
        h("h3", {class: "m-0 text-xs text-[var(--text-muted)]"}, `${chapter.label} ${chapter.title}`),
        ...(parts.data.cards.get(chapter.id) ?? []).map((card) => h(StoryBeatArrangeCard, {
            key: card.key,
            ...cardProps(parts, card.key, {
                threadMatched: threadCards.has(card.key), threadDimmed: !threadCards.has(card.key), threadHue: thread.hue,
                selectedKind: card.key === selected ? "card" : null, selectedId: card.key === selected ? card.rows[0]!.telling.id : null,
            }),
        })),
    ]));
    return defineComponent({
        name: "BeatThreadFixture",
        props: fixtureProps,
        setup(props) {
            providePlotText(props.scene);
            const subject = useSubject(props, ["jump-to-card"]);
            const board = useBoard();
            const lanes = props.scene === "lanes";
            const selected = props.scene === "selected" ? thread.refs[1]?.cardKey ?? null : null;
            return () => onCanvas([
                board.render(lanes ? h(StoryBeatArrangeHLanes, {...laneProps(parts), ...LANE_DEFAULTS, ...board.size, threadCardKeys: threadCards, threadHue: thread.hue} as never) : cards(selected)),
                h(component, {...subject.bindings.value, thread, chapters: parts.data.chapters, cardsByChapter: parts.data.cards, scrollEl: board.element.value, selectedCardKey: selected, measureKey: `${props.scene}:${String(board.size.viewW)}`, "data-lab-subject": ""}),
            ]);
        },
    });
}

/** 泳道那些“现在什么都没选、没拖、没改名”的取值；场景登记也从这里起。 */
export const LANE_DEFAULTS = {
    hasAnyTier1: true, sel: null, selectedChapterId: null, kbdMode: false, canvasTabStop: null, dragActive: false, dragTargetChapterId: null, dragTargetPovId: null,
    renaming: null, renameText: "", lanesExpandedAll: false, activePovFocusId: null, pinnedPovId: null, editingPovId: null, threadHue: null,
};
