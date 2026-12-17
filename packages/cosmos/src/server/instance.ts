/**
 * Cosmos 状态根认领档案：保证同一 stateRoot 仅运行一个 Cosmos 服务端实例。
 */

import {claimStateRoot, defineClaimProfile, queryInstance} from "@notnotype/nb-host/server";
import type {
    ClaimOptions,
    ClaimProfile,
    ClaimResult as HostClaimResult,
    InstanceInfo as HostInstanceInfo,
    InstanceQuery as HostInstanceQuery,
    StateRootClaim as HostStateRootClaim,
} from "@notnotype/nb-host/server";

import {PRODUCT_VERSION} from "cosmos/shared/product";

const COSMOS_FIELDS = {};
type CosmosFields = typeof COSMOS_FIELDS;

export type CosmosInstanceInfo = HostInstanceInfo<CosmosFields>;
export type CosmosStateRootClaim = HostStateRootClaim<CosmosFields>;
export type CosmosClaimResult = HostClaimResult<CosmosFields>;
export type CosmosInstanceQuery = HostInstanceQuery<CosmosFields>;

function cosmosClaimProfile(version: string): ClaimProfile<CosmosFields> {
    return defineClaimProfile({socketPrefix: "cosmos", version, fields: COSMOS_FIELDS});
}

export const COSMOS_CLAIM_PROFILE = cosmosClaimProfile(PRODUCT_VERSION);

export async function claimCosmosStateRoot(
    options: Omit<ClaimOptions<CosmosFields>, "profile" | "requests" | "unknownReply"> & {readonly version?: string},
): Promise<CosmosClaimResult> {
    const profile = options.version === undefined ? COSMOS_CLAIM_PROFILE : cosmosClaimProfile(options.version);
    return claimStateRoot({
        stateRoot: options.stateRoot,
        kind: options.kind,
        report: options.report,
        profile,
    });
}

export function queryCosmosInstance(stateRoot: string, timeoutMs?: number): Promise<CosmosInstanceQuery> {
    return queryInstance(stateRoot, COSMOS_CLAIM_PROFILE, timeoutMs);
}
