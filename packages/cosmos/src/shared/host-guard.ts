/**
 * 判断一个主机名是否指向本机或内网（回环、私网、链路本地、未指定地址与 `.local` 一类内网域名）。
 *
 * 用途：订阅源、文章全文抓取与受控媒体缓存的 SSRF 与重定向守卫。
 *
 * 局限：域名按 `dns.lookup` 解析后检查全部地址，随后真正发请求时还会再解析一次，二者之间对方可以换答案
 * （DNS 重绑定）。这里挡住字面内网地址与解析结果指向内网的域名；Bun 的 `fetch` 目前不支持把已校验 IP 钉进连接。
 */

import {lookup} from "node:dns/promises";

/** 返回 true 表示该主机属于本机或内网。可注入，测试里用来把本机上的不同回环地址划成“外部”与“内网”。 */
export type HostClassifier = (hostname: string) => boolean | Promise<boolean>;

function ipv4Internal(a: number, b: number): boolean {
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    // 100.64.0.0/10：运营商级 NAT，常是内网设施（含部分 VPN）。
    return a === 100 && b >= 64 && b <= 127;
}

/** 把 IPv6 字面量展开成 8 个 16 位组；不是合法 IPv6 时返回 null。内嵌的点分 IPv4 折成两组。 */
function expandIpv6(host: string): number[] | null {
    let text = host;
    const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(text);
    if (dotted !== null) {
        const octets = dotted.slice(1).map(Number);
        if (octets.some((octet) => octet > 255)) return null;
        text = `${text.slice(0, dotted.index)}${((octets[0]! << 8) | octets[1]!).toString(16)}:${((octets[2]! << 8) | octets[3]!).toString(16)}`;
    }
    const halves = text.split("::");
    if (halves.length > 2) return null;
    const parse = (part: string): number[] | null => {
        if (part === "") return [];
        const groups = part.split(":").map((group) => (/^[0-9a-f]{1,4}$/iu.test(group) ? Number.parseInt(group, 16) : Number.NaN));
        return groups.some(Number.isNaN) ? null : groups;
    };
    const head = parse(halves[0]!);
    if (head === null) return null;
    if (halves.length === 1) return head.length === 8 ? head : null;
    const tail = parse(halves[1]!);
    if (tail === null || head.length + tail.length > 7) return null;
    return [...head, ...Array.from({length: 8 - head.length - tail.length}, () => 0), ...tail];
}

/** 字面 IP 是否属于本机或内网；不是 IP 字面量时返回 null。 */
export function addressLiteralInternal(hostname: string): boolean | null {
    const host = hostname.toLowerCase().replace(/^\[|\]$/gu, "");
    const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(host);
    if (v4 !== null) return ipv4Internal(Number(v4[1]), Number(v4[2]));
    if (!host.includes(":")) return null;
    const groups = expandIpv6(host);
    // 无法解析的 IPv6 字面量按内网处理，宁可拒绝。
    if (groups === null) return true;
    if (groups.every((group) => group === 0)) return true;
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true;
    // IPv4 映射地址 ::ffff:a.b.c.d 与 IPv4 兼容地址：看内嵌的 IPv4。
    if (groups.slice(0, 5).every((group) => group === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
        return ipv4Internal(groups[6]! >> 8, groups[6]! & 0xff);
    }
    if ((groups[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 唯一本地地址
    return (groups[0]! & 0xffc0) === 0xfe80; // fe80::/10 链路本地
}

function internalName(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/u, "");
    return host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".");
}

/** RFC 2606 保留的不可路由测试域名：避免全文补充或媒体抓取在离线测试与文档示例链接上发无意义请求。 */
export function isReservedNonRoutableDomain(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/\.$/u, "");
    return host === "example.com" || host === "example.org" || host === "example.net"
        || host.endsWith(".example.com") || host.endsWith(".example.org") || host.endsWith(".example.net")
        || host === "test" || host.endsWith(".test")
        || host === "invalid" || host.endsWith(".invalid")
        || host === "example" || host.endsWith(".example");
}

/** 缺省分类器：先看字面量与内网域名后缀，其余域名解析后只要有一个地址落在内网就算内网。解析失败当作外部，由随后的请求自己失败。 */
export const defaultHostClassifier: HostClassifier = async (hostname) => {
    const literal = addressLiteralInternal(hostname);
    if (literal !== null) return literal;
    if (internalName(hostname)) return true;
    try {
        const addresses = await lookup(hostname, {all: true});
        return addresses.some((entry) => addressLiteralInternal(entry.address) === true);
    } catch {
        return false;
    }
};

/** 校验目标 URL 是否允许被服务端抓取（受控 SSRF 防线）：仅允许 http(s)，并禁止落入非授权内网/回环地址。 */
export async function isUrlAllowedForServerFetch(
    url: URL,
    options: {
        readonly isInternalHost?: HostClassifier;
        /** 若采集源本身配置在本机回环地址（如本机 RSSHub 或测试假服务），只放行该同一 origin，仍拦截其它本机/内网地址。 */
        readonly allowInternalOrigin?: string | null;
    } = {},
): Promise<boolean> {
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (options.allowInternalOrigin !== undefined && options.allowInternalOrigin !== null && url.origin === options.allowInternalOrigin) {
        return true;
    }
    const classify = options.isInternalHost ?? defaultHostClassifier;
    return !(await classify(url.hostname));
}
