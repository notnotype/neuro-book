/**
 * `cosmos.settings` 公开合同：非敏感设置 Schema、进程内服务键 `cosmosSettingsKey` 与远程合同。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const ProxyModeSchema = Type.Union([
    Type.Literal("system"),
    Type.Literal("custom"),
    Type.Literal("direct"),
]);

export const AppearanceSchema = Type.Union([
    Type.Literal("light"),
    Type.Literal("dark"),
]);

export const CosmosSettingsSnapshotSchema = Type.Record(Type.String(), Type.Unknown());
export type CosmosSettingsSnapshot = Static<typeof CosmosSettingsSnapshotSchema>;

export type SettingWriteResult =
    | {readonly ok: true}
    | {readonly ok: false; readonly code: "conflict"; readonly detail: string}
    | {readonly ok: false; readonly code: "failed"; readonly detail: string};

export interface CosmosSettingsService {
    readonly filePath: string;
    snapshot(): Readonly<Record<string, unknown>>;
    get<T = unknown>(key: string, fallback: T): T;
    raw(key: string): unknown;
    set(key: string, value: unknown, options?: {readonly expect?: {readonly value: unknown}}): Promise<SettingWriteResult>;
    remove(key: string, options?: {readonly expect?: {readonly value: unknown}}): Promise<SettingWriteResult>;
    onDidChange(listener: (changedKeys: ReadonlySet<string>) => void): () => void;
}

export const cosmosSettingsKey: ServiceKey<CosmosSettingsService> = defineServiceKey<CosmosSettingsService>("cosmos.settings/settings");

const ErrorDetailSchema = Type.Object({detail: Type.String()});

export const cosmosSettingsContract = defineRemoteService({
    id: "cosmos.settings/settings",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        snapshot: {
            effect: "read",
            input: Type.Object({}),
            output: Type.Object({
                values: CosmosSettingsSnapshotSchema,
            }),
            errors: {},
        },
        update: {
            effect: "write",
            input: Type.Object({
                key: Type.String({minLength: 1, maxLength: 128}),
                value: Type.Unknown(),
            }),
            output: Type.Object({
                values: CosmosSettingsSnapshotSchema,
            }),
            errors: {
                conflict: ErrorDetailSchema,
                failed: ErrorDetailSchema,
            },
        },
    },
    events: {
        changed: {
            filter: Type.Object({}),
            payload: Type.Object({
                keys: Type.Array(Type.String()),
                values: CosmosSettingsSnapshotSchema,
            }),
        },
    },
});
