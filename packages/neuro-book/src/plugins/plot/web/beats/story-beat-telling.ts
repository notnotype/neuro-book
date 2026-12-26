/**
 * 章节编排的模型（w00039 t54 第十段）：讲述与章、卷的写入，以及从讲述算出每章的讲述卡、补叙与“另讲于”。界面（`StoryBeatArrange`）
 * 只是这些函数的视图，写入都返回 `BeatMutation`（同 `story-beat-model.ts` 第八段起的形状）：成功带新状态、一句结果与动了哪些拍，
 * 被拒时状态不变、带一句原因。
 *
 * - 讲述（`Telling`）是“某拍在某章讲一次”：章、章里第几、视角、写没写、前面有没有分场。一拍可以讲几次（再讲一次），也可以不讲。
 * - 讲述卡：同一场戏、同一视角、中间没有分场、连着讲的几次讲述合成一张卡（开发者 2026-12-15）；没归场的拍一张卡一行。
 * - 章是全书唯一的阅读顺序，不分世界线（12-15）：章、卷只有一套，讲述里的拍可以在任何一条世界线上。
 * - 第一次讲到一拍、而它还没有先后时，排在之前讲过的拍之后，只排这一次，以后与章无关（12-12）；排法经 `placeBeat`，守“因只能早于果”
 *   与“一场戏在先后上连着”，和因果网那边的写入一致。
 * - 分场缺省落在换场处（12-12）：插进、挪走讲述时，相邻两段换了场（或换了视角）就有分场，同一场同一视角接上就没有（见 `insertBlock`）。
 */
import {
    buildBeatIndex,
    buildWorldView,
    compareBeatAt,
    isBeatVisibleIn,
    PERSPECTIVE_SWATCHES,
    placeBeat,
    simultaneousGroups,
    tellingsOf,
    type Beat,
    type BeatChapter,
    type BeatIndex,
    type BeatMutation,
    type BeatPerspective,
    type BeatState,
    type BeatVolume,
    type PerspectiveLinkKind,
    type Telling,
} from "./story-beat-model";
import {beatLocale, bt} from "./beat-text";

// ---------------------------------------------------------------------------
// 章与卷：显示哪些、怎么分组与编号
// ---------------------------------------------------------------------------

/** 章节编排显示的章：样本里 order 为 0 的“前史”一章（没有讲述）不显示；界面上不出现“前史”。 */
export function isShownChapter(c: BeatChapter): boolean {
    return c.order > 0;
}
/** 同上，order 为 0 的卷（“前史”那一卷）不显示。新建的卷 order 从 1 起。 */
export function isShownVolume(v: BeatVolume): boolean {
    return v.order > 0;
}

/** 一卷与它的章；`volume` 为 null 是不在哪一卷里的章（没建卷的书），排在所有卷前面。卷里没有章时 `chapters` 为空。 */
export interface VolumeGroup {
    readonly volume: BeatVolume | null;
    readonly chapters: readonly BeatChapter[];
}

export function chapterGroups(state: BeatState): VolumeGroup[] {
    const vols = state.volumes.filter(isShownVolume).sort((a, b) => a.order - b.order);
    const shown = state.chapters.filter(isShownChapter).sort((a, b) => a.order - b.order);
    const volIds = new Set(vols.map((v) => v.id));
    const loose = shown.filter((c) => !volIds.has(c.volumeId));
    const out: VolumeGroup[] = [];
    if (loose.length > 0 || vols.length === 0) out.push({volume: null, chapters: loose});
    for (const v of vols) out.push({volume: v, chapters: shown.filter((c) => c.volumeId === v.id)});
    return out.filter((g) => g.volume !== null || g.chapters.length > 0);
}

/** 阅读顺序里的章（显示的）。 */
export function readingChapters(state: BeatState): BeatChapter[] {
    return chapterGroups(state).flatMap((g) => g.chapters);
}

const CN = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
/** 卷名里的数：一到九十九。 */
export function cnNumber(n: number): string {
    if (n < 10) return CN[n]!;
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `${tens === 1 ? "" : CN[tens]}十${ones === 0 ? "" : CN[ones]}`;
}

/** 卷名：中文写“第三卷”，别的语言写阿拉伯数字。 */
function volumeLabel(n: number): string {
    const numeral = beatLocale().startsWith("zh") ? cnNumber(n) : String(n);
    return bt("volume2", {numeral});
}

/**
 * 章与卷按显示的先后重新编号：章的 order 从 1 起连续、名字写“第 N 章”；卷的 order 从 1 起、名字写“第 N 卷”。不显示的那一章、那一卷
 * （order 为 0）不动。`volumeOrder` 给了时按它排卷（调卷的次序），`chapterOrder` 给了时按它排章（调章的次序，已经带上换了的卷）。
 */
function renumber(state: BeatState, volumeOrder?: readonly string[], chapterOrder?: readonly string[]): BeatState {
    const shownVols = state.volumes.filter(isShownVolume);
    const volSeq = volumeOrder ?? shownVols.sort((a, b) => a.order - b.order).map((v) => v.id);
    const volRank = new Map(volSeq.map((id, i) => [id, i + 1]));
    const volumes = state.volumes.map((v) => (volRank.has(v.id) ? {...v, order: volRank.get(v.id)!, label: volumeLabel(volRank.get(v.id)!)} : v));
    const tmp = {...state, volumes};
    let seq: string[];
    if (chapterOrder) seq = [...chapterOrder];
    else seq = chapterGroups(tmp).flatMap((g) => g.chapters.map((c) => c.id));
    const rank = new Map(seq.map((id, i) => [id, i + 1]));
    const chapters = state.chapters.map((c) => {
        const n = rank.get(c.id);
        return n === undefined ? c : {...c, order: n, label: bt("chapter", {value: n}), shortLabel: bt("chapters", {count: n})};
    });
    return {...tmp, chapters};
}

// ---------------------------------------------------------------------------
// 讲述的次序：每章一串
// ---------------------------------------------------------------------------

/** 一章里的讲述，按章里第几排好。 */
export function chapterTellings(state: BeatState, chapterId: string): Telling[] {
    return state.tellings.filter((t) => t.chapterId === chapterId).sort((a, b) => a.order - b.order);
}

/** 把改过的几章的讲述写回去：章里第几按串里的位置重编（从 1 起）。别的章不动。 */
function withSequences(state: BeatState, seqs: ReadonlyMap<string, readonly Telling[]>): BeatState {
    const rest = state.tellings.filter((t) => !seqs.has(t.chapterId));
    const out: Telling[] = [...rest];
    for (const [chapterId, list] of seqs) {
        list.forEach((t, i) => {
            out.push(t.chapterId === chapterId && t.order === i + 1 ? t : {...t, chapterId, order: i + 1});
        });
    }
    return {...state, tellings: out};
}

/** 两次讲述能不能接成一张卡（不看分场）：同一场戏（都归了场）、同一视角。 */
export function sameRun(idx: BeatIndex, a: Telling, b: Telling): boolean {
    const sa = idx.beatById.get(a.beatId)?.sceneId;
    return Boolean(sa) && sa === idx.beatById.get(b.beatId)?.sceneId && a.perspectiveId === b.perspectiveId;
}

/**
 * 把一串讲述插在 `beforeId` 前面（null 是章末）。分场缺省落在换场处：插进来的第一段在章首、或和前一段换了场（换了视角）时前面有分场，
 * 接得上就没有；后面那一段本来接着前一段（没有分场）、现在和插进来的最后一段换了场时，前面补一个分场。插进来的几段之间的分场照原样
 * （挪一张卡时卡里的样子不变）。
 */
function insertBlock(idx: BeatIndex, seq: readonly Telling[], block: readonly Telling[], beforeId: string | null): Telling[] {
    let i = beforeId === null ? seq.length : seq.findIndex((t) => t.id === beforeId);
    if (i < 0) i = seq.length;
    const prev = seq[i - 1];
    const next = seq[i];
    const b = block.map((t) => ({...t}));
    b[0] = {...b[0]!, breakBefore: !prev || !sameRun(idx, prev, b[0]!)};
    const out = [...seq.slice(0, i), ...b, ...seq.slice(i)];
    if (next && !next.breakBefore && !sameRun(idx, b.at(-1)!, next)) out[i + b.length] = {...next, breakBefore: true};
    return out;
}

/**
 * 从一串里拿掉几次讲述。合口的地方：拿掉的那一段原来把同一场戏隔成了两张卡（两边同一场同一视角，分场是因为换了场才有的），
 * 拿掉以后两边接上、去掉那个分场；两边本来就隔着作者加的分场（拿掉的那一段和后面同一场）时不动。章首那一段前面总有分场。
 */
function removeBlock(idx: BeatIndex, seq: readonly Telling[], ids: ReadonlySet<string>): Telling[] {
    const out: Telling[] = [];
    let removedRun: Telling[] = [];
    for (const t of seq) {
        if (ids.has(t.id)) {
            removedRun.push(t);
            continue;
        }
        let cur = t;
        if (removedRun.length > 0) {
            const prev = out.at(-1);
            const last = removedRun.at(-1)!;
            if (!prev) cur = cur.breakBefore ? cur : {...cur, breakBefore: true};
            else if (cur.breakBefore && sameRun(idx, prev, cur) && !sameRun(idx, last, cur)) cur = {...cur, breakBefore: false};
            removedRun = [];
        }
        out.push(cur);
    }
    return out;
}

/** 几章的讲述在写之前与写之后是不是一模一样（章、第几、分场、视角、写没写）。 */
function sameTellings(a: BeatState, b: BeatState, chapterIds: Iterable<string>): boolean {
    for (const ch of chapterIds) {
        const x = chapterTellings(a, ch);
        const y = chapterTellings(b, ch);
        if (x.length !== y.length) return false;
        for (let i = 0; i < x.length; i += 1) {
            const p = x[i]!;
            const q = y[i]!;
            if (p.id !== q.id || p.breakBefore !== q.breakBefore || p.perspectiveId !== q.perspectiveId || p.written !== q.written) return false;
        }
    }
    return true;
}

/** 讲述在阅读顺序里的位置（比大小用）：章序乘一个大数加章里第几。 */
function readKey(idx: BeatIndex, t: Telling): number {
    return (idx.chapterById.get(t.chapterId)?.order ?? 0) * 1e6 + t.order;
}

function chapterName(idx: BeatIndex, chapterId: string): string {
    return idx.chapterById.get(chapterId)?.label ?? bt("thatChapter");
}

/** 讲述插在哪：哪一章、哪一次讲述前面（null 是章末）。 */
export interface TellAt {
    readonly chapterId: string;
    readonly beforeId: string | null;
}

/** 讲述写入的结果：新加的讲述 id（宿主选中它）。 */
export type TellMutation = BeatMutation & {readonly tellingIds?: readonly string[]};

function checkChapter(idx: BeatIndex, chapterId: string): string | null {
    const c = idx.chapterById.get(chapterId);
    if (!c || !isShownChapter(c)) return bt("thereIsNoSuchChapter");
    return null;
}

/** 新的讲述 id：`t-<拍>-<序号>`，序号取这一拍还没用过的。 */
function freshTellingId(state: BeatState, used: Set<string>, beatId: string): string {
    let n = 1;
    while (used.has(`t-${beatId}-${n}`)) n += 1;
    const id = `t-${beatId}-${n}`;
    used.add(id);
    return id;
}

// ---------------------------------------------------------------------------
// 第一次讲到没先后的拍：排一次先后
// ---------------------------------------------------------------------------

/**
 * 第一次讲到一拍、而它还没有先后（规划阶段的虚线框）时排一次：排在之前讲过的拍里（它那条世界线上看得到、有先后、讲述在这一次之前）
 * 先后最晚的那一拍之后；之前没讲过别的拍时排在这条线最前面，这条线上一拍都没排时排成第一拍。经 `placeBeat`：那一拍在一场戏中间时挪到
 * 整场之后；越过了自己的前因（后果）时改排在挡着的那条前因之后（那条后果之前），守“因只能早于果”。排不上（前因后果本身就排反了）时
 * 不排，讲述照样加上，消息里写原因。
 */
function placeOnFirstTelling(state: BeatState, beatId: string, tellingId: string): {readonly state: BeatState; readonly note: string; readonly touched: readonly string[]} {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    const telling = state.tellings.find((t) => t.id === tellingId);
    if (!beat || !telling || beat.at !== null) return {state, note: "", touched: []};
    const view = buildWorldView(idx, beat.worldId);
    const here = readKey(idx, telling);
    let latest: Beat | null = null;
    for (const b of view.placed) {
        if (b.id === beatId) continue;
        if (!tellingsOf(idx, b.id).some((t) => readKey(idx, t) < here)) continue;
        if (!latest || compareBeatAt(b, latest) > 0) latest = b;
    }
    const first = view.placed[0];
    const tryPlace = (slot: Parameters<typeof placeBeat>[2]) => placeBeat(state, beatId, slot, beat.worldId);
    let res = latest ? tryPlace({kind: "after", beatId: latest.id}) : first ? tryPlace({kind: "before", beatId: first.id}) : tryPlace({kind: "first"});
    let anchorText = latest ? latest.text : first ? first.text : "";
    let side: "after" | "before" | "first" = latest ? "after" : first ? "before" : "first";
    if (!res.ok && res.blockedBy) {
        const blocker = idx.beatById.get(res.blockedBy);
        const isCause = beat.causes.some((c) => c.beatId === res.blockedBy);
        res = tryPlace({kind: isCause ? "after" : "before", beatId: res.blockedBy});
        anchorText = blocker?.text ?? "";
        side = isCause ? "after" : "before";
    }
    if (!res.ok) return {state, note: bt("itsOrderWasntSet", {reason: res.reason}), touched: []};
    const placedAt = buildBeatIndex(res.state).beatById.get(beatId);
    const note = side === "first" ? bt("itIsNowTheFirstBeat") : bt("placed", {anchorText, value: side === "after" ? bt("after2") : bt("before")});
    return {state: res.state, note: placedAt?.at === null ? "" : note, touched: res.touched};
}

// ---------------------------------------------------------------------------
// 讲述的写入
// ---------------------------------------------------------------------------

/** 加讲述的一项：讲哪一拍，视角、写没写、前面有没有分场（不给按默认）。 */
export interface NewTelling {
    readonly beatId: string;
    readonly perspectiveId?: string;
    readonly written?: boolean;
    /** 几段一起加时第二段起前面有没有分场（再讲一张卡时照原卡的样子）；第一段总按默认。 */
    readonly breakBefore?: boolean;
    /** 指定 id（Lab 与拖动的预览用）。 */
    readonly id?: string;
}

/**
 * 讲一拍（还没讲过的拍讲进某章，或再讲一次）：在 `at` 那里插进一次（几拍一起时插一串）。视角不给时跟前一段（章首跟后一段，章是空的
 * 时取全书第一个视角，书里没有视角时空着）；没写。还没讲过、又没有先后的拍第一次讲时排一次先后（{@link placeOnFirstTelling}）。
 * 拒绝：拍不在了；是落选的候选（拍板后没选中的，章节编排里不显示）；没有这一章。
 */
export function addTellings(state: BeatState, items: readonly NewTelling[], at: TellAt): TellMutation {
    const idx = buildBeatIndex(state);
    if (items.length === 0) return {ok: false, state, reason: bt("thereAreNoBeatsToTell")};
    const bad = checkChapter(idx, at.chapterId);
    if (bad) return {ok: false, state, reason: bad};
    for (const it of items) {
        const b = idx.beatById.get(it.beatId);
        if (!b) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
        if (!isBeatVisibleIn(idx, b, b.worldId)) return {ok: false, state, reason: bt("isAnOptionThatWasntChosen", {text: b.text})};
        if (it.perspectiveId && it.perspectiveId !== "" && !idx.perspectiveById.has(it.perspectiveId)) return {ok: false, state, reason: bt("thereIsNoSuchPov")};
    }
    const seq = chapterTellings(state, at.chapterId);
    let pos = at.beforeId === null ? seq.length : seq.findIndex((t) => t.id === at.beforeId);
    if (pos < 0) pos = seq.length;
    const neighbour = seq[pos - 1] ?? seq[pos];
    const defaultPov = neighbour?.perspectiveId ?? state.perspectives.slice().sort((a, b) => a.order - b.order)[0]?.id ?? "";
    const used = new Set(state.tellings.map((t) => t.id));
    const block: Telling[] = items.map((it, i) => ({
        id: it.id ?? freshTellingId(state, used, it.beatId),
        beatId: it.beatId,
        chapterId: at.chapterId,
        order: 0,
        perspectiveId: it.perspectiveId ?? defaultPov,
        written: it.written ?? false,
        breakBefore: i === 0 ? true : (it.breakBefore ?? false),
    }));
    // 一串里第二段起：原卡的分场照原样；没给的按默认（换场就有）
    for (let i = 1; i < block.length; i += 1) {
        if (items[i]!.breakBefore === undefined) block[i] = {...block[i]!, breakBefore: !sameRun(idx, block[i - 1]!, block[i]!)};
    }
    const wasUntold = new Set(items.filter((it) => tellingsOf(idx, it.beatId).length === 0).map((it) => it.beatId));
    let next = withSequences(state, new Map([[at.chapterId, insertBlock(idx, seq, block, at.beforeId)]]));
    let note = "";
    const touched = new Set(items.map((it) => it.beatId));
    for (const t of block) {
        if (!wasUntold.has(t.beatId)) continue;
        wasUntold.delete(t.beatId);
        const placed = placeOnFirstTelling(next, t.beatId, t.id);
        next = placed.state;
        if (items.length === 1) note = placed.note;
        for (const id of placed.touched) touched.add(id);
    }
    const where = chapterName(idx, at.chapterId);
    const firstBeat = idx.beatById.get(items[0]!.beatId)!;
    const retold = tellingsOf(idx, items[0]!.beatId).length > 0;
    const message = items.length === 1 ? (retold ? bt("toldAgainIn", {text: firstBeat.text, where}) : bt("toldIn", {text: firstBeat.text, where, note})) : bt("beatsToldIn", {n: items.length, where});
    return {ok: true, state: next, message, touched: [...touched], tellingIds: block.map((t) => t.id)};
}

/**
 * 挪讲述（章里换次序、换章、以及多视角里拖到别的视角道）：几次讲述按阅读顺序挪成一串，插在 `at` 那里；写没写照旧，
 * `opts.perspectiveId` 给了时一步改视角（一次撤销同时恢复位置与视角）。合口与分场见 `removeBlock`、`insertBlock`。
 * 拒绝：讲述不在了；没有这一章或视角；落点就在挪的那几段里且没换视角；挪完和原来一样。
 */
export function moveTellings(
    state: BeatState,
    tellingIds: readonly string[],
    at: TellAt,
    opts?: {readonly perspectiveId?: string},
): TellMutation {
    const idx = buildBeatIndex(state);
    const ids = new Set(tellingIds);
    const moving = state.tellings.filter((t) => ids.has(t.id)).sort((a, b) => readKey(idx, a) - readKey(idx, b));
    if (moving.length === 0 || moving.length !== ids.size) return {ok: false, state, reason: bt("theTellingNoLongerExists")};
    const bad = checkChapter(idx, at.chapterId);
    if (bad) return {ok: false, state, reason: bad};
    // plot.chapter-arrange 输出 13 / 验收 3：来源是正文的讲述不能跨章挪，落点直接写原因、松手不写
    if (moving.some((t) => (t.source === "chapter" || t.written) && t.chapterId !== at.chapterId)) {
        return {ok: false, state, reason: bt("alreadyWrittenInTheProseIt")};
    }
    const nextPov = opts?.perspectiveId;
    if (nextPov !== undefined && nextPov !== "" && !idx.perspectiveById.has(nextPov)) return {ok: false, state, reason: bt("thereIsNoSuchPov")};
    const changingPov = nextPov !== undefined && moving.some((t) => t.perspectiveId !== nextPov);
    let beforeId = at.beforeId;
    if (beforeId !== null && ids.has(beforeId)) {
        if (!changingPov) return {ok: false, state, reason: bt("alreadyHere")};
        const curSeq = chapterTellings(state, at.chapterId);
        const lastMovedPos = curSeq.reduce((acc, t, i) => (ids.has(t.id) ? i : acc), -1);
        beforeId = curSeq.slice(lastMovedPos + 1).find((t) => !ids.has(t.id))?.id ?? null;
    }
    const block = nextPov !== undefined ? moving.map((t) => ({...t, perspectiveId: nextPov})) : moving;
    const touchedChapters = new Set([...moving.map((t) => t.chapterId), at.chapterId]);
    const seqs = new Map<string, Telling[]>();
    for (const ch of touchedChapters) seqs.set(ch, removeBlock(idx, chapterTellings(state, ch), ids));
    seqs.set(at.chapterId, insertBlock(idx, seqs.get(at.chapterId)!, block, beforeId));
    const next = withSequences(state, seqs);
    if (sameTellings(state, next, touchedChapters)) return {ok: false, state, reason: bt("sameAsBefore")};
    const fromOther = moving.some((t) => t.chapterId !== at.chapterId);
    const what = moving.length === 1 ? bt("quoted", {value: idx.beatById.get(moving[0]!.beatId)?.text ?? ""}) : bt("tellings", {count: moving.length});
    const povName = nextPov ? (idx.perspectiveById.get(nextPov)?.name ?? nextPov) : bt("noPov");
    const message = changingPov
        ? fromOther
            ? bt("movedToPovChangedTo", {what, chapterName: chapterName(idx, at.chapterId), povName})
            : bt("povChangedTo", {what, povName})
        : fromOther
          ? bt("movedTo", {what, chapterName: chapterName(idx, at.chapterId)})
          : bt("reorderedIn", {what, chapterName: chapterName(idx, at.chapterId)});
    return {
        ok: true,
        state: next,
        message,
        touched: [...new Set(moving.map((t) => t.beatId))],
        tellingIds: moving.map((t) => t.id),
    };
}

/**
 * 再讲一次：几次讲述（一张卡或一行）在 `at` 那里各再讲一次，视角照原来那一次（`opts.perspectiveId` 给了时改用目标视角）、
 * 没写，卡里的分场照原样。拍可以在同一章里再讲（回忆）。
 * 拒绝同 {@link addTellings}，另有：讲述不在了。
 */
export function retellTellings(
    state: BeatState,
    tellingIds: readonly string[],
    at: TellAt,
    ids?: readonly string[],
    opts?: {readonly perspectiveId?: string},
): TellMutation {
    const idx = buildBeatIndex(state);
    const set = new Set(tellingIds);
    const src = state.tellings.filter((t) => set.has(t.id)).sort((a, b) => readKey(idx, a) - readKey(idx, b));
    if (src.length === 0 || src.length !== set.size) return {ok: false, state, reason: bt("theTellingNoLongerExists")};
    const res = addTellings(
        state,
        src.map((t, i) => ({
            beatId: t.beatId,
            perspectiveId: opts?.perspectiveId ?? t.perspectiveId,
            written: false,
            ...(i > 0 ? {breakBefore: t.breakBefore} : {}),
            ...(ids?.[i] ? {id: ids[i]} : {}),
        })),
        at,
    );
    if (!res.ok) return res;
    const what = src.length === 1 ? bt("quoted", {value: idx.beatById.get(src[0]!.beatId)?.text ?? ""}) : bt("beats", {count: src.length});
    return {...res, message: bt("toldAgainIn2", {what, chapterName: chapterName(idx, at.chapterId)})};
}

/**
 * 不讲了：去掉几次讲述。一拍的讲述去光了，它回到“还没讲的拍”（先后照旧，以后与章无关）。已写的照样能去掉（可以撤销）。
 * 拒绝：讲述不在了。
 */
export function removeTellings(state: BeatState, tellingIds: readonly string[]): TellMutation {
    const idx = buildBeatIndex(state);
    const ids = new Set(tellingIds);
    const gone = state.tellings.filter((t) => ids.has(t.id));
    if (gone.length === 0 || gone.length !== ids.size) return {ok: false, state, reason: bt("theTellingNoLongerExists")};
    // plot.chapter-arrange 输出 13：生效正文讲述拖回侧栏时直接拒收
    if (gone.some((t) => t.writtenEffective === true || (t.written && !t.lostReason))) {
        return {ok: false, state, reason: bt("alreadyWrittenInTheProseIt")};
    }
    const chapters = new Set(gone.map((t) => t.chapterId));
    const seqs = new Map<string, Telling[]>();
    for (const ch of chapters) seqs.set(ch, removeBlock(idx, chapterTellings(state, ch), ids));
    const next = withSequences(state, seqs);
    const beats = [...new Set(gone.map((t) => t.beatId))];
    const back = beats.filter((b) => !next.tellings.some((t) => t.beatId === b));
    const what = gone.length === 1 ? bt("quoted", {value: idx.beatById.get(gone[0]!.beatId)?.text ?? ""}) : bt("tellings", {count: gone.length});
    const tail = back.length === 0 ? "" : back.length === beats.length && beats.length === 1 ? bt("backToUntoldBeats") : bt("beatsAreUntoldAgain", {n: back.length});
    return {ok: true, state: next, message: bt("noLongerTold", {what, tail}), touched: beats, tellingIds: []};
}

function patchTellings(state: BeatState, tellingIds: readonly string[], patch: (t: Telling) => Telling, message: string): TellMutation {
    const ids = new Set(tellingIds);
    const hit = state.tellings.filter((t) => ids.has(t.id));
    if (hit.length === 0 || hit.length !== ids.size) return {ok: false, state, reason: bt("theTellingNoLongerExists")};
    let changed = false;
    const tellings = state.tellings.map((t) => {
        if (!ids.has(t.id)) return t;
        const n = patch(t);
        if (n.written !== t.written || n.breakBefore !== t.breakBefore || n.perspectiveId !== t.perspectiveId) changed = true;
        return n;
    });
    if (!changed) return {ok: false, state, reason: bt("sameAsBefore")};
    return {ok: true, state: {...state, tellings}, message, touched: [...new Set(hit.map((t) => t.beatId))], tellingIds: [...ids]};
}

/** 写没写（一张卡时整张卡一起改）。拒绝：讲述不在了；和原来一样。 */
export function setTellingWritten(state: BeatState, tellingIds: readonly string[], written: boolean): TellMutation {
    return patchTellings(state, tellingIds, (t) => ({...t, written}), written ? bt("markedAsWritten") : bt("markedAsUnwritten"));
}

/** 这几次讲述的视角。拒绝：没有这个视角；讲述不在了；和原来一样。 */
export function setTellingPerspective(state: BeatState, tellingIds: readonly string[], perspectiveId: string): TellMutation {
    const p = state.perspectives.find((x) => x.id === perspectiveId);
    if (!p) return {ok: false, state, reason: bt("thereIsNoSuchPov")};
    return patchTellings(state, tellingIds, (t) => ({...t, perspectiveId}), bt("povChangedTo2", {name: p.name}));
}

/**
 * 分场：这一次讲述前面加（去掉）一个分场。加在一张卡中间就把它拆成两张；去掉两张卡之间的分场时，两张是同一场同一视角就合成一张，
 * 不是的话两张照旧分开，只是中间不再空一行（正文里接着写）。拒绝：章首（一章的开头本来就是新的一段）；讲述不在了；和原来一样。
 */
export function setBreakBefore(state: BeatState, tellingId: string, on: boolean): TellMutation {
    const t = state.tellings.find((x) => x.id === tellingId);
    if (!t) return {ok: false, state, reason: bt("theTellingNoLongerExists")};
    if (chapterTellings(state, t.chapterId)[0]?.id === tellingId) return {ok: false, state, reason: bt("theStartOfAChapterIs")};
    const res = patchTellings(state, [tellingId], (x) => ({...x, breakBefore: on}), on ? bt("sceneBreakAdded") : bt("sceneBreakRemoved"));
    return res;
}

// ---------------------------------------------------------------------------
// 章与卷的写入
// ---------------------------------------------------------------------------

/** 章的 id：`ch<序号>`，取没用过的。 */
function freshChapterId(state: BeatState): string {
    const used = new Set(state.chapters.map((c) => c.id));
    let n = state.chapters.length + 1;
    while (used.has(`ch${n}`)) n += 1;
    return `ch${n}`;
}

/** 当前显示的章按阅读顺序的 id（新建、调次序在它上面插、挪）。 */
function chapterSeq(state: BeatState): string[] {
    return readingChapters(state).map((c) => c.id);
}

export type ChapterMutation = BeatMutation & {readonly chapterId?: string; readonly volumeId?: string};

/**
 * 新建一章：放在 `volumeId` 那一卷里 `beforeChapterId` 前面（null 是卷末）；`volumeId` 为 null 是不进卷（没建卷的书，“建第 1 章”）。
 * 名字（标题）可以空着，编号按位置重排。拒绝：没有这一卷；`beforeChapterId` 不在那一卷里。
 */
export function addChapter(state: BeatState, input: {readonly volumeId: string | null; readonly beforeChapterId?: string | null; readonly title?: string; readonly id?: string}): ChapterMutation {
    const idx = buildBeatIndex(state);
    const volumeId = input.volumeId ?? "";
    if (input.volumeId !== null && !idx.volumeById.has(input.volumeId)) return {ok: false, state, reason: bt("thereIsNoSuchVolume")};
    const before = input.beforeChapterId ? idx.chapterById.get(input.beforeChapterId) : undefined;
    if (input.beforeChapterId && (!before || before.volumeId !== volumeId)) return {ok: false, state, reason: bt("thatChapterIsNotInThis")};
    const id = input.id ?? freshChapterId(state);
    if (idx.chapterById.has(id)) return {ok: false, state, reason: bt("thisIdAlreadyExists")};
    const chapter: BeatChapter = {id, volumeId, order: 1, label: "", shortLabel: "", title: (input.title ?? "").trim()};
    const seq = chapterSeq(state);
    let pos: number;
    if (before) pos = seq.indexOf(before.id);
    else {
        // 卷末：这一卷最后一章之后；卷里还没有章时，排在前面几卷的最后一章之后
        const groups = chapterGroups(state);
        let last = -1;
        for (const g of groups) {
            for (const c of g.chapters) last = Math.max(last, seq.indexOf(c.id));
            if ((g.volume?.id ?? "") === volumeId) break;
        }
        pos = last + 1;
    }
    const nextSeq = [...seq.slice(0, pos), id, ...seq.slice(pos)];
    const next = renumber({...state, chapters: [...state.chapters, chapter]}, undefined, nextSeq);
    const made = next.chapters.find((c) => c.id === id)!;
    return {ok: true, state: next, message: bt("created", {label: made.label}), touched: [], chapterId: id};
}

/** 改章名（标题；“第 N 章”是编号，不改）。拒绝：没有这一章；和原来一样。 */
export function renameChapter(state: BeatState, chapterId: string, title: string): ChapterMutation {
    const c = state.chapters.find((x) => x.id === chapterId);
    if (!c || !isShownChapter(c)) return {ok: false, state, reason: bt("thereIsNoSuchChapter")};
    const t = title.trim();
    if (t === c.title) return {ok: false, state, reason: bt("sameAsBefore")};
    return {ok: true, state: {...state, chapters: state.chapters.map((x) => (x.id === chapterId ? {...x, title: t} : x))}, message: t ? bt("renamedTo", {label: c.label, t}) : bt("titleRemoved", {label: c.label}), touched: [], chapterId};
}

/**
 * 调章的次序：挪到 `volumeId` 那一卷里 `beforeChapterId` 前面（null 是卷末），可以换卷。章里的讲述跟着走，编号按位置重排（讲述的阅读
 * 顺序跟着变，补叙跟着重算）。拒绝：没有这一章、这一卷；落点就是它自己；挪完和原来一样。
 */
export function moveChapter(state: BeatState, chapterId: string, to: {readonly volumeId: string | null; readonly beforeChapterId: string | null}): ChapterMutation {
    const idx = buildBeatIndex(state);
    const c = idx.chapterById.get(chapterId);
    if (!c || !isShownChapter(c)) return {ok: false, state, reason: bt("thereIsNoSuchChapter")};
    const volumeId = to.volumeId ?? "";
    if (to.volumeId !== null && !idx.volumeById.has(to.volumeId)) return {ok: false, state, reason: bt("thereIsNoSuchVolume")};
    if (to.beforeChapterId === chapterId) return {ok: false, state, reason: bt("alreadyHere")};
    const before = to.beforeChapterId ? idx.chapterById.get(to.beforeChapterId) : undefined;
    if (to.beforeChapterId && (!before || before.volumeId !== volumeId)) return {ok: false, state, reason: bt("thatChapterIsNotInThis")};
    const moved = {...state, chapters: state.chapters.map((x) => (x.id === chapterId ? {...x, volumeId} : x))};
    const seq = chapterSeq(state).filter((id) => id !== chapterId);
    let pos: number;
    if (before) pos = seq.indexOf(before.id);
    else {
        const groups = chapterGroups(moved);
        let last = -1;
        for (const g of groups) {
            for (const x of g.chapters) if (x.id !== chapterId) last = Math.max(last, seq.indexOf(x.id));
            if ((g.volume?.id ?? "") === volumeId) break;
        }
        pos = last + 1;
    }
    const nextSeq = [...seq.slice(0, pos), chapterId, ...seq.slice(pos)];
    const next = renumber(moved, undefined, nextSeq);
    const was = c.label;
    const now = next.chapters.find((x) => x.id === chapterId)!;
    if (now.order === c.order && now.volumeId === c.volumeId) return {ok: false, state, reason: bt("sameAsBefore")};
    const vol = idx.volumeById.get(volumeId);
    return {ok: true, state: next, message: now.volumeId !== c.volumeId ? bt("movedIntoAndIsNow", {was, value: vol?.title || vol?.label || bt("noVolume"), label: now.label}) : bt("isNow", {was, label: now.label}), touched: [], chapterId};
}

/**
 * 删一章。有已经写进正文的讲述时拒绝（正文跟着讲述走，先挪走或改成未写）；没写的讲述一起去掉，只在这一章讲过的拍回到“还没讲的拍”。
 * 编号按位置重排。拒绝：没有这一章；有已写的讲述。
 */
export function deleteChapter(state: BeatState, chapterId: string): ChapterMutation {
    const idx = buildBeatIndex(state);
    const c = idx.chapterById.get(chapterId);
    if (!c || !isShownChapter(c)) return {ok: false, state, reason: bt("thereIsNoSuchChapter")};
    const here = chapterTellings(state, chapterId);
    const written = here.filter((t) => t.written).length;
    if (written > 0) return {ok: false, state, reason: bt("hasWrittenTellingsMoveThemOr", {label: c.label, written})};
    const rest = state.tellings.filter((t) => t.chapterId !== chapterId);
    const back = [...new Set(here.map((t) => t.beatId))].filter((b) => !rest.some((t) => t.beatId === b));
    const next = renumber({...state, chapters: state.chapters.filter((x) => x.id !== chapterId), tellings: rest});
    return {ok: true, state: next, message: back.length > 0 ? bt("deletedBeatsAreUntoldAgain", {label: c.label, n: back.length}) : bt("deleted", {label: c.label}), touched: back};
}

function freshVolumeId(state: BeatState): string {
    const used = new Set(state.volumes.map((v) => v.id));
    let n = state.volumes.length + 1;
    while (used.has(`vol${n}`)) n += 1;
    return `vol${n}`;
}

/** 新建一卷：放在 `beforeVolumeId` 前面（null 是最后）。新卷里没有章（界面上给“新的一章”）。拒绝：没有那一卷。 */
export function addVolume(state: BeatState, input: {readonly beforeVolumeId?: string | null; readonly title?: string; readonly id?: string}): ChapterMutation {
    const vols = state.volumes.filter(isShownVolume).sort((a, b) => a.order - b.order).map((v) => v.id);
    if (input.beforeVolumeId && !vols.includes(input.beforeVolumeId)) return {ok: false, state, reason: bt("thereIsNoSuchVolume2")};
    const id = input.id ?? freshVolumeId(state);
    const volume: BeatVolume = {id, order: 1, label: "", title: (input.title ?? "").trim()};
    const pos = input.beforeVolumeId ? vols.indexOf(input.beforeVolumeId) : vols.length;
    const next = renumber({...state, volumes: [...state.volumes, volume]}, [...vols.slice(0, pos), id, ...vols.slice(pos)]);
    return {ok: true, state: next, message: bt("created", {label: next.volumes.find((v) => v.id === id)!.label}), touched: [], volumeId: id};
}

/** 改卷名（标题）。拒绝：没有这一卷；和原来一样。 */
export function renameVolume(state: BeatState, volumeId: string, title: string): ChapterMutation {
    const v = state.volumes.find((x) => x.id === volumeId);
    if (!v || !isShownVolume(v)) return {ok: false, state, reason: bt("thereIsNoSuchVolume")};
    const t = title.trim();
    if (t === v.title) return {ok: false, state, reason: bt("sameAsBefore")};
    return {ok: true, state: {...state, volumes: state.volumes.map((x) => (x.id === volumeId ? {...x, title: t} : x))}, message: t ? bt("renamedTo", {label: v.label, t}) : bt("titleRemoved", {label: v.label}), touched: [], volumeId};
}

/** 调卷的次序：挪到 `beforeVolumeId` 前面（null 是最后），卷里的章跟着走。拒绝：没有这一卷；和原来一样。 */
export function moveVolume(state: BeatState, volumeId: string, beforeVolumeId: string | null): ChapterMutation {
    const vols = state.volumes.filter(isShownVolume).sort((a, b) => a.order - b.order).map((v) => v.id);
    if (!vols.includes(volumeId)) return {ok: false, state, reason: bt("thereIsNoSuchVolume")};
    if (beforeVolumeId === volumeId) return {ok: false, state, reason: bt("alreadyHere")};
    if (beforeVolumeId && !vols.includes(beforeVolumeId)) return {ok: false, state, reason: bt("thereIsNoSuchVolume2")};
    const rest = vols.filter((id) => id !== volumeId);
    const pos = beforeVolumeId ? rest.indexOf(beforeVolumeId) : rest.length;
    const nextVols = [...rest.slice(0, pos), volumeId, ...rest.slice(pos)];
    if (nextVols.join() === vols.join()) return {ok: false, state, reason: bt("sameAsBefore")};
    const v = state.volumes.find((x) => x.id === volumeId)!;
    const reVol = renumber(state, nextVols);
    const next = renumber(reVol);
    return {ok: true, state: next, message: bt("isNow", {was: v.label, label: next.volumes.find((x) => x.id === volumeId)!.label}), touched: [], volumeId};
}

/** 删一卷：只删空的卷（卷里还有章时拒绝，先把章挪走或删掉）。 */
export function deleteVolume(state: BeatState, volumeId: string): ChapterMutation {
    const v = state.volumes.find((x) => x.id === volumeId);
    if (!v || !isShownVolume(v)) return {ok: false, state, reason: bt("thereIsNoSuchVolume")};
    const n = state.chapters.filter((c) => c.volumeId === volumeId && isShownChapter(c)).length;
    if (n > 0) return {ok: false, state, reason: bt("stillHasChaptersMoveOrDelete", {label: v.label, n})};
    const next = renumber({...state, volumes: state.volumes.filter((x) => x.id !== volumeId)});
    return {ok: true, state: next, message: bt("deleted", {label: v.label}), touched: [], volumeId};
}

// ---------------------------------------------------------------------------
// 视角的写入（第十一段）
// ---------------------------------------------------------------------------

export type PerspectiveMutation = BeatMutation & {readonly perspectiveId?: string};

export interface PerspectiveInput {
    readonly name: string;
    readonly hue?: string;
    readonly linkKind?: PerspectiveLinkKind;
    readonly linkTarget?: string;
    readonly startChapterId?: string | null;
    readonly retiredChapterId?: string | null;
    readonly beforePerspectiveId?: string | null;
    readonly id?: string;
}

export interface PerspectivePatch {
    readonly name?: string;
    readonly hue?: string;
    readonly linkKind?: PerspectiveLinkKind;
    readonly linkTarget?: string;
    readonly startChapterId?: string | null;
    readonly retiredChapterId?: string | null;
}

function freshPerspectiveId(state: BeatState): string {
    const used = new Set(state.perspectives.map((p) => p.id));
    let n = state.perspectives.length + 1;
    while (used.has(`pov${n}`)) n += 1;
    return `pov${n}`;
}

/** 选下一个还没被已有视角用掉的矿物色；全用完后按数量轮询。 */
export function pickDefaultPerspectiveHue(state: BeatState): string {
    const used = new Set(state.perspectives.map((p) => p.hue));
    return PERSPECTIVE_SWATCHES.find((s) => !used.has(s.hue))?.hue ?? PERSPECTIVE_SWATCHES[state.perspectives.length % PERSPECTIVE_SWATCHES.length]!.hue;
}

function sortedPerspectives(state: BeatState): BeatPerspective[] {
    return state.perspectives.slice().sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

function renumberPerspectives(list: readonly BeatPerspective[]): BeatPerspective[] {
    return list.map((p, i) => (p.order === i + 1 ? p : {...p, order: i + 1}));
}

function checkPerspectiveChapters(idx: BeatIndex, startChapterId: string | null | undefined, retiredChapterId: string | null | undefined): string | null {
    const sc = startChapterId ? idx.chapterById.get(startChapterId) : undefined;
    if (startChapterId && (!sc || !isShownChapter(sc))) return bt("theStartChapterNoLongerExists");
    const rc = retiredChapterId ? idx.chapterById.get(retiredChapterId) : undefined;
    if (retiredChapterId && (!rc || !isShownChapter(rc))) return bt("theRetirementChapterNoLongerExists");
    if (sc && rc && rc.order < sc.order) return bt("theRetirementChapterCantBeBefore");
    return null;
}

/**
 * 新建一个视角：名字必填且不与已有视角重名；不给色槽时自动挑未用过的矿物色；可选关联类型/对象与起始/退役章。
 * `beforePerspectiveId` 为 null 或未给时排在末尾。
 */
export function addPerspective(state: BeatState, input: PerspectiveInput): PerspectiveMutation {
    const idx = buildBeatIndex(state);
    const name = input.name.trim();
    if (!name) return {ok: false, state, reason: bt("aPovNeedsAName")};
    if (state.perspectives.some((p) => p.name === name)) return {ok: false, state, reason: bt("aPovNamedAlreadyExists", {name})};
    const badCh = checkPerspectiveChapters(idx, input.startChapterId, input.retiredChapterId);
    if (badCh) return {ok: false, state, reason: badCh};
    const id = input.id ?? freshPerspectiveId(state);
    if (idx.perspectiveById.has(id)) return {ok: false, state, reason: bt("thisPovIdAlreadyExists")};
    const ordered = sortedPerspectives(state);
    if (input.beforePerspectiveId && !ordered.some((p) => p.id === input.beforePerspectiveId)) return {ok: false, state, reason: bt("thereIsNoSuchPov2")};
    const linkTarget = (input.linkTarget ?? "").trim();
    const pov: BeatPerspective = {
        id,
        name,
        hue: input.hue?.trim() || pickDefaultPerspectiveHue(state),
        order: ordered.length + 1,
        ...(input.linkKind ? {linkKind: input.linkKind} : {}),
        ...(linkTarget ? {linkTarget} : {}),
        ...(input.startChapterId !== undefined ? {startChapterId: input.startChapterId} : {}),
        ...(input.retiredChapterId !== undefined ? {retiredChapterId: input.retiredChapterId} : {}),
    };
    const pos = input.beforePerspectiveId ? ordered.findIndex((p) => p.id === input.beforePerspectiveId) : ordered.length;
    const nextList = renumberPerspectives([...ordered.slice(0, pos), pov, ...ordered.slice(pos)]);
    return {ok: true, state: {...state, perspectives: nextList}, message: bt("povCreated", {name}), touched: [], perspectiveId: id};
}

/** 改一个视角的名字、色槽或可选字段（关联类型/对象、起始/退役章）。拒绝：视角不在了；名字空或重名；章不合法；和原来一样。 */
export function updatePerspective(state: BeatState, perspectiveId: string, patch: PerspectivePatch): PerspectiveMutation {
    const idx = buildBeatIndex(state);
    const cur = idx.perspectiveById.get(perspectiveId);
    if (!cur) return {ok: false, state, reason: bt("thereIsNoSuchPov")};
    const nextName = patch.name !== undefined ? patch.name.trim() : cur.name;
    if (!nextName) return {ok: false, state, reason: bt("aPovNeedsAName")};
    if (state.perspectives.some((p) => p.id !== perspectiveId && p.name === nextName)) return {ok: false, state, reason: bt("aPovNamedAlreadyExists", {name: nextName})};
    const nextHue = patch.hue !== undefined ? patch.hue.trim() || cur.hue : cur.hue;
    const nextKind = patch.linkKind !== undefined ? patch.linkKind : cur.linkKind;
    const nextTarget = patch.linkTarget !== undefined ? patch.linkTarget.trim() : (cur.linkTarget ?? "");
    const nextStart = patch.startChapterId !== undefined ? patch.startChapterId : (cur.startChapterId ?? null);
    const nextRetire = patch.retiredChapterId !== undefined ? patch.retiredChapterId : (cur.retiredChapterId ?? null);
    const badCh = checkPerspectiveChapters(idx, nextStart, nextRetire);
    if (badCh) return {ok: false, state, reason: badCh};
    const unchanged =
        nextName === cur.name &&
        nextHue === cur.hue &&
        nextKind === cur.linkKind &&
        nextTarget === (cur.linkTarget ?? "") &&
        nextStart === (cur.startChapterId ?? null) &&
        nextRetire === (cur.retiredChapterId ?? null);
    if (unchanged) return {ok: false, state, reason: bt("sameAsBefore")};
    const updated: BeatPerspective = {
        id: cur.id,
        name: nextName,
        hue: nextHue,
        order: cur.order,
        ...(nextKind ? {linkKind: nextKind} : {}),
        ...(nextTarget ? {linkTarget: nextTarget} : {}),
        startChapterId: nextStart,
        retiredChapterId: nextRetire,
    };
    const perspectives = state.perspectives.map((p) => (p.id === perspectiveId ? updated : p));
    const touched = [...new Set(state.tellings.filter((t) => t.perspectiveId === perspectiveId).map((t) => t.beatId))];
    const message = nextName !== cur.name ? bt("povRenamedTo", {name: cur.name, nextName}) : bt("povChanged", {nextName});
    return {ok: true, state: {...state, perspectives}, message, touched, perspectiveId};
}

/** 调一个视角的次序：挪到 `beforePerspectiveId` 前面（null 是最后）。拒绝：没有这个视角；就在这里；和原来一样。 */
export function movePerspective(state: BeatState, perspectiveId: string, beforePerspectiveId: string | null): PerspectiveMutation {
    const ordered = sortedPerspectives(state);
    const cur = ordered.find((p) => p.id === perspectiveId);
    if (!cur) return {ok: false, state, reason: bt("thereIsNoSuchPov")};
    if (beforePerspectiveId === perspectiveId) return {ok: false, state, reason: bt("alreadyHere")};
    if (beforePerspectiveId !== null && !ordered.some((p) => p.id === beforePerspectiveId)) return {ok: false, state, reason: bt("thereIsNoSuchPov2")};
    const rest = ordered.filter((p) => p.id !== perspectiveId);
    const pos = beforePerspectiveId === null ? rest.length : rest.findIndex((p) => p.id === beforePerspectiveId);
    const next = renumberPerspectives([...rest.slice(0, pos), cur, ...rest.slice(pos)]);
    if (next.every((p, i) => p.id === ordered[i]!.id)) return {ok: false, state, reason: bt("sameAsBefore")};
    return {ok: true, state: {...state, perspectives: next}, message: bt("povReordered", {name: cur.name}), touched: [], perspectiveId};
}

/** 按给定完整 id 次序重排视角。拒绝：列表与当前视角对不上；次序没变。 */
export function reorderPerspectives(state: BeatState, orderedIds: readonly string[]): PerspectiveMutation {
    const ordered = sortedPerspectives(state);
    if (orderedIds.length !== ordered.length) return {ok: false, state, reason: bt("thePovListDoesntMatch")};
    const byId = new Map(ordered.map((p) => [p.id, p]));
    const seen = new Set<string>();
    const nextRaw: BeatPerspective[] = [];
    for (const id of orderedIds) {
        const p = byId.get(id);
        if (!p || seen.has(id)) return {ok: false, state, reason: bt("thePovListDoesntMatch")};
        seen.add(id);
        nextRaw.push(p);
    }
    if (nextRaw.every((p, i) => p.id === ordered[i]!.id)) return {ok: false, state, reason: bt("sameAsBefore")};
    return {ok: true, state: {...state, perspectives: renumberPerspectives(nextRaw)}, message: bt("povsReordered"), touched: []};
}

/**
 * 删一个视角：有讲述用着时拒绝，原因按最早那一章与总段数写“第 N 章等 K 段用着这个视角”；
 * 没人用时删掉并重编其余视角的 order。
 */
export function deletePerspective(state: BeatState, perspectiveId: string): PerspectiveMutation {
    const idx = buildBeatIndex(state);
    const cur = idx.perspectiveById.get(perspectiveId);
    if (!cur) return {ok: false, state, reason: bt("thereIsNoSuchPov")};
    const used = state.tellings.filter((t) => t.perspectiveId === perspectiveId).sort((a, b) => readKey(idx, a) - readKey(idx, b));
    if (used.length > 0) {
        const firstCh = chapterName(idx, used[0]!.chapterId);
        return {ok: false, state, reason: bt("tellingsIncludingOneInUseThis", {firstCh, n: used.length})};
    }
    const next = renumberPerspectives(sortedPerspectives(state).filter((p) => p.id !== perspectiveId));
    return {ok: true, state: {...state, perspectives: next}, message: bt("povDeleted", {name: cur.name}), touched: [], perspectiveId};
}

/**
 * 并进另一个视角并删除：把所有用着 `sourceId` 的讲述一步改成 `targetId`，再删掉 `sourceId` 并重编次序；
 * 一步写入、一次撤销。拒绝：任一视角不在了；并进自己。
 */
export function mergePerspectiveAndDelete(state: BeatState, sourceId: string, targetId: string): PerspectiveMutation {
    const idx = buildBeatIndex(state);
    const src = idx.perspectiveById.get(sourceId);
    const dst = idx.perspectiveById.get(targetId);
    if (!src || !dst) return {ok: false, state, reason: bt("thereIsNoSuchPov")};
    if (sourceId === targetId) return {ok: false, state, reason: bt("aPovCantBeMergedInto")};
    const touchedSet = new Set<string>();
    let moved = 0;
    const tellings = state.tellings.map((t) => {
        if (t.perspectiveId !== sourceId) return t;
        moved += 1;
        touchedSet.add(t.beatId);
        return {...t, perspectiveId: targetId};
    });
    const perspectives = renumberPerspectives(sortedPerspectives(state).filter((p) => p.id !== sourceId));
    const message = moved > 0 ? bt("tellingsFromMergedIntoAndDeleted", {name: src.name, moved, name2: dst.name}) : bt("povDeleted", {name: src.name});
    return {ok: true, state: {...state, perspectives, tellings}, message, touched: [...touchedSet], perspectiveId: targetId};
}

// ---------------------------------------------------------------------------
// 讲述卡、补叙、“另讲于”、还没讲的拍
// ---------------------------------------------------------------------------

export interface TellRow {
    readonly telling: Telling;
    readonly beat: Beat;
}

/**
 * 一张讲述卡：同一场戏、同一视角、中间没有分场、连着讲的几次讲述；没归场的拍一张卡一行。`key` 是卡里第一次讲述的 id（卡拆开、合上时
 * 换 key，行按讲述 id 画，挪的时候行自己滑过去）。`breakBefore` 是卡前面有没有分场（第一行的）。
 */
export interface TellCard {
    readonly key: string;
    readonly chapterId: string;
    readonly sceneId: string | null;
    readonly perspectiveId: string;
    readonly rows: readonly TellRow[];
    readonly breakBefore: boolean;
}

/** 一章的讲述卡。拍不在了、或是拍板后没选中的候选，那一次讲述不画。 */
export function cardsOfChapter(idx: BeatIndex, seq: readonly Telling[]): TellCard[] {
    const out: {key: string; chapterId: string; sceneId: string | null; perspectiveId: string; rows: TellRow[]; breakBefore: boolean}[] = [];
    let prev: Telling | null = null;
    for (const t of seq) {
        const beat = idx.beatById.get(t.beatId);
        if (!beat || !isBeatVisibleIn(idx, beat, beat.worldId)) continue;
        const cur = out.at(-1);
        if (cur && prev && !t.breakBefore && sameRun(idx, prev, t)) cur.rows.push({telling: t, beat});
        else out.push({key: t.id, chapterId: t.chapterId, sceneId: beat.sceneId ?? null, perspectiveId: t.perspectiveId, rows: [{telling: t, beat}], breakBefore: t.breakBefore || !cur});
        prev = t;
    }
    return out;
}

/** 一次讲述是补叙：讲得比先后在它后面的拍还晚。`later` 是主线上先讲过的、先后在它后面的那一次。 */
export interface FlashbackInfo {
    readonly worldId: string;
    readonly laterTellingId: string;
    readonly laterBeatId: string;
}

export interface ArrangeData {
    readonly groups: readonly VolumeGroup[];
    readonly chapters: readonly BeatChapter[];
    readonly cards: ReadonlyMap<string, readonly TellCard[]>;
    /** 讲述在阅读顺序里第几（从 0 起，只算画出来的）。 */
    readonly readIndex: ReadonlyMap<string, number>;
    readonly tellingById: ReadonlyMap<string, Telling>;
    /** 讲述 id 到它所在的卡。 */
    readonly cardOf: ReadonlyMap<string, TellCard>;
    readonly flashback: ReadonlyMap<string, FlashbackInfo>;
    /** 书里用到了几条世界线（讲述里的拍所在的线）；两条以上时卡上标世界线。 */
    readonly worldCount: number;
    /** 还没讲的拍：没有讲述、不是落选的候选；按世界线（书里的次序）再按先后，没先后的排在每条线的最后。 */
    readonly untold: readonly Beat[];
}

/**
 * 补叙（开发者 2026-12-12：讲得比先后在它后面的拍还晚的讲述卡标“补叙”）。只拿“比先后在它后面的拍还晚”逐对比会误报：倒叙开场把
 * 全书最后的一拍放在第一章，后面按先后讲的几十章都会“比它晚”。所以先找每条世界线上讲述的主线：按阅读顺序、先后不往回走的最长一串
 * （最长不降子序列，同时的一组算同一个先后），主线上的讲述不算补叙；不在主线上的，主线上在它之前讲的那一次的先后在它后面，它就是补叙
 * （讲晚了）；否则是讲早了（倒叙开场、预叙），不标。一拍在几条线上都看得到时，哪条线上算出是补叙就是。
 */
function flashbacks(idx: BeatIndex, order: readonly Telling[]): Map<string, FlashbackInfo> {
    const out = new Map<string, FlashbackInfo>();
    for (const w of idx.state.worlds) {
        const view = buildWorldView(idx, w.id);
        const groups = simultaneousGroups(view);
        const rankOf = (b: Beat) => view.rank.get(groups.get(b.id) ?? b.id) ?? view.rank.get(b.id)!;
        const seq: {t: Telling; v: number}[] = [];
        for (const t of order) {
            const b = view.byId.get(t.beatId);
            if (!b || b.at === null) continue;
            seq.push({t, v: rankOf(b)});
        }
        if (seq.length === 0) continue;
        // 最长不降子序列（耐心排序：tails[k] 是长度 k+1 的串里最小的结尾；同值往后放，所以是“不降”）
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
            if (!out.has(id)) out.set(id, {worldId: w.id, laterTellingId: seq[lastMain]!.t.id, laterBeatId: seq[lastMain]!.t.beatId});
        }
    }
    return out;
}

export function buildArrange(idx: BeatIndex): ArrangeData {
    const state = idx.state;
    const groups = chapterGroups(state);
    const chapters = groups.flatMap((g) => g.chapters);
    const byChapter = new Map<string, Telling[]>();
    for (const t of state.tellings) (byChapter.get(t.chapterId) ?? byChapter.set(t.chapterId, []).get(t.chapterId)!).push(t);
    const cards = new Map<string, TellCard[]>();
    const order: Telling[] = [];
    const cardOf = new Map<string, TellCard>();
    for (const c of chapters) {
        const seq = (byChapter.get(c.id) ?? []).sort((a, b) => a.order - b.order);
        const list = cardsOfChapter(idx, seq);
        cards.set(c.id, list);
        for (const card of list) {
            for (const r of card.rows) {
                order.push(r.telling);
                cardOf.set(r.telling.id, card);
            }
        }
    }
    const readIndex = new Map(order.map((t, i) => [t.id, i]));
    const worlds = new Set(order.map((t) => idx.beatById.get(t.beatId)!.worldId));
    const worldRank = new Map(state.worlds.map((w, i) => [w.id, i]));
    const untold = state.beats
        .filter((b) => tellingsOf(idx, b.id).length === 0 && isBeatVisibleIn(idx, b, b.worldId))
        .sort((a, b) => (worldRank.get(a.worldId) ?? 0) - (worldRank.get(b.worldId) ?? 0) || compareBeatAt(a, b));
    return {
        groups,
        chapters,
        cards,
        readIndex,
        tellingById: new Map(order.map((t) => [t.id, t])),
        cardOf,
        flashback: flashbacks(idx, order),
        worldCount: Math.max(worlds.size, state.worlds.length > 1 && worlds.size > 0 ? worlds.size : 0),
        untold,
    };
}

/** 一拍的别的几次讲述（阅读顺序），“另讲于”用。 */
export function otherTellings(idx: BeatIndex, data: ArrangeData, telling: Telling): Telling[] {
    return tellingsOf(idx, telling.beatId).filter((t) => t.id !== telling.id && data.readIndex.has(t.id));
}

/** “另讲于第 25 章”“另讲于第 3、25 章”“另讲于 5 处”；同一章写“本章”。 */
export function elsewhereLabel(idx: BeatIndex, telling: Telling, others: readonly Telling[]): string {
    if (others.length === 0) return "";
    if (others.length > 3) return bt("alsoToldInOtherPlaces", {count: others.length});
    const here = others.some((t) => t.chapterId === telling.chapterId);
    const nums = [...new Set(others.filter((t) => t.chapterId !== telling.chapterId).map((t) => idx.chapterById.get(t.chapterId)?.order ?? "?"))];
    const parts = [...(here ? [bt("thisChapter")] : []), ...(nums.length > 0 ? [bt("chapter", {value: nums.join(bt("text3"))})] : [])];
    return bt("alsoToldIn", {parts: parts.join(bt("text3"))});
}
