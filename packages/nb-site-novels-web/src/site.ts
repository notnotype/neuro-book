import {createApp, defineComponent, h, type App as VueApp} from "vue";
import type {Router, RouterHistory} from "vue-router";

import App from "./App.vue";
import {createAppContext, provideAppContext, type AppContext} from "./app-context";
import {readStoredAppearance, writeStoredAppearance} from "./host/storage";
import {createNovelsTheme, type NovelsTheme} from "./host/theme";
import {createNovelsApi} from "./http/api";
import {createPageSwap, PAGE_SWAP} from "./page-swap";
import {createNovelsRouter} from "./router";

export interface StartNovelsSiteOptions {
    readonly target: Element;
    readonly window: Window;
    readonly fetch: typeof fetch;
    readonly history: RouterHistory;
    readonly leave: (url: string) => void;
}

export interface StartedNovelsSite {
    readonly app: VueApp<Element>;
    readonly router: Router;
    readonly ctx: AppContext;
    readonly theme: NovelsTheme;
    unmount(): void;
}

export function startNovelsSite(options: StartNovelsSiteOptions): StartedNovelsSite {
    const storage = safeStorage(() => options.window.localStorage);
    const sessionStorage = safeStorage(() => options.window.sessionStorage);
    const systemDark = options.window.matchMedia("(prefers-color-scheme: dark)");

    const theme = createNovelsTheme({
        root: options.window.document.documentElement,
        systemDark,
        appearance: readStoredAppearance(storage),
        onPersist: (next) => writeStoredAppearance(storage, next),
    });

    let ctxRef: AppContext | null = null;
    const api = createNovelsApi(options.fetch, {
        onUnauthenticated: () => {
            void ctxRef?.refreshSession();
            return false;
        },
        onConsentRequired: () => {
            void ctxRef?.refreshSession();
            return false;
        },
        onAccountBanned: () => {
            void ctxRef?.refreshSession();
            return false;
        },
        onUnavailable: () => {
            void ctxRef?.refreshSession();
            return false;
        },
    });

    const ctx = createAppContext({
        api,
        theme,
        storage,
        sessionStorage,
        navigateExternal: options.leave,
    });
    ctxRef = ctx;
    const pageSwap = createPageSwap();
    const router = createNovelsRouter(options.history, pageSwap);
    const Root = defineComponent({
        name: "NovelsRoot",
        setup() {
            provideAppContext(ctx);
            return () => h(App);
        },
    });
    const app = createApp(Root);
    app.provide(PAGE_SWAP, pageSwap);
    app.use(router);
    app.mount(options.target);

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
