/**
 * 测试里从外面请求运行中的服务端立即重启：与窗口同一条路，调 `nbook.plugins/registry` 的 `restart`。服务端随后以退出码 77 退出，连接
 * 随之断开，所以返回的只是请求有没有被接受。只由测试使用。
 */

import {pluginsRegistryContract} from "nbook/plugins/plugins/shared/contracts";
import type {PluginsRegistry} from "nbook/plugins/plugins/shared/contracts";

import {openTestWindow} from "./window-client";

/** 请求 `serverUrl`（以斜杠结尾的页面地址）上的服务端立即重启。 */
export async function requestRestart(serverUrl: string, force = true): Promise<Awaited<ReturnType<PluginsRegistry["restart"]>>> {
    const window = await openTestWindow(serverUrl, "restart-client");
    try {
        return await window.remote.use(pluginsRegistryContract).restart({force});
    } finally {
        window.close();
    }
}
