/**
 * 测试里从外面扮一个窗口：与产品的窗口同一条路，取浏览器引导、连内核 RPC 端口，起一个只有一个测试插件的浏览器内核实例，交出它的
 * 激活上下文，用 `remote.use(合同)` 调服务端的远程服务。只由测试使用。
 */

import {openRpcSocket} from "@notnotype/nb-host/web";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {Value} from "typebox/value";

import {createApplication} from "nbook/application";
import {BROWSER_BOOTSTRAP_PATH, BrowserBootstrapSchema} from "nbook/shared/browser-bootstrap";

export interface TestWindowClient {
    readonly remote: ActivationContext["remote"];
    /** 断开链路；服务端重启之后也要调。 */
    close(): void;
}

/** `serverUrl` 是以斜杠结尾的页面地址，`id` 在同一个服务端上不重复。`plugin` 是服务端看到的调用方，只认某个插件的方法才要给。 */
export async function openTestWindow(serverUrl: string, id: string, plugin = `test.${id}`): Promise<TestWindowClient> {
    const body: unknown = await (await fetch(new URL(BROWSER_BOOTSTRAP_PATH, serverUrl))).json();
    if (!Value.Check(BrowserBootstrapSchema, body)) throw new Error("浏览器引导的形状不对");
    const node = createRemoteNode({instance: {id, kind: "browser", role: "client", project: null, client: id}});
    const link = await openRpcSocket(serverUrl, body.rpc);
    const connected = await node.connect(link);
    if (!connected.ok) throw new Error(`连不上 RPC 端口：${connected.message}`);
    let captured: ActivationContext | null = null;
    const page: PluginDefinition = {id: plugin, entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        captured = context;
        return {};
    }}]};
    const application = createApplication(
        {identity: {location: "browser", instanceId: id, client: id}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {capabilities: [], plugins: [page], gates: [], remote: node},
    );
    const started = await application.startup;
    if (started.status !== "available" || captured === null) {
        link.close();
        throw new Error("测试窗口没有启动");
    }
    return {remote: (captured as ActivationContext).remote, close: () => link.close()};
}
