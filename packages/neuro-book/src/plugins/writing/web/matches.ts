/**
 * 窗口里的“把节拍对上正文”（docs/specs/writing/record.md 输出 7、8）：正在对、要不要对、对完说一句话，与撤回。对没对过只认服务端推来的记录，
 * 正在不在对只看运行清单；窗口自己只补两小段空档：收下以后运行还没出现，对完以后节拍还没读回来。
 */

import {shallowReactive, watch} from "@vue/reactivity";
import type {Ref} from "@vue/reactivity";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {ChapterDraftFailure, ChapterMatched, ChapterMatching} from "nbook/plugins/inline-ai/shared/contracts";
import type {FlowRunSummary} from "nbook/plugins/workflow/shared/contracts";

import {needsMatch, sentenceKeys, withdrawn} from "../shared/match";
import {writingText} from "../shared/text";
import type {chapterMatchContract, ChapterMatch, MatchResult} from "../shared/match";
import {isStuck, isWriting, matchedChapterOf} from "./chapters";
import type {ChapterTarget} from "./chapters";
import {failureOf, failureRoleOf, matchFailure} from "./failures";

/** 两段空档最多等这么久：过了就照看到的说。 */
const GAP_MS = 8_000;

export interface ChapterMatches {
    /** 这一章要不要对、正在不在对；都不是为 null。响应式。 */
    of(chapterId: string, prose: Pick<Parameters<typeof needsMatch>[0], "body" | "beats" | "acceptedAt">): ChapterMatching | null;
    /** 最近一次对完的结果，照此刻的正文；正文后来又变了、撤回了、没什么可说的为 null。响应式。 */
    matched(chapterId: string, body: string): ChapterMatched | null;
    /** 这一次由稿纸底部那一条来说。 */
    sayAloud(run: string): void;
    /** 刚收下一稿，服务端马上会开始对。 */
    expect(chapterId: string): void;
    start(chapter: ChapterTarget): Promise<void>;
}

export interface ChapterMatchesOptions {
    readonly project: string;
    readonly remote: RemoteClient<typeof chapterMatchContract>;
    readonly runs: Readonly<Ref<readonly FlowRunSummary[]>>;
    readonly clock: Pick<RuntimeClock, "schedule">;
    readonly newId: () => string;
    readonly nameOf: (address: string) => string | null;
    /** 撤回一次，没撤成时告诉作者。 */
    readonly undo: (run: string, revision: string) => Promise<void>;
    readonly report: (message: string) => void;
    readonly signal: AbortSignal;
}

export function createChapterMatches({project, remote, runs, clock, newId, nameOf, undo, report, signal}: ChapterMatchesOptions): ChapterMatches {
    /** 每一章最近一次对完的；没对过为 null，还没读到时没有。 */
    const latest = shallowReactive(new Map<string, ChapterMatch | null>());
    const asked = new Set<string>();
    /** 对出了什么，按运行；正在读、读不到时为 null。 */
    const results = shallowReactive(new Map<string, MatchResult | null>());
    const undoing = shallowReactive(new Set<string>());
    const aloud = shallowReactive(new Set<string>());
    /** 在这个窗口里对完的那几次，刚对完时正文是什么样：对的时候作者又打了字的，从那时起算。 */
    const arrived = new Map<string, string | null>();
    /** 点了、服务端没肯开始的原因。 */
    const refused = shallowReactive(new Map<string, ChapterDraftFailure>());
    /** 空档里的：章，或刚对完的那次运行。 */
    const gaps = shallowReactive(new Set<string>());
    const timers = new Set<() => void>();

    const gap = (key: string): void => {
        gaps.add(key);
        const cancel = clock.schedule(() => {
            timers.delete(cancel);
            gaps.delete(key);
        }, GAP_MS);
        timers.add(cancel);
    };
    const take = (match: ChapterMatch): void => {
        const known = latest.get(match.chapter);
        if (known != null && known.at > match.at) return;
        if (!match.undone) {
            gap(match.run);
            if (!arrived.has(match.run)) arrived.set(match.run, null);
        }
        latest.set(match.chapter, match);
    };
    const readResult = async (run: string): Promise<void> => {
        results.set(run, null);
        const found = await remote.result({project, run});
        if (found.ok) results.set(run, found.value);
        else report(`writing: reading match ${run} failed: ${found.code}`);
    };
    /** 对完以后正文动过没有。 */
    const still = (match: ChapterMatch, body: string): boolean => {
        const now = sentenceKeys(body).sort().join();
        if (arrived.get(match.run) === null) arrived.set(match.run, now);
        return now === arrived.get(match.run) || now === [...match.seen].sort().join();
    };
    const read = async (chapterId: string): Promise<void> => {
        asked.add(chapterId);
        const found = await remote.latest({project, chapterId});
        // 读不到就当没对过：作者至少还能点一次。
        latest.set(chapterId, found.ok ? found.value : latest.get(chapterId) ?? null);
        if (!found.ok) report(`writing: reading the last match of ${chapterId} failed: ${found.code}`);
    };
    const reread = (): void => {
        for (const chapterId of asked) void read(chapterId);
    };
    void (async () => {
        const subscription = await remote.events.matched.subscribe({project}, take, {onResync: reread});
        if (!subscription.ok) report(`writing: following matches failed: ${subscription.code}`);
        else if (signal.aborted) subscription.value.release();
        else signal.addEventListener("abort", () => subscription.value.release(), {once: true});
    })();
    // 运行出现了，空档就到头。
    const stop = watch(() => runs.value, (list: readonly FlowRunSummary[]) => {
        for (const run of list) {
            const chapter = matchedChapterOf(run);
            if (chapter !== null && isWriting(run)) gaps.delete(chapter);
        }
    });
    signal.addEventListener("abort", () => {
        stop();
        for (const cancel of timers) cancel();
    }, {once: true});

    return {
        of: (chapterId, prose) => {
            const say = (phase: ChapterMatching["phase"], failure: ChapterDraftFailure | null = null): ChapterMatching => ({phase, failure});
            const last = runs.value.filter((run) => matchedChapterOf(run) === chapterId).reduce<FlowRunSummary | null>((best, run) => (best === null || run.createdAt > best.createdAt ? run : best), null);
            if (last !== null && isWriting(last)) return say("running");
            if (!asked.has(chapterId)) void read(chapterId);
            const match = latest.get(chapterId);
            const stuck = last !== null && isStuck(last) && last.createdAt > (match?.at ?? -Infinity) ? last : null;
            // 没什么可对的，不用等记录；只有没生效的设定变化要再试时，没试成的照样说。
            if (!needsMatch({...prose, match: null})) return stuck !== null && prose.beats.some((beat) => beat.stuck) ? say("needed", matchFailure(stuck)) : null;
            if (match === undefined) return say("reading");
            if (!needsMatch({...prose, match})) return null;
            if (gaps.has(chapterId) || (match !== null && !match.undone && gaps.has(match.run) && withdrawn(match, prose.beats))) return say("running");
            return say("needed", refused.get(chapterId) ?? (stuck === null ? null : matchFailure(stuck)));
        },
        matched: (chapterId, body) => {
            if (!asked.has(chapterId)) void read(chapterId);
            const match = latest.get(chapterId) ?? null;
            if (match === null || match.undone || !still(match, body)) return null;
            const {run} = match;
            if (!results.has(run)) void readResult(run);
            const result = results.get(run) ?? null;
            if (result === null || result.undone || !worthSaying(result)) return null;
            const {revision} = result;
            return {
                run, text: matchedText(result), stuck: result.stuck.length > 0, aloud: aloud.has(run), undoing: undoing.has(run),
                undo: revision === null || result.matched === 0 ? null : async () => {
                    if (undoing.has(run)) return;
                    undoing.add(run);
                    await undo(run, revision).finally(() => undoing.delete(run));
                },
            };
        },
        sayAloud: (run) => void aloud.add(run),
        expect: gap,
        start: async ({address, chapterId, path}) => {
            refused.delete(chapterId);
            const name = nameOf(address);
            const started = await remote.start({project, requestId: `match:${newId()}`, chapterId, chapterPath: path, ...(name === null ? {} : {chapterName: name})});
            if (started.ok) return gap(chapterId);
            report(`writing: matching ${chapterId} did not start: ${started.code}`);
            const role = failureRoleOf(started.detail) ?? (started.code === "role-unbound" || started.code === "no-model" ? "main" : "plot");
            refused.set(chapterId, failureOf(started.code, role));
        },
    };
}

/**
 * 对完、没对成时告诉作者。只说开着这个窗口时对的那几次，以前的不说；作者自己停下、收下新的一稿顶掉的不说。`done` 给的是运行，结果由调用方去读。
 */
export function followMatches(options: {
    readonly runs: Readonly<Ref<readonly FlowRunSummary[]>>;
    /** 窗口从什么时刻起跟；清单要过一会儿才读到，里面有以前的。 */
    readonly since: number;
    readonly done: (run: FlowRunSummary) => void;
    readonly failed: (run: FlowRunSummary, failure: ChapterDraftFailure) => void;
}): () => void {
    /** 上次看到的几次，与那时是不是还在对。一次可能快得没让人看见它在对，清单上一出现就完了。 */
    let known = new Map<string, boolean>();
    return watch(() => options.runs.value, (runs: readonly FlowRunSummary[]) => {
        for (const run of runs) {
            if (matchedChapterOf(run) === null || isWriting(run) || !(known.get(run.run) ?? run.createdAt >= options.since)) continue;
            if (run.state === "completed") options.done(run);
            const failure = matchFailure(run);
            if (failure !== null) options.failed(run, failure);
        }
        known = new Map(runs.map((run) => [run.run, isWriting(run)]));
    }, {immediate: true});
}

/**
 * 没对成时弹不弹通知、带什么动作。底栏开着时它自己写明原因、有“对上正文”，不另弹；只有去设置里才解决得了的（没额度、密钥不对、没选模型）
 * 照弹：再对一次还是一样，而底栏没有去设置的地方。
 */
export function failedNotice({settings}: ChapterDraftFailure, docked: boolean): "again" | NonNullable<ChapterDraftFailure["settings"]> | null {
    return settings ?? (docked ? null : "again");
}

/** 对完以后值不值得说一句：什么都没对上、本来也没什么可对的，不说。 */
export const worthSaying = (result: MatchResult): boolean => result.matched > 0 || result.stuck.length > 0 || (!result.cut && result.missing > 0);

/** 对完以后的那句话：对上几条、还差几条，哪条的设定变化先没生效。停在半截的稿后面本来就没写，不说差几条。 */
export function matchedText({matched, missing, stuck, cut}: MatchResult): TextRef {
    if (stuck.length > 0) return stuck.length === 1 ? writingText("match.stuckOne", {count: matched, beat: stuck[0]!}) : writingText("match.stuck", {count: matched, stuck: stuck.length});
    return matched === 0 ? writingText("match.none", {count: missing}) : cut || missing === 0 ? writingText("match.done", {count: matched}) : writingText("match.partly", {count: matched, missing});
}
