/**
 * 运行视图的会话与给别的插件的服务（docs/specs/workflow/host.md 的“窗口里的运行视图”）：此刻打开的是哪一次运行、选中哪个节点，
 * 以及各流程的主人放进来的产物与动作。
 */

import {shallowRef} from "@vue/reactivity";
import type {ShallowRef} from "@vue/reactivity";

import type {FlowRunSummary, WorkflowRunHandle, WorkflowRunParts, WorkflowRunRowMeta, WorkflowRunsUi} from "../shared/contracts";
import type {RunsStore} from "./runs";

export interface RunsUiSession {
    readonly runs: ShallowRef<readonly FlowRunSummary[]>;
    /** 窗口绑定了作品。 */
    readonly bound: boolean;
    readonly opened: ShallowRef<{readonly run: string; readonly node: string | null} | null>;
    track(run: string): WorkflowRunHandle;
    show(run: string | null, node?: string | null): void;
    selectNode(node: string | null): void;
    /** 登记主画布已挂载的工作流运行页：切走或关闭标签卸载时自动同步清除激活高亮。 */
    trackPage(run: string): () => void;
    /** 当前仍挂载着的工作流运行页里最近激活的那一次运行 id；没有为 null。 */
    activeMountedRun(): string | null;
    /** 流程的主人放进来的几块；没有为 null。 */
    partsOf(flow: string): WorkflowRunParts | null;
    /** 运行列表单行的可选所属范围、步骤摘要与进度。 */
    describeRun(run: FlowRunSummary): WorkflowRunRowMeta | null;
    /** 交给一个消费插件的服务。 */
    serviceFor(consumer: string, open: (run: string, node: string | null) => Promise<void>): WorkflowRunsUi;
}

export function createRunsUiSession(options: {
    readonly store: RunsStore;
    readonly bound: boolean;
    readonly describeRun?: (run: FlowRunSummary) => WorkflowRunRowMeta | null;
}): RunsUiSession {
    const {store} = options;
    const opened = shallowRef<{readonly run: string; readonly node: string | null} | null>(null);
    const parts = shallowRef<ReadonlyMap<string, WorkflowRunParts>>(new Map());
    const mountedPages: string[] = [];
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
        trackPage: (run) => {
            mountedPages.push(run);
            if (opened.value?.run !== run) opened.value = {run, node: null};
            let released = false;
            return () => {
                if (released) return;
                released = true;
                const index = mountedPages.lastIndexOf(run);
                if (index >= 0) mountedPages.splice(index, 1);
                if (opened.value?.run === run && !mountedPages.includes(run)) {
                    const fallback = mountedPages.at(-1) ?? null;
                    opened.value = fallback === null ? null : {run: fallback, node: null};
                }
            };
        },
        activeMountedRun: () => mountedPages.at(-1) ?? null,
        partsOf: (flow) => parts.value.get(flow) ?? null,
        describeRun: (run) => parts.value.get(run.flow)?.describeRun?.(run) ?? options.describeRun?.(run) ?? null,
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
