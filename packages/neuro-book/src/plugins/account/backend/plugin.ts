/**
 * `nbook.account` 服务端入口（docs/specs/runtime/account-login.md）：把登录客户端（`client.ts`）包成远程服务
 * `nbook.account/account`，回调路由挂在 `/api/nbook.account/callback`（官方站把浏览器带回这里，显示登录完成页）。
 * 登录状态存在 user 分区的记录 `account.state`；令牌只在这个进程里读写，界面拿到的是 `AccountStatus`。
 * 启动时激活：回调可能在重启后才到（用户在别的标签页里授权），那时路由必须已经在。
 */

import {Hono} from "hono";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {clockKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {ACCOUNT_RECORD, accountRemoteContract, clientIdSetting, issuerSetting} from "../shared/contracts";
import {callbackLocale, callbackPage} from "./callback-page";
import {AccountClient} from "./client";
import type {StoredAccount} from "./client";

const EMPTY: StoredAccount = {skipped: false, session: null};

export const accountBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: storageKey}, {key: clockKey}],
        remoteProvides: [accountRemoteContract],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const settings = context.services.require(settingsKey);
            const storage = context.services.require(storageKey);
            const clock = context.services.require(clockKey);
            const record = (input: {readonly level: "info" | "warn"; readonly event: string; readonly message: string; readonly data?: unknown}) => void diagnostics.record({...input, source: {plugin: descriptor.id}});

            const load = async (): Promise<StoredAccount> => {
                const opened = await storage.open(ACCOUNT_RECORD);
                if (!opened.ok) throw new Error(`打不开账号记录：${opened.code}: ${opened.detail}`);
                const read = await opened.handle.read();
                switch (read.status) {
                    case "missing":
                        return EMPTY;
                    case "ok":
                        return read.value;
                    case "corrupt":
                    case "unsupported-version":
                        // 坏记录当作没登录：用户重新登录即可覆盖它（保存时条件 reset）。
                        record({level: "warn", event: "account.record-damaged", message: `账号记录坏了（${read.status}），按未登录处理`, data: {detail: read.detail}});
                        return EMPTY;
                    case "error":
                        throw new Error(`读不出账号记录：${read.code}: ${read.detail}`);
                }
            };
            const save = async (state: StoredAccount): Promise<void> => {
                const opened = await storage.open(ACCOUNT_RECORD);
                if (!opened.ok) throw new Error(`打不开账号记录：${opened.code}: ${opened.detail}`);
                const updated = await opened.handle.update(() => state);
                if (updated.ok) return;
                if ("revision" in updated) {
                    const reset = await opened.handle.reset(state, {expect: updated.revision});
                    if (reset.ok) return;
                    throw new Error(`账号记录写不进去：${reset.code}: ${reset.detail}`);
                }
                throw new Error(`账号记录写不进去：${updated.code}: ${updated.detail}`);
            };

            const client = new AccountClient({
                issuer: () => settings.get(issuerSetting),
                clientId: () => settings.get(clientIdSetting),
                load,
                save,
                fetch: (input, init) => fetch(input, init),
                now: () => clock.now(),
                random: (bytes) => crypto.getRandomValues(new Uint8Array(bytes)),
                record,
            });

            const remote = provideRemote(accountRemoteContract, () => ({
                methods: {
                    status: async () => ({ok: true, value: await client.status()}),
                    login: async ({origin}) => {
                        const started = await client.login(origin);
                        if (started.ok) return {ok: true, value: {url: started.url}};
                        if (started.code === "discovery-failed") return {ok: false, code: "discovery-failed", detail: {detail: started.detail}};
                        return {ok: false, code: started.code, detail: {}};
                    },
                    cancel: async () => {
                        client.cancel();
                        return {ok: true, value: {}};
                    },
                    logout: async () => ({ok: true, value: await client.logout()}),
                    skip: async ({skipped}) => {
                        await client.skip(skipped);
                        return {ok: true, value: {}};
                    },
                },
            }));

            const routes = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);
            // 浏览器从官方站回来：显示一页“登录已完成 / 没有完成”的小页面，不跳进应用、不回显参数；应用自己的页面读 `status` 轮询结果。
            // 页面带着授权码的地址会留在浏览器历史里，所以不缓存、不发 Referer。
            routes.get("/callback", async (c) => {
                const completed = await client.complete(new URL(c.req.url).searchParams);
                return c.html(callbackPage(completed ? "completed" : "failed", callbackLocale(c.req.header("accept-language") ?? null)), 200, {
                    "cache-control": "no-store",
                    "referrer-policy": "no-referrer",
                    "x-content-type-options": "nosniff",
                });
            });
            return {remote: [remote], contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: routes}}};
        },
    })],
};
