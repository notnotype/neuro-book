/**
 * 头像路由（docs/specs/bots/bots.md 输出 9、11、12、13）：`GET`、`PUT`、`DELETE /api/nbook.bots/avatar/<bot id>`。只认 bot 记录里有的
 * bot；bot 目录是用户数据，不经文件服务，逐段 `lstat`、不跟链接；类型按文件开头的字节判定。响应头与跨站规则同表情包的取图路由；头像会被
 * 用户换掉，`no-cache` 加 ETag。
 *
 * 用户头像（`avatar-user.*`）不记在 bot 记录里：换过没有看文件在不在，预设头像（`avatar.*`）从不改写或删除。写入先整个写进
 * `<user/bots>/.upload-<随机>`、再改名就位，路由不会读到半个文件；同一个 bot 的写入按到达先后排队（`AvatarWrites`），改名不进这条队。
 */

import {createHash, randomUUID} from "node:crypto";
import {open, rename, rm, unlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Hono} from "hono";
import type {Context, MiddlewareHandler} from "hono";
import {bodyLimit} from "hono/body-limit";

import {rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";

import {entryInside} from "nbook/plugin-platform/backend/plugin-files";
import {sniffStillImageType} from "nbook/shared/image-type";
import type {StillImageType} from "nbook/shared/image-type";

import {AVATAR_EXTENSIONS, AVATAR_MAX_BYTES, BOT_ID} from "../shared/contracts";
import type {BotAvatar} from "../shared/contracts";

/** 头像写入的暂存文件名的前缀，在 `<状态根>/user/bots/` 下；启动时把留下的删掉（`create.ts` 的 `recoverBots`）。 */
export const UPLOAD_PREFIX = ".upload-";
/** 用户头像的扩展名，也是查找的先后（bots.md 输出 9）。 */
export const USER_AVATAR_EXTENSIONS = ["webp", "png", "jpg"] as const;
const EXTENSION_OF: Readonly<Record<StillImageType, (typeof USER_AVATAR_EXTENSIONS)[number]>> = {"image/webp": "webp", "image/png": "png", "image/jpeg": "jpg"};

const SAFE_HEADERS = {"Content-Security-Policy": "sandbox", "X-Content-Type-Options": "nosniff"};

/** 别的网页不能读写；地址栏直接打开（`none`）可以。 */
function crossSite(request: Request): boolean {
    const site = request.headers.get("sec-fetch-site");
    return site !== null && site !== "same-origin" && site !== "none";
}

const failure = (status: number, code: string, message: string): Response => Response.json({error: {code, message}}, {status, headers: SAFE_HEADERS});
const notFound = (): Response => failure(404, "not-found", "没有这个头像");

function errnoOf(error: unknown): string | undefined {
    return (error as NodeJS.ErrnoException | null)?.code;
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** 超过上限的不读进内存：先看打开的句柄有多大，读的时候也只读到上限多一个字节（读的过程中变大了照样判超限）。文件不在了为 `"missing"`。 */
async function readBounded(path: string): Promise<Uint8Array | null | "missing"> {
    let handle;
    try {
        handle = await open(path, "r");
    } catch (error) {
        // 找到之后、打开之前被删掉（恢复预设头像）：当它不在，接着往下找。
        if (errnoOf(error) === "ENOENT") return "missing";
        throw error;
    }
    try {
        if ((await handle.stat()).size > AVATAR_MAX_BYTES) return null;
        const buffer = new Uint8Array(AVATAR_MAX_BYTES + 1);
        let length = 0;
        while (length < buffer.byteLength) {
            const {bytesRead} = await handle.read(buffer, length, buffer.byteLength - length, length);
            if (bytesRead === 0) break;
            length += bytesRead;
        }
        return length > AVATAR_MAX_BYTES ? null : buffer.subarray(0, length);
    } finally {
        await handle.close();
    }
}

/** 路由此刻会给出的头像：`image` 为 null 时给 404。`custom`：找到的第一个文件是用户头像（不合规也算，恢复预设头像能删掉它）。 */
export interface ResolvedAvatar {
    readonly custom: boolean;
    readonly image: {readonly bytes: Uint8Array; readonly type: StillImageType; readonly version: string} | null;
}

/**
 * 按 bots.md 输出 9 的先后找头像：先用户头像、后预设头像，找到的第一个文件决定结果（不合规就是没有图，不再往下找）。GET 与头像版本都用
 * 它，所以版本就是 GET 此刻给的 ETag 值。
 */
export async function resolveAvatar(root: string, botId: string): Promise<ResolvedAvatar> {
    const candidates = [...USER_AVATAR_EXTENSIONS.map((extension) => ({name: `avatar-user.${extension}`, custom: true})), ...AVATAR_EXTENSIONS.map((extension) => ({name: `avatar.${extension}`, custom: false}))];
    for (const {name, custom} of candidates) {
        const found = await entryInside(root, [botId, name], "file");
        if (found === "missing") continue;
        if (!("path" in found)) throw found.error;
        const bytes = await readBounded(found.path);
        if (bytes === "missing") continue;
        const type = bytes === null ? null : sniffStillImageType(bytes);
        if (bytes === null || type === null) return {custom, image: null};
        return {custom, image: {bytes, type, version: createHash("sha256").update(bytes).digest("hex").slice(0, 32)}};
    }
    return {custom: false, image: null};
}

/** `list()` 项里的头像（bots.md 输出 7）。 */
export async function avatarState(root: string, botId: string): Promise<BotAvatar> {
    const resolved = await resolveAvatar(root, botId);
    return {version: resolved.image?.version ?? null, custom: resolved.custom};
}

/**
 * 每个 bot 一条写入队（bots.md 输出 13）：请求一到就占位，按占位的先后轮到。占位在读请求体之前，所以请求体还在路上的写入照样挡住后到的；
 * 轮到之前的准备（读表单、判类型）不排队。
 */
export class AvatarWrites {
    readonly #tails = new Map<string, Promise<void>>();

    /** 占一个位：`ready` 在前面的都放掉之后 resolve；`release` 必须调（成败都调），否则后面的永远轮不到。 */
    reserve(botId: string): {readonly ready: Promise<void>; readonly release: () => void} {
        const previous = this.#tails.get(botId) ?? Promise.resolve();
        let release!: () => void;
        const mine = new Promise<void>((resolve) => {
            release = resolve;
        });
        const tail = previous.then(() => mine);
        this.#tails.set(botId, tail);
        void tail.then(() => {
            if (this.#tails.get(botId) === tail) this.#tails.delete(botId);
        });
        return {ready: previous, release};
    }

    /** 在途与排着的写入都做完（停止时等它们，bots.md“时序与寿命”）。 */
    async idle(): Promise<void> {
        await Promise.all([...this.#tails.values()]);
    }
}

export interface AvatarRoutesOptions {
    /** `<状态根>/user/bots`。 */
    readonly root: string;
    /** 这个 bot 在记录里吗：目录在、记录不在的不给（bots.md 输出 5 的“不登记”）。 */
    readonly known: (botId: string) => boolean;
    /** 后台任务读完记录、收拾完上次留下的暂存文件：写入等它，免得收拾时删掉正在写的暂存文件。 */
    readonly loaded: () => Promise<void>;
    /** `nbook.bots` 的停止信号：之后到的、还没轮到的写入得 503。 */
    readonly signal: AbortSignal;
    readonly writes: AvatarWrites;
    /** 写入就位之后（在队里）：重算这个 bot 的头像，`list()` 与 `botsChanged` 跟上，交回此刻的头像。 */
    readonly written: (botId: string) => Promise<BotAvatar>;
    /** 诊断（码不带 `bots.` 前缀）。 */
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 路由的环境：宿主给的 `Bindings`，加写入在队里占的位（`admit` 放进去，后面的步骤取）。 */
export type AvatarRoutesEnv = {Bindings: HttpRouteEnv; Variables: {turn: Promise<boolean>}};
type WriteEnv = AvatarRoutesEnv;

export function createAvatarRoutes(options: AvatarRoutesOptions): Hono<AvatarRoutesEnv> {
    const app = new Hono<WriteEnv>().onError(rethrowRouteError);
    const {root} = options;
    const userFile = (botId: string, extension: string): string => join(root, botId, `avatar-user.${extension}`);
    const stopping = (): Response => failure(503, "unavailable", "nbook.bots 正在停止，头像没有写");

    app.get("/avatar/:botId", async (c) => {
        if (crossSite(c.req.raw)) return failure(403, "cross-site", "不给别的网页读头像");
        const botId = c.req.param("botId");
        if (!BOT_ID.test(botId) || !options.known(botId)) return notFound();
        const {image} = await resolveAvatar(root, botId);
        if (image === null) return notFound();
        const etag = `"${image.version}"`;
        if (c.req.header("if-none-match") === etag) return new Response(null, {status: 304, headers: {...SAFE_HEADERS, etag, "cache-control": "no-cache"}});
        return new Response(image.bytes, {headers: {...SAFE_HEADERS, "content-type": image.type, etag, "cache-control": "no-cache"}});
    });

    /**
     * 写入的头一步：跨站、停止、不认识的 bot 先拒；然后占队里的位，交给后面的步骤，整个请求结束（成败、抛错）时放掉。放在 `bodyLimit` 之前：
     * 它对不带长度的请求体会先整个读完，占位放在它后面就成了按请求体读完的先后排队。
     */
    const admit: MiddlewareHandler<WriteEnv> = async (c, next) => {
        if (crossSite(c.req.raw)) return failure(403, "cross-site", "不接受别的网页改头像");
        if (options.signal.aborted) return stopping();
        await options.loaded();
        if (options.signal.aborted) return stopping();
        const botId = c.req.param("botId") ?? "";
        if (!BOT_ID.test(botId) || !options.known(botId)) return failure(404, "unknown-bot", `没有 bot ${botId}`);
        const turn = options.writes.reserve(botId);
        // 轮到的那一刻停止信号还没到，就算已经开始（做完这一次）；排着队时停止的不开始。
        c.set("turn", turn.ready.then(() => !options.signal.aborted));
        try {
            await next();
        } finally {
            turn.release();
        }
        return undefined;
    };

    /** 等轮到这个请求；轮到时停止信号已到为假，不开始。 */
    const myTurn = (c: Context<WriteEnv>): Promise<boolean> => c.get("turn");

    // 请求体在接收时就限长；multipart 的边界与字段头另留 64 KiB，文件本身再按 `file.size` 判。
    const uploadLimit = bodyLimit({
        maxSize: AVATAR_MAX_BYTES + 64 * 1024,
        onError: () => failure(413, "too-large", `头像至多 ${String(AVATAR_MAX_BYTES)} 字节`),
    });

    app.put("/avatar/:botId", admit, uploadLimit, async (c) => {
        const botId = c.req.param("botId");
        let form: FormData;
        try {
            form = await c.req.formData();
        } catch (error) {
            return failure(400, "invalid-upload", `不是 multipart 表单：${reason(error)}`);
        }
        const file = form.get("file");
        if (!(file instanceof File)) return failure(400, "invalid-upload", "表单里没有 file 字段");
        if (file.size > AVATAR_MAX_BYTES) return failure(413, "too-large", `头像至多 ${String(AVATAR_MAX_BYTES)} 字节，收到 ${String(file.size)}`);
        const bytes = new Uint8Array(await file.arrayBuffer());
        const type = sniffStillImageType(bytes);
        if (type === null) return failure(415, "unsupported-type", "只收 PNG、JPEG 或 WebP");
        if (!(await myTurn(c))) return stopping();

        const extension = EXTENSION_OF[type];
        const target = userFile(botId, extension);
        const temporary = join(root, `${UPLOAD_PREFIX}${randomUUID()}`);
        const dropTemporary = async (): Promise<void> => {
            await rm(temporary, {force: true}).catch((error: unknown) => {
                options.report("avatar-stale-upload", `头像的暂存文件删不掉，下次启动时再删：${reason(error)}`, {path: temporary});
            });
        };
        try {
            const directory = await entryInside(root, [botId], "directory");
            if (directory === "missing") throw new Error(`bot 目录 ${join(root, botId)} 不在或不是目录`);
            if (!("path" in directory)) throw directory.error;
            await writeFile(temporary, bytes);
            // 请求在就位之前被取消：不改头像。客户端已经走了，这个回应没人收，状态码只是给日志看。
            if (c.req.raw.signal.aborted) {
                await dropTemporary();
                return failure(499, "cancelled", "请求已取消，头像没有换");
            }
            await rename(temporary, target);
        } catch (error) {
            await dropTemporary();
            return failure(500, "write-failed", `头像写不进 ${target}：${reason(error)}`);
        }
        // 先就位、后删别的扩展名的旧用户头像。删不掉时撤回新文件：旧的那份（另一个扩展名）还在，头像仍是写之前的样子。
        for (const other of USER_AVATAR_EXTENSIONS) {
            if (other === extension) continue;
            try {
                await unlink(userFile(botId, other));
            } catch (error) {
                if (errnoOf(error) === "ENOENT") continue;
                await unlink(target).catch((undo: unknown) => {
                    options.report("avatar-undo-failed", `旧的用户头像删不掉，新头像也没能撤回：${reason(undo)}`, {path: target});
                });
                // 撤回失败时文件与写之前不同：照实际的文件重算一次。
                await options.written(botId);
                return failure(500, "write-failed", `旧的用户头像 ${userFile(botId, other)} 删不掉：${reason(error)}`);
            }
        }
        return Response.json({avatar: await options.written(botId)});
    });

    app.delete("/avatar/:botId", admit, async (c) => {
        const botId = c.req.param("botId");
        if (!(await myTurn(c))) return stopping();
        let failed: unknown = null;
        for (const extension of USER_AVATAR_EXTENSIONS) {
            try {
                await unlink(userFile(botId, extension));
            } catch (error) {
                if (errnoOf(error) !== "ENOENT") failed ??= error;
            }
        }
        if (failed !== null) {
            // 至多一个用户头像文件，删不掉的就是它：头像照旧。
            await options.written(botId);
            return failure(500, "write-failed", `用户头像删不掉：${reason(failed)}`);
        }
        return Response.json({avatar: await options.written(botId)});
    });

    return app;
}
