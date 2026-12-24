/**
 * 导入与封面的路由（docs/specs/roleplay/trial.md 输出 1、3 与“边界与兼容”）：`POST /import?name=<文件名>` 收卡的字节、交回检查报告，不存
 * 任何东西；`GET /cover/<卡 id>` 交回原图，`GET /frontend/<卡 id>` 交回卡带来的网页的文字。两样都是外来文件：沙箱、不猜类型，别的
 * 网页读不到。网页按纯文字交出：直接在地址栏打开它也不会执行，只有窗口取来放进自己的沙箱才运行。
 */

import {readFile} from "node:fs/promises";

import {Hono} from "hono";

import {rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {CARD_LIMITS} from "@notnotype/nb-tavern-card";

import type {ImportAnswer, ImportFailureCode} from "../shared/contracts";
import type {PendingImports} from "./imports";

const SAFE_HEADERS = {"Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff"};
const IDLE_MS = 30_000;
/** 读体与解析都占内存，同时至多两份。 */
const ACTIVE_MAX = 2;
/** 文件读得到而不是能用的卡，是检查的正常结论，照 200 答：用非 2xx 时浏览器控制台会记成出错。 */
const STATUS: Readonly<Record<ImportFailureCode, number>> = {"not-a-card": 200, "unsupported-spec": 200, "corrupt": 200, "limit-exceeded": 200, "too-large": 413, "busy": 429, "cross-site": 403, "timeout": 408, "unavailable": 503};

const refuse = (code: ImportFailureCode, detail: string): Response => Response.json({ok: false, code, detail} satisfies ImportAnswer, {status: STATUS[code], headers: SAFE_HEADERS});

/** 边收边数，超了就停；一段时间没有新字节或请求取消也停。 */
async function readBody(request: Request, max: number, idleMs: number): Promise<Uint8Array | "too-large" | "timeout"> {
    const reader = request.body?.getReader();
    if (reader === undefined) return new Uint8Array();
    const chunks: Uint8Array[] = [];
    let total = 0;
    const stop = (): void => void reader.cancel().catch(() => undefined);
    request.signal.addEventListener("abort", stop, {once: true});
    try {
        for (;;) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const idle = new Promise<"timeout">((resolve) => (timer = setTimeout(() => resolve("timeout"), idleMs)));
            const step = await Promise.race([reader.read(), idle]).finally(() => clearTimeout(timer));
            if (step === "timeout" || request.signal.aborted) {
                stop();
                return "timeout";
            }
            if (step.done) break;
            total += step.value.byteLength;
            if (total > max) {
                stop();
                return "too-large";
            }
            chunks.push(step.value);
        }
    } finally {
        request.signal.removeEventListener("abort", stop);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

export interface RoleplayRoutesOptions {
    readonly imports: PendingImports;
    readonly coverFile: (card: string) => Promise<string | null>;
    readonly frontendFile: (card: string) => Promise<string | null>;
    readonly idleMs?: number;
}

export function createRoleplayRoutes(options: RoleplayRoutesOptions): Hono<{Bindings: HttpRouteEnv}> {
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);
    let active = 0;
    app.post("/import", async (c) => {
        const request = c.req.raw;
        const site = request.headers.get("sec-fetch-site");
        if (site !== null && site !== "same-origin") return refuse("cross-site", "不接受别的网页导入");
        const tooLarge = `文件超过 ${CARD_LIMITS.fileBytes / 1024 / 1024} MiB`;
        if (Number(request.headers.get("content-length") ?? "0") > CARD_LIMITS.fileBytes) return refuse("too-large", tooLarge);
        if (active >= ACTIVE_MAX) return refuse("busy", "同时导入的太多");
        active += 1;
        try {
            const body = await readBody(request, CARD_LIMITS.fileBytes, options.idleMs ?? IDLE_MS);
            if (body === "too-large") return refuse("too-large", tooLarge);
            if (body === "timeout") return refuse("timeout", "很久没收到数据");
            const answer = options.imports.read(body, (c.req.query("name") ?? "").slice(0, 200));
            return answer.ok ? Response.json(answer, {headers: SAFE_HEADERS}) : refuse(answer.code, answer.detail);
        } finally {
            active -= 1;
        }
    });
    app.get("/cover/:card", async (c) => {
        const site = c.req.raw.headers.get("sec-fetch-site");
        if (site !== null && site !== "same-origin" && site !== "none") return refuse("cross-site", "不接受别的网页读取封面");
        const file = await options.coverFile(c.req.param("card"));
        const bytes = file === null ? null : await readFile(file).catch(() => null);
        if (bytes === null) return new Response(null, {status: 404, headers: SAFE_HEADERS});
        // 一张卡的原图不会变，卡 id 也不复用。
        return new Response(bytes, {headers: {...SAFE_HEADERS, "Content-Type": "image/png", "Cache-Control": "private, max-age=31536000, immutable"}});
    });
    app.get("/frontend/:card", async (c) => {
        const site = c.req.raw.headers.get("sec-fetch-site");
        if (site !== null && site !== "same-origin") return refuse("cross-site", "不接受别的网页读取卡片界面");
        const file = await options.frontendFile(c.req.param("card"));
        const bytes = file === null ? null : await readFile(file).catch(() => null);
        if (bytes === null) return new Response(null, {status: 404, headers: SAFE_HEADERS});
        return new Response(bytes, {headers: {...SAFE_HEADERS, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store"}});
    });
    return app;
}
