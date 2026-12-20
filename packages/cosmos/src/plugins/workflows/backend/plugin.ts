import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import {
    MemoryActivityExecutor,
    MemoryDefinitionRegistry,
    WorkflowRunner,
    WorkflowRunNotFoundError,
} from "@notnotype/nb-workflow";
import {SqliteSignalStore, SqliteTimerStore, SqliteWorkflowBackend} from "@notnotype/nb-workflow/bun-sqlite";

import {cosmosStorageKey} from "cosmos/plugins/storage/shared/contracts";
import {clockKey} from "cosmos/shared/host";

import {descriptor} from "../plugin";
import {cosmosWorkflowsContract, cosmosWorkflowsKey} from "../shared/contracts";
import type {CosmosWorkflowsService} from "../shared/contracts";

export const workflowsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [{key: diagnosticsKey}, {key: cosmosStorageKey}, {key: clockKey}],
        provides: [cosmosWorkflowsKey],
        remoteProvides: [cosmosWorkflowsContract],
        activate: (context) => {
            const storage = context.services.require(cosmosStorageKey);
            const clock = context.services.require(clockKey);

            const backend = new SqliteWorkflowBackend(storage.db);
            const timers = new SqliteTimerStore(storage.db);
            const signals = new SqliteSignalStore(storage.db);
            const definitions = new MemoryDefinitionRegistry();
            const activities = new MemoryActivityExecutor();

            const runner = new WorkflowRunner({}, {}, {
                backend,
                timers,
                signals,
                definitions,
                activities,
                clock: {now: () => new Date(clock.now())},
            });

            const service: CosmosWorkflowsService = {
                runner,
                backend,
                timers,
                signals,
                definitions,
                activities,
            };

            return {
                services: [provideService(cosmosWorkflowsKey, service)],
                remote: [provideRemote(cosmosWorkflowsContract, () => ({
                    methods: {
                        list: async (_input, ctx) => {
                            const runs = await backend.listRuns();
                            return ctx.ok({
                                runs: runs.map((run) => ({
                                    runId: run.runId,
                                    definitionKey: run.definition.key,
                                    status: run.status,
                                    revision: run.revision,
                                    createdAt: run.createdAt,
                                    updatedAt: run.updatedAt,
                                })),
                            });
                        },
                        cancel: async ({runId}, ctx) => {
                            try {
                                const view = await runner.cancel(runId);
                                return ctx.ok({runId: view.runId, status: view.status});
                            } catch (error) {
                                if (error instanceof WorkflowRunNotFoundError) {
                                    return ctx.fail("not-found", {detail: error.message});
                                }
                                throw error;
                            }
                        },
                    },
                }))],
            };
        },
    })],
};
