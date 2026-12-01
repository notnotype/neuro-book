/**
 * 统计看板接口的请求底座（docs/specs/site/telemetry-dashboard.md）：补站点地址的 `Host` 与会话的 Cookie，按 JSON 读响应；
 * 管理员登录；造数时把上报带着来源地址发到写入口。路径来自统计合同包，本文件不重复写。不含断言。
 *
 * 来源地址：看板的用例起进程时带 `IDENTITY_SITE_ENV`（信任回环上的代理，登录要按来源计），所以写入口的请求也要带
 * `X-Forwarded-For`，否则取不到来源地址、回 503（`site.operations` 输入一节）。
 */

import {DASHBOARD_PATHS, TELEMETRY_API_PREFIX, type IngestKind} from "@notnotype/nb-site-telemetry-contract";

import {cookieJar, login, type CookieJar} from "./identity";
import {requestJson, SANDBOX_SITE_URL, type JsonResponse} from "./process";
import {sendReport, type IngestResponse, type Report} from "./telemetry";

const SITE_HOST = new URL(SANDBOX_SITE_URL).host;

/** 造数用的上报从这个来源发；看板的用例给写入口很大的额度，所有上报共用它。 */
const REPORT_SOURCE = "198.51.100.40";

export type DashboardPath = (typeof DASHBOARD_PATHS)[keyof typeof DASHBOARD_PATHS];

/**
 * 请求一个看板接口（`GET`）。`query` 原样接在路径后面（以 `?` 开头，或空串），测重复的键要原样写。`jar` 为 null 时不带 Cookie。
 */
export function dashboardRequest(url: string, jar: CookieJar | null, path: DashboardPath, query = ""): Promise<JsonResponse> {
    const headers = new Headers({Host: SITE_HOST});
    const cookie = jar?.header();
    if (cookie !== undefined) headers.set("Cookie", cookie);
    return requestJson(new URL(`${TELEMETRY_API_PREFIX.slice(1)}${path}${query}`, url).href, {headers});
}

/** 登录并返回会话的 Cookie 罐；登录没成功时抛错。看板只看问身份的回答，不另查条款同意，登录即可。 */
export async function signInDashboardAdmin(url: string, identifier: string, password: string, from: string): Promise<CookieJar> {
    const jar = cookieJar();
    const response = await login(url, identifier, password, {from, jar});
    if (response.status !== 200) throw new Error(`${identifier} could not sign in: ${String(response.status)} ${JSON.stringify(response.body)}`);
    return jar;
}

/** 造数：带来源地址往写入口发一份上报；写入口没有受理（不是 200 或 204）时抛错，错误里带回应。 */
export async function recordReport(url: string, kind: IngestKind, report: Report): Promise<IngestResponse> {
    const response = await sendReport(url, kind, report, {headers: {"X-Forwarded-For": REPORT_SOURCE}});
    if (response.status !== 200 && response.status !== 204) throw new Error(`${kind} report answered ${String(response.status)}: ${response.text}`);
    return response;
}
