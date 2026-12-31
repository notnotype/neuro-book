/**
 * 一条节拍在细纲与正文之间来回换的写法（docs/specs/writing/record.md 输出 3、5）。对上正文与跟随正文共用，最后合成一次写入。
 *
 * 引擎的规矩：讲述能从细纲原地改成正文，改不回来，退回细纲要换一条新的；定了的节拍有了正文讲述就自动记账，挂着的设定变化从此生效，原句
 * 没了也不撤。所以退回时在这里一并撤掉记账。套不上的变化会让整次写入被拒：从节拍上取下来、记在讲述的记号里，退回细纲时原样放回去。
 */

import {sameJson} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Mark, Patch, StoryChange, StoryChangeDraft, TellingDraft, WriteRequest} from "@notnotype/nb-canon/schema";

import {MARK_IDS} from "../../shared/declarations";
import type {Yield} from "../../shared/record";
import type {Traced} from "./quotes";

interface MatchedMark {
    booked?: boolean;
    dropped?: {at: number; patch: Patch}[];
    held?: boolean;
    was?: NonNullable<Traced["was"]>;
    off?: {chapter: string; quote: string; nth?: number; at: number};
}

type Marked = {marks?: readonly Mark[]};

export function matchedOf(telling: Marked): MatchedMark | null {
    const mark = (telling.marks ?? []).find((item) => item.kind === MARK_IDS.matched);
    if (mark === undefined) return null;
    const {kind: _kind, version: _version, ...data} = mark;
    return structuredClone(data) as MatchedMark;
}

function withMatched(telling: TellingDraft, data: MatchedMark): TellingDraft {
    return {...telling, marks: [...(telling.marks ?? []).filter((mark) => mark.kind !== MARK_IDS.matched), {kind: MARK_IDS.matched, version: 1, ...data} as Mark]};
}

type Draft = Omit<StoryChange, "told" | "when"> & {told: TellingDraft[]; when?: StoryChangeDraft["when"]};

export class RecordDrafts {
    readonly #drafts = new Map<string, Draft>();
    /** 对上了、却有变化没生效的。 */
    readonly #stuck = new Set<string>();

    constructor(private readonly view: CanonReadView) {}

    of(change: string): Draft {
        const known = this.#drafts.get(change);
        if (known !== undefined) return known;
        const draft = structuredClone(this.view.object({kind: "change", id: change}) as StoryChange) as Draft;
        this.#drafts.set(change, draft);
        return draft;
    }

    /** 这次讲述写在正文的这一句。 */
    write(change: string, telling: string, {quote, nth, was}: Traced): void {
        const draft = this.of(change);
        const at = draft.told.findIndex((item) => item.id === telling);
        const {nth: _nth, ...old} = draft.told[at]!;
        const known = matchedOf(old);
        const {off: _off, was: _was, ...mark} = known ?? (old.source === "outline" && draft.booked === true ? {booked: true} : {});
        draft.told[at] = withMatched({...old, source: "chapter", quote, ...(nth === undefined ? {} : {nth})}, {...mark, ...(was === undefined ? {} : {was})});
    }

    /** 那句不在正文里了：退回细纲，记着它与这一阵改动以前的写法，回来时照旧标上。 */
    erase(change: string, telling: string, was: NonNullable<Traced["was"]>, now: number): void {
        const draft = this.of(change);
        const at = draft.told.findIndex((item) => item.id === telling);
        const {id: _id, quote, nth, ...old} = draft.told[at]!;
        const {dropped = [], held, ...mark} = matchedOf(old) ?? {};
        this.#restore(draft, dropped, held === true);
        draft.told[at] = withMatched({...old, source: "outline", anchor: old.anchor ?? MARK_IDS.matched}, {...mark, was: {...was}, off: {chapter: old.chapter!, quote: quote!, ...(nth === undefined ? {} : {nth}), at: now}});
        // 时间说法拿这次讲述作依据的，改指换上来的这一条。
        if (draft.when !== undefined) draft.when = draft.when.map((item) => (item.basis.kind === "telling" && "id" in item.basis && item.basis.id === telling ? {...item, basis: {kind: "telling", told: at}} : item)) as Draft["when"];
        if (mark.booked !== true && !draft.told.some((item) => item.source === "chapter")) delete draft.booked;
    }

    /** 上次没生效的几处变化放回去再试一次。 */
    retry(change: string): void {
        const draft = this.of(change);
        for (const [at, telling] of draft.told.entries()) {
            const {dropped, held, ...mark} = matchedOf(telling) ?? {};
            if (dropped === undefined && held !== true) continue;
            this.#restore(draft, dropped ?? [], held === true);
            draft.told[at] = withMatched(telling, mark);
        }
    }

    #restore(draft: Draft, dropped: readonly {readonly at: number; readonly patch: Patch}[], held: boolean): void {
        for (const {at, patch} of [...dropped].reverse()) draft.patches.splice(at, 0, patch);
        if (!held || draft.status !== "held") return;
        draft.status = "active";
        delete draft.held;
    }

    /** 世界不肯收的那几处先不生效。说不出是哪一处的，这一条先待定。 */
    yield(yields: readonly Yield[], note: string): void {
        for (const {change, patch} of yields) {
            if (!this.#drafts.has(change)) continue;
            const draft = this.of(change);
            const at = draft.told.findIndex((item) => item.source === "chapter" && matchedOf(item) !== null);
            if (at < 0) continue;
            const mark = matchedOf(draft.told[at]!)!;
            this.#stuck.add(change);
            const [taken] = patch === null ? [] : draft.patches.splice(patch, 1);
            if (taken === undefined) {
                draft.status = "held";
                draft.held = {reason: "conflict", note};
                mark.held = true;
            } else mark.dropped = [...(mark.dropped ?? []), {at: patch!, patch: taken}];
            draft.told[at] = withMatched(draft.told[at]!, mark);
        }
    }

    /** 写完以后的讲述。 */
    told(change: StoryChange): readonly TellingDraft[] {
        return this.#drafts.get(change.id)?.told ?? change.told;
    }

    get stuck(): {change: string; text: string}[] {
        return [...this.#stuck].map((change) => ({change, text: this.of(change).text}));
    }

    /** 真的变了的几条。 */
    puts(): WriteRequest["puts"] {
        return [...this.#drafts].filter(([id, draft]) => !sameJson(draft, this.view.object({kind: "change", id}))).map(([id, draft]) => ({ref: {kind: "change" as const, id}, after: draft}));
    }
}
