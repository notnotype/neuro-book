/**
 * 头像路由的浏览器一侧（docs/specs/bots/bots.md 输出 11、12）：`PUT` 换头像（multipart 的 `file`）、`DELETE` 恢复预设。同源请求；失败
 * 交回服务端的码（`error.code`），网络断开、读不到回包是 `unavailable`。成功之后 `list()` 与 `botsChanged` 已经跟上（输出 11），这里不用回包。
 */

import {BOTS_PLUGIN} from "../shared/contracts";
import type {AvatarWriteResult} from "./settings-page";

export interface AvatarHttp {
    upload(botId: string, image: Blob): Promise<AvatarWriteResult>;
    reset(botId: string): Promise<AvatarWriteResult>;
}

const route = (botId: string): string => `/api/${BOTS_PLUGIN}/avatar/${encodeURIComponent(botId)}`;

async function settle(request: () => Promise<Response>): Promise<AvatarWriteResult> {
    let response: Response;
    try {
        response = await request();
    } catch {
        return {ok: false, failure: {code: "unavailable"}};
    }
    if (response.ok) return {ok: true};
    const body = (await response.json().catch(() => null)) as {readonly error?: {readonly code?: unknown}} | null;
    const code = body?.error?.code;
    return {ok: false, failure: {code: typeof code === "string" ? code : `http-${String(response.status)}`}};
}

/** 发请求的函数：缺省是全局 `fetch`，测试换成替身。 */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export function createAvatarHttp(doFetch: FetchLike = (url, init) => fetch(url, init)): AvatarHttp {
    return {
        upload: (botId, image) => {
            const form = new FormData();
            form.append("file", image, "avatar");
            return settle(() => doFetch(route(botId), {method: "PUT", body: form}));
        },
        reset: (botId) => settle(() => doFetch(route(botId), {method: "DELETE"})),
    };
}
