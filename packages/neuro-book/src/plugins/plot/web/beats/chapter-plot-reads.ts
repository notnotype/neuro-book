/**
 * “本章剧情”几页按章从剧情服务读的东西（docs/specs/plot/author-ui.md 输出 34、37、38）。换章、换线、数据变了、重新连上时重读；晚到的旧结果
 * 丢弃。断开时留着读到过的。
 *
 * 换了章还没读到时：这个窗口里读过这一章的先给读过的那份，同时重读；没读过的标成 `held`，`value` 仍是上一章的，只能用来把画面留着，
 * 不能当这一章的用。条目的变化（`changes`）要并进这一章的条目里，不留，直接是空的。
 */

import {shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {ChapterChange} from "../../core/author/chapter-changes";
import type {AuthorDecisionItem} from "../../core/author/decisions";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import {peopleOptions} from "../labels";
import type {PlotText} from "../text";
import {chapterGuards} from "./chapter-cheat";
import type {CheatGuard, NameOfRef} from "./chapter-cheat";
import {MATRIX_PEOPLE_MAX, PEOPLE_MAX} from "./chapter-people";
import type {PersonRead} from "./chapter-people";
import {chapterSeeds} from "./chapter-seeds";
import type {ChapterSeeds} from "./chapter-seeds";
import type {PlotBeatsSharedStore} from "./shared-store";

export type ReadPhase = "reading" | "ready" | "failed";
export interface Reading<T> {
    readonly value: Readonly<ShallowRef<T | null>>;
    readonly phase: Readonly<Ref<ReadPhase>>;
    /** `value` 是上一章的，这一章的还没读到。 */
    readonly held: Readonly<Ref<boolean>>;
    /** 现在的：手上的就是最新的直接给，不是（还在读、读失败了、刚换了线）就再读一次；读不出来为 null。 */
    fresh(): Promise<T | null>;
    /** 读失败时重新读一次，更新当前状态。 */
    retry(): void;
}

export interface SeedReads {
    readonly seeds: ChapterSeeds;
    /** 待定的全部；哪些要在这一章列出由条目定（`dueDecisions`）。 */
    readonly decisions: readonly AuthorDecisionItem[];
    /** 前提变了的目标与保密红线。 */
    readonly guards: readonly CheatGuard[];
}

export interface PeopleReads {
    readonly secrets: AuthorOutputs["secrets"];
    /** 全书主要人物；没有时是这一章为止出场的人。 */
    readonly main: readonly string[];
    /** 没有人在场、列全书主要人物时，每人此刻的一个目标。 */
    readonly aims: ReadonlyMap<string, string>;
    /** 能换成谁看：这一章为止出场的人物与组织。 */
    readonly candidates: readonly {readonly id: string; readonly name: string}[];
    /** 图上与卡上要用的每一个人，按要的先后。 */
    readonly reads: readonly PersonRead[];
    /** `secrets` 里读了哪几个人的知情；没读的人不在里面，不等于不知道。 */
    readonly columns: readonly string[];
}

/** 一样东西留着几章的：来回翻的多半是前后几章。 */
const KEPT_CHAPTERS = 8;

/** 在组件的 `setup` 里调用：监听跟着组件一起停。 */
export function useChapterPlotReads(options: {
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly beatsStore: PlotBeatsSharedStore;
    readonly chapterId: Readonly<Ref<string | null>>;
    readonly nameOf: NameOfRef;
    readonly text: PlotText;
    /** 这一章按哪条线算；拍还没读到时为 null，等它定了再读。 */
    readonly line: Readonly<Ref<string | null>>;
    /** 停在“人物”页、或正要过去时才读人物：一个人一次读取，别的两页用不着。 */
    readonly peopleShown: Readonly<Ref<boolean>>;
    /** 这一章在场的人，按出现先后。 */
    readonly present: Readonly<Ref<readonly string[]>>;
    /** 只看这一个人；null 是在场的人。 */
    readonly actor: Readonly<Ref<string | null>>;
    /** 关系图画全书主要人物。 */
    readonly wholeBook: Readonly<Ref<boolean>>;
}): {readonly changes: Reading<readonly ChapterChange[]>; readonly outline: Reading<AuthorOutputs["chapterOutline"]>; readonly seeds: Reading<SeedReads>; readonly people: Reading<PeopleReads>} {
    const {reads, client, beatsStore, chapterId, nameOf, text} = options;

    /** 读不出来时抛失败；`again` 变了就重读，返回 null 时不读、留着读到过的。 */
    function reading<T>(load: (chapter: string, line: string) => Promise<T>, again: () => string | null, hold: boolean): Reading<T> {
        const value = shallowRef<T | null>(null);
        const phase = shallowRef<ReadPhase>("reading");
        const held = shallowRef(false);
        const attempt = shallowRef(0);
        /** 读过的几章，按最近用过的排在后面。键带着线：同一章在两条线上不一样。 */
        const kept = new Map<string, T>();
        const keep = (key: string, result: T): void => {
            kept.delete(key);
            kept.set(key, result);
            if (kept.size > KEPT_CHAPTERS) kept.delete(kept.keys().next().value!);
        };
        let readFor: string | null = null;
        let sequence = 0;
        let settled = false;
        watch(() => [chapterId.value, beatsStore.dataRevision.value, reads.connection.value, again(), options.line.value, attempt.value] as const, async ([chapter, , connection, wanted, line]) => {
            const current = ++sequence;
            settled = false;
            if (connection === "no-project") kept.clear();
            if (chapter !== readFor || connection === "no-project") {
                const known = chapter === null || line === null ? undefined : kept.get(`${chapter}\n${line}`);
                const stay = known === undefined && hold && chapter !== null && connection !== "no-project" && value.value !== null;
                if (!stay) value.value = known ?? null;
                held.value = stay;
                phase.value = known === undefined ? "reading" : "ready";
                readFor = chapter;
            }
            if (chapter === null || line === null || wanted === null || connection !== "online") return;
            try {
                const result = await load(chapter, line);
                if (current !== sequence) return;
                value.value = result;
                held.value = false;
                phase.value = "ready";
                settled = true;
                keep(`${chapter}\n${line}`, result);
            } catch {
                if (current !== sequence || (value.value !== null && !held.value)) return;
                value.value = null;
                held.value = false;
                phase.value = "failed";
            }
        }, {immediate: true});
        return {value, phase, held, fresh: async () => {
            if (settled) return value.value;
            const [chapter, line] = [chapterId.value, options.line.value];
            if (chapter === null || line === null) return null;
            return load(chapter, line).catch(() => null);
        }, retry: () => {
            if (phase.value === "failed") phase.value = "reading";
            attempt.value += 1;
        }};
    }
    const taken = <T>(result: CanonResult<T>): T => {
        if (!result.ok) throw new Error(result.failure.code);
        return result.value;
    };

    /** 一页一页读完：伏笔或待定多过一页时，这一章的那几条可能在后面的页里。 */
    async function every<T extends {readonly items: readonly unknown[]; readonly cursor?: string}>(page: (cursor: {readonly cursor?: string}) => Promise<CanonResult<T>>): Promise<T> {
        const first = taken(await page({}));
        const items = [...first.items];
        for (let cursor = first.cursor; cursor !== undefined;) {
            const next = taken(await page({cursor}));
            items.push(...next.items);
            cursor = next.cursor;
        }
        return {...first, items};
    }

    const changes = reading(async (chapter, line) => taken(await client.call("chapterChanges", {chapter, line})).items, () => "", false);

    // 不看细纲页时也跟着读：页签上要不要点一下、换过去时哪几条亮，都靠前后两次比出来。
    const outline = reading(async (chapter, line) => taken(await client.call("chapterOutline", {chapter, line})), () => "", true);

    const seeds = reading(async (chapter, line): Promise<SeedReads> => {
        const position = {kind: "chapter", chapter, edge: "end", line} as const;
        const [rows, decisions, before] = await Promise.all([
            every((cursor) => client.call("ledger", {position, mode: "planned", segment: "all", limit: 200, ...cursor})),
            every((cursor) => client.call("decisions", {position, mode: "planned", segment: "pending", limit: 200, ...cursor})),
            client.beforeWriting?.(chapter) ?? null,
        ]);
        return {
            seeds: chapterSeeds(chapter, rows.items, rows.names),
            decisions: decisions.items,
            guards: before?.ok === true ? chapterGuards({...before.value, lines: before.value.lines.filter((item) => item.line === line)}, nameOf, text).filter((guard) => guard.kind !== "overdue-decision") : [],
        };
    }, () => "", true);

    const people = reading(async (chapter, line): Promise<PeopleReads> => {
        const at = {position: {kind: "chapter", chapter, edge: "start", line}, mode: "planned"} as const;
        const actor = options.actor.value;
        const present = options.present.value.slice(0, PEOPLE_MAX);
        const columns = actor === null ? present.slice(0, MATRIX_PEOPLE_MAX) : [actor];
        const secrets = await every((cursor) => client.call("secrets", {...at, segment: "all", ...(columns.length > 0 ? {people: columns} : {}), limit: 200, ...cursor}));
        const candidates = peopleOptions(secrets.candidates, secrets.names);
        const main = (secrets.main.length > 0 ? secrets.main : candidates.map((item) => item.id)).slice(0, options.wholeBook.value ? PEOPLE_MAX : undefined);
        const wanted = [...new Set([...present, ...(actor === null ? [] : [actor]), ...(options.wholeBook.value ? main : [])])];
        const answers = await Promise.all(wanted.map(async (person): Promise<PersonRead> => {
            const read = await client.call("person", {...at, person});
            // 这一章才第一次出场的人，在这一章开头还读不到：没有目标与态度，照样列出来。
            return read.ok ? {id: person, goals: read.value.goals, attitudes: read.value.attitudes, knowing: [...read.value.secrets, ...read.value.others]} : {id: person, goals: [], attitudes: [], knowing: []};
        }));
        const holders = wanted.length > 0 ? [] : (await every((cursor) => client.call("goals", {...at, limit: 200, ...cursor}))).items;
        const aims = new Map(holders.flatMap((holder) => (holder.goals[0] === undefined ? [] : [[holder.holder, holder.goals[0].name] as const])));
        return {secrets, main, aims, candidates, reads: answers, columns};
    }, () => (options.peopleShown.value ? JSON.stringify([options.present.value, options.actor.value, options.wholeBook.value]) : null), true);

    return {changes, outline, seeds, people};
}
