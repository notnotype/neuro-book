/**
 * 市场模块的配置（`site.market` 的“配置”）。只在 `NB_SITE_MARKET_URL` 非空时解析；问题只带变量名与问题词，不带取值。
 */

import {parseInternalUrl} from "@notnotype/nb-site-bff";

export interface MarketConfigProblem {
    readonly name: string;
    readonly problem: string;
}

export type MarketDistribution = "external" | "hosted";

export interface MarketConfig {
    readonly oidcClientId: string;
    readonly oidcClientSecret: string;
    readonly oidcInternalUrl: string | null;
    /** 私钥文件的路径。这里只要求给了；读不读得出在启动服务时才查，迁移、备份与应急命令用不着它。 */
    readonly signingKeyFile: string;
    readonly distribution: MarketDistribution;
    readonly pollMinutes: number;
    /** 假 GitHub 的根地址（不带末尾的 `/`）；只给合同测试。 */
    readonly testGithub: string | null;
}

export type MarketConfigResult =
    | {readonly ok: true; readonly config: MarketConfig}
    | {readonly ok: false; readonly problems: readonly MarketConfigProblem[]};

function present(value: string | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed === undefined || trimmed === "" ? undefined : trimmed;
}

export function isMarketEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
    return present(env.NB_SITE_MARKET_URL) !== undefined;
}

export function parseMarketConfig(env: Readonly<Record<string, string | undefined>>): MarketConfigResult {
    const problems: MarketConfigProblem[] = [];
    const required = (name: string): string => {
        const value = present(env[name]);
        if (value === undefined) problems.push({name, problem: "missing"});
        return value ?? "";
    };

    const oidcClientId = required("NB_SITE_MARKET_OIDC_CLIENT_ID");
    const oidcClientSecret = required("NB_SITE_MARKET_OIDC_CLIENT_SECRET");
    const sessionSecret = required("NB_SITE_MARKET_SESSION_SECRET");
    if (sessionSecret !== "" && [...sessionSecret].length < 32) problems.push({name: "NB_SITE_MARKET_SESSION_SECRET", problem: "too_short"});
    const signingKeyFile = required("NB_SITE_MARKET_SIGNING_KEY_FILE");

    const rawDistribution = present(env.NB_SITE_MARKET_DISTRIBUTION) ?? "external";
    if (rawDistribution !== "external" && rawDistribution !== "hosted") problems.push({name: "NB_SITE_MARKET_DISTRIBUTION", problem: "bad_format"});
    const distribution: MarketDistribution = rawDistribution === "hosted" ? "hosted" : "external";

    const rawPoll = present(env.NB_SITE_MARKET_POLL_MINUTES);
    let pollMinutes = 30;
    if (rawPoll !== undefined) {
        const parsed = /^\d+$/u.test(rawPoll) ? Number(rawPoll) : Number.NaN;
        if (Number.isNaN(parsed)) problems.push({name: "NB_SITE_MARKET_POLL_MINUTES", problem: "not_integer"});
        else if (parsed < 10 || parsed > 1440) problems.push({name: "NB_SITE_MARKET_POLL_MINUTES", problem: "out_of_range"});
        else pollMinutes = parsed;
    }

    let oidcInternalUrl: string | null = null;
    const rawInternal = present(env.NB_SITE_MARKET_OIDC_INTERNAL_URL);
    if (rawInternal !== undefined) {
        const parsed = parseInternalUrl(rawInternal);
        if (parsed.ok) oidcInternalUrl = parsed.url;
        else problems.push({name: "NB_SITE_MARKET_OIDC_INTERNAL_URL", problem: parsed.problem});
    }

    let testGithub: string | null = null;
    const rawGithub = present(env.NB_SITE_MARKET_TEST_GITHUB);
    if (rawGithub !== undefined) {
        // 生产配置里出现它就拒绝启动：它让市场把 GitHub 换成别的服务器。
        if (present(env.NB_SITE_TEST_CONTROL) === undefined) problems.push({name: "NB_SITE_MARKET_TEST_GITHUB", problem: "test_only"});
        else if (!URL.canParse(rawGithub)) problems.push({name: "NB_SITE_MARKET_TEST_GITHUB", problem: "bad_format"});
        else testGithub = new URL(rawGithub).origin;
    }

    if (problems.length > 0) return {ok: false, problems};
    return {ok: true, config: {oidcClientId, oidcClientSecret, oidcInternalUrl, signingKeyFile, distribution, pollMinutes, testGithub}};
}
