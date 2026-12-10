/**
 * 发往 OpenRouter 的应用归属请求头（docs/specs/models/service.md 输出 27）：让 NeuroBook 出现在 OpenRouter 的应用排行里。
 * `HTTP-Referer` 一经发出就是 OpenRouter 上这个应用的唯一标识，换网址等于换了一个应用；不发 `X-OpenRouter-App-Visibility`，
 * 缺省公开。头里没有任何用户信息。
 *
 * 这里不是“加几个头”，而是在请求发出前的最后一层整理 `Headers`：服务商用 OpenRouter 模板时，pi-ai 的适配器每次请求自己加一份
 * omp 的归属头（`HTTP-Referer: https://omp.sh/` 等）、`X-OpenRouter-Cache`（让 OpenRouter 对逐字相同的请求一小时内原样交回
 * 存着的回答）与带 omp 版本的 `User-Agent`。它们名字的大小写与用户配的不一定一致，在请求自己的头里管不到，所以由
 * nb-harness 的 `OmpTarget.adjustHeaders` 在最后一层、名字不分大小写的 `Headers` 上改。
 */

/** 归属三条，值是我们的；`X-Title` 是 `X-OpenRouter-Title` 的旧名，不发，只在需要时一并去掉（见 `applyAttribution`）。 */
export const OPENROUTER_ATTRIBUTION_HEADERS: Readonly<Record<string, string>> = Object.freeze({
    "HTTP-Referer": "https://neurobook.net",
    "X-OpenRouter-Title": "NeuroBook",
    "X-OpenRouter-Categories": "creative-writing",
});
const LEGACY_TITLE = "X-Title";
const USER_AGENT = "User-Agent";
/** pi-ai 对 OpenRouter 默认开的响应缓存：让创作类的“重新生成”拿回同一段文字，不要。 */
const CACHE_HEADERS = ["X-OpenRouter-Cache", "X-OpenRouter-Cache-TTL"] as const;

const OPENROUTER_HOST = "openrouter.ai";

/** 主机名是 `openrouter.ai` 或它的子域名；末尾的点（完整域名写法 `openrouter.ai.`）去掉再比。 */
export function isOpenRouterHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/u, "");
    return host === OPENROUTER_HOST || host.endsWith(`.${OPENROUTER_HOST}`);
}

export interface AttributionOptions {
    /** 设置 `nbook.models/openRouterAttribution`：每次请求现读。 */
    readonly enabled: boolean;
    /** 应用版本，写进 `User-Agent`。 */
    readonly version: string;
}

/**
 * 整理一次发往 OpenRouter 的请求头。`configured` 是用户在服务商与模型上配的头（`env:` 已解析、名字小写）：用户配了的头一律
 * 照用户的值，我们与 pi-ai 的都不留（pi-ai 以另一种大小写加的同名头与用户的在 `Headers` 里会拼成一个值，要整个换掉）。
 * 用户没配的：归属三条开关开时设成我们的、关时删掉；旧名 `X-Title` 与两条缓存头不论开关都删；`User-Agent` 开关开时在原值前
 * 加一段 `NeuroBook/<版本> `，关时不动。
 */
export function applyAttribution(headers: Headers, configured: Readonly<Record<string, string>>, options: AttributionOptions): void {
    const attribution = Object.keys(OPENROUTER_ATTRIBUTION_HEADERS);
    for (const name of [...attribution, LEGACY_TITLE, ...CACHE_HEADERS, USER_AGENT]) {
        const mine = configured[name.toLowerCase()];
        if (mine !== undefined) headers.set(name, mine);
    }
    const unset = (name: string): boolean => configured[name.toLowerCase()] === undefined;
    for (const [name, ours] of Object.entries(OPENROUTER_ATTRIBUTION_HEADERS)) {
        if (!unset(name)) continue;
        if (options.enabled) headers.set(name, ours);
        else headers.delete(name);
    }
    for (const name of [LEGACY_TITLE, ...CACHE_HEADERS]) if (unset(name)) headers.delete(name);
    if (options.enabled && unset(USER_AGENT)) {
        const original = headers.get(USER_AGENT);
        headers.set(USER_AGENT, original === null || original === "" ? `NeuroBook/${options.version}` : `NeuroBook/${options.version} ${original}`);
    }
}

/**
 * 交给模型服务核心的 `adjustHeaders`：只在地址的主机是 OpenRouter 时整理。只看地址不看模板：手加的服务商指向 OpenRouter 也算，
 * OpenRouter 模板改到中转站地址的不算。`read` 每次请求现调，设置改了从下一次请求起生效。
 */
export function openRouterHeaderAdjuster(read: () => boolean, version: string): (url: URL, headers: Headers, configured: Readonly<Record<string, string>>) => void {
    return (url, headers, configured) => {
        if (isOpenRouterHost(url.hostname)) applyAttribution(headers, configured, {enabled: read(), version});
    };
}
