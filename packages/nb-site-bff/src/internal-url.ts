/** 账号站内网地址的取值规则：只收根地址；`http:` 只许回环与私网主机（凭证会在上面明文传）。 */

import {isIP} from "node:net";

function isLoopbackOrPrivateHost(hostname: string): boolean {
    const clean = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
    const lower = clean.toLowerCase();
    if (lower === "localhost" || lower === "::1") return true;
    const ipVersion = isIP(clean);
    if (ipVersion === 4) {
        const parts = clean.split(".").map(Number);
        const [a, b] = parts;
        if (a === 127 || a === 10) return true;
        if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
        if (a === 192 && b === 168) return true;
        return false;
    }
    if (ipVersion === 6) {
        return lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:");
    }
    return false;
}

export type InternalUrlResult = {readonly ok: true; readonly url: string} | {readonly ok: false; readonly problem: "bad_format" | "has_path" | "not_https"};

export function parseInternalUrl(raw: string): InternalUrlResult {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return {ok: false, problem: "bad_format"};
    }
    if (url.username !== "" || url.password !== "") return {ok: false, problem: "bad_format"};
    if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return {ok: false, problem: "has_path"};
    if (url.protocol === "https:" || (url.protocol === "http:" && isLoopbackOrPrivateHost(url.hostname))) return {ok: true, url: url.origin};
    return {ok: false, problem: "not_https"};
}
