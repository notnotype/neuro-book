/**
 * 挂载窗口界面（runtime.browser-host 启动序列第 5 步）：窗口 ready 时按页面表建立路由、等首次导航完成（页面模块
 * 已加载）再挂载；还没 ready 时先挂宿主页，重试成功后换成页面。任何时刻屏幕上要么是宿主页，要么是完整的页面。
 */

import {createApp} from "vue";
import type {App} from "vue";
import type {RouterHistory} from "vue-router";

import {describeDiagnosticError} from "@notnotype/nb-runtime/diagnostics";

import FailurePage from "./FailurePage.vue";
import HostPage from "./HostPage.vue";
import PageOutlet from "./PageOutlet.vue";
import {provideAppHostText} from "./host/host-text";
import type {BrowserWindow, ReadyWindowState} from "./host/window";
import {createPageRouter} from "./router";

export interface WindowUiOptions {
    readonly browserWindow: BrowserWindow;
    readonly container: Element;
    readonly history: RouterHistory;
    /** 整页加载到 `href`；生产是 `location.assign`。 */
    readonly navigateDocument: (href: string) => void;
    /** 重新加载当前文档；生产是 `location.reload`。 */
    readonly reloadDocument: () => void;
    /** 页面（不是启动失败页）挂好之后调用一次：桌面壳的更新提示据此判断页面就绪（browser-host 输出 11）。 */
    readonly onPagesMounted?: () => void;
}

/** 三个独立的 Vue 根（宿主页、页面、启动失败页）各自注入窗口的翻译端口（docs/specs/ui/i18n.md）。 */
function withText<T>(app: App<T>, options: WindowUiOptions): App<T> {
    return provideAppHostText(app, options.browserWindow.text.port);
}

export async function mountWindowUi(options: WindowUiOptions): Promise<void> {
    const current = options.browserWindow.state;
    if (current.status === "ready") {
        await mountPages(options, current);
        return;
    }
    const host = withText(createApp(HostPage, {
        browserWindow: options.browserWindow,
        onReady: (ready: ReadyWindowState) => {
            host.unmount();
            void mountPages(options, ready);
        },
        onReload: options.reloadDocument,
    }), options);
    host.mount(options.container);
}

async function mountPages(options: WindowUiOptions, ready: ReadyWindowState): Promise<void> {
    const router = createPageRouter({pages: ready.root.pages(), history: options.history, navigateDocument: options.navigateDocument, text: options.browserWindow.text.port});
    const app = withText(createApp(PageOutlet, {browserWindow: options.browserWindow, onReload: options.reloadDocument}), options);
    app.use(router);
    try {
        await router.isReady();
    } catch (error) {
        // 首次导航失败（页面模块加载失败）：不挂半个页面，显示只能刷新的启动失败页。
        withText(createApp(FailurePage, {state: {status: "startup-failed", detail: describeDiagnosticError(error)}, onReload: options.reloadDocument}), options).mount(options.container);
        return;
    }
    app.mount(options.container);
    options.onPagesMounted?.();
}
