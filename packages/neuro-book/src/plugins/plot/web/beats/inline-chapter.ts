/**
 * 正文里的 AI 要的本章参考（docs/specs/workbench/inline-ai.md 输出 4、11）：本章的拍、在场人物还不知道的事与伏笔，从拍商店与剧情服务算，
 * 与“本章剧情”同一份数据。登记给 `nbook.inline-ai`，由正文编辑器在它自己的作用域里打开；只读。
 */

import {computed, watch} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {Mark, StoryChange} from "@notnotype/nb-canon/schema";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {InlineBeat, InlineChapterSource, InlineKnowing} from "nbook/plugins/inline-ai/shared/contracts";

import {MARK_IDS} from "../../shared/declarations";
import type {PlotAuthorClient} from "../author";
import type {PlotText} from "../text";
import {parseBinderChapterId} from "./chapter-address";
import {chapterBeats} from "./chapter-cheat";
import type {CheatBeat, StagePerson} from "./chapter-cheat";
import {useChapterReads} from "./chapter-reads";
import type {PlotBeatsSharedStore} from "./shared-store";
import {buildBeatIndex} from "./story-beat-model";

/** `quotes`：讲述 id 到它在正文里的原句。 */
export function inlineBeats(beats: readonly CheatBeat[], quotes: ReadonlyMap<string, string>, text: PlotText): readonly InlineBeat[] {
    return beats.map(({telling, beat, orderIndex, status, sceneTitle}) => ({
        id: telling.id,
        order: orderIndex,
        text: beat.text.trim(),
        detail: [beat.text.trim(), beat.description?.trim() ?? "", ...[beat.participants.join(text("fmt.list")), beat.place ?? sceneTitle ?? ""].filter((part) => part !== "")].filter((part) => part !== "").join(text("fmt.dot")),
        // 写过但对应的正文挪走了的也不算没写：再起稿会写重。
        written: status !== "planned",
        quote: status === "written" ? quotes.get(telling.id) ?? null : null,
    }));
}

export interface PointPassages {
    readonly quotes: readonly string[];
    readonly tellings: readonly string[];
}

/** 各个知识点在哪几处讲述里露出来：讲述标了揭示它，或那一拍让在场的人知道了它。 */
export function pointPassages(changes: ReadonlyArray<Pick<StoryChange, "told" | "marks">>): ReadonlyMap<string, PointPassages> {
    const found = new Map<string, {quotes: string[]; tellings: string[]}>();
    const pointsOf = (marks: readonly Mark[] | undefined, kind: string): string[] => (marks ?? []).flatMap((mark) => (mark.kind === kind && typeof mark.point === "string" ? [mark.point] : []));
    for (const change of changes) {
        const learned = pointsOf(change.marks, MARK_IDS.presentLearns);
        for (const telling of change.told) {
            for (const point of new Set([...learned, ...pointsOf(telling.marks, MARK_IDS.reveal)])) {
                const at = found.get(point) ?? {quotes: [], tellings: []};
                if (telling.quote !== undefined && telling.quote.trim() !== "") at.quotes.push(telling.quote.trim());
                at.tellings.push(telling.id);
                found.set(point, at);
            }
        }
    }
    return found;
}

/** 写的时候会写穿帮的几种：还不知道、误信、只是起疑。知道的不用提醒。标了保密的在前。 */
export function inlineKnowing(people: readonly StagePerson[], passages: ReadonlyMap<string, PointPassages>, text: PlotText): readonly InlineKnowing[] {
    const items = people.flatMap((person) => person.knowing.flatMap((item): InlineKnowing[] => {
        const names = {person: person.name, point: item.pointName};
        const line = item.degree === "misbelieves"
            ? (item.belief === null ? text("inline.misbelieves", names) : text("inline.believes", {...names, belief: item.belief}))
            : item.degree === "suspects" ? text("inline.suspects", names)
            : item.degree === "unaware" || item.degree === "forgot" ? text("inline.unaware", names)
            : null;
        const at = passages.get(item.pointId);
        return line === null ? [] : [{id: `${person.id}:${item.pointId}`, text: line, guarded: item.redline, passages: [item.pointName, ...at?.quotes ?? []], beats: at?.tellings ?? []}];
    }));
    return [...items.filter((item) => item.guarded), ...items.filter((item) => !item.guarded)];
}

export function inlineChapterSource(options: {readonly reads: CanonReads; readonly client: PlotAuthorClient; readonly beatsStore: PlotBeatsSharedStore; readonly text: PlotText}): InlineChapterSource {
    const {reads, client, beatsStore, text} = options;
    return {
        open: (address) => {
            const state = computed(() => {
                void beatsStore.dataRevision.value;
                return beatsStore.beatState(MAIN_LINE);
            });
            const index = computed(() => (state.value === null ? null : buildBeatIndex(state.value)));
            const chapterId = computed(() => {
                const id = parseBinderChapterId(address.value);
                return id !== null && index.value?.chapterById.has(id) === true ? id : null;
            });
            const beats = computed(() => (state.value === null || index.value === null || chapterId.value === null ? [] : chapterBeats(state.value, index.value, chapterId.value)));
            const quotes = computed(() => new Map((beatsStore.snapshot.value?.changes ?? []).flatMap((change) => change.told.flatMap((telling): Array<[string, string]> => (telling.quote === undefined ? [] : [[telling.id, telling.quote]])))));
            const passages = computed(() => pointPassages(beatsStore.snapshot.value?.changes ?? []));
            // 不是一章的文件不必为它读剧情。
            watch(() => [parseBinderChapterId(address.value), reads.connection.value] as const, ([id, connection]) => {
                if (id !== null && connection === "online") void beatsStore.ensureLoaded();
            }, {immediate: true});
            const {foreshadows, people} = useChapterReads({reads, client, beatsStore, chapterId, beats, text});
            return {
                beats: computed(() => inlineBeats(beats.value, quotes.value, text)),
                knowing: computed(() => inlineKnowing(people.value, passages.value, text)),
                foreshadows: computed(() => foreshadows.value.map((item) => (item.note === null ? item.name : text("fmt.labeled", {label: item.name, value: item.note})))),
            };
        },
    };
}
