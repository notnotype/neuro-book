/**
 * 从样本算出各零件要的派生数据：和 `StoryBeatNet.vue`、`StoryBeatArrange.vue` 走同一批模型函数、同样的次序，零件在场景里拿到的
 * 就是产品会给的东西。带 `Map`、`Set`、函数，写不成场景的 JSON 输入，由夹具当运行期属性补上。
 */
import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import {
    allocateBeatLanes,
    buildArrangeDecor,
    computeCardLifecycles,
    computeContinuations,
    computePovSummaries,
    computeSceneUntold,
    firstTagHueOf,
    tagNamesOf,
    packBeatRailTracks,
} from "../beats/story-beat-arrange-model";
import {computeBeatLayout} from "../beats/story-beat-elk";
import {buildFindIndex} from "../beats/story-beat-find";
import {beatRulerSegments, buildBeatGraph} from "../beats/story-beat-graph";
import type {BeatDirection} from "../beats/story-beat-graph";
import {buildBeatIndex, buildWorldView, computeBeatChecks, solveBeatTimes} from "../beats/story-beat-model";
import type {Beat, BeatIndex, BeatState, BeatTimes} from "../beats/story-beat-model";
import {railBase} from "../beats/story-beat-rail";
import {buildArrange} from "../beats/story-beat-telling";
import type {TellCard} from "../beats/story-beat-telling";
import type {PoolRowInfo} from "../components/beats/StoryBeatArrangeSide.vue";
import {sampleBeatsStore} from "./beat-sample";

/** 样本投影出的拍；读不出来说明样本与真实的读取合同对不上，直接抛，不画一个空场景蒙混过去。 */
async function sampleState(kind: "sample" | "empty", line: string): Promise<BeatState> {
    const store = sampleBeatsStore(kind);
    try {
        const loaded = await store.ensureLoaded();
        const state = store.beatState(line);
        if (!loaded.ok || state === null) throw new Error(`剧情样本读不出来：${JSON.stringify(loaded)}`);
        return state;
    } finally {
        store.dispose();
    }
}

export async function loadBeatParts(kind: "sample" | "empty" = "sample", line: string = MAIN_LINE) {
    const state = await sampleState(kind, line);
    const idx = buildBeatIndex(state);
    const view = buildWorldView(idx, line);
    const times = solveBeatTimes(idx, view);
    const checks = computeBeatChecks(idx, view, times);
    const timesByWorld = new Map<string, BeatTimes>([[line, times]]);
    /** 拍所在的那条线上的时间；同 `StoryBeatArrange.vue` 的 `timeOf`。 */
    const timeOf = (index: BeatIndex, beat: Beat): string | null => {
        if (beat.when.length === 0) return null;
        const solved = timesByWorld.get(beat.worldId) ?? solveBeatTimes(index, buildWorldView(index, beat.worldId));
        timesByWorld.set(beat.worldId, solved);
        return solved.byBeat.get(beat.id)?.label ?? null;
    };
    const data = buildArrange(idx);
    const lanes = allocateBeatLanes(idx, data);
    const poolInfo = (beat: Beat): PoolRowInfo => ({
        meta: [beat.sceneId === undefined ? "" : idx.sceneById.get(beat.sceneId)?.title ?? "", timeOf(idx, beat) ?? "", beat.certainty === "idea" ? "设想" : ""].filter(Boolean).join(" · ") || (beat.at === null ? "" : "没归场"),
        idea: beat.certainty === "idea",
        unplaced: beat.at === null,
        tagHue: firstTagHueOf(idx, beat.tags),
        tagNames: tagNamesOf(idx, beat.tags),
    });
    return {
        state, idx, view, times, checks, data, lanes, poolInfo,
        findIndex: buildFindIndex(idx, view, times, checks),
        decor: buildArrangeDecor(idx, data, timeOf),
        lifecycles: computeCardLifecycles(lanes),
        continuations: computeContinuations(idx, data),
        sceneUntold: computeSceneUntold(data),
        packing: packBeatRailTracks(lanes.columns, null),
        povs: computePovSummaries(idx, data),
        chapterCounts: new Map(data.chapters.map((chapter) => [chapter.id, (data.cards.get(chapter.id) ?? []).reduce((count, card) => count + card.rows.length, 0)] as const)),
    };
}

export type BeatParts = Awaited<ReturnType<typeof loadBeatParts>>;

/** 讲述所在的那张卡；样本改了 id 时在这里报出来，不画别的卡。 */
export function cardOf(parts: BeatParts, tellingId: string): TellCard {
    const card = parts.data.cardOf.get(tellingId);
    if (card === undefined) throw new Error(`剧情样本里没有讲述 ${tellingId}`);
    return card;
}

/** 全书轨要排过版才知道每一拍在哪：跑一遍真的 elkjs 排版。 */
export async function loadRailBase(direction: BeatDirection) {
    const parts = await loadBeatParts();
    const spec = buildBeatGraph(parts.idx, parts.view);
    const {layout} = await computeBeatLayout(`lab:rail:${direction}`, spec, direction);
    const base = railBase(parts.idx, parts.view, layout, parts.times, beatRulerSegments(parts.idx, layout.spec.columns, parts.times), parts.findIndex.problemsOf, parts.findIndex.anchor);
    return {parts, base};
}
