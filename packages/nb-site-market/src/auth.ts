/** 市场接账号站：把 `nb-site-bff` 配成市场的取值。 */

import type {Database} from "bun:sqlite";

import {createBff, type Bff, type BffOptions} from "@notnotype/nb-site-bff";

import {markAccountBanned, readAccount, writeAccount} from "./accounts";
import type {MarketConfig} from "./config";
import {failBff, MarketFailure} from "./errors";
import type {MarketLog} from "./log";

const SESSION_RECHECK_SECONDS = 60;

export interface MarketBffInit {
    readonly db: Database;
    readonly config: MarketConfig;
    readonly siteUrl: string;
    readonly marketOrigin: string;
    readonly clock: {now(): number};
    readonly log: MarketLog;
    readonly loginLimiter: BffOptions["loginLimiter"];
    readonly clientIp: BffOptions["clientIp"];
    readonly oauthBackchannel: BffOptions["oauthBackchannel"];
    readonly firstPartyIdentity: BffOptions["firstPartyIdentity"];
}

export function createMarketBff(init: MarketBffInit): Bff {
    return createBff({
        db: init.db,
        clock: init.clock,
        log: init.log,
        logEventPrefix: "market",
        siteUrl: init.siteUrl,
        origin: init.marketOrigin,
        config: {
            clientId: init.config.oidcClientId,
            clientSecret: init.config.oidcClientSecret,
            internalUrl: init.config.oidcInternalUrl,
            recheckSeconds: SESSION_RECHECK_SECONDS,
        },
        cookieNames: {session: "__Host-nbmarket.session_token", oidcBind: "__Host-nbmarket.oidc_bind"},
        hashDomains: {session: "nb-site-market/session/v1", oidcState: "nb-site-market/oidc-state/v1", oidcBind: "nb-site-market/oidc-bind/v1"},
        errorPageTitle: "登录失败 · NeuroBook 插件市场",
        loginLimiter: init.loginLimiter,
        clientIp: init.clientIp,
        oauthBackchannel: init.oauthBackchannel,
        firstPartyIdentity: init.firstPartyIdentity,
        projection: {
            read: (userId) => readAccount(init.db, userId),
            write: (user, nowMs) => writeAccount(init.db, user, nowMs),
        },
        fail: failBff,
        failureStatus: (error) => (error instanceof MarketFailure ? error.status : undefined),
        // 复核凭证只存在会话行里（bff_sessions.grant_id）。封禁复核按用户 id 问账号站（site.market 输出 4），不再靠凭证，所以这里不另存。
        onLogin: () => {},
        onAccountInactive: (userId) => markAccountBanned(init.db, userId, init.clock.now()),
    });
}
