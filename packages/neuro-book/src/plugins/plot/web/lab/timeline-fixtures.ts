/**
 * 时间轴的夹具：页面与各部件都从 `useTimelineDesk` 拿数据，这里照页面的做法用样本建一份，场景 id 决定先选中谁、开着哪一处。写入一律
 * 被拒，能看到拒绝的原因。
 */
import {computed, defineComponent, h, onBeforeUnmount, onMounted, onUnmounted, reactive, ref, shallowRef, watch} from "vue";
import type {Component, VNodeChild} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import type {CanonReads, WorldConnection} from "nbook/plugins/canon/shared/reads";

import {newTimelineState} from "../pages";
import type {TimelinePageState} from "../pages";
import {useTimelineDesk} from "../timeline/desk";
import type {ForkTarget, TimelineDesk} from "../timeline/desk";
import type {TimelineAsk} from "../timeline/jumps";
import {REWIND_LINE, SAMPLE_CALENDAR_ANSWER, sampleBeatsStore, sampleReads} from "./beat-sample";
import type {BeatSampleKind} from "./beat-sample";
import {providePlotText} from "./plot-text";
import {BRANCH_LINE, timelineClient} from "./timeline-sample";

/** 角色在回溯时可带走的状态项声明，回溯窗口里列出来。 */
const FIELDS = {
    declarations: {
        "nbook.plot": [
            {id: "memory", label: "记得的事", carry: true},
            {id: "ledger", label: "知情账本", carry: true},
            {id: "watch", label: "旧怀表", carry: false},
            {id: "wound", label: "身上的伤", carry: false},
        ],
    },
};

function sampleWorld(kind: BeatSampleKind, connection: WorldConnection, blocked: CanonReads["writeBlocked"]["value"], noDayOne = false) {
    const timeAnswer = noDayOne ? {...SAMPLE_CALENDAR_ANSWER, dayOne: undefined} : SAMPLE_CALENDAR_ANSWER;
    const {reads} = sampleReads(connection, blocked, {
        lineOptions: computed(() => [{id: MAIN_LINE, name: "", depth: 0}, {id: REWIND_LINE, name: "", depth: 1}, {id: BRANCH_LINE, name: "", depth: 1}]) as unknown as CanonReads["lineOptions"],
        useRead: ((method: string, input: () => unknown) => {
            if (method === "time") {
                return computed(() =>
                    connection === "no-project" || input() === null
                        ? null
                        : {data: {version: 1, textDigest: "lab", inputDigest: "lab", answer: timeAnswer}, error: null, loading: false, stale: false},
                );
            }
            return computed(() => ({data: FIELDS, error: null, loading: false, stale: false}));
        }) as unknown as CanonReads["useRead"],
        CalendarEditor: undefined as never,
    });
    const baseClient = timelineClient(kind);
    const client = noDayOne
        ? {...baseClient, canonRead: (method: string, input: unknown) => (method === "time" ? Promise.resolve({ok: true as const, value: {version: 1, textDigest: "lab", inputDigest: "lab", answer: timeAnswer} as never}) : baseClient.canonRead(method as never, input as never))}
        : baseClient;
    const store = sampleBeatsStore(kind, reads, client);
    onUnmounted(() => store.dispose());
    return {reads, client, store};
}

export interface TimelineSceneSetup {
    readonly kind?: BeatSampleKind;
    readonly line?: string;
    readonly state?: Partial<TimelinePageState>;
    readonly select?: string;
    readonly noDayOne?: boolean;
    /** 画面读到以后做一次：开窗口、开对账。 */
    readonly ready?: (desk: TimelineDesk) => void;
}

/** 部件的夹具：`draw` 拿到建好、读完的 `desk` 与当前容器实测宽度。 */
export function timelinePart(draw: (desk: TimelineDesk, scene: string, width: number) => VNodeChild, setups: Readonly<Record<string, TimelineSceneSetup>>, box: Readonly<Record<string, string>> = {}): Component {
    return defineComponent({
        name: "TimelinePartFixture",
        props: {scene: {type: String, required: true}},
        setup(props) {
            const text = providePlotText(props.scene);
            const setup = setups[props.scene.replace(/-english$/u, "")] ?? {};
            const {reads, client, store} = sampleWorld(setup.kind ?? "sample", "online", null, setup.noDayOne === true);
            if (setup.line !== undefined) reads.setLine(setup.line);
            const state = reactive({...newTimelineState(), ...setup.state}) as TimelinePageState;
            const desk = useTimelineDesk({reads, client, store, state, text, readonlyReason: computed(() => null)});
            const rootEl = ref<HTMLElement | null>(null);
            const boxWidth = ref(1000);
            let resizeObserver: ResizeObserver | null = null;
            onMounted(() => {
                const el = rootEl.value;
                if (!el || typeof ResizeObserver === "undefined") return;
                const syncWidth = (): void => {
                    if (el.clientWidth > 0) boxWidth.value = el.clientWidth;
                };
                syncWidth();
                resizeObserver = new ResizeObserver(syncWidth);
                resizeObserver.observe(el);
            });
            onBeforeUnmount(() => resizeObserver?.disconnect());
            void store.ensureLoaded();
            const stop = watch(desk.frame, (frame) => {
                if (frame === null) return;
                queueMicrotask(() => stop());
                if (setup.select !== undefined) desk.select(setup.select, {side: false});
                setup.ready?.(desk);
            }, {immediate: true});
            // 颜色变量由页面的根给，部件单独看时用同一个类
            return () => h("div", {ref: rootEl, class: "tl-lab", style: {width: "100%", height: "100%", containerType: "inline-size", containerName: "timeline", ...VARS, ...box}}, desk.frame.value === null ? [] : [draw(desk, props.scene, boxWidth.value)]);
        },
    });
}
/** 与 `TimelinePage.vue` 根上声明的同一组。 */
const VARS = {
    "--tl-ink": "color-mix(in srgb, var(--accent-main) 62%, var(--text-main))",
    "--tl-paper": "var(--bg-panel)",
    "--tl-line": "var(--border-color)",
    "--tl-hatch": "repeating-linear-gradient(135deg, color-mix(in srgb, var(--accent-main) 34%, transparent) 0 1px, transparent 1px 5px)",
    "--tl-hatch-ink": "repeating-linear-gradient(135deg, color-mix(in srgb, var(--accent-main) 58%, transparent) 0 1.5px, transparent 1.5px 5px)",
    "--tl-back": "var(--accent-text)",
} as const;

export const openProblem = (kind: string) => (desk: TimelineDesk): void => {
    const item = desk.problems.value.find((one) => one.kind === kind);
    if (item !== undefined) desk.showProblem(item);
};

export const FORK_PRESETS: Readonly<Record<string, ForkTarget>> = {
    rollback: {
        kind: "create",
        cut: "b-chart",
        trigger: "b-name",
        seed: {
            name: "重来的那一晚",
            type: "rollback",
            who: "shen",
            back: {min: 2, max: 2, unit: "day"},
            copied: ["b-date"],
        },
    },
    branch: {
        kind: "create",
        cut: "b-chart",
        trigger: null,
        seed: {
            name: "码头另择他途",
            type: "branch",
            copied: ["b-date"],
        },
    },
    dream: {
        kind: "create",
        cut: "b-clock",
        trigger: null,
        seed: {
            name: "三点零七分的雾梦",
            type: "dream",
        },
    },
    if: {
        kind: "create",
        cut: "b-warn",
        trigger: null,
        seed: {
            name: "如果沈砚听劝停手",
            type: "if",
            copied: ["b-date", "b-tide"],
        },
    },
    edit: {kind: "edit", line: REWIND_LINE},
    "edit-branch": {kind: "edit", line: BRANCH_LINE},
};

const PAGE_FORK_SCENES: Readonly<Record<string, {readonly line?: string; readonly ask: TimelineAsk}>> = {
    "fork-rollback": {ask: {beat: "b-chart", rail: true, fork: FORK_PRESETS.rollback!}},
    "fork-if": {ask: {beat: "b-warn", rail: true, fork: FORK_PRESETS.if!}},
    "fork-dream": {ask: {beat: "b-clock", rail: true, fork: FORK_PRESETS.dream!}},
    "fork-branch-edit": {line: BRANCH_LINE, ask: {beat: "b-branch-1", rail: true, fork: FORK_PRESETS["edit-branch"]!}},
};

/** 整页。 */
export function timelinePage(page: Component): Component {
    return defineComponent({
        name: "TimelinePageFixture",
        props: {scene: {type: String, required: true}},
        setup(props) {
            providePlotText(props.scene);
            const scene = props.scene.replace(/-english$/u, "");
            const kind: BeatSampleKind = scene === "empty" || scene === "failed" ? scene : scene === "loading" ? "pending" : "sample";
            const {reads, client, store} = sampleWorld(kind, scene === "no-project" ? "no-project" : scene === "offline" ? "ended" : "online", null);
            const forkScene = PAGE_FORK_SCENES[scene];
            if (scene === "rewind" || scene === "hours") reads.setLine(REWIND_LINE);
            else if (forkScene?.line !== undefined) reads.setLine(forkScene.line);
            const state = reactive({...newTimelineState(), ...(scene === "month" ? {scale: "month" as const} : scene === "ages" ? {people: ["wu", "shen"]} : scene === "hours" ? {scale: "hour" as const} : {})});
            const given = {reads, client, beatsStore: store, state, jumps: {}, activeDocument: ref(""), ask: shallowRef<TimelineAsk | null>(forkScene?.ask ?? null)};
            return () => h(page, {...given, "data-lab-subject": "", class: "h-full w-full"});
        },
    });
}
