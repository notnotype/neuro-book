/**
 * 时间轴的夹具：页面与各部件都从 `useTimelineDesk` 拿数据，这里照页面的做法用样本建一份，场景 id 决定先选中谁、开着哪一处。写入一律
 * 被拒，能看到拒绝的原因。
 */
import {computed, defineComponent, h, onUnmounted, reactive, ref, shallowRef, watch} from "vue";
import type {Component, VNodeChild} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import type {CanonReads, WorldConnection} from "nbook/plugins/canon/shared/reads";

import {newTimelineState} from "../pages";
import type {TimelinePageState} from "../pages";
import {usePlotText} from "../text";
import {useTimelineDesk} from "../timeline/desk";
import type {TimelineDesk} from "../timeline/desk";
import {REWIND_LINE, sampleBeatsStore, sampleReads} from "./beat-sample";
import type {BeatSampleKind} from "./beat-sample";
import {providePlotText} from "./plot-text";
import {timelineClient} from "./timeline-sample";

/** 沈砚身上回溯时可以带走的两样，回溯窗口里列出来。 */
const FIELDS = {declarations: {"nbook.plot": [{id: "memory", label: "记得的事", carry: true}, {id: "wound", label: "身上的伤", carry: false}]}};

function sampleWorld(kind: BeatSampleKind, connection: WorldConnection, blocked: CanonReads["writeBlocked"]["value"]) {
    const {reads} = sampleReads(connection, blocked, {
        lineOptions: computed(() => [{id: MAIN_LINE, name: "", depth: 0}, {id: REWIND_LINE, name: "", depth: 1}]) as unknown as CanonReads["lineOptions"],
        useRead: (() => computed(() => ({data: FIELDS, error: null, loading: false, stale: false}))) as unknown as CanonReads["useRead"],
        CalendarEditor: undefined as never,
    });
    const client = timelineClient(kind);
    const store = sampleBeatsStore(kind, reads, client);
    onUnmounted(() => store.dispose());
    return {reads, client, store};
}

export interface TimelineSceneSetup {
    readonly kind?: BeatSampleKind;
    readonly line?: string;
    readonly state?: Partial<TimelinePageState>;
    readonly select?: string;
    /** 画面读到以后做一次：开窗口、开对账。 */
    readonly ready?: (desk: TimelineDesk) => void;
}

/** 部件的夹具：`draw` 拿到建好、读完的 `desk`。 */
export function timelinePart(draw: (desk: TimelineDesk, scene: string) => VNodeChild, setups: Readonly<Record<string, TimelineSceneSetup>>, box: Readonly<Record<string, string>> = {}): Component {
    return defineComponent({
        name: "TimelinePartFixture",
        props: {scene: {type: String, required: true}},
        setup(props) {
            providePlotText(props.scene);
            const setup = setups[props.scene.replace(/-english$/u, "")] ?? {};
            const {reads, client, store} = sampleWorld(setup.kind ?? "sample", "online", null);
            if (setup.line !== undefined) reads.setLine(setup.line);
            const state = reactive({...newTimelineState(), ...setup.state}) as TimelinePageState;
            const desk = useTimelineDesk({reads, client, store, state, text: usePlotText(), readonlyReason: computed(() => null)});
            void store.ensureLoaded();
            const stop = watch(desk.frame, (frame) => {
                if (frame === null) return;
                queueMicrotask(() => stop());
                if (setup.select !== undefined) desk.select(setup.select, {side: false});
                setup.ready?.(desk);
            }, {immediate: true});
            // 颜色变量由页面的根给，部件单独看时用同一个类
            return () => h("div", {class: "tl-lab", style: {width: "100%", height: "100%", containerType: "inline-size", containerName: "timeline", ...VARS, ...box}}, desk.frame.value === null ? [] : [draw(desk, props.scene)]);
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
            if (scene === "rewind" || scene === "hours") reads.setLine(REWIND_LINE);
            const state = reactive({...newTimelineState(), ...(scene === "month" ? {scale: "month" as const} : scene === "ages" ? {people: ["wu", "shen"]} : scene === "hours" ? {scale: "hour" as const} : {})});
            const given = {reads, client, beatsStore: store, state, jumps: {}, activeDocument: ref(""), ask: shallowRef(null)};
            return () => h(page, {...given, "data-lab-subject": "", class: "h-full w-full"});
        },
    });
}
