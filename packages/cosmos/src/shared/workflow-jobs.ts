/**
 * 把一段后台工作登记成 `cosmos.workflows` 里的可追踪工作流：每次触发都是一次持久运行，
 * 状态、结果与失败都能在 `cosmos.workflows/runs` 里看到。
 *
 * 每次 `run` 都会持久化一条运行记录，且没有保留策略：定时调用方必须先判断有没有事可做，空转的 tick 不要调用 `run`。
 *
 * 工作流定义只有一步：调用同名动作。动作自己负责把失败收成结构化结果（不抛），所以运行状态为
 * `failed` 只表示工作流内核本身出错。
 */

import type {JsonValue, WorkflowDefinition} from "@notnotype/nb-workflow";

import type {CosmosWorkflowsService} from "cosmos/plugins/workflows/shared/contracts";

export interface WorkflowJobHandle<I extends JsonValue, O extends JsonValue> {
    /** 启动一次运行并等它结束；动作的返回值就是运行结果。 */
    run(input: I): Promise<O>;
}

export function registerWorkflowJob<I extends JsonValue, O extends JsonValue>(
    workflows: CosmosWorkflowsService,
    key: string,
    handler: (input: I) => Promise<O>,
): WorkflowJobHandle<I, O> {
    const reference = `${key}@1`;
    workflows.activities.registerAction<I, O>(reference, async (input) => handler(input));
    const definition: WorkflowDefinition = {
        key,
        version: "1",
        manifestHash: `sha256:${key}-v1`,
        run: async (wf, args) => wf.callAction(reference, args),
    };
    workflows.definitions.register(definition);
    return {
        async run(input) {
            const view = await workflows.runner.start(definition, input);
            if (view.status !== "completed") {
                throw new Error(`workflow ${key} ended as ${view.status}`);
            }
            return view.result as O;
        },
    };
}

export interface IntervalTimer {
    stop(): void;
}

/**
 * 固定间隔的自重排定时器：回调结束后才排下一次，慢回调不会叠跑。回调抛错交给 `onError`，定时器继续。
 * `schedule` 用宿主时钟，测试注入手动时钟即可推进。
 */
export function startIntervalTimer(
    clock: {schedule(callback: () => void, ms: number): () => void},
    intervalMs: number,
    tick: () => Promise<void>,
    onError: (error: unknown) => void,
): IntervalTimer {
    let cancel: (() => void) | null = null;
    let stopped = false;
    const arm = (): void => {
        if (stopped) return;
        cancel = clock.schedule(() => {
            cancel = null;
            void tick().catch(onError).finally(arm);
        }, intervalMs);
    };
    arm();
    return {
        stop() {
            stopped = true;
            cancel?.();
            cancel = null;
        },
    };
}
