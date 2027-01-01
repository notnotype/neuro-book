/**
 * 窗口里的“对上正文”（docs/specs/writing/record.md 输出 7、8）：什么时候该先对、正在对、对完了说不说。服务端是替身，只推合同里写明的记录
 * （真的服务端在 `writing/recorder.test.ts`，两边接在一起由 e2e 走）。
 */

import {describe, expect, test} from "bun:test";
import {shallowRef} from "@vue/reactivity";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import type {BeatInProse} from "nbook/plugins/inline-ai/shared/contracts";
import type {FlowRunSummary} from "nbook/plugins/workflow/shared/contracts";

import {RECORD_FLOW_ID, RECORD_KEY, sentenceKeys} from "../shared/match";
import type {ChapterMatch, MatchResult} from "../shared/match";
import {writingText} from "../shared/text";
import {chapterTarget} from "./chapters";
import {createChapterMatches, failedNotice, followMatches} from "./matches";
import type {ChapterMatchesOptions} from "./matches";

const CHAPTER = "12";
const TARGET = chapterTarget("project://manuscripts.binder/012-渡口.md")!;
const BODY = "他站在门外。\n\n门开了一条缝，里面没有灯。\n";
const LONG = "风把灯吹灭了，他又点上，再吹灭。";
const open = (...ids: string[]): BeatInProse[] => ids.map((id) => ({id, written: false, retired: false, stuck: false}));
const written = (...ids: string[]): BeatInProse[] => ids.map((id) => ({id, written: true, retired: false, stuck: false}));

function world(first: ChapterMatch | null = null) {
    const clock = new ManualClock();
    const runs = shallowRef<readonly FlowRunSummary[]>([]);
    const store = {match: first, refuse: null as string | null, refuseRole: undefined as string | undefined, result: null as MatchResult | null};
    const undone: string[] = [];
    const starts: unknown[] = [];
    let push: (match: ChapterMatch) => void = () => undefined;
    const matches = createChapterMatches({
        project: "P", runs, clock, newId: () => "id", nameOf: () => "渡口", undo: async (run) => void undone.push(run), report: () => undefined, signal: new AbortController().signal,
        remote: {
            latest: async () => ({ok: true, value: store.match}),
            result: async () => ({ok: true, value: store.result}),
            start: async (input: unknown) => {
                starts.push(input);
                return store.refuse === null ? {ok: true, value: {run: "m"}} : {ok: false, code: store.refuse, detail: {detail: "", ...(store.refuseRole === undefined ? {} : {role: store.refuseRole})}};
            },
            events: {matched: {subscribe: async (_filter: unknown, sink: typeof push) => {
                push = sink;
                return {ok: true, value: {release: () => undefined}};
            }}},
        } as unknown as ChapterMatchesOptions["remote"],
    });
    let at = 100;
    const run = (id: string, state: FlowRunSummary["state"], error: string | null = null): void => {
        const known = runs.value.find((item) => item.run === id);
        const next = {...(known ?? {run: id, flow: RECORD_FLOW_ID, concurrencyKey: RECORD_KEY + CHAPTER, createdAt: (at += 10)}), state, error} as FlowRunSummary;
        runs.value = [...runs.value.filter((item) => item.run !== id), next];
    };
    const record = (over: Partial<ChapterMatch> = {}): ChapterMatch => ({run: "m", chapter: CHAPTER, at: (at += 10), seen: sentenceKeys(BODY), beats: [], undone: false, ...over});
    const see = (beats: readonly BeatInProse[], body = BODY, acceptedAt: number | null = null) => matches.of(CHAPTER, {body, beats, acceptedAt});
    return {clock, matches, store, undone, starts, runs, run, record, see, push: (match: ChapterMatch) => push(match), now: () => at};
}
const flush = async (): Promise<void> => {
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
};
async function known(first: ChapterMatch | null = null) {
    const w = world(first);
    await flush();
    w.see(open("a"));
    await flush();
    return w;
}

describe("要不要先对上正文", () => {
    test("自己手写、从没对过的章要对；正文空着、都写到了的不用；还没读到记录时说不准", async () => {
        const w = world();
        await flush();
        expect(w.see(open("a"), "")).toBeNull();
        expect(w.see(written("a"))).toBeNull();
        expect(w.see(open("a"))).toEqual({phase: "reading", failure: null});
        await flush();
        expect(w.see(open("a"))).toEqual({phase: "needed", failure: null});
    });

    test("对过的：改几处措辞不用再对，又写了一大段就要；收下的新稿短也要", async () => {
        const w = await known({run: "old", chapter: CHAPTER, at: 50, seen: sentenceKeys(BODY), beats: ["a"], undone: false});
        const beats = [...written("a"), ...open("b")];
        expect(w.see(beats)).toBeNull();
        expect(w.see(beats, BODY.replace("没有灯", "没有一盏灯"))).toBeNull();
        expect(w.see(beats, BODY + Array.from({length: 30}, (_, index) => `第 ${String(index)} 夜，${LONG}`).join("\n"))).toMatchObject({phase: "needed"});
        expect(w.see(beats, `${BODY}\n谁？\n`)).toBeNull();
        expect(w.see(beats, `${BODY}\n谁？\n`, 60)).toMatchObject({phase: "needed"});
        // 收下以后又从正文里撤掉了：剩下的都对过。
        expect(w.see(beats, BODY, 60)).toBeNull();
    });

    test("撤回了记账、或在别处退掉了一条，要对；写到过、后来从正文里删掉的不用，接着写就是", async () => {
        const match = {run: "old", chapter: CHAPTER, at: 50, seen: sentenceKeys(BODY), beats: ["a"], undone: false};
        expect((await known({...match, undone: true})).see(open("a"))).toMatchObject({phase: "needed"});
        const w = await known(match);
        expect(w.see(open("a", "b"))).toMatchObject({phase: "needed"});
        expect(w.see([{id: "a", written: false, retired: true, stuck: false}, ...open("b")])).toBeNull();
        // 挪去别的章了：不在这一章的不算退掉。
        expect(w.see(open("b"))).toBeNull();
    });
});

describe("正在对", () => {
    test("收下以后、运行出现以前也算正在对；一直没出现就照样让作者点", async () => {
        const w = await known();
        w.matches.expect(CHAPTER);
        expect(w.see(open("a"))).toMatchObject({phase: "running"});
        w.run("m", "running");
        expect(w.see(open("a"))).toMatchObject({phase: "running"});
        w.matches.expect(CHAPTER);
        w.run("m", "failed", "model-network");
        w.clock.advance(60_000);
        expect(w.see(open("a"))).toEqual({phase: "needed", failure: {text: writingText("errors.network"), settings: null, copy: false}});
    });

    test("对完了、节拍还没读回来时不闪出“对上正文”；读回来以后就没事了", async () => {
        const w = await known();
        w.run("m", "running");
        w.push(w.record({beats: ["a"]}));
        w.run("m", "completed");
        expect(w.see(open("a", "b"))).toMatchObject({phase: "running"});
        expect(w.see([...written("a"), ...open("b")])).toBeNull();
        w.clock.advance(60_000);
        expect(w.see(open("a", "b"))).toMatchObject({phase: "needed"});
    });

    test("点了就开始；服务端不肯的说原因并指向对应角色，再点一次重来", async () => {
        const w = await known();
        w.store.refuse = "unknown-model";
        w.store.refuseRole = "plot";
        await w.matches.start(TARGET);
        expect(w.see(open("a"))).toEqual({phase: "needed", failure: {text: writingText("errors.unavailable"), settings: "roles", focus: "plot", copy: false}});
        w.store.refuse = "no-model";
        w.store.refuseRole = undefined;
        await w.matches.start(TARGET);
        expect(w.see(open("a"))).toEqual({phase: "needed", failure: {text: writingText("errors.unbound"), settings: "roles", focus: "main", copy: false}});
        w.store.refuse = null;
        await w.matches.start(TARGET);
        expect(w.see(open("a"))).toEqual({phase: "running", failure: null});
        expect(w.starts.at(-1)).toEqual({project: "P", requestId: "match:id", chapterId: CHAPTER, chapterPath: TARGET.path, chapterName: "渡口"});
        w.run("m", "failed", "model-quota");
        w.clock.advance(60_000);
        expect(w.see(open("a"))).toEqual({phase: "needed", failure: {text: writingText("errors.quota"), settings: "roles", focus: "plot", copy: false}});
    });

    test("作者自己停下的不说原因；断了的说，对成了就不再提", async () => {
        const w = await known();
        w.run("m", "paused");
        expect(w.see(open("a"))).toEqual({phase: "needed", failure: null});
        w.run("m", "interrupted");
        expect(w.see(open("a"))).toMatchObject({failure: {text: writingText("errors.cut-off")}});
        w.push(w.record({run: "n"}));
        expect(w.see(open("a"))).toBeNull();
    });
});

describe("对完以后说的那句", () => {
    const RESULT: MatchResult = {matched: 3, missing: 0, stuck: [], cut: false, revision: "r1", undone: false};
    async function told(first: ChapterMatch | null, result: MatchResult) {
        const w = world(first);
        w.store.result = result;
        const said = (body = BODY) => w.matches.matched(CHAPTER, body);
        await flush();
        said();
        await flush();
        return {...w, said, settle: async () => {
            said();
            await flush();
        }};
    }
    const OLD: ChapterMatch = {run: "m", chapter: CHAPTER, at: 50, seen: sentenceKeys(BODY), beats: ["a"], undone: false};

    test("正文没动过就一直说着，重开窗口也还在，能撤回；正文一变、撤回了就不说", async () => {
        const w = await told(OLD, RESULT);
        await w.settle();
        expect(w.said()).toMatchObject({run: "m", text: writingText("match.done", {count: 3}), stuck: false, aloud: false, undoing: false});
        expect(w.said(BODY.replace("没有灯", "没有一盏灯"))).toBeNull();
        await w.said()!.undo!();
        expect(w.undone).toEqual(["m"]);
        w.push({...OLD, undone: true});
        expect(w.said()).toBeNull();
    });

    test("对的时候作者又打了字：从对完那一刻的正文算起", async () => {
        const w = await told(null, RESULT);
        w.push(w.record());
        const typed = `${BODY}\n他没进去。\n`;
        w.said(typed);
        await flush();
        expect(w.said(typed)).toMatchObject({run: "m"});
        expect(w.said(`${typed}\n雨又下起来。\n`)).toBeNull();
        w.matches.sayAloud("m");
        expect(w.said(typed)).toMatchObject({aloud: true});
    });

    test("没什么可说的不说；一条都没认出来的说，但没有可撤的", async () => {
        const nothing = await told(OLD, {...RESULT, matched: 0});
        await nothing.settle();
        expect(nothing.said()).toBeNull();
        const none = await told(OLD, {...RESULT, matched: 0, missing: 2, revision: null});
        await none.settle();
        expect(none.said()).toMatchObject({text: writingText("match.none", {count: 2}), undo: null});
    });

    test("都写到了、只有设定变化没生效的，再试一次没成也说为什么", async () => {
        const w = await known(OLD);
        const beats = written("a").map((beat) => ({...beat, stuck: true}));
        expect(w.see(beats)).toBeNull();
        w.run("n", "failed", "record-world");
        expect(w.see(beats)).toMatchObject({phase: "needed", failure: {text: writingText("errors.world")}});
        expect(w.see(written("a"))).toBeNull();
    });
});

test("没额度：说额度用完了、给“去设置”（指向剧情整理行），底栏开着也给；断网这类只在底栏没开时说，给“再对一次”", async () => {
    const w = await known();
    w.run("m", "failed", "model-quota");
    const {failure} = w.see(open("a"))!;
    expect(failure?.text).toEqual(writingText("errors.quota"));
    expect(failure?.focus).toBe("plot");
    expect([failedNotice(failure!, true), failedNotice(failure!, false)]).toEqual(["roles", "roles"]);
    w.run("m", "failed", "model-network");
    const offline = w.see(open("a"))!.failure!;
    expect([failedNotice(offline, true), failedNotice(offline, false)]).toEqual([null, "again"]);
});

test("对完、没对成各说一次；早就结束的、作者停下的、被新的一稿顶掉的不说", () => {
    const w = world();
    const said: string[] = [];
    w.run("old", "completed");
    w.run("以前的", "completed");
    const since = w.now() + 1;
    const stop = followMatches({runs: w.runs, since, done: (run) => void said.push(`${run.run} 对完`), failed: (run, {text}) => void said.push(`${run.run} ${text.key}`)});
    for (const id of ["a", "b", "c", "d"]) w.run(id, "running");
    w.run("a", "completed");
    w.run("b", "failed", "record-unreadable");
    w.run("c", "paused");
    w.run("d", "abandoned");
    w.run("a", "completed");
    expect(said).toEqual(["a 对完", "b errors.unreadable"]);
    // 快得没看见它在对，一出现就完了。
    w.run("e", "completed");
    w.run("f", "failed", "record-unreadable");
    expect(said.slice(2)).toEqual(["e 对完", "f errors.unreadable"]);
    stop();
});
