/**
 * Cosmos 开发模式入口（`bun run dev`）：
 * 启动 Vite 前端开发服务（代理 `/api` 到后端 HTTP 端口）并派生 Cosmos 后端子进程，
 * 收到 SIGINT / SIGTERM 时先向后端发送 `stop` 排空，再关闭 Vite 服务。
 */

import {join, resolve} from "node:path";

import {freeGroupOffset, loopbackOrigins} from "@notnotype/nb-host/server";
import {createServer as createViteServer} from "vite";

import {CosmosDevConfigError, readCosmosDevConfig} from "./config";

const packageRoot = resolve(import.meta.dir, "../../..");

async function runCosmosDev(): Promise<0 | 1> {
    let config;
    try {
        config = readCosmosDevConfig(process.env, packageRoot);
    } catch (error) {
        if (error instanceof CosmosDevConfigError) {
            process.stderr.write(`[cosmos:dev] 配置无效：${error.message}\n`);
            return 1;
        }
        throw error;
    }

    let offset = 0;
    if (config.shiftPorts) {
        try {
            offset = await freeGroupOffset(config.host, [config.pagePort, config.rpcPort, config.backendPort]);
        } catch (error) {
            process.stderr.write(`[cosmos:dev] 端口被占用：${error instanceof Error ? error.message : String(error)}\n`);
            return 1;
        }
    }

    const pagePort = config.pagePort === 0 ? 0 : config.pagePort + offset;
    const rpcPort = config.rpcPort === 0 ? 0 : config.rpcPort + offset;
    const backendPort = config.backendPort === 0 ? 0 : config.backendPort + offset;
    const backendUrl = `http://${config.host}:${String(backendPort)}`;

    const vite = await createViteServer({
        configFile: join(packageRoot, "vite.config.ts"),
        server: {
            host: config.host,
            port: pagePort,
            strictPort: true,
            proxy: {
                "/api": {
                    target: backendUrl,
                    changeOrigin: false,
                },
            },
        },
    });
    await vite.listen();
    const resolvedPageUrl = `http://${config.host}:${String(pagePort)}`;
    process.stdout.write(`[cosmos:dev] 页面服务就绪 ${resolvedPageUrl}（状态根 ${config.stateRoot}）\n`);

    const child = Bun.spawn([process.execPath, join(packageRoot, "src/server/main.ts"), "--stop-stdin"], {
        cwd: packageRoot,
        stdin: "pipe",
        stdout: "inherit",
        stderr: "inherit",
        env: {
            ...process.env,
            COSMOS_STATE_ROOT: config.stateRoot,
            COSMOS_HOST: config.host,
            COSMOS_PORT: String(backendPort),
            COSMOS_RPC_PORT: String(rpcPort),
            COSMOS_WEB_ROOT: "",
            COSMOS_ALLOWED_ORIGINS: loopbackOrigins(resolvedPageUrl).join(","),
        },
    });

    let stopping = false;
    const shutdown = (): void => {
        if (stopping) {
            child.kill("SIGKILL");
            return;
        }
        stopping = true;
        try {
            child.stdin.write("stop\n");
            void child.stdin.end();
        } catch {
            child.kill("SIGTERM");
        }
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    const exitCode = await child.exited;
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    await vite.close();
    return exitCode === 0 ? 0 : 1;
}

const code = await runCosmosDev();
process.exit(code);
