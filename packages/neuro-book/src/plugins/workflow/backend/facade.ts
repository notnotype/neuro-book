/**
 * 按调用方插件隔离的服务门面（docs/specs/workflow/host.md 的“输入与前置条件”与“边界与兼容”）：
 * 调用方只能登记与操作以 `<自身插件 id>.` 开头的流程；不属于自己的运行一律返回 `unknown-run`。
 */

import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";

import type {FlowOutcome, WorkflowHost} from "../shared/contracts";
import type {WorkflowHostCore} from "./host";

const unknownRun = (run: string) => ({ok: false, code: "unknown-run", detail: `no run ${run}`}) as const;

export function createFacades(core: WorkflowHostCore): {
    facade(consumer: ConsumerIdentity): WorkflowHost;
    release(consumer: ConsumerIdentity): Promise<void>;
} {
    const held = new Map<ConsumerIdentity, Set<() => unknown>>();

    const hold = (consumer: ConsumerIdentity, dispose: () => unknown): (() => void) => {
        const disposers = held.get(consumer) ?? new Set();
        held.set(consumer, disposers);
        disposers.add(dispose);
        return () => {
            if (disposers.delete(dispose)) void dispose();
        };
    };

    return {
        facade(consumer) {
            const {plugin} = consumer;
            const owns = (flow: string): boolean => plugin !== null && flow.startsWith(`${plugin}.`);
            const own = async <T>(run: string, use: () => Promise<FlowOutcome<T>>): Promise<FlowOutcome<T>> => {
                const found = await core.find(run);
                if (!found.ok) return found;
                return owns(found.value.flow) ? use() : unknownRun(run);
            };

            return {
                register(flow) {
                    if (!owns(flow.id)) {
                        throw new TypeError(`flow ${flow.id} must start with the id of the plugin that registers it`);
                    }
                    return hold(consumer, core.register(flow));
                },
                start: async (input) =>
                    owns(input.flow) ? core.start(input) : {ok: false, code: "unknown-flow", detail: `no flow ${input.flow}`},
                answer: (input) => own(input.run, () => core.answer(input, "owner")),
                select: (input) => own(input.run, () => core.select(input)),
                stop(run) {
                    const immediate = core.summarySync(run);
                    if (immediate !== null) {
                        return owns(immediate.flow) ? core.stop(run) : Promise.resolve(unknownRun(run));
                    }
                    return own(run, () => core.stop(run));
                },
                resume: (run) => own(run, () => core.resume(run)),
                abandon: (run) => own(run, () => core.abandon(run)),
                raiseLimits: (input) => own(input.run, () => core.raiseLimits(input)),
                async list(project) {
                    const listed = await core.list(project);
                    return listed.ok
                        ? {ok: true, value: listed.value.filter((summary) => owns(summary.flow))}
                        : listed;
                },
                get: (run) => own(run, () => core.get(run)),
                graph: (run) => own(run, () => core.graph(run)),
                nodeDetail: (input) => own(input.run, () => core.nodeDetail(input)),
                readSnapshot: (input) => own(input.run, () => core.readSnapshot(input)),
                records: (run) => own(run, () => core.records(run)),
                settled: (run, signal) => own(run, () => core.settled(run, signal)),
                onChanged: (listener) =>
                    hold(
                        consumer,
                        core.onChanged((summary) => {
                            if (owns(summary.flow)) listener(summary);
                        }),
                    ),
                onStream(run, listener, afterSeq) {
                    const immediate = core.summarySync(run);
                    if (immediate !== null) {
                        if (!owns(immediate.flow)) return () => undefined;
                        return hold(consumer, core.onStream(run, listener, afterSeq));
                    }
                    let unsub: (() => void) | null = null;
                    let cancelled = false;
                    void core.find(run).then((found) => {
                        if (cancelled || !found.ok || !owns(found.value.flow)) return;
                        unsub = core.onStream(run, listener, afterSeq);
                    });
                    return hold(consumer, () => {
                        cancelled = true;
                        unsub?.();
                    });
                },
            };
        },
        async release(consumer) {
            const disposers = [...(held.get(consumer) ?? [])];
            held.delete(consumer);
            await Promise.all(disposers.map((dispose) => dispose()));
        },
    };
}
