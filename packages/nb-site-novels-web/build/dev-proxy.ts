import type {ProxyOptions} from "vite";

/**
 * 开发代理（`NB_SITE_NOVELS_DEV_API`）：把小说站 API、OIDC `/auth`、SEO 与带 `?key=` 的 `/novels`
 * 转给真实 `nb-site serve` 进程，并将请求头的 `Origin` 改写为 `NB_SITE_NOVELS_URL` 的源。
 */
const DEV_API_PATHS = [
    "^/api/novels(?:/|$)",
    "^/auth(?:/|$)",
    "^/robots\\.txt$",
    "^/sitemap\\.xml$",
] as const;

export function devApiProxy(env: Readonly<Record<string, string | undefined>>): Record<string, ProxyOptions> | undefined {
    const api = env.NB_SITE_NOVELS_DEV_API?.trim() ?? "";
    if (api === "") return undefined;
    const target = httpUrl("NB_SITE_NOVELS_DEV_API", api);
    const novelsUrl = httpUrl("NB_SITE_NOVELS_URL", env.NB_SITE_NOVELS_URL?.trim() ?? "");

    const base: ProxyOptions = {
        target: target.origin,
        changeOrigin: false,
        configure: (proxy) => {
            proxy.on("proxyReq", (request) => {
                if (request.getHeader("origin") !== undefined) {
                    request.setHeader("origin", novelsUrl.origin);
                }
            });
        },
    };

    const entries: Array<[string, ProxyOptions]> = DEV_API_PATHS.map((pattern) => [pattern, base]);
    // 仅当 `/novels/...` 带 `?key=` 时转给后端完成 unlisted 303 票据兑换，其余交给前端 SPA 路由
    entries.push([
        "^/novels/",
        {
            ...base,
            bypass: (req) => {
                const url = req.url ?? "";
                if (url.includes("?key=") || url.includes("&key=")) return null;
                return req.url;
            },
        },
    ]);
    return Object.fromEntries(entries);
}

function httpUrl(name: string, value: string): URL {
    if (value === "") {
        throw new Error(`${name} must be set when NB_SITE_NOVELS_DEV_API is set`);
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
