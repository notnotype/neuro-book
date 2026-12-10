import {createReaderPrefs, type ReaderPrefsStore} from "@notnotype/nb-reader";
import type {NovelsMetaResponse} from "@notnotype/nb-site-novels-contract/constants";
import {NOVELS_AUTH_PREFIX, NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract/constants";
import {inject, provide, readonly, ref, type InjectionKey, type Ref} from "vue";

import {createAccountSync, SYNC_OWNER_KEY} from "./host/account-sync";
import {READER_PREFS_KEY} from "./host/storage";
import type {NovelsApiClient, NovelsApiFailure, SessionUser} from "./http/api";
import type {NovelsTheme} from "./host/theme";
import {formatNovelsErrorCode} from "./text";

export type SessionState =
    | "loading"
    | "anonymous"
    | "authenticated"
    | "consent_required"
    | "banned"
    | "unavailable";

export interface AppContext {
    readonly api: NovelsApiClient;
    readonly theme: NovelsTheme;
    readonly storage: Storage | null;
    readonly sessionStorage: Storage | null;
    /**
     * 阅读偏好的本机存取：阅读页与小说站设置页读写同一份，所以在这里建一次。
     * 写入会通知账号同步（`host/account-sync.ts`），页面不要自己再 `createReaderPrefs`。
     */
    readonly readerPrefs: ReaderPrefsStore;
    /** 阅读器写了某本书的本机阅读位置之后调：登录用户会把它同步到账号，游客什么都不发生。 */
    noteReadingPosition(workId: string): void;
    readonly user: Readonly<Ref<SessionUser | null>>;
    readonly sessionState: Readonly<Ref<SessionState>>;
    readonly meta: Readonly<Ref<NovelsMetaResponse | null>>;
    readonly navigateExternal: (url: string) => void;
    refreshSession(): Promise<void>;
    loginUrl(nextPath: string): string;
    logout(): Promise<boolean>;
    formatFailure(failure: NovelsApiFailure): string;
}

const APP_CTX_KEY: InjectionKey<AppContext> = Symbol("nb-site-novels.app");

export function createAppContext(options: {
    readonly api: NovelsApiClient;
    readonly theme: NovelsTheme;
    readonly storage: Storage | null;
    readonly sessionStorage: Storage | null;
    readonly navigateExternal: (url: string) => void;
}): AppContext {
    const user = ref<SessionUser | null>(null);
    const sessionState = ref<SessionState>("loading");
    const meta = ref<NovelsMetaResponse | null>(null);
    const localPrefs = createReaderPrefs(options.storage, READER_PREFS_KEY);
    // 账号同步采用了别处的偏好时，已挂载的阅读器与设置页要重读，否则它们下一次改动会把挂载时的旧值整份推回账号
    const prefsListeners = new Set<() => void>();
    const accountSync = createAccountSync({
        api: options.api,
        storage: options.storage,
        onLocalChanged: () => {
            for (const listener of [...prefsListeners]) listener();
        },
        // 另一个标签页换了账号：重新确认会话，引擎按新会话重建
        onOwnerLost: () => void refreshSession(),
    });
    const readerPrefs: ReaderPrefsStore = {
        read: () => localPrefs.read(),
        write(prefs) {
            localPrefs.write(prefs);
            accountSync.notePrefsChanged();
        },
        subscribe(listener) {
            prefsListeners.add(listener);
            return () => prefsListeners.delete(listener);
        },
    };
    // 页面隐藏时把待推的阅读位置与偏好推掉；`keepalive` 让浏览器在页面卸载后继续发完
    if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden") accountSync.flushOnHide();
        });
    }
    // 另一个标签页登录、换账号或退出时会改本机存档的属主：这边的会话状态可能已经过期，马上重新确认
    if (typeof window !== "undefined") {
        window.addEventListener("storage", (event) => {
            if (event.key === SYNC_OWNER_KEY) void refreshSession();
        });
    }

    async function loadMeta(): Promise<void> {
        const res = await options.api.meta();
        if (res.ok) meta.value = res.value;
    }

    const ME_LOCAL_HANDLES = new Set(["unauthenticated", "consent_required", "account_banned", "unavailable"] as const);

    async function refreshSession(): Promise<void> {
        const res = await options.api.me({localHandles: ME_LOCAL_HANDLES});
        if (res.ok) {
            user.value = res.value.user;
            sessionState.value = "authenticated";
            accountSync.onSession(res.value.user.id);
            return;
        }
        if (res.failure.kind === "code") {
            if (res.failure.code === "unauthenticated") {
                user.value = null;
                sessionState.value = "anonymous";
                accountSync.onSession(null);
                return;
            }
            if (res.failure.code === "consent_required") {
                // 保留已登录会话态，绝不当匿名处理（I4）
                sessionState.value = "consent_required";
                return;
            }
            if (res.failure.code === "account_banned") {
                user.value = null;
                sessionState.value = "banned";
                return;
            }
            if (res.failure.code === "unavailable") {
                // 服务暂不可达不等于已登出（I4）
                sessionState.value = "unavailable";
                return;
            }
        }
        sessionState.value = "unavailable";
    }

    function loginUrl(nextPath: string): string {
        const safe = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/";
        return safe === "/" ? `${NOVELS_AUTH_PREFIX}/login` : `${NOVELS_AUTH_PREFIX}/login?next=${encodeURIComponent(safe)}`;
    }

    async function logout(): Promise<boolean> {
        await accountSync.beforeLogout();
        const res = await options.api.logout();
        if (!res.ok) {
            sessionState.value = "unavailable";
            return false;
        }
        accountSync.afterLogout();
        user.value = null;
        sessionState.value = "anonymous";
        return true;
    }

    function formatFailure(failure: NovelsApiFailure): string {
        if (failure.kind === "code") {
            if (failure.code === "rate_limited") {
                return `操作过于频繁，请等待 ${String(failure.retryAfterSeconds ?? 30)} 秒后重试。`;
            }
            if (failure.code === "malformed_comment_tag") {
                return "正文含未闭合或格式错误的批注标签（<comment> / <inline-comment>），为防批注泄露已拒绝发布，请修正后重试。";
            }
            if (failure.code === "draft_conflict") {
                return "远端草稿已有更新，已保留你的本地输入。";
            }
            if (failure.code === "revision_outdated") {
                return "作者刚更新了本章，请刷新到最新修订后重试。";
            }
            return formatNovelsErrorCode(failure.code, {seconds: failure.retryAfterSeconds ?? 30, limit: NOVELS_LIMITS.bookshelfMax});
        }
        if (failure.kind === "network") {
            return failure.status ? `服务端响应异常（HTTP ${String(failure.status)}）。` : "网络连接异常，请检查网络后重试。";
        }
        return "请求已取消。";
    }

    // 异步拉取公开元数据与会话状态
    void loadMeta();
    void refreshSession();

    return {
        api: options.api,
        theme: options.theme,
        storage: options.storage,
        sessionStorage: options.sessionStorage,
        readerPrefs,
        noteReadingPosition: (workId) => accountSync.notePositionWritten(workId),
        user: readonly(user),
        sessionState: readonly(sessionState),
        meta: readonly(meta),
        navigateExternal: options.navigateExternal,
        refreshSession,
        loginUrl,
        logout,
        formatFailure,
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
