/**
 * 因果网图的演员视角（docs/specs/plot/causal-net.md 的“演员视角”）：选一个人，与秘密有关的拍上写他在那一刻知道多少。
 *
 * 只用保密表的真实行（`core/author/secrets.ts`）推：一拍与秘密有关，是它改变了这个人的知情（`turns[].change`），或它计划揭示这个
 * 秘密（`reveals[].plan`）。别的拍不给标记，界面照常画；推不出就不标，不猜。
 */

import {computed, shallowRef, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorDegree, AuthorName} from "../../core/author/knowing";
import type {SecretRow} from "../../core/author/secrets";
import type {PlotAuthorClient} from "../author";
import {peopleOptions} from "../labels";

/** 一拍上的一条：哪个秘密、这个人在这一刻的程度。 */
export interface ActorSecret {
    readonly point: string;
    readonly degree: AuthorDegree;
    readonly belief: string | null;
    /** `turn`：这一拍改变了他的知情；`reveal`：这一拍计划揭示它。两样都是时算 `turn`。 */
    readonly kind: "turn" | "reveal";
}

/** 演员视角下这一拍上写的一条（`beats/actor-lens.ts`）：那个人此刻的程度与哪个秘密；悬停写全部。 */
export interface BeatActorNote {
    readonly degree: AuthorDegree;
    readonly label: string;
    readonly title: string;
}

export type ActorMarks = ReadonlyMap<string, readonly ActorSecret[]>;

/**
 * 每一拍上的标记。揭示的那一拍取“讲到那一章为止”的程度：同一章里的变化算进去，更晚的不算；揭示还没排进章节时取最后一次变化。
 * `chapterOrder` 是章 id 到先后。
 */
export function actorMarks(rows: readonly SecretRow[], person: string, chapterOrder: ReadonlyMap<string, number>): ActorMarks {
    const marks = new Map<string, ActorSecret[]>();
    const put = (beat: string, mark: ActorSecret): void => {
        const list = marks.get(beat) ?? [];
        if (list.some((item) => item.point === mark.point)) return;
        marks.set(beat, [...list, mark]);
    };
    for (const row of rows) {
        const turns = row.people[person]?.turns ?? [];
        for (const turn of turns) if (turn.change !== null) put(turn.change, {point: row.point, degree: turn.degree, belief: turn.belief, kind: "turn"});
        for (const reveal of row.reveals) {
            const limit = reveal.chapter === null ? undefined : chapterOrder.get(reveal.chapter);
            const at = limit === undefined ? turns.at(-1) : turns.filter((turn) => turn.chapter === null || (chapterOrder.get(turn.chapter) ?? Number.POSITIVE_INFINITY) <= limit).at(-1);
            put(reveal.plan, {point: row.point, degree: at?.degree ?? "none", belief: at?.belief ?? null, kind: "reveal"});
        }
    }
    return marks;
}

/** 一拍上有几条时，卡片上写最要紧的那一条：误信、怀疑、忘了、知道、不知道。 */
const WEIGHT: Readonly<Record<AuthorDegree, number>> = {misbelieves: 0, suspects: 1, forgot: 2, knows: 3, unset: 4, unaware: 5, none: 5};
export function leadingMark(marks: readonly ActorSecret[]): ActorSecret | null {
    return [...marks].sort((a, b) => WEIGHT[a.degree] - WEIGHT[b.degree])[0] ?? null;
}

export interface ActorLens {
    readonly person: Readonly<Ref<string | null>>;
    /** 可选的人：到最新一章为止出场的人物与组织，人物在前，各按名字。 */
    readonly candidates: ComputedRef<readonly {readonly id: string; readonly name: string}[]>;
    readonly names: ComputedRef<Readonly<Record<string, AuthorName>>>;
    readonly marks: ComputedRef<ActorMarks>;
    readonly failed: ComputedRef<boolean>;
}

const LIMIT = 200;

interface Loaded {
    readonly person: string | null;
    readonly rows: readonly SecretRow[];
    readonly names: Readonly<Record<string, AuthorName>>;
    readonly candidates: readonly string[];
}

/**
 * 读最新一章末尾、这条线、算上计划的整张保密表（一页 200 行，读到完）。世界变了（`version`）、换线或换人时重读；旧的结果在新的读到
 * 之前接着用，但换了人时不把上一个人的标记算给新的人。
 */
export function useActorLens(options: {
    readonly client: PlotAuthorClient;
    readonly reads: CanonReads;
    readonly line: () => string;
    readonly person: Readonly<Ref<string | null>>;
    readonly chapters: () => readonly {readonly id: string}[];
    readonly active: () => boolean;
}): ActorLens {
    const loaded: ShallowRef<Loaded | null> = shallowRef(null);
    const failed = shallowRef(false);
    let round = 0;
    let loadedKey: string | null = null;
    const keyOf = (): string => {
        const last = options.chapters().at(-1)?.id ?? "";
        const line = options.line() || MAIN_LINE;
        return `${String(options.reads.version.value ?? "")}|${line}|${options.person.value ?? ""}|${last}`;
    };
    const load = async (): Promise<void> => {
        const key = keyOf();
        if (!failed.value && loaded.value !== null && loadedKey === key) return;
        const mine = (round += 1);
        const person = options.person.value;
        const last = options.chapters().at(-1)?.id;
        const line = options.line() || MAIN_LINE;
        const position = last === undefined ? {kind: "initial" as const, line} : {kind: "chapter" as const, chapter: last, edge: "end" as const, line};
        const rows: SecretRow[] = [];
        let names: Record<string, AuthorName> = {};
        let candidates: readonly string[] = [];
        let cursor: string | undefined;
        do {
            const page = await options.client.call("secrets", {position, mode: "planned", segment: "all", people: person === null ? [] : [person], limit: LIMIT, ...(cursor === undefined ? {} : {cursor})});
            if (mine !== round) return;
            if (!page.ok) {
                failed.value = true;
                return;
            }
            rows.push(...page.value.items);
            names = {...names, ...page.value.names};
            candidates = page.value.candidates;
            cursor = page.value.cursor;
        } while (cursor !== undefined);
        failed.value = false;
        loadedKey = key;
        loaded.value = {person, rows, names, candidates};
    };
    watch(
        [options.active, options.line, options.person, options.reads.version, () => options.reads.connection.value],
        () => {
            if (options.active() && options.reads.connection.value === "online") void load();
        },
        {immediate: true},
    );
    const order = computed(() => new Map(options.chapters().map((chapter, index) => [chapter.id, index] as const)));
    return {
        person: options.person,
        candidates: computed(() => peopleOptions(loaded.value?.candidates ?? [], loaded.value?.names ?? {})),
        names: computed(() => loaded.value?.names ?? {}),
        marks: computed(() => {
            const person = options.person.value;
            if (person === null || loaded.value === null || loaded.value.person !== person) return new Map();
            return actorMarks(loaded.value.rows, person, order.value);
        }),
        failed: computed(() => failed.value),
    };
}
