import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {eventSource, provideRemote} from "@notnotype/nb-runtime/remote";

import {stateRootKey} from "cosmos/shared/host";

import {descriptor} from "../plugin";
import {cosmosSettingsContract, cosmosSettingsKey} from "../shared/contracts";
import {openFileSettingsStore} from "./store";

export const settingsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: stateRootKey}],
        provides: [cosmosSettingsKey],
        remoteProvides: [cosmosSettingsContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const stateRoot = context.services.require(stateRootKey).path;
            const store = await openFileSettingsStore({
                filePath: join(stateRoot, "settings.json"),
                report: (event, error) => diagnostics.record({
                    level: "warn",
                    event: `cosmos.settings.${event}`,
                    message: "Cosmos 设置存储告警",
                    error,
                    source: {plugin: descriptor.id},
                }),
            });

            const changes = eventSource<{readonly keys: string[]; readonly values: Record<string, unknown>}>();
            const unsub = store.onDidChange((keys) => {
                changes.emit({keys: [...keys], values: store.snapshot()});
            });
            context.scope.register({
                kind: "settings-change-bridge",
                label: `${descriptor.id} change bridge`,
                value: unsub,
                release: (dispose) => {
                    dispose();
                },
            });

            return {
                services: [provideService(cosmosSettingsKey, store)],
                remote: [provideRemote(cosmosSettingsContract, () => ({
                    methods: {
                        snapshot: async (_input, ctx) => ctx.ok({values: store.snapshot()}),
                        update: async ({key, value}, ctx) => {
                            const result = await store.set(key, value);
                            if (!result.ok) {
                                return result.code === "conflict"
                                    ? ctx.fail("conflict", {detail: result.detail})
                                    : ctx.fail("failed", {detail: result.detail});
                            }
                            return ctx.ok({values: store.snapshot()});
                        },
                    },
                    events: {
                        changed: changes,
                    },
                }))],
            };
        },
    })],
};
