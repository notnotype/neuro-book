/**
 * 章节编排视图的派生数据与增量预览（w00039 t54 第十段之二）。
 *
 * 与 `story-beat-telling.ts` 分工：`story-beat-telling.ts` 是与因果网共用的讲述/章/卷模型与写入；本文件只管章节编排界面
 * 自己要算的几样东西：跨章续讲、每场没讲的拍、章头世界线去重、卡/行装饰（含整卡补叙 vs 单行补叙）、底部因果浮条、视角概览，
 * 以及拖动时的增量预览（只重算动到的几章并复用每条世界线的先后表，长书拖动不卡）。
 */
import {
    buildBeatIndex,
    buildWorldView,
    compareBeatAt,
    isBeatVisibleIn,
    shownTagsOf,
    simultaneousGroups,
    tellingsOf,
    type Beat,
    type BeatIndex,
    type BeatPerspective,
    type BeatState,
    type Telling,
} from "./story-beat-model";
import {
    buildArrange,
    cardsOfChapter,
    chapterTellings,
    elsewhereLabel,
    otherTellings,
    type ArrangeData,
    type FlashbackInfo,
    type TellCard,
} from "./story-beat-telling";
import {bt} from "./beat-text";

// ---------------------------------------------------------------------------
// 跨章续讲：上一章末卡与这一章首卡同一场、同一视角，只从讲述推出、不存数据
// ---------------------------------------------------------------------------

export interface CrossChapterLink {
    /** 对端章 id、显示名与短名。 */
    readonly chapterId: string;
    readonly label: string;
    readonly shortLabel: string;
    readonly chapterTitle: string;
    /** 同一场戏的场名。 */
    readonly sceneTitle: string;
    /** 对端那一张卡里相邻的那一次讲述 id（点细条跳过去选中它）。 */
    readonly targetTellingId: string;
}

export interface CrossChapterMap {
    /** 本章首卡 key -> 上一章末卡（顶边画“接第 N 章”）。 */
    readonly prevByCardKey: ReadonlyMap<string, CrossChapterLink>;
    /** 上章末卡 key -> 下一章首卡（底边画“续第 N+1 章”）。 */
    readonly nextByCardKey: ReadonlyMap<string, CrossChapterLink>;
}

/**
 * 找出全书所有“一场接着讲到下一章”的成对卡片：只在相邻两章（跳过中间的空章不算接着讲）的末卡与首卡同一场、同一视角时成对。
 * 没归场的单拍卡（sceneId 为 null）不跨章续讲。
 */
export function computeContinuations(idx: BeatIndex, data: ArrangeData): CrossChapterMap {
    const prevByCardKey = new Map<string, CrossChapterLink>();
    const nextByCardKey = new Map<string, CrossChapterLink>();
    const chapters = data.chapters;
    for (let i = 1; i < chapters.length; i += 1) {
        const prevCh = chapters[i - 1]!;
        const curCh = chapters[i]!;
        const prevCards = data.cards.get(prevCh.id) ?? [];
        const curCards = data.cards.get(curCh.id) ?? [];
        const prevLast = prevCards.at(-1);
        const curFirst = curCards[0];
        if (!prevLast || !curFirst) continue;
        if (!prevLast.sceneId || prevLast.sceneId !== curFirst.sceneId) continue;
        if (prevLast.perspectiveId !== curFirst.perspectiveId) continue;
        const sceneTitle = idx.sceneById.get(prevLast.sceneId)?.title ?? "";
        const prevTail = prevLast.rows.at(-1);
        const curHead = curFirst.rows[0];
        if (!prevTail || !curHead) continue;
        prevByCardKey.set(curFirst.key, {
            chapterId: prevCh.id,
            label: prevCh.label,
            shortLabel: prevCh.shortLabel,
            chapterTitle: prevCh.title,
            sceneTitle,
            targetTellingId: prevTail.telling.id,
        });
        nextByCardKey.set(prevLast.key, {
            chapterId: curCh.id,
            label: curCh.label,
            shortLabel: curCh.shortLabel,
            chapterTitle: curCh.title,
            sceneTitle,
            targetTellingId: curHead.telling.id,
        });
    }
    return {prevByCardKey, nextByCardKey};
}

// ---------------------------------------------------------------------------
// 每场戏还没讲的拍：卡底“本场另有 N 拍没讲 · 展开”用
// ---------------------------------------------------------------------------

/** 按场归类还没讲的拍（保留 `data.untold` 里的先后顺序）；没归场的不进此表。 */
export function computeSceneUntold(data: ArrangeData): ReadonlyMap<string, readonly Beat[]> {
    const out = new Map<string, Beat[]>();
    for (const b of data.untold) {
        if (!b.sceneId) continue;
        const list = out.get(b.sceneId);
        if (list) list.push(b);
        else out.set(b.sceneId, [b]);
    }
    return out;
}

// ---------------------------------------------------------------------------
// 章头世界线去重 + 卡片与行装饰
// ---------------------------------------------------------------------------

export interface ChapterWorldInfo {
    readonly worldId: string;
    readonly worldName: string;
    /** 书里两条以上世界线时，只在第一章或和上一章不同时在章头标出来。 */
    readonly showOnHead: boolean;
}

/** 同一章里同名的几张归场卡中的第几张；`sameScene` 是它们都属于同一场戏（被别的段落隔开讲），否则是几场戏重名。 */
export interface CardPart {
    readonly at: number;
    readonly of: number;
    readonly sameScene: boolean;
}

export interface CardDecor {
    readonly title: string;
    /** 本章只有一张叫这个名字的卡时为 null。 */
    readonly part: CardPart | null;
    readonly place: string;
    readonly pov: string;
    readonly povHue: string | null;
    /** 本卡第一条带标签拍的颜色（多视角收起态卡头的圆点用）。 */
    readonly tagHue: string | null;
    /** 只在本卡世界线与章头不同时有值（归场卡标在卡头；没归场的单拍卡挪到行小字里标）。 */
    readonly world: string;
    /** 整张归场卡里每一行都是补叙时标在卡头；单行补叙留给行自己标。 */
    readonly allFlashback: boolean;
    readonly flashbackText: string;
}

export interface RowDecor {
    readonly idea: boolean;
    /** 这一拍在本章讲了不止一次时，这是第几次、一共几次。 */
    readonly retold: {readonly at: number; readonly of: number} | null;
    readonly time: string | null;
    readonly tagHue: string | null;
    /** 非整卡补叙（或没归场单拍卡）时在行上标琥珀色补叙。 */
    readonly flashback: boolean;
    readonly flashbackText: string;
    /** 没归场的单拍卡（无卡头）或场内异线拍要在行上标世界线时有值。 */
    readonly world: string;
    readonly elsewhere: string;
    readonly elsewhereTitle: string;
    readonly others: readonly Telling[];
    readonly hasMeta: boolean;
}

export interface ArrangeDecor {
    readonly chapterWorlds: ReadonlyMap<string, ChapterWorldInfo>;
    readonly cards: ReadonlyMap<string, CardDecor>;
    readonly rows: ReadonlyMap<string, RowDecor>;
}

/** 格式化补叙提示：说明哪一章先讲过了先后在它后面的哪一拍。 */
export function formatFlashbackText(idx: BeatIndex, data: ArrangeData, fb: FlashbackInfo): string {
    const laterT = data.tellingById.get(fb.laterTellingId);
    const laterCh = laterT ? idx.chapterById.get(laterT.chapterId)?.label : undefined;
    const laterBeat = idx.beatById.get(fb.laterBeatId)?.text ?? "";
    return bt("toldLateAlreadyToldWhichComes", {laterCh: laterCh ?? bt("anEarlierChapter"), laterBeat});
}

/**
 * 算出各章的世界线归属：只在书里两条以上世界线时生效；章头只在全书第一章或与前一非空章世界线不同时印出世界线小标，
 * 同一条线上连着讲几十章时不每章重复印。
 */
export function computeChapterWorlds(idx: BeatIndex, data: ArrangeData): ReadonlyMap<string, ChapterWorldInfo> {
    const out = new Map<string, ChapterWorldInfo>();
    if (data.worldCount < 2) return out;
    let prevWorldId: string | null = null;
    for (const ch of data.chapters) {
        const cards = data.cards.get(ch.id) ?? [];
        const first = cards[0]?.rows[0];
        if (!first) continue;
        const wid = first.beat.worldId;
        const wname = idx.worldById.get(wid)?.name ?? "";
        const showOnHead = prevWorldId === null || wid !== prevWorldId;
        out.set(ch.id, {worldId: wid, worldName: wname, showOnHead});
        prevWorldId = wid;
    }
    return out;
}

// ---------------------------------------------------------------------------
// 标签色槽：卡片的标签圆点、顶栏穿线选择器与穿线覆盖层共用同一套解析
// ---------------------------------------------------------------------------

const TAG_HUE_SLOTS = [
    "oklch(0.55 0.13 250)",
    "oklch(0.56 0.14 35)",
    "oklch(0.54 0.11 160)",
    "oklch(0.55 0.12 300)",
    "oklch(0.58 0.12 75)",
    "oklch(0.53 0.10 205)",
    "oklch(0.55 0.10 125)",
    "oklch(0.54 0.12 350)",
] as const;

/** 取单个标签的展示色：优先标签自带色，缺失时按声明序或标签 id 稳定落到色槽。 */
export function resolveTagHue(idx: BeatIndex, tagId: string): string {
    const tag = idx.tagById.get(tagId);
    if (tag?.hue) return tag.hue;
    const pos = idx.state.tags.findIndex((t) => t.id === tagId);
    if (pos >= 0) return TAG_HUE_SLOTS[pos % TAG_HUE_SLOTS.length]!;
    let hash = 0;
    for (let i = 0; i < tagId.length; i += 1) hash = (hash * 31 + tagId.charCodeAt(i)) | 0;
    return TAG_HUE_SLOTS[Math.abs(hash) % TAG_HUE_SLOTS.length]!;
}

/** 一拍的圆点颜色：第一个没隐藏的标签的；没有时返回 null。 */
export function firstTagHueOf(idx: BeatIndex, tags: readonly string[]): string | null {
    const first = shownTagsOf(idx, tags)[0];
    return first === undefined ? null : resolveTagHue(idx, first.id);
}

/** 一拍没隐藏的标签的名字，按标注次序用“、”连着；没有时返回空串。 */
export function tagNamesOf(idx: BeatIndex, tags: readonly string[]): string {
    return shownTagsOf(idx, tags).map((tag) => tag.name).join(bt("text3"));
}

export function buildArrangeDecor(idx: BeatIndex, data: ArrangeData, timeOf: (i: BeatIndex, b: Beat) => string | null): ArrangeDecor {
    const chapterWorlds = computeChapterWorlds(idx, data);
    const cards = new Map<string, CardDecor>();
    const rows = new Map<string, RowDecor>();

    for (const ch of data.chapters) {
        const chWorldId = chapterWorlds.get(ch.id)?.worldId ?? null;
        const namesakes = new Map<string, TellCard[]>();
        const tellsOf = new Map<string, string[]>();
        for (const card of data.cards.get(ch.id) ?? []) {
            const name = card.sceneId === null ? "" : (idx.sceneById.get(card.sceneId)?.title ?? "");
            if (name !== "") namesakes.set(name, [...(namesakes.get(name) ?? []), card]);
            for (const row of card.rows) tellsOf.set(row.beat.id, [...(tellsOf.get(row.beat.id) ?? []), row.telling.id]);
        }
        for (const card of data.cards.get(ch.id) ?? []) {
            const firstBeat = card.rows[0]?.beat;
            if (!firstBeat) continue;
            const scene = card.sceneId ? idx.sceneById.get(card.sceneId) : undefined;
            const pov = card.perspectiveId ? idx.perspectiveById.get(card.perspectiveId) : undefined;
            const title = scene?.title ?? "";
            const place = scene?.place && scene.place !== title && scene.place !== pov?.name ? scene.place : "";
            const cardWorld = data.worldCount >= 2 && firstBeat.worldId !== chWorldId ? (idx.worldById.get(firstBeat.worldId)?.name ?? "") : "";

            // 归场卡里所有行都是补叙 -> 标在卡头；单拍没归场卡无卡头，或卡里只有部分行是补叙 -> 标在对应行上
            const allFlashback = card.sceneId !== null && card.rows.length > 0 && card.rows.every((r) => data.flashback.has(r.telling.id));
            const firstFb = allFlashback ? data.flashback.get(card.rows[0]!.telling.id) : undefined;
            const hues = card.rows.map((r) => firstTagHueOf(idx, r.beat.tags));
            const cardTagHue = hues.find((h) => h !== null) ?? null;
            const same = namesakes.get(title) ?? [];
            cards.set(card.key, {
                title,
                part: same.length > 1 ? {at: same.indexOf(card) + 1, of: same.length, sameScene: same.every((other) => other.sceneId === card.sceneId)} : null,
                place,
                pov: pov?.name ?? "",
                povHue: pov?.hue ?? null,
                tagHue: cardTagHue,
                world: card.sceneId !== null ? cardWorld : "",
                allFlashback,
                flashbackText: firstFb ? formatFlashbackText(idx, data, firstFb) : "",
            });

            for (let i = 0; i < card.rows.length; i += 1) {
                const r = card.rows[i]!;
                const tagHue = hues[i] ?? null;
                const fb = data.flashback.get(r.telling.id);
                const rowFlashback = Boolean(fb) && !allFlashback;
                const rowFlashbackText = rowFlashback && fb ? formatFlashbackText(idx, data, fb) : "";
                const others = otherTellings(idx, data, r.telling);
                const elsewhere = elsewhereLabel(idx, r.telling, others);
                const elsewhereTitle =
                    others.length > 0
                        ? bt("alsoToldInClickToScroll", {value: others
                              .map((t) => idx.chapterById.get(t.chapterId)?.label ?? "")
                              .filter(Boolean)
                              .join(bt("text3"))})
                        : "";
                const time = timeOf(idx, r.beat);
                const idea = r.beat.certainty === "idea";
                const rowWorld = card.sceneId === null ? cardWorld : data.worldCount >= 2 && r.beat.worldId !== firstBeat.worldId ? (idx.worldById.get(r.beat.worldId)?.name ?? "") : "";
                const tells = tellsOf.get(r.beat.id) ?? [];
                const retold = tells.length > 1 ? {at: tells.indexOf(r.telling.id) + 1, of: tells.length} : null;
                const hasMeta = retold !== null || rowFlashback || Boolean(rowWorld) || idea || Boolean(time) || Boolean(elsewhere);
                rows.set(r.telling.id, {
                    idea,
                    retold,
                    time,
                    tagHue,
                    flashback: rowFlashback,
                    flashbackText: rowFlashbackText,
                    world: rowWorld,
                    elsewhere,
                    elsewhereTitle,
                    others,
                    hasMeta,
                });
            }
        }
    }

    return {chapterWorlds, cards, rows};
}

// ---------------------------------------------------------------------------
// 底部因果浮条：选中一拍的前因与后果（讲过的标章号、没讲的画虚线去侧栏）
// ---------------------------------------------------------------------------

export interface CausalDockItem {
    readonly beatId: string;
    readonly text: string;
    readonly note?: string;
    readonly crossWorld: boolean;
    readonly worldName: string;
    readonly told: boolean;
    readonly tellingId: string | null;
    readonly chapterId: string | null;
    readonly chapterLabel: string;
    readonly chapterShortLabel: string;
    readonly chapterOrder: number | null;
}

export interface CausalDockData {
    readonly beatId: string;
    readonly text: string;
    readonly chapterLabel: string;
    readonly told: boolean;
    readonly causes: readonly CausalDockItem[];
    readonly effects: readonly CausalDockItem[];
}

interface ReverseCauseEdge {
    readonly effectId: string;
    readonly note?: string;
    readonly crossWorld: boolean;
}

let reverseCauseMemo: {readonly beats: BeatState["beats"]; readonly map: Map<string, ReverseCauseEdge[]>} | null = null;
function reverseCausesOf(beats: BeatState["beats"]): ReadonlyMap<string, readonly ReverseCauseEdge[]> {
    if (reverseCauseMemo && reverseCauseMemo.beats === beats) return reverseCauseMemo.map;
    const map = new Map<string, ReverseCauseEdge[]>();
    for (const b of beats) {
        for (const c of b.causes) {
            const list = map.get(c.beatId);
            const edge: ReverseCauseEdge = {effectId: b.id, note: c.note, crossWorld: Boolean(c.crossWorld)};
            if (list) list.push(edge);
            else map.set(c.beatId, [edge]);
        }
    }
    reverseCauseMemo = {beats, map};
    return map;
}

export function buildCausalDock(idx: BeatIndex, data: ArrangeData, beatId: string, activeTellingId: string | null): CausalDockData | null {
    const beat = idx.beatById.get(beatId);
    if (!beat) return null;
    const activeRead = activeTellingId ? (data.readIndex.get(activeTellingId) ?? null) : null;
    const activeTelling = activeTellingId ? data.tellingById.get(activeTellingId) : undefined;
    const activeCh = activeTelling ? idx.chapterById.get(activeTelling.chapterId) : undefined;

    const resolve = (targetId: string, note: string | undefined, crossWorld: boolean): CausalDockItem | null => {
        const b = idx.beatById.get(targetId);
        if (!b || !isBeatVisibleIn(idx, b, b.worldId)) return null;
        const ts = tellingsOf(idx, b.id).filter((t) => data.readIndex.has(t.id));
        const worldName = idx.worldById.get(b.worldId)?.name ?? "";
        if (ts.length > 0) {
            let chosen = ts[0]!;
            if (activeRead !== null && ts.length > 1) {
                let bestDist = Infinity;
                for (const t of ts) {
                    const d = Math.abs((data.readIndex.get(t.id) ?? 0) - activeRead);
                    if (d < bestDist) {
                        bestDist = d;
                        chosen = t;
                    }
                }
            }
            const ch = idx.chapterById.get(chosen.chapterId);
            return {
                beatId: b.id,
                text: b.text,
                note,
                crossWorld,
                worldName,
                told: true,
                tellingId: chosen.id,
                chapterId: ch?.id ?? chosen.chapterId,
                chapterLabel: ch?.label ?? "",
                chapterShortLabel: ch?.shortLabel ?? "",
                chapterOrder: ch?.order ?? null,
            };
        }
        return {
            beatId: b.id,
            text: b.text,
            note,
            crossWorld,
            worldName,
            told: false,
            tellingId: null,
            chapterId: null,
            chapterLabel: bt("untold"),
            chapterShortLabel: bt("untold"),
            chapterOrder: null,
        };
    };

    const seenCauses = new Set<string>();
    const rawCauses: {readonly beat: Beat; readonly item: CausalDockItem}[] = [];
    for (const c of beat.causes) {
        if (seenCauses.has(c.beatId)) continue;
        seenCauses.add(c.beatId);
        const item = resolve(c.beatId, c.note, Boolean(c.crossWorld));
        if (item) rawCauses.push({beat: idx.beatById.get(c.beatId)!, item});
    }
    rawCauses.sort((a, b) => compareBeatAt(a.beat, b.beat));

    const seenEffects = new Set<string>();
    const rawEffects: {readonly beat: Beat; readonly item: CausalDockItem}[] = [];
    for (const e of reverseCausesOf(idx.state.beats).get(beatId) ?? []) {
        if (seenEffects.has(e.effectId)) continue;
        seenEffects.add(e.effectId);
        const item = resolve(e.effectId, e.note, e.crossWorld);
        if (item) rawEffects.push({beat: idx.beatById.get(e.effectId)!, item});
    }
    rawEffects.sort((a, b) => compareBeatAt(a.beat, b.beat));

    return {
        beatId: beat.id,
        text: beat.text,
        chapterLabel: activeCh ? activeCh.label : bt("untold"),
        told: Boolean(activeCh),
        causes: rawCauses.map((x) => x.item),
        effects: rawEffects.map((x) => x.item),
    };
}

// ---------------------------------------------------------------------------
// 视角概览（侧栏“视角”区用）
// ---------------------------------------------------------------------------

export interface PovSummary {
    readonly perspective: BeatPerspective;
    readonly count: number;
    readonly firstOrder: number | null;
    readonly lastOrder: number | null;
    readonly firstTellingId: string | null;
    readonly firstChapterId: string | null;
    readonly spanText: string;
}

export function computePovSummaries(idx: BeatIndex, data: ArrangeData): PovSummary[] {
    const stats = new Map<string, {count: number; firstOrder: number; lastOrder: number; firstTellingId: string; firstChapterId: string}>();
    for (const ch of data.chapters) {
        for (const card of data.cards.get(ch.id) ?? []) {
            for (const r of card.rows) {
                const pid = r.telling.perspectiveId;
                if (!pid) continue;
                const s = stats.get(pid);
                if (!s) {
                    stats.set(pid, {count: 1, firstOrder: ch.order, lastOrder: ch.order, firstTellingId: r.telling.id, firstChapterId: ch.id});
                } else {
                    s.count += 1;
                    if (ch.order < s.firstOrder) {
                        s.firstOrder = ch.order;
                        s.firstTellingId = r.telling.id;
                        s.firstChapterId = ch.id;
                    }
                    if (ch.order > s.lastOrder) s.lastOrder = ch.order;
                }
            }
        }
    }
    return idx.state.perspectives
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((perspective) => {
            const s = stats.get(perspective.id);
            if (!s) {
                return {perspective, count: 0, firstOrder: null, lastOrder: null, firstTellingId: null, firstChapterId: null, spanText: bt("notIntroduced")};
            }
            const spanText = s.firstOrder === s.lastOrder ? bt("chTellings", {firstOrder: s.firstOrder, count: s.count}) : bt("chTellings2", {firstOrder: s.firstOrder, lastOrder: s.lastOrder, total: s.count});
            return {
                perspective,
                count: s.count,
                firstOrder: s.firstOrder,
                lastOrder: s.lastOrder,
                firstTellingId: s.firstTellingId,
                firstChapterId: s.firstChapterId,
                spanText,
            };
        });
}

// ---------------------------------------------------------------------------
// 拖动时的增量预览：复用每条世界线先后表，只重算动到的几章
// ---------------------------------------------------------------------------

interface WorldRankCache {
    readonly worldId: string;
    readonly byId: ReadonlyMap<string, Beat>;
    readonly rankOf: ReadonlyMap<string, number>;
}

type WorldRankInputs = readonly [BeatState["beats"], BeatState["scenes"], BeatState["worlds"], BeatState["decisions"]];
let worldRankMemo: {readonly inputs: WorldRankInputs; readonly worlds: readonly WorldRankCache[]} | null = null;

function cachedWorldRanks(idx: BeatIndex): readonly WorldRankCache[] {
    const st = idx.state;
    const inputs: WorldRankInputs = [st.beats, st.scenes, st.worlds, st.decisions];
    if (worldRankMemo && worldRankMemo.inputs.every((v, i) => v === inputs[i])) return worldRankMemo.worlds;
    const worlds: WorldRankCache[] = st.worlds.map((w) => {
        const view = buildWorldView(idx, w.id);
        const groups = simultaneousGroups(view);
        const rankOf = new Map<string, number>();
        for (const [id, b] of view.byId) {
            if (b.at === null) continue;
            const r = view.rank.get(groups.get(id) ?? id) ?? view.rank.get(id);
            if (r !== undefined) rankOf.set(id, r);
        }
        return {worldId: w.id, byId: view.byId, rankOf};
    });
    worldRankMemo = {inputs, worlds};
    return worlds;
}

/** 用缓存的每条世界线先后表跑一遍 LIS 补叙扫描（与 `story-beat-telling.ts` 同算法，但免去拖动时反复建 WorldView）。 */
function flashbacksFast(idx: BeatIndex, order: readonly Telling[]): Map<string, FlashbackInfo> {
    const out = new Map<string, FlashbackInfo>();
    for (const w of cachedWorldRanks(idx)) {
        const seq: {t: Telling; v: number}[] = [];
        for (const t of order) {
            const v = w.rankOf.get(t.beatId);
            if (v === undefined) continue;
            seq.push({t, v});
        }
        if (seq.length === 0) continue;
        const tails: number[] = [];
        const tailIdx: number[] = [];
        const parent = new Array<number>(seq.length).fill(-1);
        for (let i = 0; i < seq.length; i += 1) {
            const v = seq[i]!.v;
            let lo = 0;
            let hi = tails.length;
            while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (tails[mid]! <= v) lo = mid + 1;
                else hi = mid;
            }
            parent[i] = lo > 0 ? tailIdx[lo - 1]! : -1;
            tails[lo] = v;
            tailIdx[lo] = i;
        }
        const main = new Set<number>();
        for (let i = tailIdx[tails.length - 1]!; i >= 0; i = parent[i]!) main.add(i);
        let lastMain = -1;
        for (let i = 0; i < seq.length; i += 1) {
            if (main.has(i)) {
                lastMain = i;
                continue;
            }
            if (lastMain < 0 || seq[lastMain]!.v <= seq[i]!.v) continue;
            const id = seq[i]!.t.id;
            if (!out.has(id)) out.set(id, {worldId: w.worldId, laterTellingId: seq[lastMain]!.t.id, laterBeatId: seq[lastMain]!.t.beatId});
        }
    }
    return out;
}

/**
 * 拖动中算一份预览索引与预览 ArrangeData：
 * 只要拍、场、世界线、拍板、章、卷的数组引用没变（讲述挪/再讲/不讲、以及已排先后拍的讲进都是这样），
 * 就只重算 `touchedChapters` 那一两章的 `cardsOfChapter`，并复用缓存的世界线先后表扫补叙，
 * 霜钟录 200 章 1365 次讲述的拖动预览压在 1ms 内；若首次讲进没先后的拍改了 `beats`，自动退回完整计算。
 */
export function buildFastPreviewArrange(
    baseIdx: BeatIndex,
    baseData: ArrangeData,
    previewState: BeatState,
    touchedChapters: ReadonlySet<string>,
): {readonly idx: BeatIndex; readonly data: ArrangeData} {
    const st = baseIdx.state;
    const sameGraph =
        previewState.beats === st.beats &&
        previewState.scenes === st.scenes &&
        previewState.worlds === st.worlds &&
        previewState.decisions === st.decisions &&
        previewState.chapters === st.chapters &&
        previewState.volumes === st.volumes;

    if (!sameGraph) {
        const nextIdx = buildBeatIndex(previewState);
        return {idx: nextIdx, data: buildArrange(nextIdx)};
    }

    // 只按新 tellings 重建 tellingsByBeat，其余索引表与历法直接复用
    const tellingsByBeat = new Map<string, Telling[]>();
    for (const t of previewState.tellings) {
        const list = tellingsByBeat.get(t.beatId);
        if (list) list.push(t);
        else tellingsByBeat.set(t.beatId, [t]);
    }
    for (const list of tellingsByBeat.values()) {
        if (list.length > 1) {
            list.sort((a, b) => (baseIdx.chapterById.get(a.chapterId)?.order ?? 0) - (baseIdx.chapterById.get(b.chapterId)?.order ?? 0) || a.order - b.order);
        }
    }
    const nextIdx: BeatIndex = {...baseIdx, state: previewState, tellingsByBeat};

    const cards = new Map<string, readonly TellCard[]>(baseData.cards);
    for (const chId of touchedChapters) {
        if (!baseIdx.chapterById.has(chId)) continue;
        cards.set(chId, cardsOfChapter(nextIdx, chapterTellings(previewState, chId)));
    }

    const order: Telling[] = [];
    const cardOf = new Map<string, TellCard>();
    const tellingById = new Map<string, Telling>();
    const worlds = new Set<string>();
    for (const c of baseData.chapters) {
        for (const card of cards.get(c.id) ?? []) {
            for (const r of card.rows) {
                order.push(r.telling);
                cardOf.set(r.telling.id, card);
                tellingById.set(r.telling.id, r.telling);
                worlds.add(r.beat.worldId);
            }
        }
    }
    const readIndex = new Map<string, number>();
    for (let i = 0; i < order.length; i += 1) readIndex.set(order[i]!.id, i);

    const worldRank = new Map(previewState.worlds.map((w, i) => [w.id, i]));
    const untold = previewState.beats
        .filter((b) => tellingsOf(nextIdx, b.id).length === 0 && isBeatVisibleIn(nextIdx, b, b.worldId))
        .sort((a, b) => (worldRank.get(a.worldId) ?? 0) - (worldRank.get(b.worldId) ?? 0) || compareBeatAt(a, b));

    const nextData: ArrangeData = {
        groups: baseData.groups,
        chapters: baseData.chapters,
        cards,
        readIndex,
        tellingById,
        cardOf,
        flashback: flashbacksFast(nextIdx, order),
        worldCount: Math.max(worlds.size, previewState.worlds.length > 1 && worlds.size > 0 ? worlds.size : 0),
        untold,
    };
    return {idx: nextIdx, data: nextData};
}

// ---------------------------------------------------------------------------
// 多视角横道与纵向视角线：首次适配区间着色 + 细轨打包
// ---------------------------------------------------------------------------

/** 无视角（或书里还没有视角）时的合成占位视角，保证多视角视图里不丢卡。 */
export const UNSET_POV_ID = "";

export interface BeatPerspectiveSpan {
    readonly perspective: BeatPerspective;
    /** 视角生效起始章序（含显式 startChapterId 与首张卡取早）。 */
    readonly debutOrder: number;
    /** 视角退役章序（未退役为 +Infinity）。 */
    readonly retireOrder: number;
    readonly firstCardOrder: number | null;
    readonly lastCardOrder: number | null;
    readonly cardCount: number;
    readonly tellingCount: number;
    readonly firstCardKey: string | null;
    readonly lastCardKey: string | null;
    readonly firstTellingId: string | null;
    readonly globalSlot: number;
    readonly laneIndex: number;
    readonly isSynthetic: boolean;
}

export interface BeatLaneColumn {
    readonly laneIndex: number;
    readonly globalSlot: number;
    readonly occupants: readonly BeatPerspectiveSpan[];
    readonly headerSpan: BeatPerspectiveSpan;
    readonly headerStatus: "active" | "upcoming" | "retired";
}

export interface BeatLaneAllocation {
    readonly allSpans: readonly BeatPerspectiveSpan[];
    readonly spanById: ReadonlyMap<string, BeatPerspectiveSpan>;
    readonly columns: readonly BeatLaneColumn[];
    readonly laneByPovId: ReadonlyMap<string, number>;
    readonly totalCount: number;
}

/** 找出某条视角道在指定章序时活跃的视角；若该道复用，取覆盖该章的占道者。 */
export function activeBeatColumnOccupantAt(col: BeatLaneColumn, chapterOrder: number): BeatPerspectiveSpan | null {
    for (const sp of col.occupants) {
        if (sp.debutOrder <= chapterOrder && sp.retireOrder >= chapterOrder) return sp;
    }
    return null;
}

/** 按焦点章序决定一条（可能复用的）道在左侧行头里显示哪一个视角与状态。 */
export function resolveLaneHeaderAt(
    col: BeatLaneColumn,
    focusOrder: number,
): {readonly span: BeatPerspectiveSpan; readonly status: "active" | "upcoming" | "retired"} {
    const active = col.occupants.find((sp) => sp.debutOrder <= focusOrder && sp.retireOrder >= focusOrder);
    if (active) return {span: active, status: "active"};
    const upcoming = col.occupants.find((sp) => sp.debutOrder > focusOrder);
    if (upcoming) return {span: upcoming, status: "upcoming"};
    return {span: col.occupants[col.occupants.length - 1]!, status: "retired"};
}

/**
 * 为多视角横道与纵向视角线分配稳定的道位：
 * 1. 先按视角出场早晚做首次适配区间着色（退役后下一章起让出道位，长书几十个视角也能压成几条横道）；
 * 2. 再按道内最小视角 `order` 排好最终道序，使侧栏上移/下移视角时多视角横道与视角线顺序立即跟着走；
 * 3. 若存在未归入任何已登记视角的讲述卡（例如空视角的新书），追加一条合成“未设视角”道兜底。
 */
export function allocateBeatLanes(idx: BeatIndex, data: ArrangeData, focusOrder = 1): BeatLaneAllocation {
    const maxChapterOrder = data.chapters.reduce((m, c) => Math.max(m, c.order), 1);

    const stats = new Map<
        string,
        {
            firstOrd: number;
            lastOrd: number;
            cardCount: number;
            tellingCount: number;
            firstCardKey: string;
            lastCardKey: string;
            firstTellingId: string;
        }
    >();
    let hasUnassigned = false;

    for (const ch of data.chapters) {
        for (const card of data.cards.get(ch.id) ?? []) {
            const pid = card.perspectiveId && idx.perspectiveById.has(card.perspectiveId) ? card.perspectiveId : UNSET_POV_ID;
            if (pid === UNSET_POV_ID) hasUnassigned = true;
            const firstTellingId = card.rows[0]?.telling.id ?? "";
            const st = stats.get(pid);
            if (!st) {
                stats.set(pid, {
                    firstOrd: ch.order,
                    lastOrd: ch.order,
                    cardCount: 1,
                    tellingCount: card.rows.length,
                    firstCardKey: card.key,
                    lastCardKey: card.key,
                    firstTellingId,
                });
            } else {
                st.cardCount += 1;
                st.tellingCount += card.rows.length;
                if (ch.order < st.firstOrd) {
                    st.firstOrd = ch.order;
                    st.firstCardKey = card.key;
                    st.firstTellingId = firstTellingId;
                }
                if (ch.order >= st.lastOrd) {
                    st.lastOrd = ch.order;
                    st.lastCardKey = card.key;
                }
            }
        }
    }

    const basePerspectives: {readonly perspective: BeatPerspective; readonly isSynthetic: boolean}[] = idx.state.perspectives
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((perspective) => ({perspective, isSynthetic: false}));

    if (hasUnassigned) {
        basePerspectives.push({
            perspective: {id: UNSET_POV_ID, name: bt("noPov"), hue: "var(--text-muted)", order: 999999},
            isSynthetic: true,
        });
    }

    const raw = basePerspectives.map(({perspective: p, isSynthetic}) => {
        const st = stats.get(p.id);
        const rawStart = p.startChapterId ? (idx.chapterById.get(p.startChapterId)?.order ?? null) : null;
        const explicitStart = rawStart !== null && rawStart > 0 ? rawStart : null;
        const rawRetire = p.retiredChapterId ? (idx.chapterById.get(p.retiredChapterId)?.order ?? null) : null;
        const explicitRetire = rawRetire !== null && rawRetire > 0 ? rawRetire : null;

        const debutOrder =
            st && explicitStart !== null
                ? Math.min(st.firstOrd, explicitStart)
                : st
                  ? st.firstOrd
                  : (explicitStart ?? focusOrder);
        const retireOrder =
            explicitRetire !== null ? (st ? Math.max(explicitRetire, st.lastOrd) : explicitRetire) : Number.POSITIVE_INFINITY;
        const isPersistentMain = !isSynthetic && debutOrder <= 1 && explicitRetire === null;
        return {
            perspective: p,
            isSynthetic,
            debutOrder,
            retireOrder,
            firstCardOrder: st ? st.firstOrd : null,
            lastCardOrder: st ? st.lastOrd : null,
            cardCount: st ? st.cardCount : 0,
            tellingCount: st ? st.tellingCount : 0,
            firstCardKey: st?.firstCardKey ?? null,
            lastCardKey: st?.lastCardKey ?? null,
            firstTellingId: st?.firstTellingId ?? null,
            isPersistentMain,
        };
    });

    // 首次适配区间着色按出场先后扫，确保不重叠的退役视角充分复用同一条道
    const packOrder = [...raw].sort((a, b) => {
        if (a.isSynthetic !== b.isSynthetic) return a.isSynthetic ? 1 : -1;
        if (a.isPersistentMain !== b.isPersistentMain) return a.isPersistentMain ? -1 : 1;
        if (a.debutOrder !== b.debutOrder) return a.debutOrder - b.debutOrder;
        const aDur = (Number.isFinite(a.retireOrder) ? a.retireOrder : maxChapterOrder + 10) - a.debutOrder;
        const bDur = (Number.isFinite(b.retireOrder) ? b.retireOrder : maxChapterOrder + 10) - b.debutOrder;
        if (aDur !== bDur) return bDur - aDur;
        return a.perspective.order - b.perspective.order;
    });

    const slotFreeAfter: number[] = [];
    const slotBuckets: (typeof packOrder)[] = [];
    for (const item of packOrder) {
        let chosen = -1;
        if (!item.isSynthetic) {
            for (let k = 0; k < slotFreeAfter.length; k += 1) {
                if (slotFreeAfter[k]! < item.debutOrder) {
                    chosen = k;
                    break;
                }
            }
        }
        if (chosen === -1) {
            chosen = slotFreeAfter.length;
            slotFreeAfter.push(item.isSynthetic ? Number.POSITIVE_INFINITY : item.retireOrder);
            slotBuckets.push([item]);
        } else {
            slotFreeAfter[chosen] = item.retireOrder;
            slotBuckets[chosen]!.push(item);
        }
    }

    // 最终道序尊重用户在侧栏排定的视角 order（同一复用道取道内最小 order；合成道排最后）
    const orderedBuckets = slotBuckets
        .map((items, globalSlot) => {
            const minOrder = items.reduce((m, it) => Math.min(m, it.perspective.order), Infinity);
            const hasSynthetic = items.some((it) => it.isSynthetic);
            return {items, globalSlot, minOrder, hasSynthetic};
        })
        .sort((a, b) => {
            if (a.hasSynthetic !== b.hasSynthetic) return a.hasSynthetic ? 1 : -1;
            if (a.minOrder !== b.minOrder) return a.minOrder - b.minOrder;
            return a.globalSlot - b.globalSlot;
        });

    const allSpans: BeatPerspectiveSpan[] = [];
    const spanById = new Map<string, BeatPerspectiveSpan>();
    const laneByPovId = new Map<string, number>();
    const columns: BeatLaneColumn[] = [];

    orderedBuckets.forEach((bucket, laneIndex) => {
        const occupants: BeatPerspectiveSpan[] = bucket.items
            .slice()
            .sort((a, b) => a.debutOrder - b.debutOrder || a.perspective.order - b.perspective.order)
            .map((it) => {
                const span: BeatPerspectiveSpan = {
                    perspective: it.perspective,
                    debutOrder: it.debutOrder,
                    retireOrder: it.retireOrder,
                    firstCardOrder: it.firstCardOrder,
                    lastCardOrder: it.lastCardOrder,
                    cardCount: it.cardCount,
                    tellingCount: it.tellingCount,
                    firstCardKey: it.firstCardKey,
                    lastCardKey: it.lastCardKey,
                    firstTellingId: it.firstTellingId,
                    globalSlot: bucket.globalSlot,
                    laneIndex,
                    isSynthetic: it.isSynthetic,
                };
                allSpans.push(span);
                spanById.set(span.perspective.id, span);
                laneByPovId.set(span.perspective.id, laneIndex);
                return span;
            });

        const tempCol: BeatLaneColumn = {
            laneIndex,
            globalSlot: bucket.globalSlot,
            occupants,
            headerSpan: occupants[0]!,
            headerStatus: "active",
        };
        const resolved = resolveLaneHeaderAt(tempCol, focusOrder);
        columns.push({
            laneIndex,
            globalSlot: bucket.globalSlot,
            occupants,
            headerSpan: resolved.span,
            headerStatus: resolved.status,
        });
    });

    return {
        allSpans,
        spanById,
        columns,
        laneByPovId,
        totalCount: idx.state.perspectives.length,
    };
}

export interface CardLifecycle {
    readonly isDebut: boolean;
    readonly isRetire: boolean;
}

/** 计算每张卡是否其所属视角的首次出场或退役终场（供纵向视角线截断起止点与多视角标记用）。 */
export function computeCardLifecycles(laneAlloc: BeatLaneAllocation): ReadonlyMap<string, CardLifecycle> {
    const map = new Map<string, CardLifecycle>();
    for (const sp of laneAlloc.allSpans) {
        if (sp.isSynthetic) continue;
        if (sp.firstCardKey) {
            const cur = map.get(sp.firstCardKey);
            map.set(sp.firstCardKey, {isDebut: true, isRetire: cur?.isRetire ?? false});
        }
        if (sp.perspective.retiredChapterId && sp.lastCardKey) {
            const cur = map.get(sp.lastCardKey);
            map.set(sp.lastCardKey, {isDebut: cur?.isDebut ?? false, isRetire: true});
        }
    }
    return map;
}

// ---- 纵向视角线：最多 6 条专属轨 + 1 条虚线合轨 ----

export const RAIL_MAX_DEDICATED = 6;

export interface BeatRailTrack {
    readonly slotIndex: number;
    readonly isOverflow: boolean;
    readonly columns: readonly BeatLaneColumn[];
}

export interface BeatRailPacking {
    readonly tracks: readonly BeatRailTrack[];
    readonly slotByPovId: ReadonlyMap<string, number>;
    readonly overflowPovIds: ReadonlySet<string>;
    readonly overflowColumnCount: number;
}

export function packBeatRailTracks(
    columns: readonly BeatLaneColumn[],
    pinnedPovId: string | null,
    maxDedicated = RAIL_MAX_DEDICATED,
): BeatRailPacking {
    const slotByPovId = new Map<string, number>();
    const overflowPovIds = new Set<string>();
    const realCols = columns.filter((col) => col.occupants.some((sp) => !sp.isSynthetic && sp.cardCount > 0));

    if (realCols.length <= maxDedicated) {
        const tracks: BeatRailTrack[] = realCols.map((col, i) => {
            for (const sp of col.occupants) slotByPovId.set(sp.perspective.id, i);
            return {slotIndex: i, isOverflow: false, columns: [col]};
        });
        return {tracks, slotByPovId, overflowPovIds, overflowColumnCount: 0};
    }

    const scored = realCols.map((col) => {
        const hasPinned = pinnedPovId !== null && col.occupants.some((sp) => sp.perspective.id === pinnedPovId);
        const isMain = col.occupants.some((sp) => sp.debutOrder <= 1 && !sp.perspective.retiredChapterId);
        const tier = hasPinned ? 3 : isMain ? 2 : col.headerStatus === "active" ? 1 : 0;
        const maxCards = col.occupants.reduce((m, sp) => Math.max(m, sp.cardCount), 0);
        return {col, tier, maxCards};
    });

    scored.sort((a, b) => {
        if (a.tier !== b.tier) return b.tier - a.tier;
        if (a.maxCards !== b.maxCards) return b.maxCards - a.maxCards;
        return a.col.laneIndex - b.col.laneIndex;
    });

    const kept = scored
        .slice(0, maxDedicated)
        .map((s) => s.col)
        .sort((a, b) => a.laneIndex - b.laneIndex);
    const rest = scored
        .slice(maxDedicated)
        .map((s) => s.col)
        .sort((a, b) => a.laneIndex - b.laneIndex);

    const tracks: BeatRailTrack[] = kept.map((col, i) => {
        for (const sp of col.occupants) slotByPovId.set(sp.perspective.id, i);
        return {slotIndex: i, isOverflow: false, columns: [col]};
    });

    const overflowSlot = tracks.length;
    for (const col of rest) {
        for (const sp of col.occupants) {
            slotByPovId.set(sp.perspective.id, overflowSlot);
            overflowPovIds.add(sp.perspective.id);
        }
    }
    tracks.push({slotIndex: overflowSlot, isOverflow: true, columns: rest});

    return {tracks, slotByPovId, overflowPovIds, overflowColumnCount: rest.length};
}

/** 精确判断某视角道在某章第 cardIdx 张卡上方（before）或本卡（row）是否存活：首场前不画，退役后截断。 */
export function beatColumnOccupantAtCard(
    col: BeatLaneColumn,
    cards: readonly TellCard[],
    lifecycles: ReadonlyMap<string, CardLifecycle>,
    chapterOrder: number,
    cardIdx: number,
    phase: "before" | "row",
): BeatPerspectiveSpan | null {
    const occ = activeBeatColumnOccupantAt(col, chapterOrder);
    if (!occ) return null;
    const pid = occ.perspective.id;
    const debutIdx = cards.findIndex((c) => c.perspectiveId === pid && Boolean(lifecycles.get(c.key)?.isDebut));
    if (debutIdx !== -1) {
        if (phase === "before" && cardIdx <= debutIdx) return null;
        if (phase === "row" && cardIdx < debutIdx) return null;
    }
    let retireIdx = -1;
    for (let i = cards.length - 1; i >= 0; i -= 1) {
        const c = cards[i]!;
        if (c.perspectiveId === pid && Boolean(lifecycles.get(c.key)?.isRetire)) {
            retireIdx = i;
            break;
        }
    }
    if (retireIdx !== -1 && cardIdx > retireIdx) return null;
    return occ;
}

/** 判断某视角道在进入 chapterOrder 前（章头）是否已存活且未在本章才首次出场。 */
export function beatColumnOccupantBeforeChapter(
    col: BeatLaneColumn,
    cards: readonly TellCard[],
    lifecycles: ReadonlyMap<string, CardLifecycle>,
    chapterOrder: number,
): BeatPerspectiveSpan | null {
    const occ = col.occupants.find((sp) => sp.debutOrder < chapterOrder && sp.retireOrder >= chapterOrder);
    if (!occ) return null;
    if (cards.some((c) => c.perspectiveId === occ.perspective.id && Boolean(lifecycles.get(c.key)?.isDebut))) return null;
    return occ;
}

/** 判断某视角道在离开 chapterOrder 后（章末留白）是否继续存活。 */
export function beatColumnOccupantAfterChapter(
    col: BeatLaneColumn,
    cards: readonly TellCard[],
    lifecycles: ReadonlyMap<string, CardLifecycle>,
    chapterOrder: number,
): BeatPerspectiveSpan | null {
    const occ = col.occupants.find((sp) => sp.debutOrder <= chapterOrder && sp.retireOrder > chapterOrder);
    if (!occ) return null;
    if (cards.some((c) => c.perspectiveId === occ.perspective.id && Boolean(lifecycles.get(c.key)?.isRetire))) return null;
    return occ;
}

// ---------------------------------------------------------------------------
// 按标签穿线：标签概览、讲述顺序序列与同标签卡片间因果边
// ---------------------------------------------------------------------------

export interface TagSummary {
    readonly id: string;
    readonly name: string;
    readonly hue: string;
    readonly beatCount: number;
    readonly cardCount: number;
    readonly firstCardKey: string | null;
    readonly firstChapterId: string | null;
    readonly firstTellingId: string | null;
}

export function computeTagSummaries(idx: BeatIndex, data: ArrangeData): TagSummary[] {
    const stats = new Map<string, {beatCount: number; cardCount: number; firstCardKey: string; firstChapterId: string; firstTellingId: string}>();
    for (const ch of data.chapters) {
        for (const card of data.cards.get(ch.id) ?? []) {
            const cardTags = new Set<string>();
            for (const r of card.rows) {
                for (const tid of r.beat.tags) {
                    if (!idx.tagById.has(tid)) continue;
                    cardTags.add(tid);
                    const cur = stats.get(tid);
                    if (cur) cur.beatCount += 1;
                    else {
                        stats.set(tid, {
                            beatCount: 1,
                            cardCount: 0,
                            firstCardKey: card.key,
                            firstChapterId: ch.id,
                            firstTellingId: r.telling.id,
                        });
                    }
                }
            }
            for (const tid of cardTags) {
                const cur = stats.get(tid);
                if (cur) cur.cardCount += 1;
            }
        }
    }
    return idx.state.tags.map((t) => {
        const s = stats.get(t.id);
        return {
            id: t.id,
            name: t.name,
            hue: resolveTagHue(idx, t.id),
            beatCount: s?.beatCount ?? 0,
            cardCount: s?.cardCount ?? 0,
            firstCardKey: s?.firstCardKey ?? null,
            firstChapterId: s?.firstChapterId ?? null,
            firstTellingId: s?.firstTellingId ?? null,
        };
    });
}

export interface TagThreadRef {
    readonly cardKey: string;
    readonly firstTellingId: string;
    readonly chapterId: string;
    readonly chapterOrder: number;
    readonly chapterShortLabel: string;
    readonly chapterLabel: string;
    readonly title: string;
    readonly readIndex: number;
}

export interface TagThreadCausalEdge {
    readonly key: string;
    readonly sourceCardKey: string;
    readonly targetCardKey: string;
    readonly inverted: boolean;
    readonly crossWorld: boolean;
}

export interface TagThreadData {
    readonly tagId: string;
    readonly tagName: string;
    readonly hue: string;
    readonly refs: readonly TagThreadRef[];
    readonly cardKeys: ReadonlySet<string>;
    readonly causalEdges: readonly TagThreadCausalEdge[];
}

/** 计算某个标签在全书讲述顺序中的穿线序列与卡片间因果边（倒因按讲述序判定）。 */
export function computeTagThread(idx: BeatIndex, data: ArrangeData, tagId: string | null): TagThreadData | null {
    if (!tagId) return null;
    const tag = idx.tagById.get(tagId);
    if (!tag) return null;

    const refs: TagThreadRef[] = [];
    const cardKeys = new Set<string>();
    const cardReadIdx = new Map<string, number>();
    const cardsByBeatId = new Map<string, string[]>();
    const taggedCards: {readonly card: TellCard; readonly chapterOrder: number}[] = [];

    let seqIdx = 0;
    for (const ch of data.chapters) {
        for (const card of data.cards.get(ch.id) ?? []) {
            const matchedRows = card.rows.filter((r) => r.beat.tags.includes(tagId));
            if (matchedRows.length === 0) continue;
            const scene = card.sceneId ? idx.sceneById.get(card.sceneId) : undefined;
            const title = scene?.title || matchedRows[0]!.beat.text;
            const firstTellingId = matchedRows[0]!.telling.id;
            const readIndex = seqIdx++;
            refs.push({
                cardKey: card.key,
                firstTellingId,
                chapterId: ch.id,
                chapterOrder: ch.order,
                chapterShortLabel: ch.shortLabel,
                chapterLabel: ch.label,
                title,
                readIndex,
            });
            cardKeys.add(card.key);
            cardReadIdx.set(card.key, readIndex);
            taggedCards.push({card, chapterOrder: ch.order});
            for (const r of matchedRows) {
                const list = cardsByBeatId.get(r.beat.id);
                if (list) {
                    if (!list.includes(card.key)) list.push(card.key);
                } else {
                    cardsByBeatId.set(r.beat.id, [card.key]);
                }
            }
        }
    }

    const edgeMap = new Map<string, TagThreadCausalEdge>();
    for (const {card} of taggedCards) {
        const dstOrder = cardReadIdx.get(card.key) ?? 0;
        for (const r of card.rows) {
            if (!r.beat.tags.includes(tagId)) continue;
            for (const c of r.beat.causes) {
                const srcBeat = idx.beatById.get(c.beatId);
                if (!srcBeat || !srcBeat.tags.includes(tagId)) continue;
                const srcCards = cardsByBeatId.get(srcBeat.id);
                if (!srcCards || srcCards.length === 0) continue;
                // 若前因拍被讲多次，挑离目标卡阅读序最近的一张（且跳过同一张卡内因果）
                let bestSrc: string | null = null;
                let bestDist = Infinity;
                for (const sk of srcCards) {
                    if (sk === card.key) continue;
                    const d = Math.abs((cardReadIdx.get(sk) ?? 0) - dstOrder);
                    if (d < bestDist) {
                        bestDist = d;
                        bestSrc = sk;
                    }
                }
                if (!bestSrc) continue;
                const key = `${bestSrc}->${card.key}`;
                const inverted = (cardReadIdx.get(bestSrc) ?? 0) > dstOrder;
                const crossWorld = Boolean(c.crossWorld) || srcBeat.worldId !== r.beat.worldId;
                const prev = edgeMap.get(key);
                if (!prev || (inverted && !prev.inverted)) {
                    edgeMap.set(key, {key, sourceCardKey: bestSrc, targetCardKey: card.key, inverted, crossWorld});
                }
            }
        }
    }

    return {
        tagId: tag.id,
        tagName: tag.name,
        hue: resolveTagHue(idx, tag.id),
        refs,
        cardKeys,
        causalEdges: [...edgeMap.values()],
    };
}
