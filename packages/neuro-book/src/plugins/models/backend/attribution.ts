/**
 * 发往 OpenRouter 的应用归属请求头（docs/specs/models/service.md 输出 27）：让 NeuroBook 出现在 OpenRouter 的应用排行里。
 * `HTTP-Referer` 一经发出就是 OpenRouter 上这个应用的唯一标识，换网址等于换了一个应用；不发 `X-OpenRouter-App-Visibility`，
 * 缺省公开。头里没有任何用户信息。
 */

export const OPENROUTER_ATTRIBUTION_HEADERS: Readonly<Record<string, string>> = Object.freeze({
    "HTTP-Referer": "https://neurobook.net",
    "X-OpenRouter-Title": "NeuroBook",
    "X-OpenRouter-Categories": "creative-writing",
});

const OPENROUTER_HOST = "openrouter.ai";

/** 地址的主机是 `openrouter.ai` 或它的子域名；只看地址不看模板，手加的服务商指向 OpenRouter 也算，模板改到中转站地址的不算。 */
export function isOpenRouterAddress(baseUrl: string): boolean {
    let host: string;
    try {
        host = new URL(baseUrl).hostname.toLowerCase();
    } catch {
        return false;
    }
    return host === OPENROUTER_HOST || host.endsWith(`.${OPENROUTER_HOST}`);
}

/** 交给模型服务核心的 `appHeaders`：开关开且地址是 OpenRouter 时交回归属请求头，否则交回空对象。 */
export function openRouterAttribution(enabled: boolean, baseUrl: string): Readonly<Record<string, string>> {
    return enabled && isOpenRouterAddress(baseUrl) ? OPENROUTER_ATTRIBUTION_HEADERS : {};
}
