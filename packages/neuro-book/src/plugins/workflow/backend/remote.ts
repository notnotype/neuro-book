/**
 * 面向浏览器窗口的远程服务 `nbook.workflow/runs`（docs/specs/workflow/host.md 输出 3、6、11 与“边界与兼容”）：
 * - 每次方法调用与流订阅均核对 `run` 属于调用方声明的 `project`，不匹配一律返回 `unknown-run`；
 * - `changed` 摘要推送按 `PUSH_INTERVAL_MS` 节流合并；`stream` 事件推送单运行的有界 UTF-8 帧与 `reset` 同步信号。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {fail, ok} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import {PushThrottle} from "nbook/shared/push-throttle";

import type {FlowOutcome, FlowRunSummary, workflowRunsContract} from "../shared/contracts";
import type {HostDiagnostic, WorkflowHostCore} from "./host";

export const PUSH_INTERVAL_MS = 250;

const answer = <T>(result: FlowOutcome<T>) =>
    result.ok
        ? ok(result.value)
        : fail(result.code as "unknown-run", {
            detail: result.detail,
            ...(result.run === undefined ? {} : {run: result.run}),
        });

export function workflowRemote(
    core: WorkflowHostCore,
    options: {readonly clock: RuntimeClock; readonly report: HostDiagnostic},
): RemoteImplementation<typeof workflowRunsContract> {
    const own = async <T>(
        {project, run}: {readonly project: string; readonly run: string},
        use: () => Promise<FlowOutcome<T>>,
    ) => {
        const found = await core.find(run);
        if (!found.ok) return answer<T>(found);
        if (found.value.project !== project) {
            return fail("unknown-run", {detail: `no run ${run} in this project`});
        }
        return answer(await use());
    };

    return {
        methods: {
            list: async ({project}) => {
                const listed = await core.list(project);
                return listed.ok ? ok([...listed.value]) : fail("store-unavailable", {detail: listed.detail});
            },
            get: (input) => own(input, () => core.get(input.run)),
            readSnapshot: (input) => own(input, () => core.readSnapshot(input)),
            answer: (input) => own(input, () => core.answer(input, "window")),
            select: (input) => own(input, () => core.select(input)),
            stop: (input) => own(input, () => core.stop(input.run)),
            resume: (input) => own(input, () => core.resume(input.run)),
            abandon: (input) => own(input, () => core.abandon(input.run)),
            raiseLimits: (input) => own(input, () => core.raiseLimits(input)),
        },
        events: {
            changed: {
                subscribe({project}, sink, context) {
                    if (context.signal.aborted) return;
                    const throttle = new PushThrottle<FlowRunSummary[]>({
                        clock: options.clock,
                        intervalMs: PUSH_INTERVAL_MS,
                        compute: () => core.summaries().filter((summary) => summary.project === project),
                        push: (summaries) => void sink.next(summaries),
                        failed: (error) =>
                            options.report(
                                "listener-failed",
                                `computing a run push failed: ${error instanceof Error ? error.message : String(error)}`,
                            ),
                    });
                    const stop = core.onChanged((summary) => {
                        if (summary.project === project) throttle.trigger();
                    });
                    context.signal.addEventListener(
                        "abort",
                        () => {
                            throttle.close();
                            stop();
                        },
                        {once: true},
                    );
                    throttle.trigger();
                },
            },
            stream: {
                subscribe({project, run, afterSeq}, sink, context) {
                    if (context.signal.aborted) return;
                    const immediate = core.summarySync(run);
                    if (immediate !== null) {
                        if (immediate.project !== project) return;
                        const stopNow = core.onStream(run, (envelope) => void sink.next(envelope), afterSeq ?? 0);
                        context.signal.addEventListener("abort", () => stopNow(), {once: true});
                        return;
                    }
                    let stop = (): void => undefined;
                    void core.find(run).then((found) => {
                        if (context.signal.aborted || !found.ok || found.value.project !== project) return;
                        stop = core.onStream(run, (envelope) => void sink.next(envelope), afterSeq ?? 0);
                    });
                    context.signal.addEventListener("abort", () => stop(), {once: true});
                },
            },
        },
    };
}
