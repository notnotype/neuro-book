/**
 * `cosmos.storage` 公开合同：进程内服务键 `cosmosStorageKey` 及数据库访问与去重/检索辅助接口。
 */

import type {Database} from "bun:sqlite";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {CosmosSourceKind} from "cosmos/shared/item-meta";

export interface CosmosItemUpsertInput {
    readonly id: string;
    readonly sourceId: string;
    readonly storyId?: string | null;
    readonly externalKey: string;
    readonly contentFingerprint: string;
    readonly sourceKind: CosmosSourceKind;
    readonly contentKind?: string;
    readonly title: string;
    readonly summary?: string | null;
    readonly contentText: string;
    readonly contentBlocksJson?: string | null;
    readonly webUrl?: string | null;
    readonly authorName?: string | null;
    readonly authorHandle?: string | null;
    readonly mediaJson?: string | null;
    readonly platformMetaJson?: string | null;
    readonly signalScore?: number;
    readonly signalFlagsJson?: string;
    readonly publishedAt?: number | null;
    readonly capturedAt: number;
    readonly updatedAt: number;
}

export interface CosmosFtsSearchHit {
    readonly itemId: string;
    readonly title: string;
    readonly summary: string | null;
    readonly authorName: string | null;
    readonly rank: number;
}

export interface CosmosItemUpsertedEvent {
    readonly id: string;
    readonly sourceKind: CosmosSourceKind;
    readonly created: boolean;
    readonly changed: boolean;
}

export interface CosmosStorageService {
    readonly dbPath: string;
    readonly db: Database;
    transaction<T>(fn: (db: Database) => T): T;
    upsertItemWithFts(input: CosmosItemUpsertInput): {readonly id: string; readonly created: boolean; readonly changed: boolean};
    searchItemsFts(query: string, limit?: number): CosmosFtsSearchHit[];
    onItemUpserted?(listener: (event: CosmosItemUpsertedEvent) => void): () => void;
}

export const cosmosStorageKey: ServiceKey<CosmosStorageService> = defineServiceKey<CosmosStorageService>("cosmos.storage/storage");
