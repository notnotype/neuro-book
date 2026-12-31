/**
 * 一章的伏笔与在场人物各知道什么：正文里的 AI（`inline-chapter.ts`）按章从剧情服务读。换章、数据变了、重新连上时重读；晚到的旧结果
 * 丢弃。断开时留着读到过的。
 */

import {shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../author";
import type {PlotText} from "../text";
import {castOf, chapterForeshadows, STAGE_PEOPLE_MAX, stagePeople} from "./chapter-cheat";
import type {CheatBeat, CheatForeshadow, StagePerson} from "./chapter-cheat";
import type {PlotBeatsSharedStore} from "./shared-store";

export interface ChapterReads {
    readonly foreshadows: Readonly<ShallowRef<readonly CheatForeshadow[]>>;
    readonly people: Readonly<ShallowRef<readonly StagePerson[]>>;
}

/** 条目、拍与决策在共享快照里的名字。 */
export function snapshotName(beatsStore: PlotBeatsSharedStore, target: {readonly kind: string; readonly id: string}): string | null {
    const snapshot = beatsStore.snapshot.value;
    if (target.kind === "entry") return snapshot?.entryById.get(target.id)?.name ?? null;
    if (target.kind === "change") return snapshot?.changes.find((item) => item.id === target.id)?.text ?? null;
    return target.kind === "decision" ? (snapshot?.decisions.find((item) => item.id === target.id)?.text ?? null) : null;
}

/** 在组件的 `setup` 里调用：监听跟着组件一起停。 */
export function useChapterReads(options: {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly beatsStore: PlotBeatsSharedStore;
    readonly chapterId: Readonly<Ref<string | null>>;
    /** 这一章按哪条线算；还没定时为 null。 */
    readonly line: Readonly<Ref<string | null>>;
    /** 本章讲的拍：谁在场从它们算。 */
    readonly beats: Readonly<Ref<readonly CheatBeat[]>>;
    readonly text: PlotText;
}): ChapterReads {
    const {reads, client, beatsStore, chapterId, beats, text} = options;
    const foreshadows = shallowRef<readonly CheatForeshadow[]>([]);
    const people = shallowRef<readonly StagePerson[]>([]);
    let readFor: string | null = null;
    let sequence = 0;

    function clear(): void {
        foreshadows.value = [];
        people.value = [];
        readFor = null;
    }

    async function readChapter(id: string | null): Promise<void> {
        const connection = reads.connection.value;
        if (id === null || connection === "no-project") {
            sequence += 1;
            clear();
            return;
        }
        if (connection !== "online") return;
        const current = ++sequence;
        if (readFor !== id) clear();
        const position = {kind: "chapter" as const, chapter: id, edge: "end" as const, ...(options.line.value === null ? {} : {line: options.line.value})};
        const present = castOf(beatsStore.snapshot.value?.changes ?? [], beats.value);
        try {
            const [ledger, secrets] = await Promise.all([
                client.call("ledger", {position, mode: "planned", segment: "all", limit: 200}),
                client.call("secrets", {position, mode: "planned", segment: "all", ...(present.length > 0 ? {people: present.slice(0, STAGE_PEOPLE_MAX)} : {}), limit: 50}),
            ]);
            if (current !== sequence) return;
            foreshadows.value = ledger.ok ? chapterForeshadows(id, ledger.value.items, ledger.value.names) : [];
            people.value = secrets.ok ? stagePeople(secrets.value, present, (entry) => snapshotName(beatsStore, {kind: "entry", id: entry}), text) : [];
            readFor = id;
        } catch {
            // 读不出来就没有这一章的剧情可用，下次变动时再读。
        }
    }
    watch(() => [chapterId.value, beatsStore.dataRevision.value, reads.connection.value, options.line.value] as const, ([id]) => void readChapter(id), {immediate: true});

    return {foreshadows, people};
}
