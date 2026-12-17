import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {stateRootKey} from "cosmos/shared/host";

import {descriptor} from "../plugin";
import {cosmosStorageKey} from "../shared/contracts";
import {openCosmosDatabase} from "./database";

export const storageBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: stateRootKey}],
        provides: [cosmosStorageKey],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const stateRoot = context.services.require(stateRootKey).path;
            const handle = openCosmosDatabase({dbPath: join(stateRoot, "cosmos.sqlite")});
            context.scope.register({
                kind: "sqlite-database",
                label: `${descriptor.id} sqlite`,
                value: handle,
                release: (value) => value.close(),
            });
            diagnostics.record({
                level: "info",
                event: "cosmos.storage.ready",
                message: "Cosmos SQLite 数据库已就绪（WAL + FTS5）",
                source: {plugin: descriptor.id},
            });
            return {
                services: [provideService(cosmosStorageKey, handle)],
            };
        },
    })],
};
