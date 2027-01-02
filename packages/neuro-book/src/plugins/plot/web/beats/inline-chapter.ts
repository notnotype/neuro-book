/**
 * 正文里的 AI 要的本章参考（docs/specs/workbench/inline-ai.md 输出 4、11）：本章的拍、在场人物还不知道的事与伏笔，从拍商店与剧情服务算，
 * 与“本章剧情”同一份数据。登记给 `nbook.inline-ai`，由正文编辑器在它自己的作用域里打开；只读。
 */

import {computed, watch} from "vue";

import type {Mark, StoryChange} from "@notnotype/nb-canon/schema";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {InlineBeat, InlineChapterSource, InlineKnowing} from "nbook/plugins/inline-ai/shared/contracts";

import {MARK_IDS} from "../../shared/declarations";
import type {PlotAuthorClient} from "../author";
import type {PlotText} from "../text";
import {parseBinderChapterId} from "./chapter-address";
import {chapterBeats} from "./chapter-cheat";
import type {CheatBeat, StagePerson} from "./chapter-cheat";
import {beatsSeen, chapterLineOf, stateSeen} from "./chapter-line";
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

/** 各个知识点在哪几处讲述里露出来（讲述 id）：讲述标了揭示它，或那一拍让在场的人知道了它。 */
export function pointTellings(changes: ReadonlyArray<Pick<StoryChange, "told" | "marks">>): ReadonlyMap<string, readonly string[]> {
    const found = new Map<string, string[]>();
    const pointsOf = (marks: readonly Mark[] | undefined, kind: string): string[] => (marks ?? []).flatMap((mark) => (mark.kind === kind && typeof mark.point === "string" ? [mark.point] : []));
    for (const change of changes) {
        const learned = pointsOf(change.marks, MARK_IDS.presentLearns);
        for (const telling of change.told) {
            for (const point of new Set([...learned, ...pointsOf(telling.marks, MARK_IDS.reveal)])) {
                found.set(point, [...found.get(point) ?? [], telling.id]);
            }
        }
    }
    return found;
}

/** 写的时候会写穿帮的几种：还不知道、误信、只是起疑。知道的不用提醒。标了保密的在前。 */
export function inlineKnowing(people: readonly StagePerson[], tellings: ReadonlyMap<string, readonly string[]>, text: PlotText): readonly InlineKnowing[] {
    const items = people.flatMap((person) => person.knowing.flatMap((item): InlineKnowing[] => {
        const names = {person: person.name, point: item.pointName};
        const line = item.degree === "misbelieves"
            ? (item.belief === null ? text("inline.misbelieves", names) : text("inline.believes", {...names, belief: item.belief}))
            : item.degree === "suspects" ? text("inline.suspects", names)
            : item.degree === "unaware" || item.degree === "forgot" ? text("inline.unaware", names)
            : null;
        return line === null ? [] : [{id: `${person.id}:${item.pointId}`, text: line, guarded: item.redline, beats: tellings.get(item.pointId) ?? []}];
    }));
    return [...items.filter((item) => item.guarded), ...items.filter((item) => !item.guarded)];
}

export function inlineChapterSource(options: {readonly reads: CanonReads; readonly client: PlotAuthorClient; readonly beatsStore: PlotBeatsSharedStore; readonly text: PlotText}): InlineChapterSource {
    const {reads, client, beatsStore, text} = options;
    return {
        open: (address) => {
            /** 与“本章剧情”按同一条线算；拍还没读到时为 null。 */
            const line = computed(() => {
                const [snapshot, id] = [beatsStore.snapshot.value, parseBinderChapterId(address.value)];
                return snapshot === null || id === null ? null : chapterLineOf(snapshot, id, reads.line.value);
            });
            const state = computed(() => {
                void beatsStore.dataRevision.value;
                const view = line.value === null ? null : beatsStore.canonView(line.value);
                const all = view === null ? null : beatsStore.beatState(view.line);
                return all === null || view === null ? null : stateSeen(all, beatsSeen(view));
            });
            const index = computed(() => (state.value === null ? null : buildBeatIndex(state.value)));
            const chapterId = computed(() => {
                const id = parseBinderChapterId(address.value);
                return id !== null && index.value?.chapterById.has(id) === true ? id : null;
            });
            const beats = computed(() => (state.value === null || index.value === null || chapterId.value === null ? [] : chapterBeats(state.value, index.value, chapterId.value)));
            const quotes = computed(() => new Map((beatsStore.snapshot.value?.changes ?? []).flatMap((change) => change.told.flatMap((telling): Array<[string, string]> => (telling.quote === undefined ? [] : [[telling.id, telling.quote]])))));
            const tellings = computed(() => pointTellings(beatsStore.snapshot.value?.changes ?? []));
            // 不是一章的文件不必为它读剧情。
            watch(() => [parseBinderChapterId(address.value), reads.connection.value] as const, ([id, connection]) => {
                if (id !== null && connection === "online") void beatsStore.ensureLoaded();
            }, {immediate: true});
            const {foreshadows, people} = useChapterReads({reads, client, beatsStore, chapterId, line, beats, text});
            return {
                beats: computed(() => inlineBeats(beats.value, quotes.value, text)),
                knowing: computed(() => inlineKnowing(people.value, tellings.value, text)),
                foreshadows: computed(() => foreshadows.value.map((item) => (item.note === null ? item.name : text("fmt.labeled", {label: item.name, value: item.note})))),
            };
        },
    };
}
