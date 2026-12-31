/**
 * 一章的伏笔、要留意的事、在场人物各知道什么：按章从剧情服务读，“本章剧情”（`ChapterCheatView.vue`）与页边的写作提醒（`ChapterVellum.vue`）共用。
 * 换章、数据变了、重新连上时重读；晚到的旧结果丢弃。断开时留着读到过的。
 */

import {computed, ref, shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../author";
import {peopleOptions} from "../labels";
import type {PlotText} from "../text";
import {castOf, chapterForeshadows, chapterGuards, STAGE_PEOPLE_MAX, stagePeople} from "./chapter-cheat";
import type {CheatBeat, CheatForeshadow, CheatGuard, StagePerson} from "./chapter-cheat";
import type {PlotBeatsSharedStore} from "./shared-store";

export interface ChapterReads {
    readonly foreshadows: Readonly<ShallowRef<readonly CheatForeshadow[]>>;
    readonly guards: Readonly<ShallowRef<readonly CheatGuard[]>>;
    readonly people: Readonly<ShallowRef<readonly StagePerson[]>>;
    /** 能一点就换过去看的几个人：本章在场的，没有时是缺省点名的。只看一个人时也列着。 */
    readonly stage: Readonly<ShallowRef<readonly {readonly id: string; readonly name: string}[]>>;
    /** 能换成谁的眼睛看：到这一章为止出场的人物与组织。 */
    readonly candidates: Readonly<ShallowRef<readonly {readonly id: string; readonly name: string}[]>>;
    /** 此刻的结果是这一章的；换了章还没读到时为假，不拿上一章的数当这一章的。 */
    readonly read: Readonly<Ref<boolean>>;
    readonly failed: Readonly<Ref<boolean>>;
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
    /** 本章讲的拍：谁在场从它们算。 */
    readonly beats: Readonly<Ref<readonly CheatBeat[]>>;
    readonly text: PlotText;
    /** 只看这一个人知道什么；不给或为 null 时看在场的人。 */
    readonly actor?: Readonly<Ref<string | null>>;
}): ChapterReads {
    const {reads, client, beatsStore, chapterId, beats, text, actor} = options;
    const foreshadows = shallowRef<readonly CheatForeshadow[]>([]);
    const guards = shallowRef<readonly CheatGuard[]>([]);
    const people = shallowRef<readonly StagePerson[]>([]);
    const stage = shallowRef<readonly {readonly id: string; readonly name: string}[]>([]);
    const candidates = shallowRef<readonly {readonly id: string; readonly name: string}[]>([]);
    const readFor = ref<string | null>(null);
    const failed = ref(false);
    let sequence = 0;

    function clear(): void {
        foreshadows.value = [];
        guards.value = [];
        people.value = [];
        stage.value = [];
        readFor.value = null;
        failed.value = false;
    }

    const nameOfRef = (target: {readonly kind: string; readonly id: string}): string | null => snapshotName(beatsStore, target);

    async function readChapter(id: string | null): Promise<void> {
        const connection = reads.connection.value;
        if (id === null || connection === "no-project") {
            sequence += 1;
            clear();
            candidates.value = [];
            return;
        }
        if (connection !== "online") return;
        const current = ++sequence;
        if (readFor.value !== id) clear();
        const position = {kind: "chapter" as const, chapter: id, edge: "end" as const};
        const present = castOf(beatsStore.snapshot.value?.changes ?? [], beats.value);
        const only = actor?.value ?? null;
        const named = only === null ? present : [only];
        try {
            const [ledger, before, secrets] = await Promise.all([
                client.call("ledger", {position, mode: "planned", segment: "all", limit: 200}),
                client.beforeWriting ? client.beforeWriting(id) : null,
                client.call("secrets", {position, mode: "planned", segment: "all", ...(named.length > 0 ? {people: named.slice(0, STAGE_PEOPLE_MAX)} : {}), limit: only === null ? 50 : 200}),
            ]);
            if (current !== sequence) return;
            foreshadows.value = ledger.ok ? chapterForeshadows(id, ledger.value.items, ledger.value.names) : [];
            guards.value = before !== null && before.ok ? chapterGuards(before.value, nameOfRef, text) : [];
            people.value = secrets.ok ? stagePeople(secrets.value, present, (entry) => nameOfRef({kind: "entry", id: entry}), text, only) : [];
            // 只看一个人、本章又没有拍写着人时，服务不再给缺省的几个：留着上一次的。
            if (!secrets.ok) stage.value = [];
            else if (present.length > 0 || only === null) {
                const names = secrets.value.names;
                stage.value = (present.length > 0 ? present : secrets.value.people).slice(0, STAGE_PEOPLE_MAX).map((person) => ({id: person, name: names[person]?.name ?? nameOfRef({kind: "entry", id: person}) ?? person}));
            }
            candidates.value = secrets.ok ? peopleOptions(secrets.value.candidates, secrets.value.names) : [];
            failed.value = !ledger.ok || !secrets.ok;
            readFor.value = id;
        } catch {
            if (current === sequence) failed.value = true;
        }
    }
    watch(() => [chapterId.value, beatsStore.dataRevision.value, reads.connection.value, actor?.value] as const, ([id]) => void readChapter(id), {immediate: true});

    return {foreshadows, guards, people, stage, candidates, failed, read: computed(() => readFor.value !== null && readFor.value === chapterId.value)};
}
