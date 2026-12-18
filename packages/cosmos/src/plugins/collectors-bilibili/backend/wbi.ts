/**
 * B 站 WBI 签名算法与登录 Cookie 提取工具。
 *
 * WBI 规则：
 * 1. 从 `/x/web-interface/nav` 的 `wbi_img.img_url` 与 `sub_url` 剥出文件名（不含扩展名）拼成 64 字节原串；
 * 2. 按固定 64 位置换表 `MIXIN_KEY_ENC_TAB` 重排并截取前 32 位得到 `mixin_key`；
 * 3. 参数值去除 `[!'()*]`，补入当前秒级时间戳 `wts`，按键字典序编码拼接，计算 `md5(query + mixin_key)` 得 `w_rid`。
 */

import {createHash} from "node:crypto";

export const MIXIN_KEY_ENC_TAB: readonly number[] = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
    27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
    37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
    22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

const UNSAFE_WBI_CHARS = /[!'()*]/gu;

/** 从 `https://i0.hdslb.com/bfs/wbi/<key>.png` 提取 `<key>`。 */
export function extractWbiKeyFromUrl(url: string): string {
    const trimmed = url.trim();
    const slash = trimmed.lastIndexOf("/");
    const file = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
    const dot = file.lastIndexOf(".");
    return dot > 0 ? file.slice(0, dot) : file;
}

export function deriveMixinKey(imgKey: string, subKey: string): string {
    const raw = imgKey + subKey;
    let out = "";
    for (const index of MIXIN_KEY_ENC_TAB) {
        if (index < raw.length) out += raw[index]!;
    }
    return out.slice(0, 32);
}

/** 按 B 站 WBI 规范签名查询参数，返回已含 `wts` 与 `w_rid` 的查询串。 */
export function signWbiParams(
    params: Readonly<Record<string, string | number>>,
    keys: {readonly imgKey: string; readonly subKey: string},
    nowMs: number,
): string {
    const mixinKey = deriveMixinKey(keys.imgKey, keys.subKey);
    const wts = Math.floor(nowMs / 1000);
    const merged: Record<string, string> = {wts: String(wts)};
    for (const [key, value] of Object.entries(params)) {
        merged[key] = String(value).replace(UNSAFE_WBI_CHARS, "");
    }
    const query = Object.keys(merged)
        .sort()
        .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(merged[key]!)}`)
        .join("&");
    const wRid = createHash("md5").update(query + mixinKey, "utf8").digest("hex");
    return `${query}&w_rid=${wRid}`;
}

export interface BilibiliSessionCookies {
    readonly sessdata: string;
    readonly biliJct: string;
    readonly buvid3: string;
    readonly buvid4?: string;
    readonly dedeUserId: string;
    readonly refreshToken: string;
    readonly updatedAt: number;
}

/** 从响应 `Set-Cookie` 与扫码确认返回的 `data.url` 查询参数中提取 B 站会话凭据。 */
export function extractBilibiliSessionFromPoll(
    response: Response,
    dataUrl: string | null | undefined,
    refreshToken: string | null | undefined,
    nowMs: number,
): BilibiliSessionCookies | null {
    const bag = new Map<string, string>();
    const rawCookies: string[] = typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : (() => {
            const single = response.headers.get("set-cookie");
            return single === null ? [] : single.split(/,(?=\s*[A-Za-z0-9_-]+=)/u);
        })();
    for (const header of rawCookies) {
        const firstPart = header.split(";")[0]?.trim() ?? "";
        const eq = firstPart.indexOf("=");
        if (eq > 0) {
            const name = firstPart.slice(0, eq).trim();
            const value = firstPart.slice(eq + 1).trim();
            if (value !== "") bag.set(name, value);
        }
    }
    if (typeof dataUrl === "string" && dataUrl.trim() !== "") {
        try {
            const parsed = new URL(dataUrl);
            for (const name of ["SESSDATA", "bili_jct", "DedeUserID", "buvid3"]) {
                const value = parsed.searchParams.get(name);
                if (value !== null && value !== "" && !bag.has(name)) {
                    bag.set(name, value);
                }
            }
        } catch {
            // 忽略非法 URL
        }
    }

    const sessdata = bag.get("SESSDATA") ?? "";
    if (sessdata === "") return null;
    return {
        sessdata,
        biliJct: bag.get("bili_jct") ?? "",
        buvid3: bag.get("buvid3") ?? "",
        ...(bag.get("buvid4") ? {buvid4: bag.get("buvid4")!} : {}),
        dedeUserId: bag.get("DedeUserID") ?? "",
        refreshToken: typeof refreshToken === "string" ? refreshToken : "",
        updatedAt: nowMs,
    };
}

export function buildBilibiliCookieHeader(session: BilibiliSessionCookies): string {
    const parts: string[] = [`SESSDATA=${session.sessdata}`];
    if (session.biliJct !== "") parts.push(`bili_jct=${session.biliJct}`);
    if (session.buvid3 !== "") parts.push(`buvid3=${session.buvid3}`);
    if (session.buvid4 && session.buvid4 !== "") parts.push(`buvid4=${session.buvid4}`);
    if (session.dedeUserId !== "") parts.push(`DedeUserID=${session.dedeUserId}`);
    return parts.join("; ");
}
