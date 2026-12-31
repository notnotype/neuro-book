/**
 * 把拆好的节拍写进世界（docs/specs/plot/split.md 输出 5 到 9）。每次都照写入那一刻的世界与粗纲重算：拆的几十秒里作者改过、删过、另一个
 * 窗口写过的都算在内，开拆时的样子不作数。撤回以后重做走的也是这里。
 *
 * 先后不在这里排：新的一条只给讲述的次序，故事里的先后由内核按第一次讲到来排，前因夹不进去时内核只是不排，不会拒收整次写入。
 */

import type {CanonReadView, Patch, StoryChange, StoryChangeDraft, TellingDraft} from "@notnotype/nb-canon/schema";

import {DRAFT_QUOTE_MAX, MARK_IDS} from "../../shared/declarations";
import type {SplitBeat} from "../../shared/split";
import {composeCreateBeat} from "../beats/beats";
import {becomesIdea} from "../beats/chapter-items";
import {beatSceneIdOf} from "../beats/checks";
import {causalClosure, chaptersOf, cleanPlaceForWrite, clone, failCompose, getChange, isLiveEntry, liveViewBeats, replaceMark, setDraftMarks, truncateUtf16, WriteStage} from "../beats/helpers";
import {chapterTellingsView, liveSceneOf} from "../beats/read";
import {composeUntellMany} from "../beats/tellings";
import type {BeatComposeResult, BeatWriteContext} from "../beats/types";
import {alignDraft, draftBeats, draftMark, wroteDigest} from "./align";
import type {DraftBeat} from "./align";
import {likeness, plainText, readDraft} from "./clauses";

/** 改过的一句话还是不是原来那条：像到这个程度就当是改了它，不当成删一条、加一条。 */
const SAME_SAID = 0.5;
/** 删掉的那条要更像才算同一句：作者重写过的一句话，是想让它回来。 */
const SAME_DROPPED = 0.8;

export interface SplitWrite {
    readonly chapter: string;
    /** 写入这一刻的粗纲。 */
    readonly text: string;
    readonly beats: readonly SplitBeat[];
    /** 作者去掉了的设定变化：第几条节拍的第几处。 */
    readonly without: ReadonlySet<string>;
}
export const patchKey = (beat: number, patch: number): string => `${String(beat)}:${String(patch)}`;

/** 写进去以后告诉作者的几件事；新建的给临时号。 */
export interface SplitReport {
    readonly added: readonly {readonly id: string; readonly nth: number}[];
    readonly changed: readonly {readonly id: string; readonly nth: number}[];
    /** 粗纲那句改了，作者自己动过或已写进正文，所以节拍没改。 */
    readonly untouched: readonly string[];
    /** 拆的时候这几句又改了，没写进去。 */
    readonly stale: number;
    /** 对上了作者删掉的节拍：没有再写，也不用再拆。 */
    readonly passed: readonly string[];
}

export type SplitComposeResult = BeatComposeResult & {readonly report?: SplitReport};

/** 粗纲里没有了原话、节拍还在这一章的：拆完问作者留不留。 */
export function goneBeats(view: CanonReadView, chapter: string, text: string): DraftBeat[] {
    const beats = draftBeats(view, chapter);
    return alignDraft(readDraft(text), beats, []).lost.filter((beat) => (beat.state === "fresh" || beat.state === "own") && !beat.written);
}

export function composeSplit(ctx: BeatWriteContext, cmd: SplitWrite): SplitComposeResult {
    const {view} = ctx;
    if (!chaptersOf(ctx).includes(cmd.chapter)) return failCompose("not-found", {chapter: cmd.chapter});
    const draft = readDraft(cmd.text);
    const known = draftBeats(view, cmd.chapter);
    const byId = new Map(known.map((beat) => [beat.change.id, beat] as const));
    const aligned = alignDraft(draft, known, []);
    const covered = new Set([...aligned.found.values()].flatMap(({from, to}) => Array.from({length: to - from + 1}, (_none, step) => from + step)));
    const {byId: live} = liveViewBeats(view);

    let stale = 0;
    const incoming = cmd.beats.flatMap((beat, nth) => {
        const place = draft.find(beat.quote)[0];
        if (place === undefined) {
            stale += 1;
            return [];
        }
        // 别的窗口已经写过、或作者停下后又拆过一遍的，不写第二次。
        for (let index = place.from; index <= place.to; index += 1) if (!covered.has(index)) return [{beat, nth, ...place}];
        return [];
    }).sort((a, b) => a.from - b.from || a.nth - b.nth);

    const stage = new WriteStage(view);
    const changed: SplitReport["changed"][number][] = [];
    const untouched: string[] = [];
    const passed: string[] = [];
    /** 第几条拆出来的节拍最后是世界里的哪一条。 */
    const landed = new Map<number, string>();
    /** 每条节拍在粗纲里从第几段起，新的一条据此找前一条。 */
    const startOf = new Map([...aligned.found].map(([id, place]) => [id, place.from] as const));
    const bind = (id: string, quote: string, wrote?: string): void => {
        const target = stage.change(id)!;
        setDraftMarks(target, replaceMark(target.marks, MARK_IDS.fromDraft, draftMark({chapter: cmd.chapter, quote: truncateUtf16(quote, DRAFT_QUOTE_MAX), ...(wrote === undefined ? {} : {wrote})})));
    };

    // 先认同一条：模型说就是它的；再是原话改过的，最像的先配。
    const rest = incoming.filter(({beat, nth, from}) => {
        const same = beat.same === null ? undefined : live.get(beat.same);
        if (same === undefined || same.nature === "fork") return true;
        const mark = byId.get(same.id);
        landed.set(nth, same.id);
        if (mark !== undefined && aligned.found.has(same.id)) return false;
        bind(same.id, beat.quote);
        startOf.set(same.id, from);
        return false;
    });
    const pairs = rest.flatMap((item) => aligned.lost.filter((old) => ![...landed.values()].includes(old.change.id)).map((old) => ({item, old, score: Math.max(likeness(old.mark.quote, item.beat.quote), likeness(old.change.text, item.beat.text))})))
        .filter(({old, score}) => score >= (old.state === "dropped" ? SAME_DROPPED : SAME_SAID))
        .sort((a, b) => b.score - a.score);
    const matched = new Map<number, DraftBeat>();
    const used = new Set<string>();
    for (const {item, old} of pairs) {
        if (matched.has(item.nth) || used.has(old.change.id)) continue;
        matched.set(item.nth, old);
        used.add(old.change.id);
        landed.set(item.nth, old.change.id);
        startOf.set(old.change.id, item.from);
    }

    const fresh = rest.filter(({nth}) => !matched.has(nth));
    for (const {nth} of fresh) landed.set(nth, `tmp:split-${String(nth)}`);

    /** 前因只收还在的，且不能绕回自己。 */
    const causesOf = (beat: SplitBeat, self: string): string[] => {
        const down = self.startsWith("tmp:") ? new Set<string>() : causalClosure(view, new Set([self]), "downstream");
        return [...new Set(beat.causes.flatMap((cause) => {
            const id = "change" in cause ? cause.change : landed.get(cause.nth);
            if (id === undefined || id === self || down.has(id)) return [];
            return id.startsWith("tmp:") || live.has(id) ? [id] : [];
        }))];
    };
    const patchesOf = (beat: SplitBeat, nth: number): Patch[] => beat.patches.filter((patch, index) => !cmd.without.has(patchKey(nth, index)) && isLiveEntry(view, patch.at.entry)).map((patch) => clone(patch));
    const castOf = (beat: SplitBeat): NonNullable<StoryChangeDraft["cast"]> => beat.cast.filter((person) => person.who === undefined || isLiveEntry(view, person.who)).map((person) => ({...person}));
    const seedsOf = (beat: SplitBeat) => beat.seeds.filter((seed) => isLiveEntry(view, seed.foreshadow)).map((seed) => ({kind: MARK_IDS.node, version: 1, foreshadow: seed.foreshadow, role: seed.role}));

    for (const {beat, nth} of rest) {
        const old = matched.get(nth);
        if (old === undefined) continue;
        const {id} = old.change;
        if (old.state === "dropped") {
            passed.push(plainText(beat.quote));
            continue;
        }
        if (old.state !== "fresh") {
            bind(id, beat.quote);
            if (old.state === "own") untouched.push(id);
            continue;
        }
        const target = stage.change(id)!;
        target.text = beat.text;
        const cast = castOf(beat);
        if (cast.length === 0) delete target.cast;
        else target.cast = cast;
        const place = cleanPlaceForWrite(view, beat.place);
        setDraftMarks(target, replaceMark(target.marks, MARK_IDS.where, place === null ? null : {kind: MARK_IDS.where, version: 1, ...place}));
        target.patches = patchesOf(beat, nth);
        const had = new Set((target.causedBy ?? []).map((cause) => cause.change));
        const more = causesOf(beat, id).filter((cause) => !had.has(cause) && earlier(view, cause, old.change));
        if (more.length > 0) target.causedBy = [...(target.causedBy ?? []), ...more.map((change) => ({change}))];
        const first = target.told.find((telling) => telling.chapter === cmd.chapter);
        const nodes = seedsOf(beat).filter((seed) => !(first?.marks ?? []).some((mark) => mark.kind === MARK_IDS.node && mark.foreshadow === seed.foreshadow));
        if (first !== undefined && nodes.length > 0) first.marks = [...(first.marks ?? []), ...nodes];
        bind(id, beat.quote, wroteDigest(target));
        changed.push({id, nth});
    }

    // ── 新的几条：排在粗纲里前一条的后面；前面没有的，排在后一条的前面；都没有就在最后 ──

    const list = chapterTellingsView(view, cmd.chapter);
    /** 这一章从头到尾讲的：已有的讲述，中间插着新的几条。 */
    const sequence: {readonly id: string; readonly told: (typeof list)[number] | null}[] = list.map((told) => ({id: told.changeId, told}));
    for (const {nth, from} of fresh) {
        const id = landed.get(nth)!;
        let previous = -1;
        let next = -1;
        for (const [index, item] of sequence.entries()) {
            const at = startOf.get(item.id);
            if (at === undefined || sequence.findIndex((other) => other.id === item.id) !== index) continue;
            if (at <= from && (previous < 0 || at >= startOf.get(sequence[previous]!.id)!)) previous = index;
            if (at > from && (next < 0 || at < startOf.get(sequence[next]!.id)!)) next = index;
        }
        sequence.splice(previous >= 0 ? previous + 1 : next >= 0 ? next : sequence.length, 0, {id, told: null});
        startOf.set(id, from);
    }

    const added: SplitReport["added"][number][] = [];
    const items = new Map(fresh.map((item) => [landed.get(item.nth)!, item] as const));
    let order = 0;
    let perspective = sequence.find((item) => item.told !== null)?.told?.perspectiveId ?? null;
    for (const [index, item] of sequence.entries()) {
        if (item.told !== null) {
            order = Math.max(order + 1, item.told.telling.order ?? 0);
            perspective = item.told.perspectiveId;
            continue;
        }
        order += 1;
        const {beat, nth} = items.get(item.id)!;
        const built = composeCreateBeat(ctx, {id: item.id, text: beat.text, cast: castOf(beat), causedBy: causesOf(beat, item.id).map((change) => ({change})), ...(beat.place === null ? {} : {place: beat.place})});
        if (!built.ok) return built;
        const put = built.puts[0]!.after as StoryChangeDraft;
        if (put.cast?.length === 0) delete put.cast;
        put.patches = patchesOf(beat, nth);
        const seeds = seedsOf(beat);
        const marks = [...(perspective === null ? [] : [{kind: MARK_IDS.tellingPerspective, version: 1, perspective}]), ...seeds];
        put.told = [{source: "outline", chapter: cmd.chapter, order, anchor: truncateUtf16(beat.text, 80), ...(marks.length === 0 ? {} : {marks})} satisfies TellingDraft];
        // 前后两条在同一场戏里：中间这一条也在那一场里。
        const scene = sceneBetween(view, sequence, index);
        setDraftMarks(put, [...(put.marks ?? []), ...(scene === null ? [] : [{kind: MARK_IDS.inScene, version: 1, scene}])]);
        setDraftMarks(put, [...(put.marks ?? []), draftMark({chapter: cmd.chapter, quote: truncateUtf16(beat.quote, DRAFT_QUOTE_MAX), wrote: wroteDigest(put)})]);
        stage.putChange(item.id, put);
        added.push({id: item.id, nth});
    }

    const puts = stage.puts();
    return {ok: true, puts, receipt: puts.length === 0 ? {noop: true} : {}, report: {added, changed, untouched, stale, passed}};
}

/** 前因在故事里要早于它；有一边没排先后时不拦，由内核排。 */
function earlier(view: CanonReadView, cause: string, effect: StoryChange): boolean {
    if (cause.startsWith("tmp:")) return false;
    const at = getChange(view, cause)?.at;
    return at === undefined || effect.at === undefined || at < effect.at;
}

function sceneBetween(view: CanonReadView, sequence: readonly {readonly told: {readonly changeId: string} | null}[], index: number): string | null {
    const sceneOf = (item: {readonly told: {readonly changeId: string} | null} | undefined): string | null => {
        const change = item === undefined || item.told === null ? null : getChange(view, item.told.changeId);
        return change === null ? null : (liveSceneOf(view, beatSceneIdOf(change))?.id ?? null);
    };
    const before = sceneOf(sequence.slice(0, index).findLast((item) => item.told !== null));
    return before !== null && before === sceneOf(sequence.slice(index + 1).find((item) => item.told !== null)) ? before : null;
}

/** 粗纲里没有了的话，作者说留着：去掉标注，它们就是作者自己的几条，以后再拆不再问。 */
export function composeKeepBeats(ctx: BeatWriteContext, beats: readonly string[]): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    for (const id of beats) {
        const target = stage.change(id);
        if (target === null) return failCompose("not-found", {change: id});
        setDraftMarks(target, replaceMark(target.marks, MARK_IDS.fromDraft, null));
    }
    return {ok: true, puts: stage.puts(), receipt: {}};
}

/** 粗纲里没有了的话，作者说不要了：移出本章，做法同一条一条地移，合成一次写入。 */
export function composeRemoveBeats(ctx: BeatWriteContext, cmd: {readonly chapter: string; readonly beats: readonly string[]}): BeatComposeResult {
    const wanted = new Set(cmd.beats);
    const untold = composeUntellMany(ctx, chapterTellingsView(ctx.view, cmd.chapter).filter((item) => wanted.has(item.changeId)).map((item) => ({changeId: item.changeId, tellingId: item.telling.id})));
    if (!untold.ok) return untold;
    return {...untold, puts: untold.puts.map((put) => {
        const change = put.ref.kind === "change" && wanted.has(put.ref.id) && put.after !== null ? getChange(ctx.view, put.ref.id) : null;
        return change === null || !becomesIdea(change, cmd.chapter) ? put : {...put, after: {...(put.after as StoryChangeDraft), certainty: "idea" as const}};
    })};
}

/** 拆完单独去掉一处设定变化。这条仍算没被作者动过：去掉的是拆错的，不是作者改写了它。 */
export function composeDropPatch(ctx: BeatWriteContext, cmd: {readonly beat: string; readonly patch: Pick<Patch, "op" | "at">}): BeatComposeResult {
    const stage = new WriteStage(ctx.view);
    const target = stage.change(cmd.beat);
    const index = target?.patches.findIndex((patch) => patch.op === cmd.patch.op && patch.at.entry === cmd.patch.at.entry && patch.at.path === cmd.patch.at.path) ?? -1;
    if (target === null || index < 0) return failCompose("not-found", {change: cmd.beat});
    const mark = (target.marks ?? []).find((item) => item.kind === MARK_IDS.fromDraft);
    const untouched = mark !== undefined && mark.wrote === wroteDigest(target);
    target.patches.splice(index, 1);
    if (untouched) setDraftMarks(target, replaceMark(target.marks, MARK_IDS.fromDraft, {...mark, wrote: wroteDigest(target)}));
    return {ok: true, puts: stage.puts(), receipt: {}};
}
