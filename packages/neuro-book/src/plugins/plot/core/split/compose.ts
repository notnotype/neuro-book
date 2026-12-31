/**
 * 把拆好的节拍写进世界（docs/specs/plot/split.md 输出 5 到 9）。每次都照写入那一刻的世界与粗纲重算：拆的几十秒里作者改过、删过、另一个
 * 窗口写过的都算在内，开拆时的样子不作数。撤回以后重做走的也是这里。
 *
 * 再拆只有一条规则：**上次拆出来、作者没动过的那几条，换成对着同一个底子重新算的一份；作者动过的一个字不改。** 分四步：
 *
 * 1. 认身份：原话改过的旧节拍，各是新拆出的哪一条（`matchBeats`）。
 * 2. 换内容：没动过的换成新的说法，作者动过的只认下新的原话，没有旧的就是新的一条；一句话的几条并成一条时，多出来的旧条收掉。
 * 3. 重排设定：章里拆出来的几条按故事里的先后重算一遍补丁的写法（`settings.ts`），前面多一条、少一条都不会让后面的失效。
 * 4. 记住看过的：交去拆的每一段，写完以后不是有了节拍，就是记进 `passed`，不会一直停在“更新节拍”。
 *
 * 先后不在这里排：新的一条只给讲述的次序，故事里的先后由内核按第一次讲到来排，前因夹不进去时内核只是不排，不会拒收整次写入。
 */

import {canonicalJson} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Patch, StoryChange, StoryChangeDraft, TellingDraft} from "@notnotype/nb-canon/schema";

import {DRAFT_QUOTE_MAX, MARK_IDS} from "../../shared/declarations";
import type {SplitBeat, SplitResult} from "../../shared/split";
import {composeCreateBeat, composeDeleteBeat} from "../beats/beats";
import {becomesIdea} from "../beats/chapter-items";
import {beatSceneIdOf} from "../beats/checks";
import {causalClosure, chaptersOf, cleanPlaceForWrite, failCompose, getChange, isLiveEntry, liveViewBeats, replaceMark, setDraftMarks, truncateUtf16, WriteStage} from "../beats/helpers";
import {chapterTellingsView, compareBeats, liveSceneOf} from "../beats/read";
import {composeUntellMany} from "../beats/tellings";
import type {BeatComposeResult, BeatWriteContext} from "../beats/types";
import {alignDraft, draftBeats, draftMark, draftMarkOf, wroteDigest} from "./align";
import type {DraftBeat, DraftMark} from "./align";
import {coverage, likeness, plainText, readDraft} from "./clauses";
import type {DraftText} from "./clauses";
import {matchBeats} from "./match";
import {advance, barePatch, fitPatches, isBroken, plainPatches, rowsBefore, settingKey} from "./settings";

/** 旧节拍说的事，粗纲改过的那句还说着这么多就算还在（与旧原话说的比）。 */
const STILL_SAID = 0.6;
/** 新的几条说了旧节拍的这么多，就算并进去了。 */
const TOLD_AGAIN = 0.5;
/** 节拍与它的原话连这么点字都不共用，就没法照字面比。 */
const TOO_LOOSE = 0.2;
/** 比不出来时，整句话像到这个程度算还是那几件事。 */
const NEARLY_SAME = 0.8;

export interface SplitWrite extends Pick<SplitResult, "chapter" | "beats" | "again" | "seen" | "rows"> {
    /** 写入这一刻的粗纲。 */
    readonly text: string;
    /** 作者去掉了的设定变化：第几条节拍的哪一处（`withoutKey`）。 */
    readonly without: ReadonlySet<string>;
}
export const withoutKey = (nth: number, setting: string): string => `${String(nth)}:${setting}`;

/** 写进去以后告诉作者的几件事；新建的给临时号。 */
export interface SplitReport {
    readonly added: readonly {readonly id: string; readonly nth: number}[];
    readonly changed: readonly {readonly id: string; readonly nth: number}[];
    /** 粗纲那句改了，作者自己动过或已写进正文，所以节拍没改。 */
    readonly untouched: readonly string[];
    /** 粗纲那句改了，它的节拍已经挪到别的章：没改，这一章也不另建。 */
    readonly elsewhere: readonly string[];
    /** 拆的时候这几句又改了，没写进去。 */
    readonly stale: number;
    /** 看过了、没有节拍的几段，只留字的写法：下次不用再拆。 */
    readonly passed: readonly string[];
}

export type SplitComposeResult = BeatComposeResult & {readonly report?: SplitReport};

/** 粗纲里没有了原话、节拍还在这一章的：拆完问作者留不留。 */
export function goneBeats(view: CanonReadView, chapter: string, text: string): DraftBeat[] {
    const beats = draftBeats(view, chapter);
    return alignDraft(readDraft(text), beats, []).lost.filter((beat) => (beat.state === "fresh" || beat.state === "own") && !beat.written);
}

const stepsOf = ({from, to}: {readonly from: number; readonly to: number}): number[] => Array.from({length: to - from + 1}, (_none, step) => from + step);

interface Incoming {
    readonly beat: SplitBeat;
    readonly nth: number;
    readonly from: number;
    readonly to: number;
    /** 在粗纲里的位置：一段话拆成的几条都从同一段起，段号后面的小数分出它们的先后。 */
    readonly at: number;
}

/** 还没有节拍的几句，按粗纲里的先后；同一句话写了几遍时，认拆的是哪一遍。 */
function incomingOf(draft: DraftText, beats: readonly SplitBeat[], covered: ReadonlySet<number>): {readonly incoming: readonly Incoming[]; readonly stale: number} {
    const incoming: Omit<Incoming, "at">[] = [];
    let stale = 0;
    for (const [nth, beat] of beats.entries()) {
        const place = draft.find(beat.quote)[beat.copy ?? 0];
        if (place === undefined) stale += 1;
        // 别的窗口已经写过、或作者停下后又拆过一遍的，不写第二次。
        else if (stepsOf(place).some((index) => !covered.has(index))) incoming.push({beat, nth, ...place});
    }
    const sorted = incoming.sort((a, b) => a.from - b.from || a.nth - b.nth);
    return {incoming: sorted.map((item, index) => ({...item, at: item.from + (index + 1) / (sorted.length + 1)})), stale};
}

export function composeSplit(ctx: BeatWriteContext, cmd: SplitWrite): SplitComposeResult {
    const {view} = ctx;
    if (!chaptersOf(ctx).includes(cmd.chapter)) return failCompose("not-found", {chapter: cmd.chapter});
    const draft = readDraft(cmd.text);
    const known = draftBeats(view, cmd.chapter);
    const byId = new Map(known.map((beat) => [beat.change.id, beat] as const));
    const aligned = alignDraft(draft, known, [], cmd.again);
    const {byId: live} = liveViewBeats(view);
    const list = chapterTellingsView(view, cmd.chapter);
    const {incoming, stale} = incomingOf(draft, cmd.beats, new Set([...aligned.found.values()].flatMap(stepsOf)));

    const stage = new WriteStage(view);
    const changed: SplitReport["changed"][number][] = [];
    const untouched: string[] = [];
    const elsewhere: string[] = [];
    /** 第几条拆出来的节拍最后是世界里的哪一条。 */
    const landed = new Map<number, string>();
    /** 每条节拍在粗纲里从第几段起，新的一条据此找前一条。 */
    const startOf = new Map([...aligned.found].map(([id, place]) => [id, place.from] as const));
    const counted = cmd.again && known.every((beat) => beat.state === "dropped") ? [] : known;
    /** 每句话各遍的号码与它在第几段；找不到了的那一遍也占着号。 */
    const copies = new Map<string, {readonly from: number | null; readonly copy: number}[]>();
    const copiesOf = (quote: string) => copies.get(plainText(quote)) ?? copies.set(plainText(quote), []).get(plainText(quote))!;
    for (const {change, mark} of counted) copiesOf(mark.quote).push({from: aligned.found.get(change.id)?.from ?? null, copy: mark.copy ?? 0});
    /** 这一条说的是哪句话的哪一遍。 */
    const sourceOf = (item: Incoming): Pick<DraftMark, "quote" | "copy"> => {
        const quote = truncateUtf16(item.beat.quote, DRAFT_QUOTE_MAX);
        const all = copiesOf(quote);
        const known = all.find(({from}) => from === item.from)?.copy;
        const copy = known ?? Math.max(-1, ...all.map((one) => one.copy)) + 1;
        if (known === undefined) all.push({from: item.from, copy});
        return {quote, copy};
    };
    /** 改这条节拍的来处；没说到的几项照旧。 */
    const sources = new Map<string, Pick<DraftMark, "quote" | "copy">>();
    const bind = (id: string, mark: Partial<DraftMark>): void => {
        if (mark.quote !== undefined) sources.set(id, {quote: mark.quote, copy: mark.copy ?? 0});
        const target = stage.change(id)!;
        const now = draftMarkOf(target);
        setDraftMarks(target, replaceMark(target.marks, MARK_IDS.fromDraft, draftMark({...now, chapter: cmd.chapter, quote: now?.quote ?? "", ...mark})));
    };

    // ── 认身份 ──

    /** 模型说的那一条：原话改过的留给配对，别的就认了。返回认没认。 */
    const settled = (item: Incoming): boolean => {
        const same = item.beat.same === null ? undefined : live.get(item.beat.same);
        if (same === undefined || same.nature === "fork") return false;
        const mark = byId.get(same.id);
        if (mark !== undefined && !aligned.found.has(same.id)) return false;
        landed.set(item.nth, same.id);
        // 作者自己记的一条，粗纲里也说了：认下原话。来处已经有了的（这一章别的句子、别的章）只是又说了一遍，来处不动。
        if (draftMarkOf(same) === null && list.some((told) => told.changeId === same.id)) {
            bind(same.id, {chapter: cmd.chapter, ...sourceOf(item)});
            startOf.set(same.id, item.at);
        }
        return true;
    };
    const rest = incoming.filter((item) => !settled(item));
    const claimed = new Set(landed.values());
    // 拆的途中才删掉的，删的是旧的那句，不是不要新的这句。
    const olds = aligned.lost.filter((old) => !claimed.has(old.change.id) && !(old.state === "dropped" && cmd.seen.includes(old.change.id)));
    const matched = new Map([...matchBeats(
        olds.map(({change, mark, state, place}) => ({id: change.id, quote: mark.quote, text: change.text, place: state === "dropped" ? null : place, dropped: state === "dropped"})),
        rest.map(({beat}) => beat),
    )].map(([at, id]) => [rest[at]!.nth, byId.get(id)!] as const));
    for (const {nth, at} of rest) {
        const old = matched.get(nth);
        if (old?.state === "dropped") continue;
        landed.set(nth, old?.change.id ?? `tmp:split-${String(nth)}`);
        if (old !== undefined) startOf.set(old.change.id, at);
    }
    const fresh = rest.filter(({nth}) => !matched.has(nth));
    const redone = rest.filter(({nth}) => matched.get(nth)?.state === "fresh");

    // ── 换内容 ──

    /** 前因只收还在的，且不能绕回自己。 */
    const causesOf = (beat: SplitBeat, self: string): string[] => {
        const down = self.startsWith("tmp:") ? new Set<string>() : causalClosure(view, new Set([self]), "downstream");
        return [...new Set(beat.causes.flatMap((cause) => {
            const id = "change" in cause ? cause.change : landed.get(cause.nth);
            if (id === undefined || id === self || down.has(id)) return [];
            return id.startsWith("tmp:") || live.has(id) ? [id] : [];
        }))];
    };
    const castOf = (beat: SplitBeat): NonNullable<StoryChangeDraft["cast"]> => beat.cast.filter((person) => person.who === undefined || isLiveEntry(view, person.who)).map((person) => ({...person}));
    const seedsOf = (beat: SplitBeat) => beat.seeds.filter((seed) => isLiveEntry(view, seed.foreshadow)).map((seed) => ({kind: MARK_IDS.node, version: 1, foreshadow: seed.foreshadow, role: seed.role}));

    const leftovers = settleLeftovers(ctx, stage, {olds: olds.filter((old) => old.state !== "dropped" && !landedOn(landed, old)), items: rest, matched});
    for (const {old, item} of leftovers.kept) {
        if (old.state === "away") {
            elsewhere.push(old.change.id);
            continue;
        }
        bind(old.change.id, sourceOf(item));
        startOf.set(old.change.id, item.at);
        if (old.state === "own") untouched.push(old.change.id);
    }
    /** 这一条不写哪几处设定：作者去掉过的，与同一句话里留着的旧条已经写着的。 */
    const refusedOf = (item: Incoming): {readonly without: readonly string[]; readonly taken: (patch: Patch) => boolean} => {
        const old = matched.get(item.nth);
        const near = <T extends {readonly item: Incoming}>(all: readonly T[]): T[] => all.filter((left) => left.item.from === item.from);
        const before = [...(old?.mark.without ?? []), ...near(leftovers.merged).flatMap((left) => left.old.mark.without ?? [])];
        const said = item.beat.patches.map(settingKey).filter((key) => cmd.without.has(withoutKey(item.nth, key)));
        const written = (all: readonly DraftBeat[]): Patch[] => plainPatches(all.flatMap((beat) => beat.change.patches as readonly Patch[]));
        const kept = written(near(leftovers.kept).map((left) => left.old));
        const [same, theirs, own] = [new Set(kept.map((patch) => canonicalJson(barePatch(patch)))), new Set(kept.map(settingKey)), new Set(written(old === undefined ? [] : [old]).map(settingKey))];
        return {
            without: [...new Set([...before, ...said])],
            // 粗纲把数改了时两边写的不一样，说的还是同一笔：以前只有留着的那条写这一处的，这里不再写一遍。
            taken: (patch) => same.has(canonicalJson(barePatch(patch))) || (theirs.has(settingKey(patch)) && !own.has(settingKey(patch))),
        };
    };
    const patchesOf = (item: Incoming, {without, taken}: ReturnType<typeof refusedOf>): Patch[] => item.beat.patches
        .filter((patch) => !without.includes(settingKey(patch)) && !taken(patch) && isLiveEntry(view, patch.at.entry))
        .map((patch) => structuredClone(patch));

    for (const item of rest) {
        const {beat, nth} = item;
        const old = matched.get(nth);
        if (old === undefined || old.state === "dropped") continue;
        const {id} = old.change;
        if (old.state === "away") {
            elsewhere.push(id);
            continue;
        }
        if (old.state !== "fresh") {
            bind(id, sourceOf(item));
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
        const refused = refusedOf(item);
        target.patches = patchesOf(item, refused);
        const had = new Set((target.causedBy ?? []).map((cause) => cause.change));
        const more = causesOf(beat, id).filter((cause) => !had.has(cause) && earlier(view, cause, old.change));
        if (more.length > 0) target.causedBy = [...(target.causedBy ?? []), ...more.map((change) => ({change}))];
        bind(id, {...sourceOf(item), without: refused.without, seeds: reseed(target, cmd.chapter, old.mark.seeds ?? [], seedsOf(beat))});
        changed.push({id, nth});
    }

// ── 新的几条：排在粗纲里前一条的后面；前面没有的，排在后一条的前面；都没有就在最后 ──

    /** 这一章从头到尾讲的：已有的讲述，中间插着新的几条。 */
    const sequence: {readonly id: string; readonly told: (typeof list)[number] | null}[] = list.map((told) => ({id: told.changeId, told}));
    for (const {nth, at: from} of fresh) {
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
    const orders = placeOrders(view, cmd.chapter, sequence);
    let perspective = sequence.find((item) => item.told !== null)?.told?.perspectiveId ?? null;
    for (const [index, item] of sequence.entries()) {
        if (item.told !== null) {
            perspective = item.told.perspectiveId;
            continue;
        }
        const {beat, nth} = items.get(item.id)!;
        const refused = refusedOf(items.get(item.id)!);
        const built = composeCreateBeat(ctx, {id: item.id, text: beat.text, cast: castOf(beat), causedBy: causesOf(beat, item.id).map((change) => ({change})), ...(beat.place === null ? {} : {place: beat.place})});
        if (!built.ok) return built;
        const put = built.puts[0]!.after as StoryChangeDraft;
        if (put.cast?.length === 0) delete put.cast;
        put.patches = patchesOf(items.get(item.id)!, refused);
        const seeds = seedsOf(beat);
        const source = sourceOf(items.get(item.id)!);
        const marks = [...(perspective === null ? [] : [{kind: MARK_IDS.tellingPerspective, version: 1, perspective}]), ...seeds];
        put.told = [{source: "outline", chapter: cmd.chapter, order: orders.get(item.id)!, anchor: truncateUtf16(beat.text, 80), ...(marks.length === 0 ? {} : {marks})} satisfies TellingDraft];
        // 前后两条在同一场戏里：中间这一条也在那一场里。
        const scene = sceneBetween(view, sequence, index);
        setDraftMarks(put, [...(put.marks ?? []), ...(scene === null ? [] : [{kind: MARK_IDS.inScene, version: 1, scene}])]);
        setDraftMarks(put, [...(put.marks ?? []), draftMark({chapter: cmd.chapter, ...source, without: refused.without, seeds: seeds.map((seed) => seed.foreshadow)})]);
        stage.putChange(item.id, put);
        sources.set(item.id, source);
        added.push({id: item.id, nth});
    }

    // ── 重排设定，封上“没动过” ──

    const story = storyOrder(view, list);
    const written = new Set([...redone, ...fresh].map(({nth}) => landed.get(nth)!));
    const there = rowsBefore(story, cmd.rows);
    const sorted = story.map((change) => change.id);
    for (const [index, item] of sequence.entries()) {
        if (item.told !== null) continue;
        // 内核把新的一条排在讲述里前一条的后面。
        const before = sequence.slice(0, index).findLast((other) => sorted.includes(other.id));
        sorted.splice(before === undefined ? 0 : sorted.indexOf(before.id) + 1, 0, item.id);
    }
    refit(view, stage, sorted, there, known, written);

    // ── 记住看过的：交去拆、写完仍没有节拍的几段 ──

    const placed = new Map(sequence.map(({id}, index) => [id, index] as const).reverse());
    const now = [...counted, ...[...sources.keys()].filter((id) => !byId.has(id)).map((id) => ({change: {id} as StoryChange, mark: {chapter: cmd.chapter, quote: ""}, state: "own" as const, written: false}))]
        .map((beat) => ({...beat, mark: {...beat.mark, ...sources.get(beat.change.id)}, place: placed.get(beat.change.id) ?? null}));
    const open = new Set(alignDraft(draft, now, []).pending);
    const passed = [...new Set(incoming.flatMap(stepsOf).filter((index) => open.has(index)).map((index) => draft.plain(index)))];

    const puts = stage.puts();
    return {ok: true, puts, receipt: puts.length === 0 ? {noop: true} : {}, report: {added, changed, untouched, elsewhere, stale, passed}};
}

const landedOn = (landed: ReadonlyMap<number, string>, old: DraftBeat): boolean => [...landed.values()].includes(old.change.id);

interface Leftover {
    readonly old: DraftBeat;
    /** 它那句话改成了哪一条的原话。 */
    readonly item: Incoming;
}
/**
 * 没配上的旧节拍里，那句话其实还在、只是改了说法的：
 *
 * - 新的几条已经说到它了：没动过的收掉，不然同一件事记两遍、设定算两次；
 * - 没说到（模型漏了，或作者改过、挪到别的章了）：留着，由调用方认下新的原话。
 *
 * 粗纲真的不再提的不在里面，留给拆完那一问。
 */
function settleLeftovers(ctx: BeatWriteContext, stage: WriteStage, {olds, items, matched}: {readonly olds: readonly DraftBeat[]; readonly items: readonly Incoming[]; readonly matched: ReadonlyMap<number, DraftBeat>}): {readonly kept: readonly Leftover[]; readonly merged: readonly Leftover[]} {
    const kept: Leftover[] = [];
    const merged: Leftover[] = [];
    for (const old of olds) {
        const {quote} = old.mark;
        const same = items.filter((item) => {
            const other = matched.get(item.nth)?.mark.quote;
            if (other === undefined) return false;
            // 与配上的那条出自同一句；或者两句并成了一句，去掉那条说的，剩下的正是它说的。
            return plainText(other).includes(plainText(quote)) || plainText(quote).includes(plainText(other)) || coverage(quote, item.beat.quote, other) >= STILL_SAID;
        });
        const said = items.filter((item) => same.some((other) => other.from === item.from));
        if (said.length === 0) continue;
        const before = coverage(old.change.text, quote);
        const now = coverage(old.change.text, said.map((item) => item.beat.quote).join("\n"));
        const [closest] = [...said].sort((a, b) => likeness(quote, b.beat.quote) - likeness(quote, a.beat.quote));
        // 节拍换了说法、与原话没几个字一样时比不出来，只好看整句话改了多少。
        if (before >= TOO_LOOSE ? now < before * STILL_SAID : likeness(quote, closest!.beat.quote) < NEARLY_SAME) continue;
        const left = {old, item: closest!};
        const written = said.filter(({nth}) => matched.get(nth) === undefined || matched.get(nth)!.state === "fresh");
        const settings = new Set(written.flatMap(({beat}) => beat.patches.map(settingKey)));
        const own = plainPatches(old.change.patches as readonly Patch[]).map(settingKey);
        const told = coverage(old.change.text, written.map(({beat}) => beat.text).join("\n")) >= TOLD_AGAIN || (own.length > 0 && own.every((key) => settings.has(key)));
        const gone = old.state === "fresh" && written.length > 0 && told ? composeDeleteBeat(ctx, old.change.id) : null;
        // 来处也去掉：作者把那句话改回去时，要能重新拆出来。
        if (gone?.ok === true && stage.adopt(gone.puts)) {
            const target = stage.change(old.change.id)!;
            setDraftMarks(target, replaceMark(target.marks, MARK_IDS.fromDraft, null));
            merged.push(left);
        } else kept.push(left);
    }
    return {kept, merged};
}

/** 伏笔跟着新的说法：以前标的、现在不提的去掉；以前标过、作者去掉了的不再标。返回以后算拆分标上的那几个。 */
function reseed(target: StoryChangeDraft, chapter: string, before: readonly string[], nodes: readonly {readonly kind: string; readonly version: number; readonly foreshadow: string; readonly role: string}[]): readonly string[] {
    const first = target.told.find((telling) => telling.chapter === chapter);
    if (first === undefined) return before;
    const said = new Set(nodes.map((node) => node.foreshadow));
    const isNode = (mark: {readonly kind: string}): mark is {readonly kind: string; readonly foreshadow: string} => mark.kind === MARK_IDS.node;
    const rest = (first.marks ?? []).filter((mark) => !(isNode(mark) && before.includes(mark.foreshadow) && !said.has(mark.foreshadow)));
    const marked = new Set(rest.filter(isNode).map((mark) => mark.foreshadow));
    const more = nodes.filter((node) => !marked.has(node.foreshadow) && !before.includes(node.foreshadow));
    if (rest.length + more.length === 0) delete first.marks;
    else first.marks = [...rest, ...more];
    return [...before.filter((id) => said.has(id)), ...more.map((node) => node.foreshadow)];
}

/** 这一章讲到的几条，按故事里的先后；设想不算数。 */
function storyOrder(view: CanonReadView, list: readonly {readonly changeId: string}[]): StoryChange[] {
    return [...new Set(list.map((told) => told.changeId))].flatMap((id) => {
        const change = getChange(view, id);
        return change === null || change.certainty === "idea" ? [] : [change];
    }).sort(compareBeats);
}

/**
 * 照先后重算补丁的写法。`written` 里的是这次写的；别的几条只在不改就不生效时才换写法，意思不变。作者自己记的、说过留着的也换：前面插进来的
 * 一条先加了那一行，它们的“加一行”就不算数了，作者写的设定会悄悄没掉。
 */
function refit(view: CanonReadView, stage: WriteStage, order: readonly string[], there: Map<string, boolean>, known: readonly DraftBeat[], written: ReadonlySet<string> = new Set()): void {
    const fresh = new Set(known.filter((beat) => beat.state === "fresh").map((beat) => beat.change.id));
    for (const id of order) {
        if (written.has(id)) {
            const target = stage.change(id)!;
            target.patches = fitPatches(target.patches, there);
            seal(target);
            continue;
        }
        const staged = stage.peek(id);
        if (staged?.status === "undone") continue;
        const patches = (staged ?? getChange(view, id))!.patches as readonly Patch[];
        if (!isBroken(patches, there)) {
            advance(patches, there);
            continue;
        }
        const target = stage.change(id)!;
        target.patches = fitPatches(plainPatches(patches), there);
        if (fresh.has(id)) seal(target);
    }
}

/** 记下拆的时候写成的样子：以后对得上就是没人动过。 */
function seal(target: StoryChangeDraft): void {
    const mark = draftMarkOf(target)!;
    setDraftMarks(target, replaceMark(target.marks, MARK_IDS.fromDraft, draftMark({...mark, wrote: wroteDigest(target)})));
}

/**
 * 新的几条各给第几号，写进去以后正好在 `sequence` 里的位置上。内核遇到撞号时把后面的往后挪，挪的时候删掉的、收起的节拍也占着号，
 * 所以照内核挪动的规则（`telling-writes.ts`）从头推一遍，不能只看还在的几条。
 */
function placeOrders(view: CanonReadView, chapter: string, sequence: readonly {readonly id: string; readonly told: {readonly telling: {readonly id: string}} | null}[]): ReadonlyMap<string, number> {
    const after = new Map<string | null, string[]>();
    let previous: string | null = null;
    for (const {id, told} of sequence) {
        if (told !== null) previous = told.telling.id;
        else after.set(previous, [...(after.get(previous) ?? []), id]);
    }
    const orders = new Map<string, number>();
    const taken = new Set<number>();
    const place = (behind: string | null, at: number): void => {
        for (const id of after.get(behind) ?? []) {
            do at += 1; while (taken.has(at));
            taken.add(at);
            orders.set(id, at);
        }
    };
    place(null, 0);
    const members = view.allChanges().flatMap((change) => change.told).filter((telling) => telling.chapter === chapter).map((telling) => ({id: telling.id, order: telling.order ?? 0})).sort((a, b) => a.order - b.order);
    let floor = Number.NEGATIVE_INFINITY;
    for (const {id, order} of members) {
        let now = order;
        if (taken.has(order) || order < floor) {
            now = Math.max(order, floor);
            while (taken.has(now)) now += 1;
            floor = now + 1;
        } else floor = Number.NEGATIVE_INFINITY;
        place(id, now);
    }
    return orders;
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

/** 粗纲里没有了的话，作者说不要了：移出本章，做法同一条一条地移，合成一次写入。它加出来的列表行没了，后面接着改那一行的换成加一行。 */
export function composeRemoveBeats(ctx: BeatWriteContext, cmd: {readonly chapter: string; readonly beats: readonly string[]}): BeatComposeResult {
    const {view} = ctx;
    const wanted = new Set(cmd.beats);
    const list = chapterTellingsView(view, cmd.chapter);
    const untold = composeUntellMany(ctx, list.filter((item) => wanted.has(item.changeId)).map((item) => ({changeId: item.changeId, tellingId: item.telling.id})));
    if (!untold.ok) return untold;
    const stage = new WriteStage(view);
    stage.adopt(untold.puts.map((put) => {
        const change = put.ref.kind === "change" && wanted.has(put.ref.id) && put.after !== null ? getChange(view, put.ref.id) : null;
        return change === null || !becomesIdea(change, cmd.chapter) ? put : {...put, after: {...(put.after as StoryChangeDraft), certainty: "idea" as const}};
    }));
    const story = storyOrder(view, list);
    // 还在别的章讲着的，变化照旧算数。
    const still = story.filter((change) => !wanted.has(change.id) || stage.peek(change.id)?.certainty !== "idea");
    refit(view, stage, still.map((change) => change.id), rowsBefore(story, []), draftBeats(view, cmd.chapter));
    return {...untold, puts: stage.puts()};
}

/** 去掉的是哪几处，重做那次拆分时照样不写。 */
export type DropPatchResult = BeatComposeResult & {readonly dropped?: readonly string[]};

/**
 * 拆完单独去掉一处设定变化。这条仍算没被作者动过：去掉的是拆错的，不是作者改写了它；去掉过哪一处记在来处上，以后再拆也不写回来。
 */
export function composeDropPatch(ctx: BeatWriteContext, cmd: {readonly chapter: string; readonly beat: string; readonly patch: Pick<Patch, "op" | "at">}): DropPatchResult {
    const {view} = ctx;
    const known = draftBeats(view, cmd.chapter);
    const beat = known.find((item) => item.change.id === cmd.beat);
    const patches = (beat?.change.patches ?? []) as readonly Patch[];
    const found = patches.find((patch) => patch.op === cmd.patch.op && patch.at.entry === cmd.patch.at.entry && patch.at.path === cmd.patch.at.path);
    if (beat === undefined || found === undefined) return failCompose("not-found", {change: cmd.beat});
    const dropped = [...new Set(plainPatches([found]).map(settingKey))];
    const stage = new WriteStage(view);
    const target = stage.change(cmd.beat)!;
    target.patches = plainPatches(patches).filter((patch) => !dropped.includes(settingKey(patch)));
    setDraftMarks(target, replaceMark(target.marks, MARK_IDS.fromDraft, draftMark({...beat.mark, without: [...new Set([...(beat.mark.without ?? []), ...dropped])]})));
    const story = storyOrder(view, chapterTellingsView(view, cmd.chapter));
    refit(view, stage, story.map((change) => change.id), rowsBefore(story, []), known, new Set(beat.state === "fresh" ? [cmd.beat] : []));
    return {ok: true, puts: stage.puts(), receipt: {}, dropped};
}
