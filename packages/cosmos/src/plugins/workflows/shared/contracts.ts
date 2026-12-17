/**
 * `cosmos.workflows` 公开合同：持久工作流运行器服务键与远程观测/控制合同。
 */

import {Type} from "typebox";

import type {
    MemoryActivityExecutor,
    MemoryDefinitionRegistry,
    SignalStore,
    TimerStore,
    WorkflowBackend,
    WorkflowRunner,
} from "@notnotype/nb-workflow";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export interface CosmosWorkflowsService {
    readonly runner: WorkflowRunner;
    readonly backend: WorkflowBackend;
    readonly timers: TimerStore;
    readonly signals: SignalStore;
    readonly definitions: MemoryDefinitionRegistry;
    readonly activities: MemoryActivityExecutor;
}

export const cosmosWorkflowsKey: ServiceKey<CosmosWorkflowsService> = defineServiceKey<CosmosWorkflowsService>("cosmos.workflows/workflows");

const WorkflowRunSummarySchema = Type.Object({
    runId: Type.String(),
    definitionKey: Type.String(),
    status: Type.String(),
    revision: Type.Integer(),
    createdAt: Type.String(),
    updatedAt: Type.String(),
});

export const cosmosWorkflowsContract = defineRemoteService({
    id: "cosmos.workflows/runs",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        list: {
            effect: "read",
            input: Type.Object({}),
            output: Type.Object({
                runs: Type.Array(WorkflowRunSummarySchema),
            }),
            errors: {},
        },
        cancel: {
            effect: "write",
            input: Type.Object({runId: Type.String({minLength: 1})}),
            output: Type.Object({
                runId: Type.String(),
                status: Type.String(),
            }),
            errors: {
                "not-found": Type.Object({detail: Type.String()}),
            },
        },
    },
});
