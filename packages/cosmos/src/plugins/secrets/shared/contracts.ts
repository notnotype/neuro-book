/**
 * `cosmos.secrets` 公开合同：
 * - 进程内服务 `cosmosSecretsKey` 供服务端插件读写凭据；
 * - 远程合同 `cosmos.secrets/secrets` 仅暴露脱敏存在态（`hasSecret`），绝不通过远程返回明文。
 */

import {Type} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export type SecretMasterKeySource = "explicit" | "env" | "explicit_file" | "local_file";

export interface SecretStoreConfigurationSummary {
    readonly source: SecretMasterKeySource;
    readonly keyId: string | null;
    readonly keyFilePath: string | null;
}

export interface CosmosSecretsService {
    verifyConfiguration(): Promise<SecretStoreConfigurationSummary>;
    put(secretRef: string, value: string): Promise<void>;
    read(secretRef: string): Promise<string | null>;
    has(secretRef: string): Promise<boolean>;
    delete(secretRef: string): Promise<boolean>;
    listRefs(): Promise<readonly string[]>;
}

export const cosmosSecretsKey: ServiceKey<CosmosSecretsService> = defineServiceKey<CosmosSecretsService>("cosmos.secrets/secrets");

const SecretRefSchema = Type.String({minLength: 1, maxLength: 128});

const ErrorDetailSchema = Type.Object({detail: Type.String()});

export const cosmosSecretsContract = defineRemoteService({
    id: "cosmos.secrets/secrets",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        status: {
            effect: "read",
            input: Type.Object({secretRef: SecretRefSchema}),
            output: Type.Object({
                secretRef: SecretRefSchema,
                hasSecret: Type.Boolean(),
            }),
            errors: {secret_ref_invalid: ErrorDetailSchema},
        },
        listRefs: {
            effect: "read",
            input: Type.Object({}),
            output: Type.Object({
                refs: Type.Array(SecretRefSchema),
            }),
            errors: {},
        },
        put: {
            effect: "write",
            input: Type.Object({
                secretRef: SecretRefSchema,
                value: Type.String(),
            }),
            output: Type.Object({
                secretRef: SecretRefSchema,
                hasSecret: Type.Literal(true),
            }),
            errors: {
                secret_ref_invalid: ErrorDetailSchema,
                secret_store_error: Type.Object({code: Type.String(), detail: Type.String()}),
            },
        },
        remove: {
            effect: "write",
            input: Type.Object({secretRef: SecretRefSchema}),
            output: Type.Object({
                secretRef: SecretRefSchema,
                deleted: Type.Boolean(),
            }),
            errors: {secret_ref_invalid: ErrorDetailSchema},
        },
    },
});
