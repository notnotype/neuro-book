/**
 * 把一章的节拍对上正文（docs/specs/writing/record.md）：窗口与服务端之间的合同，和“这一章要不要再对一次”的判断。对没对过、对的是哪些字，只认
 * 服务端的记录；节拍写没写到只认节拍自己。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {Type} from "typebox";
import type {Static} from "typebox";

import type {BeatInProse} from "nbook/plugins/inline-ai/shared/contracts";

import {fnv1aHex} from "./hard-gate";

export const RECORD_FLOW_ID = "nbook.writing.record";
export const RECORD_KEY = "writing:record:";
/** 运行失败时记在运行上的错误码；模型那边的错误码照工作流的写法。 */
export const RECORD_FAILURES = {unreadable: "record-unreadable", world: "record-world", refused: "record-refused"} as const;

const Id = Type.String({minLength: 1});
const Nullable = <T extends Parameters<typeof Type.Union>[0][number]>(schema: T) => Type.Union([schema, Type.Null()]);

/** 一次对完留下的记录里，窗口要看的几样。 */
export const ChapterMatchSchema = Type.Object({
    run: Id,
    chapter: Id,
    at: Type.Number(),
    /** 对的时候正文里有哪些句子，`sentenceKeys` 的写法。 */
    seen: Type.Array(Type.String()),
    /** 对完以后这一章写进了正文的节拍。 */
    beats: Type.Array(Id),
    undone: Type.Boolean(),
}, {additionalProperties: false});
export type ChapterMatch = Static<typeof ChapterMatchSchema>;

export const MatchResultSchema = Type.Object({
    matched: Type.Integer({minimum: 0}),
    /** 问过、没认出的。 */
    missing: Type.Integer({minimum: 0}),
    /** 写到了、但设定变化先没生效的节拍的原话。 */
    stuck: Type.Array(Type.String()),
    /** 收下的是停在半截的稿：后面的本来就还没写。 */
    cut: Type.Boolean(),
    /** 写成了哪一次修订；一条都没写为 null。 */
    revision: Nullable(Id),
    undone: Type.Boolean(),
}, {additionalProperties: false});
export type MatchResult = Static<typeof MatchResultSchema>;

const Detail = Type.Object({detail: Type.String(), role: Type.Optional(Type.String())}, {additionalProperties: false});
const ByRun = Type.Object({project: Id, run: Id}, {additionalProperties: false});
const common = {"unknown-run": Detail, "project-unavailable": Detail, "store-unavailable": Detail};

export const chapterMatchContract = defineRemoteService({
    id: "nbook.writing/match",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        /** 作者点的：照此刻的正文把还没写到的节拍重对一遍。这一章已经在对时交回那一次。 */
        start: {
            input: Type.Object({project: Id, requestId: Id, chapterId: Id, chapterPath: Id, chapterName: Type.Optional(Type.String({maxLength: 200}))}, {additionalProperties: false}),
            output: Type.Object({run: Id}, {additionalProperties: false}),
            effect: "write",
            errors: {"no-model": Detail, "role-unbound": Detail, "unknown-model": Detail, "no-credentials": Detail, "not-a-chapter": Detail, "project-unavailable": Detail, "store-unavailable": Detail},
        },
        /** 这一章最近一次对完的；没对过为 null。 */
        latest: {input: Type.Object({project: Id, chapterId: Id}, {additionalProperties: false}), output: Nullable(ChapterMatchSchema), effect: "read", errors: {"project-unavailable": Detail}},
        /** 一次运行对出了什么；没有要对的、还没对完为 null。 */
        result: {input: ByRun, output: Nullable(MatchResultSchema), effect: "read", errors: common},
        /** 撤回一次：连同后来自动跟着正文改的一起退。作者在它之后又改过那几条时不退，交回那次修订。 */
        undo: {input: ByRun, output: Type.Null(), effect: "write", errors: {...common, "has-dependents": Type.Object({revision: Id}, {additionalProperties: false}), "write-failed": Detail}},
    },
    events: {
        /** 有一章对完或撤回了。有窗口订着的作品，正文改了以后节拍才跟着走；没有窗口开着时等下次打开。 */
        matched: {filter: Type.Object({project: Id}, {additionalProperties: false}), payload: ChapterMatchSchema},
    },
});

const FULL_STOP = /[。！？!?…\n]+[”」』’"'）)]*/u;

function sentencesOf(body: string): readonly string[] {
    return body.split(FULL_STOP).map((item) => item.replace(/[\s\u3000]+/gu, "")).filter((item) => item !== "");
}

/** 正文里的每一句各一个短记号，不重复。 */
export const sentenceKeys = (body: string): string[] => [...new Set(sentencesOf(body).map(fnv1aHex))];

/** 上次对过以后新写的有多少字：改过的一句整句算新的。 */
export function freshChars(body: string, seen: readonly string[]): number {
    const known = new Set(seen);
    return sentencesOf(body).reduce((sum, item) => sum + (known.has(fnv1aHex(item)) ? 0 : [...item].length), 0);
}

/** 对过以后作者自己又写了这么多，就算有没对过的正文；改几处措辞到不了这个数。 */
const FRESH_LIMIT = 300;

/**
 * 正文里有没有还没对过的字：有的话，剩下的节拍说不定已经写了，照细纲接着写会再写一遍。全写到了、正文还空着时没有要对的。
 */
export function needsMatch({body, beats, match, acceptedAt}: {
    readonly body: string;
    readonly beats: readonly BeatInProse[];
    readonly match: ChapterMatch | null;
    /** 最近一次收下稿子的时刻；没收下过为 null。 */
    readonly acceptedAt: number | null;
}): boolean {
    if (body.trim() === "" || beats.every((beat) => beat.written)) return false;
    if (match === null || match.undone) return true;
    if (withdrawn(match, beats)) return true;
    return freshChars(body, match.seen) >= (acceptedAt !== null && acceptedAt > match.at ? 1 : FRESH_LIMIT);
}

/** 对上过的又成了没写过的样子：作者在别处（改动记录、这条节拍上）退掉了。句子从正文里没了的不算，移出这一章的也不算。 */
export function withdrawn(match: ChapterMatch, beats: readonly BeatInProse[]): boolean {
    const matched = new Set(match.beats);
    return beats.some((beat) => matched.has(beat.id) && !beat.written && !beat.retired);
}
