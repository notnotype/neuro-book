/**
 * 进程内测试起服务端：先真实地认领测试自己的临时状态根（毫秒级），再 `startServer`。与产品入口走同一个认领，
 * 不另做测试用的认领句柄。不跑状态迁移：测试的状态根都是新建的，迁移各有自己的测试（`state-migrations/`）。
 */

import {claimNeuroBook} from "nbook/server/instance";
import {startServer} from "nbook/server/start";
import type {RunningServer, StartServerOptions} from "nbook/server/start";
import {mintMigratedStateRoot} from "nbook/server/state-migrations/token";
import type {MigratedStateRoot} from "nbook/server/state-migrations/token";

/** “这是测试刚建的状态根，没有旧布局要整理”：给不经迁移、直接 `startServer` 的进程内测试用。 */
export function freshMigrated(stateRoot: string): MigratedStateRoot {
    return mintMigratedStateRoot(stateRoot);
}

export async function startClaimedServer(
    options: Omit<StartServerOptions, "claim" | "migrated"> & {readonly kind?: "product" | "development" | "fixture"},
): Promise<RunningServer> {
    const claimed = await claimNeuroBook({stateRoot: options.config.stateRoot, kind: options.kind ?? "fixture", report: () => undefined});
    if (!claimed.ok) throw new Error(`测试状态根 ${options.config.stateRoot} 认领失败：${claimed.reason}`);
    return startServer({...options, claim: claimed.claim, migrated: freshMigrated(options.config.stateRoot)});
}
