/**
 * 头像路由（docs/specs/bots/bots.md 输出 9、11、12、13）：`GET`、`PUT`、`DELETE /api/nbook.bots/avatar/<bot id>`。只认 bot 记录里有的
 * bot；可用预设的头像另有只读的 `GET /api/nbook.bots/preset-avatar/<预设 id>`（输出 20）。bot 目录是用户数据，不经文件服务，逐段 `lstat`、不跟链接；类型按文件开头的字节判定。响应头与跨站规则同表情包的取图路由；头像会被
 * 用户换掉，`no-cache` 加 ETag。
 *
 * 用户头像（`avatar-user.*`）不记在 bot 记录里：换过没有看文件在不在，预设头像（`avatar.*`）从不改写或删除。写入先整个写进
 * `<user/bots>/.upload-<随机>`、再改名就位，路由不会读到半个文件；同一个 bot 的写入按到达先后排队（`AvatarWrites`），改名不进这条队。
 */

import {createHash, randomUUID} from "node:crypto";
import {lstat, open, rename, rm, unlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Hono} from "hono";
import type {Context, MiddlewareHandler} from "hono";
import {bodyLimit} from "hono/body-limit";

import {rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";

import {entryInside} from "nbook/plugin-platform/backend/plugin-files";
import {sniffStillImageType} from "nbook/shared/image-type";
import type {StillImageType} from "nbook/shared/image-type";

import {AVATAR_EXTENSIONS, AVATAR_MAX_BYTES, BOT_ID, PRESET_AVATAR_PATH} from "../shared/contracts";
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

/**
 * bot 目录：读、就位、删除、撤回都只经它交回的路径。容器 `<状态根>/user/bots` 与 `<bot id>` 都要是真实目录、不是链接，否则写入与删除会落到
 * 状态根以外（bots.md 输出 9 的“逐段核对、不跟链接”）。`entryInside` 只从容器往下查，容器本身在这里查。只核对这一次，不防核对之后目录被
 * 换成链接：状态根归用户自己，同时改它不是要挡的边界。不在、不是目录或是链接时为 `"missing"`；`lstat` 因别的原因失败时带上错误。
 */
async function botDirectory(root: string, botId: string): Promise<{readonly path: string} | "missing" | {readonly error: unknown}> {
    let info;
    try {
        info = await lstat(root);
    } catch (error) {
        const code = errnoOf(error);
        if (code === "ENOENT" || code === "ENOTDIR") return "missing";
        return {error};
    }
    if (info.isSymbolicLink() || !info.isDirectory()) return "missing";
    return entryInside(root, [botId], "directory");
}

/** 路由此刻会给出的头像：`image` 为 null 时给 404。`custom`：找到的第一个文件是用户头像（不合规也算，恢复预设头像能删掉它）。 */
export interface ResolvedAvatar {
    readonly custom: boolean;
    readonly image: {readonly bytes: Uint8Array; readonly type: StillImageType; readonly version: string} | null;
}

/** 找头像时某个候选文件查不了或读不了（权限、I/O 出错）。`custom`：卡住的是用户头像的候选。 */
export class AvatarUnreadable extends Error {
    constructor(readonly file: string, readonly custom: boolean, options: {readonly cause: unknown}) {
        super(`头像 ${file} 读不了：${reason(options.cause)}`, options);
    }
}

/**
 * 按 bots.md 输出 9 的先后找头像：先用户头像、后预设头像，找到的第一个文件决定结果（不合规就是没有图，不再往下找）。GET 与头像版本都用
 * 它，所以版本就是 GET 此刻给的 ETag 值。某个候选查不了、读不了时以 `AvatarUnreadable` 失败（GET 交给宿主报 500）。
 */
export async function resolveAvatar(root: string, botId: string): Promise<ResolvedAvatar> {
    const directory = await botDirectory(root, botId);
    if (directory === "missing") return {custom: false, image: null};
    if (!("path" in directory)) throw new AvatarUnreadable(join(root, botId), false, {cause: directory.error});
    const candidates = [...USER_AVATAR_EXTENSIONS.map((extension) => ({name: `avatar-user.${extension}`, custom: true})), ...AVATAR_EXTENSIONS.map((extension) => ({name: `avatar.${extension}`, custom: false}))];
    for (const {name, custom} of candidates) {
        let bytes: Uint8Array | null | "missing";
        try {
            const found = await entryInside(directory.path, [name], "file");
            if (found === "missing") continue;
            if (!("path" in found)) throw found.error;
            bytes = await readBounded(found.path);
        } catch (error) {
            throw new AvatarUnreadable(join(root, botId, name), custom, {cause: error});
        }
        if (bytes === "missing") continue;
        const type = bytes === null ? null : sniffStillImageType(bytes);
        if (bytes === null || type === null) return {custom, image: null};
        return {custom, image: {bytes, type, version: createHash("sha256").update(bytes).digest("hex").slice(0, 32)}};
    }
    return {custom: false, image: null};
}

/**
 * `list()` 项里的头像（bots.md 输出 7）。头像是装饰：读不了时不抛，按没有图算（`version` 为 null，`custom` 照卡住的那个文件），写诊断
 * `avatar-unreadable`；免得一个头像文件让启动时整个 bot 列表登记不上，或让写入的回执变成宿主的 500。
 */
export async function avatarState(root: string, botId: string, report: AvatarRoutesOptions["report"]): Promise<BotAvatar> {
    let resolved: ResolvedAvatar;
    try {
        resolved = await resolveAvatar(root, botId);
    } catch (error) {
        if (!(error instanceof AvatarUnreadable)) throw error;
        report("avatar-unreadable", `bot ${botId} 的${error.message}，先按没有图算`, {bot: botId, path: error.file, detail: reason(error.cause)});
        return {version: null, custom: error.custom};
    }
    return {version: resolved.image?.version ?? null, custom: resolved.custom};
}

/** 写入在队里占的位（`AvatarWrites.reserve`）。 */
export interface AvatarSlot {
    /** 请求体读完、校验过之后调：等前面的放掉。轮到时停止信号还没到为真，从这一刻起算“已经开始”；停止信号已到为假，不开始。 */
    begin(): Promise<boolean>;
    /** 停止信号到时（或调了 `halt`）这个写入还没开始（排着队，或请求体还没收完）就 resolve；开始了的永不 resolve。 */
    readonly dropped: Promise<void>;
    /** 同停止信号到了，只对这一个写入：宿主开始排空时调。 */
    halt(): void;
    /** `release` 之后 resolve。 */
    readonly released: Promise<void>;
    /** 必须调（成败、抛错都调），否则后面的永远轮不到。 */
    release(): void;
}

/**
 * 每个 bot 一条写入队（bots.md 输出 13）：请求一到就占位，按占位的先后轮到。占位在读请求体之前，所以请求体还在路上的写入照样挡住后到的；
 * 轮到之前的准备（读表单、判类型）不排队。停止时（bots.md“时序与寿命”）只有已经开始的做完这一次：还没开始的由 `dropped` 通知调用方直接
 * 拒并放掉位，所以队里留下的只有已经开始的那一个，`idle()` 不会被一个请求体停在半路的上传拖到宿主的截止。
 */
export class AvatarWrites {
    readonly #tails = new Map<string, Promise<void>>();

    /** 占一个位；`signal` 是 `nbook.bots` 的停止信号。 */
    reserve(botId: string, signal: AbortSignal): AvatarSlot {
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
        let started = false;
        let halted = false;
        let drop!: () => void;
        const dropped = new Promise<void>((resolve) => {
            drop = () => {
                halted = true;
                if (!started) resolve();
            };
        });
        if (signal.aborted) drop();
        else signal.addEventListener("abort", drop, {once: true});
        const begin = async (): Promise<boolean> => {
            await previous;
            // 停止信号已到（或 `halt` 过）的，`dropped` 已经 resolve、调用方已按没开始回了 503：这里同样不开始。判断与记“已开始”在同一步里，
            // 之后到的停止信号不再让 `dropped` resolve。
            if (halted) return false;
            started = true;
            return true;
        };
        return {
            begin,
            dropped,
            halt: drop,
            released: mine,
            release: () => {
                signal.removeEventListener("abort", drop);
                release();
            },
        };
    }

    /** 队里的写入都放掉（停止时等已经开始的那一个做完）。 */
    async idle(): Promise<void> {
        await Promise.all([...this.#tails.values()]);
    }
}

export interface AvatarRoutesOptions {
    /** `<状态根>/user/bots`。 */
    readonly root: string;
    /** 这个 bot 在记录里吗：目录在、记录不在的不给（bots.md 输出 5 的“不登记”）。 */
    readonly known: (botId: string) => boolean;
    /** 后台任务读不到记录（打不开、读不懂）时的原因，否则为 null：这时不在记录里不等于没有这个 bot，写入得 `write-failed`。 */
    readonly unreadable: () => string | null;
    /** 后台任务读完记录、收拾完上次留下的暂存文件：写入等它，免得收拾时删掉正在写的暂存文件。 */
    readonly loaded: () => Promise<void>;
    /** `nbook.bots` 的停止信号：之后到的、还没开始的写入得 503。 */
    readonly signal: AbortSignal;
    readonly writes: AvatarWrites;
    /** 写入就位之后（在队里）：重算这个 bot 的头像，`list()` 与 `botsChanged` 跟上，交回此刻的头像。 */
    readonly written: (botId: string) => Promise<BotAvatar>;
    /** 可用预设的头像文件（核对过的真实路径）；不是可用预设时为 null（bots.md 输出 20）。 */
    readonly presetAvatar: (presetId: string) => string | null;
    /** 诊断（码不带 `bots.` 前缀）。 */
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 回一张图：同一个 ETag 回 304；安全头与 `no-cache` 同 bot 头像（bots.md 输出 9）。 */
function imageResponse(request: Request, image: {readonly bytes: Uint8Array; readonly type: StillImageType; readonly version: string}): Response {
    const etag = `"${image.version}"`;
    if (request.headers.get("if-none-match") === etag) return new Response(null, {status: 304, headers: {...SAFE_HEADERS, etag, "cache-control": "no-cache"}});
    return new Response(image.bytes, {headers: {...SAFE_HEADERS, "content-type": image.type, etag, "cache-control": "no-cache"}});
}

/** 路由的环境：宿主给的 `Bindings`，加写入在队里占的位（`admit` 放进去，后面的步骤取）。 */
export type AvatarRoutesEnv = {Bindings: HttpRouteEnv; Variables: {slot: AvatarSlot}};
type WriteEnv = AvatarRoutesEnv;

export function createAvatarRoutes(options: AvatarRoutesOptions): Hono<AvatarRoutesEnv> {
    const app = new Hono<WriteEnv>().onError(rethrowRouteError);
    const {root} = options;
    const stopping = (): Response => failure(503, "unavailable", "nbook.bots 正在停止，头像没有写");
    /** 写不进去：完整路径与系统错误的原文只进诊断，回包写做的事与系统的错误码（bots.md“失败与恢复”的 `write-failed`）。 */
    const writeFailed = (botId: string, action: string, path: string, error: unknown): Response => {
        options.report("avatar-write-failed", `bot ${botId} 的${action}失败：${reason(error)}`, {bot: botId, path, detail: reason(error)});
        const code = errnoOf(error);
        return failure(500, "write-failed", code === undefined ? `${action}失败` : `${action}失败（${code}）`);
    };
    /** bot 目录不能用（不在、不是目录、经过链接）：同写不进去，什么都不动。 */
    const noDirectory = (botId: string): Response => {
        options.report("avatar-write-failed", `bot ${botId} 的目录不在、不是目录或经过链接，头像没有写`, {bot: botId, path: join(root, botId)});
        return failure(500, "write-failed", "bot 目录不在、不是目录或经过链接");
    };

    app.get("/avatar/:botId", async (c) => {
        if (crossSite(c.req.raw)) return failure(403, "cross-site", "不给别的网页读头像");
        const botId = c.req.param("botId");
        if (!BOT_ID.test(botId) || !options.known(botId)) return notFound();
        const {image} = await resolveAvatar(root, botId);
        if (image === null) return notFound();
        return imageResponse(c.req.raw, image);
    });

    /**
     * 可用预设的头像（bots.md 输出 20）：文件在预设发布时核对过（在插件包里、不经链接），这里只按大小与开头的字节判。读不了时交给宿主报
     * 500，同 bot 头像。
     */
    app.get(`${PRESET_AVATAR_PATH}/:presetId`, async (c) => {
        if (crossSite(c.req.raw)) return failure(403, "cross-site", "不给别的网页读头像");
        const path = options.presetAvatar(c.req.param("presetId"));
        if (path === null) return notFound();
        const bytes = await readBounded(path);
        const type = bytes === null || bytes === "missing" ? null : sniffStillImageType(bytes);
        if (bytes === null || bytes === "missing" || type === null) return notFound();
        return imageResponse(c.req.raw, {bytes, type, version: createHash("sha256").update(bytes).digest("hex").slice(0, 32)});
    });

    /**
     * 写入的头一步：跨站、停止、不认识的 bot 先拒；然后占队里的位，交给后面的步骤，整个请求结束（成败、抛错）时放掉。放在 `bodyLimit` 之前：
     * 它对不带长度的请求体会先整个读完，占位放在它后面就成了按请求体读完的先后排队。
     *
     * 停止信号到时还没开始的（请求体还没收完、或排着队）：这里直接回 503、放掉位，不等后面的步骤。后面的步骤还挂着（多半在等请求体），
     * 之后读完时 `begin` 为假，不写；客户端断开时它以错误结束，写一条诊断。
     *
     * 宿主停止时先排空 HTTP、再给插件停止信号，排空又等在途的请求：请求体停在半路的上传等不到停止信号，会把排空拖到截止。所以占位之后把
     * 请求登记成宿主的“事件流”（`registerEventStream`）：它不再计入排空等待，排空一开始宿主就调登记的函数，这里按停止信号同样处理（`halt`），
     * 排空再等它交回的 `released`：没开始的当场放掉，已经开始的做完这一次。宿主现在只有这一个“排空开始”的通知给插件路由。
     */
    const admit: MiddlewareHandler<WriteEnv> = async (c, next) => {
        if (crossSite(c.req.raw)) return failure(403, "cross-site", "不接受别的网页改头像");
        // 停止时 `loaded` 也会 resolve，所以停止信号在它之后查一次就够。
        await options.loaded();
        if (options.signal.aborted) return stopping();
        const botId = c.req.param("botId") ?? "";
        if (!BOT_ID.test(botId) || !options.known(botId)) {
            const unreadable = options.unreadable();
            if (unreadable !== null && BOT_ID.test(botId)) {
                options.report("avatar-write-failed", `bot 记录读不到，bot ${botId} 的头像没有写：${unreadable}`, {bot: botId, detail: unreadable});
                return failure(500, "write-failed", "bot 记录读不到，头像没有写");
            }
            return failure(404, "unknown-bot", `没有 bot ${botId}`);
        }
        const slot = options.writes.reserve(botId, options.signal);
        c.set("slot", slot);
        c.env.registerEventStream(() => {
            slot.halt();
            return slot.released;
        });
        try {
            const handled = next();
            const outcome = await Promise.race([handled.then(() => "handled" as const), slot.dropped.then(() => "dropped" as const)]);
            if (outcome === "dropped") {
                void handled.catch((error: unknown) => {
                    options.report("avatar-request-failed", `停止时拒掉的头像写入之后以错误结束：${reason(error)}`, {bot: botId});
                });
                return stopping();
            }
        } finally {
            slot.release();
        }
        return undefined;
    };

    /** 排队期间 bot 被删除了（bots.md“时序与寿命”：删除第 2 步之后到的写入等删除做完）。 */
    const goneNow = (botId: string): Response => failure(404, "unknown-bot", `没有 bot ${botId}`);

    /** 等轮到这个请求；轮到时停止信号已到为假，不开始。 */
    const myTurn = (c: Context<WriteEnv>): Promise<boolean> => c.get("slot").begin();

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
        if (!options.known(botId)) return goneNow(botId);

        const directory = await botDirectory(root, botId);
        if (directory === "missing") return noDirectory(botId);
        if (!("path" in directory)) return writeFailed(botId, "查 bot 目录", join(root, botId), directory.error);
        const extension = EXTENSION_OF[type];
        const userFile = (other: string): string => join(directory.path, `avatar-user.${other}`);
        const target = userFile(extension);
        const temporary = join(root, `${UPLOAD_PREFIX}${randomUUID()}`);
        const dropTemporary = async (): Promise<void> => {
            await rm(temporary, {force: true}).catch((error: unknown) => {
                options.report("avatar-stale-upload", `头像的暂存文件删不掉，下次启动时再删：${reason(error)}`, {path: temporary});
            });
        };
        try {
            await writeFile(temporary, bytes);
            // 请求在就位之前被取消：不改头像。客户端已经走了，这个回应没人收，状态码只是给日志看。
            if (c.req.raw.signal.aborted) {
                await dropTemporary();
                return failure(499, "cancelled", "请求已取消，头像没有换");
            }
            await rename(temporary, target);
        } catch (error) {
            await dropTemporary();
            return writeFailed(botId, "写头像", target, error);
        }
        // 先就位、后删别的扩展名的旧用户头像。删不掉时撤回新文件；前面已经删掉的旧头像回不来（bots.md 的已知限制），所以照实际的文件重算一次，
        // `list()` 与 `botsChanged` 跟磁盘一致。
        for (const other of USER_AVATAR_EXTENSIONS) {
            if (other === extension) continue;
            try {
                await unlink(userFile(other));
            } catch (error) {
                if (errnoOf(error) === "ENOENT") continue;
                await unlink(target).catch((undo: unknown) => {
                    options.report("avatar-undo-failed", `旧的用户头像删不掉，新头像也没能撤回：${reason(undo)}`, {path: target});
                });
                await options.written(botId);
                return writeFailed(botId, "删旧的用户头像", userFile(other), error);
            }
        }
        return Response.json({avatar: await options.written(botId)});
    });

    app.delete("/avatar/:botId", admit, async (c) => {
        const botId = c.req.param("botId");
        if (!(await myTurn(c))) return stopping();
        if (!options.known(botId)) return goneNow(botId);
        // 排着队时请求被取消：轮到时不删（同换头像的就位前取消）。客户端已经走了，状态码只是给日志看。
        if (c.req.raw.signal.aborted) return failure(499, "cancelled", "请求已取消，没有恢复预设头像");
        const directory = await botDirectory(root, botId);
        if (directory === "missing") return noDirectory(botId);
        if (!("path" in directory)) return writeFailed(botId, "查 bot 目录", join(root, botId), directory.error);
        let failed: {readonly path: string; readonly error: unknown} | null = null;
        for (const extension of USER_AVATAR_EXTENSIONS) {
            const path = join(directory.path, `avatar-user.${extension}`);
            try {
                await unlink(path);
            } catch (error) {
                if (errnoOf(error) !== "ENOENT") failed ??= {path, error};
            }
        }
        if (failed !== null) {
            // 前面的可能已经删掉（bots.md 的已知限制）：照实际的文件重算。
            await options.written(botId);
            return writeFailed(botId, "恢复预设头像", failed.path, failed.error);
        }
        return Response.json({avatar: await options.written(botId)});
    });

    return app;
}
