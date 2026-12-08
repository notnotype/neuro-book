/**
 * 测试里从外面请求运行中的服务端立即重启：与窗口同一条路，取浏览器引导、连内核 RPC 端口、经一个只用合同的浏览器插件调
 * `nbook.plugins/registry` 的 `restart`。服务端随后以退出码 77 退出，连接随之断开，所以返回的只是请求有没有被接受。
 * 只由测试使用。
 */

import {openRpcSocket} from "@notnotype/nb-host/web";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {Value} from "typebox/value";

import {createApplication} from "nbook/application";
import {pluginsRegistryContract} from "nbook/plugins/plugins/shared/contracts";
import type {PluginsRegistry} from "nbook/plugins/plugins/shared/contracts";
import {BROWSER_BOOTSTRAP_PATH, BrowserBootstrapSchema} from "nbook/shared/browser-bootstrap";

/** 请求 `serverUrl`（以斜杠结尾的页面地址）上的服务端立即重启。 */
export async function requestRestart(serverUrl: string, force = true): Promise<Awaited<ReturnType<PluginsRegistry["restart"]>>> {
    const body: unknown = await (await fetch(new URL(BROWSER_BOOTSTRAP_PATH, serverUrl))).json();
    if (!Value.Check(BrowserBootstrapSchema, body)) throw new Error("浏览器引导的形状不对");
    const node = createRemoteNode({instance: {id: "restart-client", kind: "browser", role: "client", project: null, client: "restart-client"}});
    const link = await openRpcSocket(serverUrl, body.rpc);
    const connected = await node.connect(link);
    if (!connected.ok) throw new Error(`连不上 RPC 端口：${connected.message}`);
    let captured: ActivationContext | null = null;
    const page: PluginDefinition = {id: "test.restart-client", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        captured = context;
        return {};
    }}]};
    const application = createApplication(
        {identity: {location: "browser", instanceId: "restart-client", client: "restart-client"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {capabilities: [], plugins: [page], gates: [], remote: node},
    );
    try {
        const started = await application.startup;
        if (started.status !== "available" || captured === null) throw new Error("测试窗口没有启动");
        return await (captured as ActivationContext).remote.use(pluginsRegistryContract).restart({force});
    } finally {
        link.close();
    }
}
