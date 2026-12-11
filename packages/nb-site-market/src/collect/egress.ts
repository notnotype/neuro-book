/**
 * 市场出站请求的唯一出口（`site.market` 输出 11）：只放行 GitHub 的三台主机。`download` 不配镜像时，这里收到的就是逻辑地址，
 * 第一跳与每次重定向都经过，所以名单外的跳转在发出之前被拦下。
 */

import type {SourceFetch} from "@notnotype/nb-plugin-format/fetch";

const ALLOWED_HOSTS: ReadonlySet<string> = new Set(["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]);

export interface MarketFetch {
    readonly fetch: SourceFetch;
    /** 最近一次被拦下的主机，写进给作者看的原因。 */
    blockedHost(): string | null;
}

/** `testGithub` 只给测试：三台主机的请求改发到它，原主机名放在 `X-Fake-Host`。 */
export function createMarketFetch(testGithub: string | null): MarketFetch {
    let blocked: string | null = null;
    return {
        blockedHost: () => blocked,
        fetch: (input, init) => {
            const url = new URL(input);
            if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.host)) {
                blocked = url.host;
                // `download` 按错误名认出“出口拒绝”，请求没有发出。
                return Promise.reject(Object.assign(new Error(`host ${url.host} is not allowed`), {name: "EgressError", code: "host-not-allowed"}));
            }
            if (testGithub === null) return fetch(url.href, init);
            const headers = new Headers(init?.headers);
            headers.set("X-Fake-Host", url.host);
            return fetch(`${testGithub}${url.pathname}${url.search}`, {...init, headers});
        },
    };
}
