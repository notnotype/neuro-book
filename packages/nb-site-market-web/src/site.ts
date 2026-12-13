import {createApp, defineComponent, h, type App as VueApp} from "vue";
import type {Router, RouterHistory} from "vue-router";

import App from "./App.vue";
import {createAppContext, provideAppContext, type AppContext} from "./app-context";
import {readStoredAppearance, writeStoredAppearance} from "./host/storage";
import {createMarketTheme, type MarketTheme} from "./host/theme";
import {createMarketApi} from "./http/api";
import {createPageSwap, PAGE_SWAP} from "./page-swap";
import {createMarketRouter} from "./router";

export interface StartMarketSiteOptions {
    readonly target: Element;
    readonly window: Window;
    readonly fetch: typeof fetch;
    readonly history: RouterHistory;
    readonly leave: (url: string) => void;
}

export interface StartedMarketSite {
    readonly app: VueApp<Element>;
    readonly router: Router;
    readonly ctx: AppContext;
    readonly theme: MarketTheme;
    unmount(): void;
}

export function startMarketSite(options: StartMarketSiteOptions): StartedMarketSite {
    const storage = safeStorage(() => options.window.localStorage);
    const theme = createMarketTheme({
        root: options.window.document.documentElement,
        systemDark: options.window.matchMedia("(prefers-color-scheme: dark)"),
        appearance: readStoredAppearance(storage),
        onPersist: (next) => writeStoredAppearance(storage, next),
    });

    let ctxRef: AppContext | null = null;
    const api = createMarketApi(options.fetch, {onSessionChanged: () => void ctxRef?.refreshSession()});
    const ctx = createAppContext({api, theme, navigateExternal: options.leave, sessionStorage: safeStorage(() => options.window.sessionStorage)});
    ctxRef = ctx;
    const pageSwap = createPageSwap();
    const router = createMarketRouter(options.history, pageSwap);
    const Root = defineComponent({
        name: "MarketRoot",
        setup() {
            provideAppContext(ctx);
            return () => h(App);
        },
    });
    const app = createApp(Root);
    app.provide(PAGE_SWAP, pageSwap);
    app.use(router);
    app.mount(options.target);
    // 首帧之后才读 `/meta` 与 `/me`：公开页的内容不等会话。
    options.window.requestAnimationFrame(() => ctx.start());

    return {
        app,
        router,
        ctx,
        theme,
        unmount(): void {
            app.unmount();
            theme.dispose();
        },
    };
}

function safeStorage(getter: () => Storage): Storage | null {
    try {
        return getter();
    } catch {
        return null;
    }
}
