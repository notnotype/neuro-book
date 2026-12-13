import {MARKET_AUTH_PREFIX, MARKET_LIMITS, type MarketMeResponse, type MarketMetaResponse} from "@notnotype/nb-site-market-contract/constants";
import {inject, provide, readonly, ref, type InjectionKey, type Ref} from "vue";

import type {MarketTheme} from "./host/theme";
import type {MarketApiClient, MarketApiFailure} from "./http/api";
import {errorTextKey, type MarketTextKey} from "./text";

/**
 * 会话的六个状态。公开页不等它：首屏先画，`/me` 在首帧之后读一次（`AppContext.start`），顶栏有定宽的位置放结果。
 * 控制台与管理区要等它不再是 `loading` 才决定画什么。
 */
export type SessionState = "loading" | "anonymous" | "authenticated" | "consent_required" | "banned" | "unavailable";

export type SessionUser = MarketMeResponse["user"];

export interface FailureText {
    readonly key: MarketTextKey;
    readonly params?: Record<string, string | number>;
}

export interface AppContext {
    readonly api: MarketApiClient;
    readonly theme: MarketTheme;
    readonly user: Readonly<Ref<SessionUser | null>>;
    /** 登录用户名下的发布者与插件：控制台页用，随会话刷新。 */
    readonly account: Readonly<Ref<MarketMeResponse | null>>;
    readonly sessionState: Readonly<Ref<SessionState>>;
    readonly meta: Readonly<Ref<MarketMetaResponse | null>>;
    readonly navigateExternal: (url: string) => void;
    /** 首帧之后调用一次：读 `/meta` 与 `/me`。 */
    start(): void;
    refreshSession(): Promise<void>;
    loginUrl(nextPath: string): string;
    /**
     * 控制台与管理区对匿名访客整页跳登录：跳之前记一笔，登录回来 `/me` 仍是匿名时（例如浏览器拒收 Cookie）
     * 看到这笔记录就停在错误页，不再自动跳，免得来回弹。读到已登录时清掉。
     */
    loginRedirected(): boolean;
    markLoginRedirect(): void;
    logout(): Promise<boolean>;
    /** 失败的文案：`code` 类按目录，其余按网络与取消。 */
    failureText(failure: MarketApiFailure): FailureText;
}

const APP_CTX_KEY: InjectionKey<AppContext> = Symbol("nb-site-market.app");

export function createAppContext(options: {
    readonly api: MarketApiClient;
    readonly theme: MarketTheme;
    readonly navigateExternal: (url: string) => void;
    /** 会话级存储（`sessionStorage`）：登录跳转记录放这里；不可用时没有环保护，只会多跳一次。 */
    readonly sessionStorage?: Storage | null;
}): AppContext {
    const user = ref<SessionUser | null>(null);
    const account = ref<MarketMeResponse | null>(null);
    const sessionState = ref<SessionState>("loading");
    const meta = ref<MarketMetaResponse | null>(null);

    const LOGIN_MARK = "nb-site-market.login-redirect";
    const marks = options.sessionStorage ?? null;
    const loginRedirected = (): boolean => {
        try {
            return marks?.getItem(LOGIN_MARK) === "1";
        } catch {
            return false;
        }
    };
    const setLoginMark = (on: boolean): void => {
        try {
            if (on) marks?.setItem(LOGIN_MARK, "1");
            else marks?.removeItem(LOGIN_MARK);
        } catch {
            // 浏览器禁用存储时没有环保护
        }
    };

    const LOCAL_HANDLES = new Set(["unauthenticated", "consent_required", "account_banned", "unavailable"] as const);

    async function refreshSession(): Promise<void> {
        const result = await options.api.me({localHandles: LOCAL_HANDLES});
        if (result.ok) {
            user.value = result.value.user;
            account.value = result.value;
            sessionState.value = "authenticated";
            setLoginMark(false);
            return;
        }
        const failure = result.failure;
        if (failure.kind === "code") {
            if (failure.code === "unauthenticated") {
                user.value = null;
                account.value = null;
                sessionState.value = "anonymous";
                return;
            }
            // 条款待确认时账号仍是登录的，不能当匿名处理；服务暂不可达也不等于已登出。
            if (failure.code === "consent_required") {
                sessionState.value = "consent_required";
                return;
            }
            if (failure.code === "account_banned") {
                user.value = null;
                account.value = null;
                sessionState.value = "banned";
                return;
            }
        }
        sessionState.value = "unavailable";
    }

    function loginUrl(nextPath: string): string {
        const safe = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";
        return safe === "/" ? `${MARKET_AUTH_PREFIX}/login` : `${MARKET_AUTH_PREFIX}/login?next=${encodeURIComponent(safe)}`;
    }

    async function logout(): Promise<boolean> {
        const result = await options.api.logout();
        if (!result.ok) {
            sessionState.value = "unavailable";
            return false;
        }
        user.value = null;
        account.value = null;
        sessionState.value = "anonymous";
        return true;
    }

    function failureText(failure: MarketApiFailure): FailureText {
        if (failure.kind === "code") {
            if (failure.code === "rate_limited") return {key: "common.rateLimited", params: {seconds: failure.retryAfterSeconds ?? 30}};
            return {key: errorTextKey(failure.code), params: {limit: failure.code === "publisher_limit" ? MARKET_LIMITS.publishersPerAccount : MARKET_LIMITS.pluginsPerAccount}};
        }
        if (failure.kind === "network") {
            return failure.status ? {key: "common.serverError", params: {status: failure.status}} : {key: "common.networkError"};
        }
        return {key: "common.unknownError"};
    }

    function start(): void {
        void options.api.meta().then((result) => {
            if (result.ok) meta.value = result.value;
        });
        void refreshSession();
    }

    return {
        api: options.api,
        theme: options.theme,
        user: readonly(user),
        account: readonly(account) as Readonly<Ref<MarketMeResponse | null>>,
        sessionState: readonly(sessionState),
        meta: readonly(meta),
        navigateExternal: options.navigateExternal,
        start,
        refreshSession,
        loginUrl,
        loginRedirected,
        markLoginRedirect: () => setLoginMark(true),
        logout,
        failureText,
    };
}

export function provideAppContext(ctx: AppContext): void {
    provide(APP_CTX_KEY, ctx);
}

export function useAppContext(): AppContext {
    const ctx = inject(APP_CTX_KEY);
    if (!ctx) throw new Error("AppContext has not been provided");
    return ctx;
}
