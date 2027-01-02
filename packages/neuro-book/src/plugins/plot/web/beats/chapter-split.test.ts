/**
 * 拆分状态机在乱序下的性质（docs/specs/plot/split.md 验收 9）：随机点拆、停下、换章，开拆与停下的请求何时到服务端、回执何时回来、
 * 清单何时推给窗口都由固定种子乱序放行。单个场景的画面在 `chapter-split.dom.test.ts`。
 *
 * 这里的服务端只有拆分用得到的几条规矩，照 `backend/split-flow.ts`：请求按发出的先后处理；同章有活着的运行时开始交回它；停下可能停不掉。
 */

import {expect, test} from "bun:test";
import {nextTick, ref, shallowRef} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import type {FlowRunSummary, WorkflowRunHandle} from "nbook/plugins/workflow/shared/contracts";

import {SPLIT_ASK, SPLIT_FLOW, splitKey} from "../../shared/split";
import {createChapterSplits, STOP_GUARD_MS} from "./chapter-split";
import type {ChapterSplitsOptions} from "./chapter-split";

const CHAPTERS = ["1", "2"];

function random(seed: number): (n: number) => number {
    let state = seed;
    return (n) => {
        state = (state * 48271) % 2147483647;
        return state % n;
    };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 20; i += 1) await nextTick();
    await new Promise<void>((resolve) => setImmediate(resolve));
}

function venue(pick: (n: number) => number) {
    let truth: readonly FlowRunSummary[] = [];
    const runs = shallowRef<readonly FlowRunSummary[]>([]);
    /** 还没到服务端的请求、还没回到窗口的回执，各自按先后。 */
    const requests: (() => void)[] = [];
    const replies: (() => void)[] = [];
    let published = true;
    let sequence = 0;
    let stopFails = true;
    /** 往节拍里写过的运行。写入一律回失败：这里只看谁想写。 */
    const written: string[] = [];
    /** 发起写入的那一刻，作者已经停掉它的运行。 */
    const wrongly: string[] = [];
    /** 作者点停下时这一章活着的、和点过停下以后才建出来的运行：一条都不许写进节拍。停不掉的从这里拿掉。 */
    const unwanted = new Set<string>();
    /** 作者最后一次点的是什么。 */
    const intent = new Map<string, "split" | "stop">();
    const chapterOf = (run: FlowRunSummary): string => run.concurrencyKey!.slice(splitKey("").length);
    const live = (chapter: string) => truth.find((run) => run.concurrencyKey === splitKey(chapter) && run.endedAt === null);
    const change = (next: readonly FlowRunSummary[]): void => {
        truth = next;
        published = false;
    };
    const end = (run: string): void => change(truth.map((item) => (item.run === run ? {...item, state: "abandoned", ask: null, endedAt: 1, revision: item.revision + 1} : item)));

    const split = (method: string, input: {readonly run: string; readonly chapter: string; readonly window: string}): Promise<unknown> =>
        new Promise((resolve) => {
            const answer = (value: unknown, after?: () => void): void => void replies.push(() => {
                after?.();
                resolve(value);
            });
            const ok = (value: unknown) => ({ok: true, value});
            if (method === "result") {
                resolve(ok({chapter: chapterOf(truth.find((item) => item.run === input.run)!), line: input.run, again: true, beats: [{text: "她走了", patches: []}], half: false, passed: [], seen: [], rows: []}));
                return;
            }
            requests.push(() => {
                if (method === "start") {
                    const busy = live(input.chapter);
                    if (busy !== undefined) return answer(ok({run: busy.run}));
                    const run = `run-${String(++sequence)}`;
                    change([{run, flow: SPLIT_FLOW, title: null, version: 1, project: "P", concurrencyKey: splitKey(input.chapter), durability: "durable", revision: 1, origin: input.window, state: "running", ask: null, phase: "split", error: null, spend: {calls: 1, input: 0, cached: 0, output: 0, cost: 0, incomplete: false}, limits: {calls: 3, cost: null}, snapshots: [], selectedSnapshotId: null, earlyStopped: false, unsettledWrite: false, createdAt: sequence, updatedAt: sequence, endedAt: null}, ...truth]);
                    if (intent.get(input.chapter) === "stop") unwanted.add(run);
                    return answer(ok({run}));
                }
                const target = truth.find((item) => item.run === input.run)!;
                if (target.endedAt === null && stopFails && pick(4) === 0) {
                    const chapter = chapterOf(target);
                    // 停不掉：运行还活着，窗口得照实接着显示，它之后写进去也算数。
                    return answer({ok: false, failure: {code: "refused"}}, () => {
                        unwanted.delete(input.run);
                        intent.set(chapter, "split");
                    });
                }
                if (target.endedAt === null) end(input.run);
                return answer(ok(null));
            });
        });

    const clock = new ManualClock();
    const draft = {text: "她走了", passed: []};
    const splits = createChapterSplits({
        project: "P",
        window: "w1",
        client: {split} as unknown as ChapterSplitsOptions["client"],
        flows: {runs, track: (run) => ({project: "P", run, live: shallowRef(new Map()), release: () => undefined}) as unknown as WorkflowRunHandle},
        drafts: {slot: () => ({phase: "ready", draft}), open: async () => undefined, flush: async () => undefined, edit: () => undefined} as unknown as ChapterSplitsOptions["drafts"],
        store: {runWorldWrite: async (write: {readonly line: string}) => {
            written.push(write.line);
            if (unwanted.has(write.line)) wrongly.push(write.line);
            return {ok: false, code: "failed", reason: "no"};
        }, canonView: () => null, dataRevision: ref(0), past: shallowRef([]), onHistory: () => undefined} as unknown as ChapterSplitsOptions["store"],
        nameOf: () => null,
        blocked: () => null,
        text: (key) => key,
        report: () => undefined,
        clock,
    });
    const open = ref<string | null>(CHAPTERS[0]!);
    splits.show(open);

    return {
        splits, open, clock, intent, written, wrongly, live,
        click: (chapter: string, what: "split" | "stop"): void => {
            const kind = splits.state(chapter).kind;
            if (what === "split") {
                if (kind === "running" || kind === "writing") return;
                intent.set(chapter, "split");
                void splits.start(chapter, "main", true);
            } else {
                // 画面上只有正在拆时才有“停下”。
                if (kind !== "running") return;
                clock.advance(STOP_GUARD_MS);
                intent.set(chapter, "stop");
                const now = live(chapter);
                if (now !== undefined) unwanted.add(now.run);
                void splits.stop(chapter);
            }
        },
        /** 放行一件在途的事；没有可放的回 false。 */
        release: (): boolean => {
            const choices = [
                ...(requests.length > 0 ? [() => requests.shift()!()] : []),
                // 两章的回执谁先回来都行。
                ...replies.map((_reply, at) => () => replies.splice(at, 1)[0]!()),
                ...(published ? [] : [() => {
                    runs.value = truth;
                    published = true;
                }]),
            ];
            if (choices.length === 0) return false;
            choices[pick(choices.length)]!();
            return true;
        },
        /** 模型拆好了这一章活着的那次。 */
        ready: (chapter: string): void => {
            const now = live(chapter);
            if (now !== undefined && now.state === "running") change(truth.map((item) => (item === now ? {...item, state: "waiting", ask: {id: "a", name: SPLIT_ASK}, revision: item.revision + 1} : item)));
        },
        healStops: () => void (stopFails = false),
    };
}

for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
    test(`种子 ${String(seed)}：乱序放行下画面说的和真实运行一致，停掉的从不写进节拍，最后总能再拆成`, async () => {
        const pick = random(seed * 7919);
        const world = venue(pick);
        const log: string[] = [];
        /** 停下以后画面不许自己回到“正在拆”。 */
        const check = (): void => {
            for (const chapter of CHAPTERS) {
                if (world.intent.get(chapter) === "stop") expect({chapter, kind: world.splits.state(chapter).kind, log}).not.toMatchObject({kind: "running"});
            }
            expect({wrongly: world.wrongly, log}).toMatchObject({wrongly: []});
        };
        const drain = async (): Promise<void> => {
            do {
                await settle();
                check();
            } while (world.release());
        };
        for (let step = 0; step < 80; step += 1) {
            const chapter = world.open.value!;
            const what = pick(20);
            if (what < 4) world.click(chapter, "split");
            else if (what < 8) world.click(chapter, "stop");
            else if (what < 9) world.open.value = CHAPTERS[1 - CHAPTERS.indexOf(chapter)]!;
            else if (what < 10) world.ready(chapter);
            else world.release();
            log.push(what < 4 ? `拆${chapter}` : what < 8 ? `停${chapter}` : what < 9 ? "换章" : what < 10 ? `拆好${chapter}` : "放行");
            await settle();
            check();
            // 时不时全放行一次：没有在途的事了，画面与服务端必须对得上。
            if (pick(12) === 0) {
                log.push("放完");
                await drain();
                for (const at of CHAPTERS) {
                    const state = world.splits.state(at).kind;
                    const run = world.live(at);
                    if (run?.state === "running") expect({at, state, log}).toMatchObject({state: "running"});
                    else if (run === undefined) expect({at, state, log}).not.toMatchObject({state: "running"});
                    else expect({at, state, log}).not.toMatchObject({state: "stopped"});
                }
            }
        }
        world.healStops();
        await drain();
        for (const chapter of CHAPTERS) {
            world.open.value = chapter;
            await drain();
            const kind = world.splits.state(chapter).kind;
            if (kind === "running") {
                world.click(chapter, "stop");
                await drain();
            }
            world.click(chapter, "split");
            await drain();
            expect({chapter, kind: world.splits.state(chapter).kind, live: world.live(chapter)?.state, log}).toMatchObject({kind: "running", live: "running"});
            const run = world.live(chapter)!.run;
            world.ready(chapter);
            await drain();
            expect({chapter, wrote: world.written.includes(run), log}).toMatchObject({wrote: true});
        }
    });
}
