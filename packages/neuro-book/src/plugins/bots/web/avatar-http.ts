/**
 * 头像路由的浏览器一侧（docs/specs/bots/bots.md 输出 11、12）：`PUT` 换头像（multipart 的 `file`）、`DELETE` 恢复预设。同源请求；失败
 * 交回服务端的码（`error.code`），网络断开、读不到回包是 `unavailable`。成功时交回回执里的头像：服务端先推 `botsChanged` 再回包，但回包
 * 与推送走两条通道，回包可能先到，页面模型先用回执（settings-page.ts 的“回执”）。
 *
 * 失败都交回码、由页面写进失败原因一行；认不出的码（不在下面的码表里）与请求发不出去另写一条诊断，排查时有线索。
 */

import {BOTS_PLUGIN} from "../shared/contracts";
import type {BotAvatar} from "../shared/contracts";
import type {AvatarWriteResult} from "./settings-page";

export interface AvatarHttp {
    upload(botId: string, image: Blob): Promise<AvatarWriteResult>;
    reset(botId: string): Promise<AvatarWriteResult>;
}

const route = (botId: string): string => `/api/${BOTS_PLUGIN}/avatar/${encodeURIComponent(botId)}`;

/** 头像路由的失败码（bots.md“失败与恢复”与宿主的来源检查）：页面认得、会写成原因的。别的码另写诊断。 */
const KNOWN_CODES: ReadonlySet<string> = new Set(["unknown-bot", "invalid-upload", "too-large", "unsupported-type", "write-failed", "unavailable", "cross-site", "origin-not-allowed"]);

/** 发请求的函数：页面入口给全局 `fetch`，测试换成替身。 */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
/** 写一条诊断（页面入口的 `bots.<code>` 警告）。 */
export type Report = (code: string, message: string) => void;

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** 回执里的头像：`{avatar: {version: string | null, custom: boolean}}`；形状不对时 null。 */
function readAvatar(body: unknown): BotAvatar | null {
    const avatar = (body as {readonly avatar?: {readonly version?: unknown; readonly custom?: unknown}} | null)?.avatar;
    if (avatar === undefined || avatar === null) return null;
    const {version, custom} = avatar;
    if ((typeof version !== "string" && version !== null) || typeof custom !== "boolean") return null;
    return {version, custom};
}

/** 读回包的 JSON；读不出时交回原因（回执或失败码就当缺失，由调用方写诊断）。 */
async function readJson(response: Response): Promise<{readonly ok: true; readonly value: unknown} | {readonly ok: false; readonly reason: string}> {
    try {
        return {ok: true, value: await response.json()};
    } catch (error) {
        return {ok: false, reason: describe(error)};
    }
}

async function settle(request: () => Promise<Response>, report: Report): Promise<AvatarWriteResult> {
    let response: Response;
    try {
        response = await request();
    } catch (error) {
        report("avatar-request-failed", `头像请求发不出去：${describe(error)}`);
        return {ok: false, failure: {code: "unavailable"}};
    }
    const body = await readJson(response);
    if (response.ok) {
        const avatar = body.ok ? readAvatar(body.value) : null;
        // 写入已经成功：读不出回执只是少了“先用回执”这一步，头像跟着 botsChanged 换。
        if (avatar === null) report("avatar-receipt-unreadable", `头像路由的回执里读不出头像（${String(response.status)}）${body.ok ? "" : `：${body.reason}`}`);
        return {ok: true, avatar};
    }
    const code = body.ok ? (body.value as {readonly error?: {readonly code?: unknown}} | null)?.error?.code : undefined;
    const failure = typeof code === "string" ? code : `http-${String(response.status)}`;
    if (!KNOWN_CODES.has(failure)) report("avatar-request-failed", `头像路由交回认不出的失败（${String(response.status)}）：${failure}`);
    return {ok: false, failure: {code: failure}};
}

export function createAvatarHttp(doFetch: FetchLike, report: Report): AvatarHttp {
    return {
        upload: (botId, image) => {
            const form = new FormData();
            form.append("file", image, "avatar");
            return settle(() => doFetch(route(botId), {method: "PUT", body: form}), report);
        },
        reset: (botId) => settle(() => doFetch(route(botId), {method: "DELETE"}), report),
    };
}
