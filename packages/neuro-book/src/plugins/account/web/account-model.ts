/**
 * 窗口里的账号状态（docs/specs/runtime/account-login.md“界面”）：把远程服务 `nbook.account/account` 包成 `AccountWindowService`，
 * 向导的登录步骤与书架头像共用这一份。纯逻辑，不碰 DOM：时钟、打开浏览器的动作与远程调用都由入口注入，测试直接给替身。
 *
 * 轮询只在状态是 `pending`（用户正在官方站授权）时进行，间隔固定；读到不是 `pending` 就停，`stop()` 时也停。授权发生在另一个标签页
 * 或系统浏览器里，页面拿不到回调，所以只能读状态。
 */

import {shallowRef} from "vue";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import type {AccountView, AccountWindowService, LoginStartError} from "../shared/contracts";
import type {accountRemoteContract} from "../shared/contracts";

/** 登录进行中读状态的间隔：用户在浏览器里点完授权后，页面一两秒内就跟上。 */
export const POLL_INTERVAL_MS = 1500;

const START_ERRORS: ReadonlyArray<LoginStartError> = ["not-configured", "invalid-origin", "invalid-issuer", "discovery-failed"];

export interface AccountModelOptions {
    readonly remote: RemoteUse<typeof accountRemoteContract>;
    readonly clock: RuntimeClock;
    /** 页面自己的 origin：回调要回到这个服务端。 */
    readonly origin: () => string;
    /** 在新标签页（桌面里是系统浏览器）打开地址；浏览器拦了弹出窗口时为 `blocked`。 */
    readonly openExternal: (href: string) => "opened" | "blocked";
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export interface AccountModel extends AccountWindowService {
    /** 停止轮询；之后的调用不再改状态。 */
    stop(): void;
}

const INITIAL: AccountView = {status: null, unavailable: false, starting: false, loginUrl: null, blocked: false, startError: null};

export function createAccountModel(options: AccountModelOptions): AccountModel {
    const {remote, clock} = options;
    const view = shallowRef<AccountView>(INITIAL);
    let stopped = false;
    let cancelPoll: (() => void) | null = null;
    const set = (patch: Partial<AccountView>): void => {
        if (!stopped) view.value = {...view.value, ...patch};
    };

    const schedulePoll = (): void => {
        if (cancelPoll !== null || stopped) return;
        cancelPoll = clock.schedule(() => {
            cancelPoll = null;
            void refresh();
        }, POLL_INTERVAL_MS);
    };

    async function refresh(): Promise<void> {
        const result = await remote.status({});
        if (stopped) return;
        if (!result.ok) {
            set({unavailable: true});
            options.report("account.status-unavailable", "the window could not read the account status", {failure: result.code});
            return;
        }
        // 授权结束后不再需要登录页的链接。
        set({status: result.value, unavailable: false, ...(result.value.phase === "pending" ? {} : {loginUrl: null, blocked: false})});
        if (result.value.phase === "pending") schedulePoll();
    }

    /** 写类调用之后读一次状态；调用本身连不上时只记 `unavailable`。 */
    async function act(call: () => Promise<{readonly ok: boolean; readonly code?: string}>): Promise<void> {
        const result = await call();
        if (!result.ok) {
            set({unavailable: true});
            options.report("account.call-failed", "an account call failed", {failure: result.code});
            return;
        }
        await refresh();
    }

    return {
        view,
        refresh,
        async login() {
            if (view.value.starting) return;
            set({starting: true, startError: null, loginUrl: null, blocked: false});
            const result = await remote.login({origin: options.origin()});
            if (!result.ok) {
                const code = result.code as string;
                set({starting: false, startError: START_ERRORS.includes(code as LoginStartError) ? (code as LoginStartError) : "unavailable"});
                return;
            }
            // 地址要在这次点击之后尽快打开：拿到就开；地址一直留在界面上，被拦下时由用户自己点。
            const opened = options.openExternal(result.value.url);
            set({starting: false, loginUrl: result.value.url, blocked: opened === "blocked"});
            await refresh();
        },
        cancel: () => act(() => remote.cancel({})),
        logout: () => act(() => remote.logout({})),
        skip: (skipped) => act(() => remote.skip({skipped})),
        stop() {
            stopped = true;
            cancelPoll?.();
            cancelPoll = null;
        },
    };
}
