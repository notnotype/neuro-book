import type {ProxyOptions} from "vite";

/**
 * 开发代理（`NB_SITE_MARKET_DEV_API`）：把市场 API、OIDC `/auth`、对外的索引与签名文件转给真实 `nb-site serve` 进程，
 * 并将请求头的 `Origin` 改写为 `NB_SITE_MARKET_URL` 的源。
 */
const DEV_API_PATHS = [
    "^/api/market(?:/|$)",
    "^/auth(?:/|$)",
    "^/nbook-marketplace\\.json(?:\\.sig)?$",
    "^/packages(?:/|$)",
] as const;

export function devApiProxy(env: Readonly<Record<string, string | undefined>>): Record<string, ProxyOptions> | undefined {
    const api = env.NB_SITE_MARKET_DEV_API?.trim() ?? "";
    if (api === "") return undefined;
    const target = httpUrl("NB_SITE_MARKET_DEV_API", api);
    const marketUrl = httpUrl("NB_SITE_MARKET_URL", env.NB_SITE_MARKET_URL?.trim() ?? "");

    const base: ProxyOptions = {
        target: target.origin,
        changeOrigin: false,
        configure: (proxy) => {
            proxy.on("proxyReq", (request) => {
                if (request.getHeader("origin") !== undefined) {
                    request.setHeader("origin", marketUrl.origin);
                }
            });
        },
    };
    return Object.fromEntries(DEV_API_PATHS.map((pattern) => [pattern, base]));
}

function httpUrl(name: string, value: string): URL {
    if (value === "") {
        throw new Error(`${name} must be set when NB_SITE_MARKET_DEV_API is set`);
    }
    let url: URL;
    try {
        url = new URL(value);
    } catch (error) {
        throw new Error(`${name} is not a URL: ${value}`, {cause: error});
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error(`${name} must be an http or https URL: ${value}`);
    }
    return url;
}
