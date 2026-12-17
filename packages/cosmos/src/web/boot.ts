/**
 * Cosmos 前端窗口引导入口：
 * 1. 先导入 Tailwind 4 层样式入口与基础样式；
 * 2. 读取客户端身份（`readClientIdentity`）；
 * 3. 启动 `CosmosBrowserWindow`（bootstrap -> RPC WS -> BrowserRuntimeHost -> 激活工作台壳层）；
 * 4. 挂载 Vue 3 应用。
 */

import "./tailwind.css";
import "./styles.css";

import {createApp, h} from "vue";

import {readClientIdentity} from "@notnotype/nb-host/web";

import type {WindowNavigation} from "cosmos/shared/host";

import {createCosmosBrowserWindow} from "./host/window";

const CLIENT_IDENTITY_KEY = "cosmos.client-id";

export async function bootCosmosWindow(): Promise<void> {
    const container = document.querySelector("#app");
    if (container === null) throw new Error("index.html 缺少 #app 容器");

    const clientIdentity = readClientIdentity(CLIENT_IDENTITY_KEY, () => window.localStorage);
    const navigation: WindowNavigation = {
        navigateDocument: (href) => location.assign(href),
        reloadDocument: () => location.reload(),
        openExternal: (href) => {
            const opened = window.open(href, "_blank");
            if (opened === null) return "blocked";
            opened.opener = null;
            return "opened";
        },
        currentUrl: () => location.href,
        replaceUrl: (href) => history.replaceState(history.state, "", href),
    };

    const browserWindow = createCosmosBrowserWindow({
        baseUrl: location.origin,
        clientIdentity: clientIdentity.id,
        page: window,
        console,
        navigation,
    });

    const outcome = await browserWindow.start();
    if (outcome.status === "ready") {
        createApp(outcome.root.component, outcome.root.props).mount(container);
        return;
    }

    const reason = outcome.status === "failed" ? outcome.reason : "未知启动状态";
    createApp({
        render: () =>
            h(
                "main",
                {
                    "data-cosmos-boot-error": "",
                    style: "display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;background:var(--bg-main,#ece8df);color:var(--text-main,#1f1c17);",
                },
                [
                    h(
                        "div",
                        {
                            style: "max-width:460px;border-radius:16px;border:1px solid var(--border-color,#ddd7cc);background:var(--bg-panel,#fffcf5);padding:24px;",
                        },
                        [
                            h("h1", {style: "font-size:18px;font-weight:600;margin:0;"}, "Cosmos 启动失败"),
                            h("p", {style: "margin-top:10px;font-size:13px;line-height:1.6;color:var(--text-secondary,#57534b);"}, reason),
                            h(
                                "button",
                                {
                                    type: "button",
                                    style: "margin-top:16px;border-radius:8px;border:1px solid var(--border-strong,#c3bcb0);padding:8px 14px;font-size:13px;",
                                    onClick: () => navigation.reloadDocument(),
                                },
                                "重新加载",
                            ),
                        ],
                    ),
                ],
            ),
    }).mount(container);
}
