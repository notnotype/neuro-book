/**
 * 运行视图的会话与给别的插件的服务（docs/specs/workflow/host.md 的“窗口里的运行视图”）：此刻打开的是哪一次运行、选中哪个节点，
 * 以及各流程的主人放进来的产物与动作。
 */

import {shallowRef} from "@vue/reactivity";
import type {ShallowRef} from "@vue/reactivity";

import type {FlowRunSummary, WorkflowRunHandle, WorkflowRunParts, WorkflowRunsUi} from "../shared/contracts";
import type {RunsStore} from "./runs";

export interface RunsUiSession {
    readonly runs: ShallowRef<readonly FlowRunSummary[]>;
    /** 窗口绑定了作品。 */
    readonly bound: boolean;
    readonly opened: ShallowRef<{readonly run: string; readonly node: string | null} | null>;
    track(run: string): WorkflowRunHandle;
    show(run: string | null, node?: string | null): void;
    selectNode(node: string | null): void;
    /** 流程的主人放进来的几块；没有为 null。 */
    partsOf(flow: string): WorkflowRunParts | null;
    /** 交给一个消费插件的服务。 */
    serviceFor(consumer: string, open: (run: string, node: string | null) => Promise<void>): WorkflowRunsUi;
}

export function createRunsUiSession(options: {readonly store: RunsStore; readonly bound: boolean}): RunsUiSession {
    const {store} = options;
    const opened = shallowRef<{readonly run: string; readonly node: string | null} | null>(null);
    const parts = shallowRef<ReadonlyMap<string, WorkflowRunParts>>(new Map());
    return {
        runs: store.runs,
        bound: options.bound,
        opened,
        track: store.track,
        show: (run, node = null) => {
            opened.value = run === null ? null : {run, node};
        },
        selectNode: (node) => {
            if (opened.value !== null) opened.value = {run: opened.value.run, node};
        },
        partsOf: (flow) => parts.value.get(flow) ?? null,
        serviceFor: (consumer, open) => ({
            runs: store.runs,
            track: store.track,
            open: (run, node = null) => open(run, node),
            contribute: (flows, given) => {
                const foreign = flows.find((flow) => !flow.startsWith(`${consumer}.`));
                if (foreign !== undefined) throw new Error(`${consumer} cannot contribute run parts for ${foreign}`);
                parts.value = new Map([...parts.value, ...flows.map((flow) => [flow, given] as const)]);
                return () => {
                    parts.value = new Map([...parts.value].filter(([flow, value]) => value !== given || !flows.includes(flow)));
                };
            },
        }),
    };
}
