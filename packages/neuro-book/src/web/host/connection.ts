/**
 * 连接对象：窗口与服务端之间唯一的通信出口（runtime.browser-host 可分离的边界 1）：引导请求、消息目录，与内核 RPC
 * 端口上的远程服务链路。服务端地址由装配方给出，页面里是 `location.origin`；RPC 链路经 nb-host 的 `openRpcSocket`，
 * 地址用同一个主机名与协议、引导给出的端口，使浏览器发出的 Origin 与页面一致。
 */

import {ConnectionError, openRpcSocket} from "@notnotype/nb-host/web";
import type {RpcEndpoint} from "@notnotype/nb-host/web";
import type {RemoteLink} from "@notnotype/nb-runtime/remote";
import {Value} from "typebox/value";

import {BROWSER_BOOTSTRAP_PATH} from "nbook/shared/browser-bootstrap";
import {RUNNING_WORK_PATH, RunningWorkReportSchema} from "nbook/shared/running-work";
import type {RunningWorkReport} from "nbook/shared/running-work";

export interface Connection {
    /**
     * 取引导响应的原始 JSON；协议版本与结构由窗口判定。失败时抛 ConnectionError（`signal` 中止也是）。给了项目引用
     * （地址栏的 `project`）时一并请求它的显示名。
     */
    bootstrap(project?: string | null, signal?: AbortSignal): Promise<unknown>;
    /** 连接内核 RPC 端口，WebSocket 打开时完成；没能打开时抛 ConnectionError。之后的断开经链路的 `onClose` 通知。 */
    openRemote(endpoint: RpcEndpoint): Promise<RemoteLink>;
    /**
     * 取一份消息目录文件的正文；`path` 是引导目录索引给的前缀加 `<语言>.json`（以 `/` 开头，相对服务端地址）。内容由窗口检查。
     * 网络失败或非 2xx 时抛 ConnectionError，404 时 `status` 为 404。
     */
    catalog(path: string): Promise<string>;
    /**
     * 取服务端在跑的工作（docs/specs/runtime/server-host.md 的“在跑的工作”），关最后一个窗口前用。网络失败、非 2xx、形状不对
     * 都抛 ConnectionError（`signal` 中止也是）。
     */
    work(signal: AbortSignal): Promise<RunningWorkReport>;
}

export function createConnection(baseUrl: string): Connection {
    const url = new URL(BROWSER_BOOTSTRAP_PATH, baseUrl);
    const base = new URL(baseUrl);
    return {
        openRemote: (endpoint) => openRpcSocket(baseUrl, endpoint),
        async catalog(path) {
            let response: Response;
            try {
                // 地址带内容摘要，内容不变：照常走浏览器缓存。
                response = await fetch(new URL(path, base), {headers: {accept: "application/json"}});
            } catch (error) {
                throw new ConnectionError("Cannot reach the server", null, {cause: error});
            }
            if (!response.ok) throw new ConnectionError(`Cannot fetch the message catalog (HTTP ${String(response.status)}${await errorCode(response)})`, response.status);
            try {
                return await response.text();
            } catch (error) {
                throw new ConnectionError("Cannot read the message catalog response", response.status, {cause: error});
            }
        },
        async work(signal) {
            let response: Response;
            try {
                response = await fetch(new URL(RUNNING_WORK_PATH, base), {cache: "no-store", headers: {accept: "application/json"}, signal});
            } catch (error) {
                throw new ConnectionError("Cannot reach the server", null, {cause: error});
            }
            if (!response.ok) throw new ConnectionError(`Cannot fetch the running work (HTTP ${String(response.status)}${await errorCode(response)})`, response.status);
            let body: unknown;
            try {
                body = await response.json();
            } catch (error) {
                throw new ConnectionError("The running work response is not JSON", response.status, {cause: error});
            }
            if (!Value.Check(RunningWorkReportSchema, body)) throw new ConnectionError("The running work response has an unexpected shape", response.status);
            return body;
        },
        async bootstrap(project, signal) {
            const target = new URL(url);
            if (project !== undefined && project !== null) target.searchParams.set("project", project);
            let response: Response;
            try {
                response = await fetch(target, {cache: "no-store", headers: {accept: "application/json"}, signal});
            } catch (error) {
                throw new ConnectionError("Cannot reach the server", null, {cause: error});
            }
            if (!response.ok) throw new ConnectionError(`The server is not available (HTTP ${String(response.status)}${await errorCode(response)})`, response.status);
            try {
                return (await response.json()) as unknown;
            } catch (error) {
                throw new ConnectionError("The bootstrap response is not JSON", response.status, {cause: error});
            }
        },
    };
}

/** 服务端错误响应 `{error: {code}}` 里的错误码，便于区分启动失败、关闭中与开发模式下的后端重启。 */
async function errorCode(response: Response): Promise<string> {
    try {
        const body = (await response.json()) as {error?: {code?: unknown}};
        return typeof body.error?.code === "string" ? `, ${body.error.code}` : "";
    } catch {
        // 错误正文不是 JSON（例如中间代理的 HTML 错误页）时只报状态码。
        return "";
    }
}
