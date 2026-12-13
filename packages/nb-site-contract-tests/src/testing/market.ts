/**
 * 市场合同测试的底座（`site.market`）：市场进程要的环境、按市场主机名发请求、经账号站 OIDC 登录、读对外的两个文件、
 * 起好“账号站加市场”并造作者账号。只经 HTTP 与命令行说话。不含断言。
 */

import {writeFile} from "node:fs/promises";
import {join} from "node:path";

import {IDENTITY_PATHS, type RegistrationCodeItem} from "@notnotype/nb-site-identity-contract";
import {MARKET_API_PREFIX, MARKET_AUTH_PREFIX, MARKET_INDEX_PATH, MARKET_SIGNATURE_PATH} from "@notnotype/nb-site-market-contract";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {FakeGithub} from "./fake-github";
import {cookieJar, createAdmin, IDENTITY_SITE_ENV, identityRequest, login, type CookieJar} from "./identity";
import {generateSigningKey, type SignatureFile, type SigningKey} from "./market-signature";
import {registerOAuthClient, step, type RegisteredClient} from "./oauth-client";
import {randomSecret, REQUEST_TIMEOUT_MS, type Env, type SiteProcess, type SiteSandbox} from "./process";

export const MARKET_URL = "https://market.test";
export const MARKET_HOST = new URL(MARKET_URL).host;
export const MARKET_ORIGIN = new URL(MARKET_URL).origin;
export const TERMS_VERSION = "2026-11-20";
const PASSWORD = "Correct-Password-12345!";

let addresses = 0;
/** 一个没用过的来源地址（`198.18.0.0/15` 是测试用段）：限流按来源计，各请求不吃彼此的额度。 */
export function nextIp(): string {
    addresses += 1;
    return `198.18.${String(Math.floor(addresses / 250))}.${String((addresses % 250) + 1)}`;
}

/** 在沙箱根下写一个文件（签名私钥不放数据目录：它是只读挂载的另一处）。返回绝对路径。 */
export async function writeKeyFile(sandbox: Pick<SiteSandbox, "root">, content: string): Promise<string> {
    const path = join(sandbox.root, `signing-${randomSecret().slice(0, 12)}.pem`);
    await writeFile(path, content, {mode: 0o600});
    return path;
}

/**
 * 启用市场要的变量。`githubUrl` 只在带测试控制口令的 `serve` 上有效（`sandbox.start` 缺省带），给 `run` 的命令时不传：
 * 没有口令而设了它是 `config_invalid`（`test_only`）。常驻的服务进程一律传它，免得登记后的检查打到真的 GitHub。
 */
export function marketEnv(options: {readonly keyFile: string; readonly client?: RegisteredClient; readonly githubUrl?: string}): Env {
    return {
        NB_SITE_MARKET_URL: MARKET_URL,
        NB_SITE_MARKET_OIDC_CLIENT_ID: options.client?.clientId ?? "market-client-placeholder",
        NB_SITE_MARKET_OIDC_CLIENT_SECRET: options.client?.clientSecret ?? "market-client-secret-placeholder",
        NB_SITE_MARKET_SIGNING_KEY_FILE: options.keyFile,
        ...(options.githubUrl === undefined ? {} : {NB_SITE_MARKET_TEST_GITHUB: options.githubUrl}),
    };
}

export interface MarketResponse {
    readonly status: number;
    readonly headers: Headers;
    readonly bytes: Uint8Array;
    readonly text: string;
    /** 正文按 JSON 读出；读不出时是原文字，空正文是 null。 */
    readonly body: unknown;
}

export interface MarketRequest {
    readonly method?: string;
    readonly jar?: CookieJar;
    readonly headers?: Readonly<Record<string, string>>;
    /** 对象按 JSON 发，字符串原样发。 */
    readonly body?: unknown;
    readonly from?: string;
    /** `GET`、`HEAD` 之外缺省带市场自己的 `Origin`；给 null 去掉，给别的值照发。 */
    readonly origin?: string | null;
    readonly host?: string;
}

/** 请求市场主机上的一个路径；不跟随跳转。 */
export async function marketFetch(processUrl: string, path: string, init: MarketRequest = {}): Promise<MarketResponse> {
    const method = init.method ?? "GET";
    const headers = new Headers({Host: init.host ?? MARKET_HOST, "X-Forwarded-For": init.from ?? nextIp(), ...init.headers});
    const origin = init.origin === undefined ? (method === "GET" || method === "HEAD" ? null : MARKET_ORIGIN) : init.origin;
    if (origin !== null) headers.set("Origin", origin);
    const cookie = init.jar?.header();
    if (cookie !== undefined) headers.set("Cookie", cookie);
    if (init.body !== undefined && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const response = await fetch(new URL(path, processUrl), {
        method,
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ...(init.body === undefined ? {} : {body: typeof init.body === "string" ? init.body : JSON.stringify(init.body)}),
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    init.jar?.store(response);
    let body: unknown = null;
    try {
        body = text === "" ? null : JSON.parse(text);
    } catch {
        body = text;
    }
    return {status: response.status, headers: response.headers, bytes, text, body};
}

/** 请求一个市场接口；`path` 相对 `MARKET_API_PREFIX`（合同包的 `MARKET_PATHS`）。 */
export function marketApi(processUrl: string, path: string, init: MarketRequest = {}): Promise<MarketResponse> {
    return marketFetch(processUrl, `${MARKET_API_PREFIX}${path}`, init);
}

/** 对外的两个文件在某一刻的样子。`file` 是签名文件解析出的对象，读不出时为 undefined。 */
export interface Published {
    readonly index: MarketResponse;
    readonly signature: MarketResponse;
    readonly file: SignatureFile | undefined;
}

/** 先取签名文件还是索引不影响本测试：两次请求之间没有人改动内容。 */
export async function fetchPublished(processUrl: string): Promise<Published> {
    const index = await marketFetch(processUrl, MARKET_INDEX_PATH);
    const signature = await marketFetch(processUrl, MARKET_SIGNATURE_PATH);
    const file = signature.status === 200 && typeof signature.body === "object" && signature.body !== null ? (signature.body as SignatureFile) : undefined;
    return {index, signature, file};
}

/** 就绪检查响应体里市场的那几项。 */
export interface MarketReady {
    readonly modules: Readonly<Record<string, string>>;
    readonly details: Readonly<Record<string, unknown>> | undefined;
    readonly text: string;
}

export async function marketReady(site: SiteProcess): Promise<MarketReady> {
    const response = await marketFetch(site.url, "/health/ready");
    const body = response.body as {modules?: Record<string, string>; details?: {market?: Record<string, unknown>}};
    return {modules: body.modules ?? {}, details: body.details?.market, text: response.text};
}

/**
 * 等就绪明细满足 `match` 再交回；超时交回最后一次读到的，由用例断言。就绪检查同一秒内可以给同一个结果
 * （`site.operations` 输出 4），刚跑完任务时读到的可能还是旧的。
 */
export async function marketReadyWhen(site: SiteProcess, match: (ready: MarketReady) => boolean, timeoutMs = 3_000): Promise<MarketReady> {
    let last = await marketReady(site);
    try {
        await waitUntil(
            "market readiness details",
            async () => {
                last = await marketReady(site);
                return match(last) ? true : undefined;
            },
            {timeoutMs},
        );
    } catch {
        // 超时：让用例对着最后一次读到的内容报出差在哪里。
    }
    return last;
}

/** `serve` 是起来了还是自己退出了。起来的立即停掉。给“配置不合格就不监听”的用例用，不等 `run` 的超时。 */
export async function serveOutcome(sandbox: SiteSandbox, dataDir: string, env: Env): Promise<{readonly listened: boolean; readonly exitCode: number; readonly failure: Readonly<Record<string, unknown>> | undefined; readonly stderr: string}> {
    const child = await sandbox.spawnWithOpenStdin("serve", {dataDir, env});
    const listening = (): boolean => child.stdout().includes('"site.listening"');
    await waitUntil("serve to listen or exit", () => (listening() || child.exitCode !== null ? true : undefined), {timeoutMs: 15_000});
    if (child.exitCode === null) child.kill("SIGTERM");
    const result = await child.result();
    return {listened: result.logs.some((line) => line.event === "site.listening"), exitCode: result.exitCode, failure: result.failure, stderr: result.stderr};
}

/** 扮演浏览器经账号站走完市场的 OIDC 登录，返回市场域的 Cookie 罐。任何一步对不上时抛错，错误里带状态。 */
export async function loginToMarket(processUrl: string, accountJar: CookieJar, client: RegisteredClient): Promise<CookieJar> {
    const jar = cookieJar();
    const from = nextIp();
    const start = await marketFetch(processUrl, `${MARKET_AUTH_PREFIX}/login?next=%2F`, {jar, from});
    const authorize = start.headers.get("location");
    if (start.status !== 302 || authorize === null) throw new Error(`market ${MARKET_AUTH_PREFIX}/login answered ${String(start.status)} instead of a redirect to the account site: ${start.text.slice(0, 200)}`);
    const first = await step(processUrl, accountJar, authorize, client);
    if (first.kind !== "redirect-back") throw new Error(`market authorization stopped at ${first.kind}: ${first.location.href}`);
    const callback = await marketFetch(processUrl, `${first.location.pathname}${first.location.search}`, {jar, from});
    if ((callback.status !== 302 && callback.status !== 303) || callback.headers.get("location") !== "/") {
        throw new Error(`market OIDC callback answered ${String(callback.status)} (location ${String(callback.headers.get("location"))}): ${callback.text.slice(0, 200)}`);
    }
    return jar;
}

export interface MarketUser {
    readonly username: string;
    readonly userId: number;
    /** 账号站的会话。 */
    readonly accountJar: CookieJar;
    /** 市场的会话。 */
    readonly jar: CookieJar;
}

export interface MarketSite {
    readonly site: SiteProcess;
    readonly dataDir: string;
    /** 起这个进程用的变量，重起或另起一个时原样给。 */
    readonly env: Env;
    readonly client: RegisteredClient;
    readonly key: SigningKey;
    readonly admin: MarketUser;
    /** 注册一个普通账号并登录市场。 */
    register(username: string): Promise<MarketUser>;
    /** 只在账号站注册、不登录市场。 */
    createAccount(username: string): Promise<{readonly userId: number; readonly accountJar: CookieJar}>;
    /** 用已有账号的密码重新登录账号站，返回账号站的 Cookie 罐（换了进程或数据目录之后用）。 */
    accountLogin(processUrl: string, username: string): Promise<CookieJar>;
}

/**
 * 起好账号站与市场：先只起账号站建管理员、登记市场的一方机密客户端，再带市场配置起同一份数据目录。
 * 起进程的开销大，在 `describe` 的 `beforeAll` 里调，超时给 60 秒。
 */
export async function startMarketSite(sandbox: SiteSandbox, github: FakeGithub): Promise<MarketSite> {
    const dataDir = await sandbox.dataDir();
    const identityEnv = {...IDENTITY_SITE_ENV, NB_SITE_IDENTITY_TERMS_VERSION: TERMS_VERSION};
    const adminName = "marketadmin";
    const adminId = await createAdmin(sandbox, dataDir, [adminName, "admin@market.test"], PASSWORD);

    const accountLogin = async (processUrl: string, username: string): Promise<CookieJar> => {
        const jar = cookieJar();
        const response = await login(processUrl, username, PASSWORD, {jar, from: nextIp()});
        if (response.status !== 200) throw new Error(`login ${username} answered ${String(response.status)}`);
        return jar;
    };

    const bootstrap = await sandbox.start({dataDir, env: identityEnv});
    await bootstrap.ready();
    const bootstrapJar = await accountLogin(bootstrap.url, adminName);
    const consent = await identityRequest(bootstrap.url, IDENTITY_PATHS.meConsent, {method: "POST", jar: bootstrapJar, from: nextIp(), body: {termsVersion: TERMS_VERSION, overseasStorage: true}});
    if (consent.status !== 200) throw new Error(`admin consent answered ${String(consent.status)}`);
    const client = await registerOAuthClient(bootstrap.url, bootstrapJar, nextIp(), {
        name: "NeuroBook Market",
        type: "confidential",
        redirectUris: [`${MARKET_ORIGIN}${MARKET_AUTH_PREFIX}/callback`],
        skipConsent: true,
        firstPartySessionIntrospect: true,
    });
    await bootstrap.stop();

    const key = generateSigningKey();
    const env = {...identityEnv, ...marketEnv({keyFile: await writeKeyFile(sandbox, key.privatePem), client, githubUrl: github.url})};
    const site = await sandbox.start({dataDir, env});
    await site.ready();

    const adminAccountJar = await accountLogin(site.url, adminName);
    const code = await identityRequest(site.url, IDENTITY_PATHS.adminRegistrationCodes, {method: "POST", jar: adminAccountJar, from: nextIp(), body: {note: "market-contract-test", maxUses: 50}});
    if (code.status !== 200) throw new Error(`creating a registration code answered ${String(code.status)}`);
    const registrationCode = (code.body as RegistrationCodeItem).code;
    const admin: MarketUser = {username: adminName, userId: adminId, accountJar: adminAccountJar, jar: await loginToMarket(site.url, adminAccountJar, client)};

    const createAccount = async (username: string): Promise<{userId: number; accountJar: CookieJar}> => {
        const accountJar = cookieJar();
        const response = await identityRequest(site.url, IDENTITY_PATHS.register, {
            method: "POST",
            jar: accountJar,
            from: nextIp(),
            body: {registrationCode, username, email: `${username}@market.test`, password: PASSWORD, termsVersion: TERMS_VERSION, overseasStorage: true},
        });
        if (response.status !== 200) throw new Error(`register ${username} answered ${String(response.status)}: ${JSON.stringify(response.body)}`);
        return {userId: (response.body as {user: {id: number}}).user.id, accountJar};
    };

    return {
        site,
        dataDir,
        env,
        client,
        key,
        admin,
        accountLogin,
        createAccount,
        register: async (username) => {
            const {userId, accountJar} = await createAccount(username);
            return {username, userId, accountJar, jar: await loginToMarket(site.url, accountJar, client)};
        },
    };
}

/**
 * 再建一个管理员并登录市场，返回与 `market.admin` 同形的账号：两个管理员各带自己的会话，用来测两个人同时操作。
 * 账号站在进程运行时也能建（命令行与服务进程共用同一份库）；管理员要先同意条款才能进市场。
 */
export async function addAdmin(sandbox: Pick<SiteSandbox, "run">, market: MarketSite, username: string): Promise<MarketUser> {
    const userId = await createAdmin(sandbox, market.dataDir, [username, `${username}@market.test`], PASSWORD);
    const accountJar = await market.accountLogin(market.site.url, username);
    const consent = await identityRequest(market.site.url, IDENTITY_PATHS.meConsent, {method: "POST", jar: accountJar, from: nextIp(), body: {termsVersion: TERMS_VERSION, overseasStorage: true}});
    if (consent.status !== 200) throw new Error(`consent of ${username} answered ${String(consent.status)}`);
    return {username, userId, accountJar, jar: await loginToMarket(market.site.url, accountJar, market.client)};
}
