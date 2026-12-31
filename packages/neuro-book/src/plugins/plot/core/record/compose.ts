/**
 * 对上正文的写入与跟随正文的写入（docs/specs/writing/record.md 输出 2 到 5）。都照写入那一刻的世界与正文重算：等模型回话的那几秒里作者改过、
 * 删过、已经标上了的都算在内。
 */

import type {CanonReadView, WriteRequest} from "@notnotype/nb-canon/schema";

import {FOLLOW_TASK, RECORD_TASK} from "../../shared/record";
import type {Earlier, Matched, RecordComposed, RecordRefs, Yield} from "../../shared/record";
import {readAnswer} from "./answer";
import {matchedOf, RecordDrafts} from "./drafts";
import {chapterBeats} from "./material";
import {followQuote, locateQuote, proseOf, sameQuote} from "./quotes";
import type {Prose, Spot} from "./quotes";

const HELD_NOTE = "写进了正文，但在这一章还不成立，先待定";

const chapterName = (view: CanonReadView, chapter: string): string => `第 ${String(view.chapters.indexOf(chapter) + 1)} 章`;

function requestOf(view: CanonReadView, drafts: RecordDrafts, task: string, input: {readonly requestId: string; readonly chapter: string | null; readonly title: string}): WriteRequest | null {
    const puts = drafts.puts();
    if (puts.length === 0) return null;
    return {
        requestId: input.requestId,
        by: {kind: "task", name: task},
        what: "bookkeeping",
        title: input.title,
        ...(input.chapter === null ? {} : {chapter: input.chapter}),
        baseVersion: view.version,
        puts,
    };
}

/** 扩句的边界可能随正文变，半截稿又断在句子中间：一个含着另一个就算同一句。 */
const sameSentence = (one: string, other: string): boolean => one.includes(other) || other.includes(one);

export function composeRecord(view: CanonReadView, input: {
    readonly chapter: string;
    readonly requestId: string;
    readonly refs: RecordRefs;
    readonly reply: string;
    readonly before: readonly Earlier[];
    readonly yields: readonly Yield[];
}): RecordComposed {
    const {chapter, refs} = input;
    const answer = readAnswer(input.reply, refs.length);
    const prose = proseOf(view.chapterText(chapter) ?? "");
    const beats = new Map(chapterBeats(view, chapter).map((beat) => [beat.change.id, beat]));
    const drafts = new RecordDrafts(view);
    const matched: Matched[] = [];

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
    for (const {change, text} of refs) {
        const beat = beats.get(change);
        // 不在这一章了、话改过了、别处已经标上了：回话说的不是现在这条。
        if (beat === undefined || beat.change.text !== text) continue;
        // 对上过、现在又没写到：是跟着正文没了而退回的，只有撤回过的那几句算作者退掉；不是的，那就是他在别处改回去的，全算。
        const vanished = beat.open.some((telling) => matchedOf(telling)?.off !== undefined);
        const withdrawn = input.before.filter((item) => item.change === change && (item.undone || !vanished));
        const usable = (spots.get(change) ?? []).filter((spot) => !withdrawn.some((item) => sameSentence(item.quote, spot.quote)));
        for (const [index, telling] of beat.open.entries()) {
            const spot = usable[index];
            if (spot === undefined) break;
            drafts.write(change, telling.id, spot);
            matched.push({change, quote: spot.quote});
        }
    }
    for (const {change} of beats.values()) if (change.told.some((telling) => telling.chapter === chapter && matchedOf(telling)?.dropped !== undefined)) drafts.retry(change.id);
    drafts.yield(input.yields, HELD_NOTE);

    const count = new Set(matched.map((item) => item.change)).size;
    const written = new Set([...beats.values()].filter((beat) => beat.written).map((beat) => beat.change.id));
    for (const item of matched) written.add(item.change);
    return {
        readable: answer.readable,
        request: requestOf(view, drafts, RECORD_TASK, {requestId: input.requestId, chapter, title: `${chapterName(view, chapter)}：${String(count)} 条节拍写进了正文`}),
        matched,
        stuck: drafts.stuck,
        missing,
        written: [...written],
    };
}

export function composeFollow(view: CanonReadView, input: {readonly chapter: string | null; readonly requestId: string; readonly yields: readonly Yield[]}): WriteRequest | null {
    const drafts = new RecordDrafts(view);
    const proses = new Map<string, Prose | null>();
    const proseIn = (chapter: string): Prose | null => {
        if (!proses.has(chapter)) {
            const text = view.chapters.includes(chapter) ? view.chapterText(chapter) : undefined;
            proses.set(chapter, text === undefined ? null : proseOf(text));
        }
        return proses.get(chapter)!;
    };
    let gone = 0;
    let back = 0;
    for (const change of view.allChanges()) {
        if (change.status === "undone") continue;
        for (const telling of change.told) {
            const {chapter} = telling;
            const mark = matchedOf(telling);
            if (mark === null || chapter === undefined || (input.chapter !== null && chapter !== input.chapter)) continue;
            const prose = proseIn(chapter);
            // 章不在、正文读不到：不知道写没写，不动。
            if (prose === null) continue;
            if (telling.source === "chapter") {
                const now = followQuote(prose, {quote: telling.quote!, ...(telling.nth === undefined ? {} : {nth: telling.nth})});
                if (now === null) {
                    drafts.erase(change.id, telling.id);
                    gone += 1;
                } else if (now.quote !== telling.quote || now.nth !== telling.nth) drafts.write(change.id, telling.id, now);
            } else if (mark.off !== undefined && mark.off.chapter === chapter && change.certainty !== "idea" && change.status === "active") {
                // 要一字不差才算回来了：另写的一稿里差不多的一句，作者可能刚把它的记账撤回。
                const now = sameQuote(prose, mark.off);
                if (now === null) continue;
                drafts.write(change.id, telling.id, now);
                back += 1;
            }
        }
    }
    drafts.yield(input.yields, HELD_NOTE);
    const title = gone > 0 ? `正文里没有了：${String(gone)} 条节拍退回未写` : back > 0 ? `正文里又有了：${String(back)} 条节拍` : "节拍跟着正文改了原句";
    return requestOf(view, drafts, FOLLOW_TASK, {requestId: input.requestId, chapter: input.chapter, title});
}
