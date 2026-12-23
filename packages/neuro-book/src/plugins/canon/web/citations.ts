/**
 * 字段的正文引处（docs/specs/canon/author-ui.md 输出 49）：一个字段到这个位置为止，正文里哪几句说过它。全部取自已经读到的剧情变更与条目
 * 的初值依据，不另查；没有引文的字段什么也没有。
 */

import type {InjectionKey} from "vue";

import type {Entry, ReadPosition} from "@notnotype/nb-canon";
import type {StoryChange} from "@notnotype/nb-canon/schema";

import {happened} from "./components/entry-page/timeline-band";
import type {CanonBoundText, ChapterRef} from "./positions";

export interface Citation {
    readonly quote: string;
    /** 出自哪一章（“第 2 章”）；初值与没有章的依据为空串。 */
    readonly where: string;
}

/** 按字段的完整路径取引处。条目页给；别的宿主没有时一处也不画。 */
export const CITATIONS_KEY: InjectionKey<(path: string) => readonly Citation[]> = Symbol("canon.citations");

export interface CitationInput {
    readonly entry: string;
    /** 涉及这个条目的变更，按先后。 */
    readonly changes: readonly {readonly change: StoryChange; readonly chapter?: string}[];
    readonly initBasis?: Entry["initBasis"];
    readonly chapters: readonly ChapterRef[];
    readonly position: ReadPosition;
}

const quoteOf = (basis: unknown): string => {
    const given = basis as {readonly kind?: unknown; readonly quote?: unknown} | null | undefined;
    return given?.kind === "quote" && typeof given.quote === "string" ? given.quote.trim() : "";
};

/** 各字段的引处，按完整路径；列表一项的改动算到列表上。同一句只列一次。 */
export function citationsByPath(input: CitationInput, text: CanonBoundText): ReadonlyMap<string, readonly Citation[]> {
    const found = new Map<string, Citation[]>();
    const add = (path: string, quote: string, where: string): void => {
        if (quote === "") return;
        const list = found.get(path) ?? [];
        if (!list.some((item) => item.quote === quote)) list.push({quote, where});
        found.set(path, list);
    };
    for (const [path, basis] of Object.entries(input.initBasis ?? {})) add(path.replace(/\[.*$/u, ""), quoteOf(basis), "");
    const order = new Map(input.chapters.map((chapter, index) => [chapter.id, index]));
    const {position} = input;
    /** 看到第几章为止；停在某一条变更前后时按它所在的那一章算。 */
    const until = ((): number => {
        if (position.kind === "initial") return -1;
        if (position.kind === "chapter") return (order.get(position.chapter) ?? -1) - (position.edge === "start" ? 1 : 0);
        return order.get(input.changes.find((item) => item.change.id === position.change)?.chapter ?? "") ?? -1;
    })();
    for (const item of input.changes) {
        const at = item.chapter === undefined ? undefined : order.get(item.chapter);
        if (at === undefined || at > until || !happened(item)) continue;
        const where = text("place.chapter", {index: input.chapters[at]!.index});
        for (const patch of item.change.patches) {
            if (patch.at.entry !== input.entry) continue;
            const path = patch.at.path.replace(/\[.*$/u, "");
            const own = quoteOf((patch as {readonly basis?: unknown}).basis);
            if (own !== "") add(path, own, where);
            // 这一处改动自己没带引文时，用这条变更在正文里的讲述。
            else for (const told of item.change.told) add(path, told.quote?.trim() ?? "", where);
        }
    }
    return found;
}
