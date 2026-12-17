import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {startupEnvKey, stateRootKey} from "cosmos/shared/host";

import {descriptor} from "../plugin";
import {cosmosSecretsContract, cosmosSecretsKey} from "../shared/contracts";
import {FileSecretStore, SecretStoreError} from "./secret-store";

export const secretsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: stateRootKey}, {key: startupEnvKey}],
        provides: [cosmosSecretsKey],
        remoteProvides: [cosmosSecretsContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const stateRoot = context.services.require(stateRootKey).path;
            const env = context.services.require(startupEnvKey).env;

            const store = new FileSecretStore({
                root: join(stateRoot, "secrets"),
                env,
                allowLegacyPlaintext: false,
                logger: {
                    info: (event, fields) => diagnostics.record({
                        level: "info",
                        event,
                        message: "SecretStore 运行信息",
                        ...(fields ? {data: fields} : {}),
                        source: {plugin: descriptor.id},
                    }),
                    warn: (event, fields) => diagnostics.record({
                        level: "warn",
                        event,
                        message: "SecretStore 警告",
                        ...(fields ? {data: fields} : {}),
                        source: {plugin: descriptor.id},
                    }),
                },
            });

            // 启动期 fail-closed 校验主密钥配置
            const summary = await store.verifyConfiguration();
            diagnostics.record({
                level: "info",
                event: "cosmos.secrets.verified",
                message: "Cosmos SecretStore 配置校验通过",
                data: {source: summary.source, keyId: summary.keyId},
                source: {plugin: descriptor.id},
            });

            return {
                services: [provideService(cosmosSecretsKey, store)],
                remote: [provideRemote(cosmosSecretsContract, () => ({
                    methods: {
                        status: async ({secretRef}, ctx) => {
                            try {
                                const hasSecret = await store.has(secretRef);
                                return ctx.ok({secretRef, hasSecret});
                            } catch (error) {
                                if (error instanceof SecretStoreError && error.code === "secret_ref_invalid") {
                                    return ctx.fail("secret_ref_invalid", {detail: error.message});
                                }
                                throw error;
                            }
                        },
                        listRefs: async (_input, ctx) => ctx.ok({refs: [...await store.listRefs()]}),
                        put: async ({secretRef, value}, ctx) => {
                            try {
                                await store.put(secretRef, value);
                                return ctx.ok({secretRef, hasSecret: true as const});
                            } catch (error) {
                                if (error instanceof SecretStoreError) {
                                    if (error.code === "secret_ref_invalid") {
                                        return ctx.fail("secret_ref_invalid", {detail: error.message});
                                    }
                                    return ctx.fail("secret_store_error", {code: error.code, detail: error.message});
                                }
                                throw error;
                            }
                        },
                        remove: async ({secretRef}, ctx) => {
                            try {
                                const deleted = await store.delete(secretRef);
                                return ctx.ok({secretRef, deleted});
                            } catch (error) {
                                if (error instanceof SecretStoreError && error.code === "secret_ref_invalid") {
                                    return ctx.fail("secret_ref_invalid", {detail: error.message});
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
