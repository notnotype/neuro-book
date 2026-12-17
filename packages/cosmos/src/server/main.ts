/**
 * Cosmos 后端进程入口：
 *   COSMOS_STATE_ROOT=<状态根> [COSMOS_HOST=127.0.0.1] [COSMOS_PORT=4600] [COSMOS_RPC_PORT=4601] [COSMOS_WEB_ROOT=<目录>] bun src/server/main.ts [--stop-stdin]
 *
 * 严格按序先拍下启动环境（startup-env）、核对 Bun 版本（bun-gate）、接管 OMP 信号（omp-process），
 * 再动态加载清单与进程装配（ADR 0036）。
 */

import "./startup-env";
import "./bun-gate";
import "./omp-process";

const [{productPlugins}, {runCosmosServerProcess}] = await Promise.all([
    import("cosmos/manifest"),
    import("./process"),
]);

await runCosmosServerProcess(productPlugins);
