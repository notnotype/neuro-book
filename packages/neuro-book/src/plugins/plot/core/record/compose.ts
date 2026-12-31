/**
 * 对上正文的写入与跟随正文的写入（docs/specs/writing/record.md 输出 2 到 6）。都照写入那一刻的世界与正文重算：等模型回话的那几秒里作者改过、
 * 删过、已经标上了的都算在内。
 */

import type {CanonReadView, StoryChange, WriteRequest} from "@notnotype/nb-canon/schema";

import {FOLLOW_TASK, RECORD_TASK} from "../../shared/record";
import type {Known, Matched, RecordComposed, RecordFollowed, RecordRefs, Yield} from "../../shared/record";
import {readAnswer} from "./answer";
import {matchedOf, RecordDrafts} from "./drafts";
import {chapterBeats} from "./material";
import {holds, isRefused, locateQuote, proseOf, ProseTrail, stands} from "./quotes";
import type {Spot, Traced} from "./quotes";

const HELD_NOTE = "写进了正文，但在这一章还不成立，先待定";

const chapterName = (view: CanonReadView, chapter: string): string => `第 ${String(view.chapters.indexOf(chapter) + 1)} 章`;

function requestOf(view: CanonReadView, drafts: RecordDrafts, task: string, input: {readonly requestId: string; readonly chapter: string; readonly title: string}): WriteRequest | null {
    const puts = drafts.puts();
    if (puts.length === 0) return null;
    return {
        requestId: input.requestId,
        by: {kind: "task", name: task},
        what: "bookkeeping",
        title: input.title,
        chapter: input.chapter,
        baseVersion: view.version,
        puts,
    };
}

const traced = (change: string, {quote, nth}: Spot, was: Traced["was"]): Known => ({change, quote, ...(nth === undefined ? {} : {nth}), ...(was === undefined ? {} : {was: {...was}}), refused: false});

/** 写完以后这一章记着的每一句：对上的、没了还记着的，与作者退掉的。又写着了的不再算退掉。 */
function knownAfter(view: CanonReadView, drafts: RecordDrafts, chapter: string, refused: readonly Known[]): Known[] {
    const written = new Set<string>();
    const known = view.allChanges().flatMap((change) => drafts.told(change).flatMap((telling): readonly Known[] => {
        const mark = matchedOf(telling);
        if (mark === null || telling.chapter !== chapter) return [];
        if (telling.source !== "chapter") return mark.off === undefined ? [] : [traced(change.id, mark.off, mark.was)];
        written.add(`${change.id}\n${telling.quote!}`);
        return [traced(change.id, {quote: telling.quote!, ...(telling.nth === undefined ? {} : {nth: telling.nth})}, mark.was)];
    }));
    return [...known, ...refused.filter((item) => !written.has(`${item.change}\n${item.quote}`))];
}

export function composeRecord(view: CanonReadView, input: {
    readonly chapter: string;
    readonly requestId: string;
    readonly refs: RecordRefs;
    readonly reply: string;
    readonly known: readonly Known[];
    readonly draft: string | null;
    readonly yields: readonly Yield[];
}): RecordComposed {
    const {chapter, refs, draft} = input;
    const answer = readAnswer(input.reply, refs.length);
    const prose = proseOf(view.chapterText(chapter) ?? "");
    const beats = new Map(chapterBeats(view, chapter).map((beat) => [beat.change.id, beat]));
    const drafts = new RecordDrafts(view);
    const matched: Matched[] = [];
    const refused = input.known.filter((item) => item.refused);

    const spots = new Map<string, Spot[]>();
    for (const row of answer.matches) {
        const spot = locateQuote(prose, row.quote, row.paragraph);
        if (spot === null) continue;
        const {change} = refs[row.beat]!;
        const mine = spots.get(change) ?? [];
        if (!mine.some((item) => item.quote === spot.quote && item.nth === spot.nth)) mine.push(spot);
        spots.set(change, mine);
    }
    const missing = refs.filter(({change}) => (beats.get(change)?.open.length ?? 0) > 0 && !spots.has(change)).length;
    // 作者退掉的那句，只有他自己点了、或这一稿里又写了一遍，才再记。
    const allowed = (change: string, quote: string): boolean => draft === null || !refused.some((item) => item.change === change && isRefused(item, quote)) || holds(draft, quote);
    for (const {change, text} of refs) {
        const beat = beats.get(change);
        // 不在这一章了、话改过了、别处已经标上了：回话说的不是现在这条。
        if (beat === undefined || beat.change.text !== text) continue;
        const usable = (spots.get(change) ?? []).filter((spot) => allowed(change, spot.quote));
        for (const [index, telling] of beat.open.entries()) {
            const spot = usable[index];
            if (spot === undefined) break;
            drafts.write(change, telling.id, spot);
            matched.push({change, quote: spot.quote});
        }
    }
    const written = new Set([...beats.values()].filter((beat) => beat.written).map((beat) => beat.change.id));
    for (const item of matched) written.add(item.change);
    // 上次没生效的再试一次；整条待定的不在上面那份清单里，从全部变更里找。
    for (const change of view.allChanges()) {
        if (change.status === "undone" || !change.told.some((telling) => telling.chapter === chapter && isStuck(matchedOf(telling)))) continue;
        drafts.retry(change.id);
        written.add(change.id);
    }
    drafts.yield(input.yields, HELD_NOTE);

    const count = new Set(matched.map((item) => item.change)).size;
    const cleared = new Set(draft === null ? matched.map((item) => item.change) : []);
    return {
        readable: answer.readable,
        request: requestOf(view, drafts, RECORD_TASK, {requestId: input.requestId, chapter, title: count === 0 ? `${chapterName(view, chapter)}：设定变化再试了一次` : `${chapterName(view, chapter)}：${String(count)} 条节拍写进了正文`}),
        matched,
        stuck: drafts.stuck,
        missing,
        written: [...written],
        known: knownAfter(view, drafts, chapter, refused.filter((item) => !cleared.has(item.change))),
    };
}

const isStuck = (mark: ReturnType<typeof matchedOf>): boolean => mark?.held === true || mark?.dropped !== undefined;

export function composeFollow(view: CanonReadView, input: {
    readonly chapter: string;
    readonly requestId: string;
    readonly past: readonly {readonly at: number; readonly text: string}[];
    readonly known: readonly Known[];
    readonly now: number;
    readonly yields: readonly Yield[];
}): RecordFollowed {
    const {chapter, now} = input;
    const text = view.chapters.includes(chapter) ? view.chapterText(chapter) : undefined;
    // 章不在、正文读不到：不知道写没写，不动。
    if (text === undefined) return {request: null, known: [...input.known]};
    const trail = new ProseTrail(input.past.map((item) => ({at: item.at, prose: proseOf(item.text)})), proseOf(text), now);
    const drafts = new RecordDrafts(view);
    const refused = input.known.filter((item) => item.refused || withdrawnElsewhere(view, chapter, item)).map((item): Known => {
        const {quote, nth, was} = trail.refused(item);
        return {...traced(item.change, {quote, ...(nth === undefined ? {} : {nth})}, was), refused: true};
    });
    let gone = 0;
    let back = 0;
    for (const change of view.allChanges()) {
        if (change.status === "undone") continue;
        for (const telling of change.told) {
            const mark = matchedOf(telling);
            if (mark === null || telling.chapter !== chapter) continue;
            const was = mark.was === undefined ? {} : {was: mark.was};
            if (telling.source === "chapter") {
                const spot: Traced = {quote: telling.quote!, ...(telling.nth === undefined ? {} : {nth: telling.nth}), ...was};
                const found = trail.follow(spot);
                if (found === null) {
                    drafts.erase(change.id, telling.id, trail.since(spot), now);
                    gone += 1;
                } else if (found.quote !== telling.quote || found.nth !== telling.nth) drafts.write(change.id, telling.id, found);
            } else if (mark.off !== undefined && mark.off.chapter === chapter && change.certainty !== "idea" && change.status === "active") {
                const found = trail.back({...mark.off, ...was});
                if (found === null || refused.some((item) => item.change === change.id && isRefused(item, found.quote))) continue;
                drafts.write(change.id, telling.id, found);
                back += 1;
            }
        }
    }
    drafts.yield(input.yields, HELD_NOTE);
    const title = gone > 0 ? `正文里没有了：${String(gone)} 条节拍退回未写` : back > 0 ? `正文里又有了：${String(back)} 条节拍` : "节拍跟着正文改了原句";
    return {request: requestOf(view, drafts, FOLLOW_TASK, {requestId: input.requestId, chapter, title}), known: knownAfter(view, drafts, chapter, refused)};
}

/** 上次还对着的，讲述上已经没有这一句的记号了：作者在改动记录里、或直接在节拍上退掉了。移出这一章的不算。 */
function withdrawnElsewhere(view: CanonReadView, chapter: string, known: Known): boolean {
    const change = view.object({kind: "change", id: known.change}) as StoryChange | null | undefined;
    if (change === null || change === undefined) return false;
    const here = change.told.filter((telling) => telling.chapter === chapter);
    return here.some((telling) => telling.source !== "chapter") && !here.some((telling) => {
        const mark = matchedOf(telling);
        return mark !== null && [telling.quote, mark.off?.quote, mark.was?.quote].some((quote) => quote !== undefined && isRefused(known, quote));
    });
}

/** 有对上过的节拍的几章；`loose` 是记着的原句和正文已经不一致的，要跟一遍。 */
export function markedChapters(view: CanonReadView): readonly {readonly chapter: string; readonly loose: boolean}[] {
    const found = new Map<string, boolean>();
    const proses = new Map<string, ReturnType<typeof proseOf>>();
    for (const change of view.allChanges()) {
        for (const telling of change.status === "undone" ? [] : change.told) {
            const {chapter} = telling;
            const mark = matchedOf(telling);
            if (mark === null || chapter === undefined || !view.chapters.includes(chapter)) continue;
            const text = view.chapterText(chapter);
            if (text === undefined) continue;
            const prose = proses.get(chapter) ?? proseOf(text);
            proses.set(chapter, prose);
            const loose = telling.source === "chapter" ? !stands(prose, telling.quote!) : mark.off !== undefined && stands(prose, mark.off.quote);
            found.set(chapter, loose || found.get(chapter) === true);
        }
    }
    return [...found].map(([chapter, loose]) => ({chapter, loose}));
}
