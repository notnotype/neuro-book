/**
 * 外部对话的图片媒体存储、同源 HTTP 上传/读取路由、草稿暂存迁入与工具回图快照（docs/specs/agent/external-sessions.md 输出 11、16、25 与
 * “副作用与数据”）。
 *
 * - 未发出的草稿上传暂存在 `<root>/.staging/<draft-uuid>/<sha256>.<ext>`，不会提前建立空的外部对话；
 * - `send` 核对并复制进 `<root>/<chat-uuid>/media/<sha256>.<ext>`，记录与协议里都用这场对话自己的文件，落盘成功后才回收暂存；
 * - 对话删除时 `<root>/<chat-uuid>/` 整目录删掉，媒体快照零残留。
 */

import {createHash} from "node:crypto";
import {copyFile, mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Hono} from "hono";

import {imageFormat, prepareImage} from "@notnotype/nb-harness/kit/tools";
import type {ToolImage} from "@notnotype/nb-harness/kernel/contracts";
import {rethrowRouteError} from "@notnotype/nb-host/http/contracts";
import type {HttpRouteEnv} from "@notnotype/nb-host/http/contracts";
import {findPromptLinks, writeInlineLink} from "@notnotype/nb-markdown";

import {ATTACHMENT_LIMIT_BYTES} from "../../shared/attachments";
import {CHAT_ID_PATTERN, CHAT_IMAGE_LIMIT, DRAFT_SCOPE_PATTERN, EXTERNAL_MEDIA_SCHEME} from "../../shared/external-chats";
import type {ChatImageAttachment, ChatToolImage} from "../../shared/external-chats";

const CHAT_ID_REGEX = new RegExp(CHAT_ID_PATTERN, "u");
const DRAFT_SCOPE_REGEX = new RegExp(DRAFT_SCOPE_PATTERN, "u");
const FILE_NAME_REGEX = /^[0-9a-f]{64}\.(?:png|jpg|gif|webp)$/u;
const STAGING_DIR_NAME = ".staging";
const STAGING_TTL_MS = 24 * 60 * 60 * 1_000;
const MAX_TOOL_IMAGE_BASE64_CHARS = Math.ceil((ATTACHMENT_LIMIT_BYTES * 4) / 3) + 64;
/** 解码前的像素总数上限（4000 万像素，单张 RGBA 峰值约 152 MiB），阻断小体积超大尺寸 PNG 解压炸弹。 */
export const MAX_IMAGE_PIXELS = 40_000_000;

const EXT_OF_FORMAT = {
    png: "png",
    jpeg: "jpg",
    gif: "gif",
    webp: "webp",
} as const;

const MIME_OF_EXT: Readonly<Record<string, string>> = {
    png: "image/png",
    jpg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
};

const SAFE_HEADERS = {
    "Content-Security-Policy": "sandbox",
    "X-Content-Type-Options": "nosniff",
} as const;

export type TurnInputPart =
    | {readonly kind: "text"; readonly text: string}
    | {
        readonly kind: "image";
        readonly uri: string;
        readonly path: string;
        readonly mime: string;
        readonly bytes: number;
        readonly width?: number;
        readonly height?: number;
        readonly name?: string;
    };

export interface ParsedMediaUri {
    readonly kind: "draft" | "chat";
    readonly scope: string;
    readonly file: string;
    readonly mime: string;
}

export function mediaUri(scope: string, file: string): string {
    return `${EXTERNAL_MEDIA_SCHEME}://${scope}/${file}`;
}

export function parseMediaUri(uri: string): ParsedMediaUri | null {
    const prefix = `${EXTERNAL_MEDIA_SCHEME}://`;
    if (!uri.startsWith(prefix)) return null;
    const rest = uri.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash <= 0 || rest.indexOf("/", slash + 1) >= 0) return null;
    const scope = rest.slice(0, slash);
    const file = rest.slice(slash + 1);
    if (!FILE_NAME_REGEX.test(file)) return null;
    const ext = file.slice(file.lastIndexOf(".") + 1);
    const mime = MIME_OF_EXT[ext];
    if (mime === undefined) return null;
    if (DRAFT_SCOPE_REGEX.test(scope)) return {kind: "draft", scope, file, mime};
    if (CHAT_ID_REGEX.test(scope)) return {kind: "chat", scope, file, mime};
    return null;
}

function scopeDirectory(chatsRoot: string, kind: "draft" | "chat", scope: string): string {
    return kind === "draft" ? join(chatsRoot, STAGING_DIR_NAME, scope) : join(chatsRoot, scope, "media");
}

function crossSite(request: Request): boolean {
    const site = request.headers.get("sec-fetch-site");
    return site !== null && site !== "same-origin" && site !== "none";
}

function decodeName(header: string | null): string | null {
    if (header === null) return null;
    try {
        const decoded = decodeURIComponent(header).trim();
        return decoded === "" ? null : decoded.slice(0, 256);
    } catch {
        return null;
    }
}

async function readLimited(request: Request): Promise<Uint8Array | "too-large"> {
    if (request.body === null) return new Uint8Array();
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = request.body.getReader();
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        if (size > ATTACHMENT_LIMIT_BYTES) {
            void reader.cancel().catch(() => undefined);
            return "too-large";
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks);
}

export type SavedImageResult =
    | {
        readonly ok: true;
        readonly file: string;
        readonly path: string;
        readonly mime: string;
        readonly bytes: number;
        readonly width: number;
        readonly height: number;
    }
    | {readonly ok: false; readonly code: "too-large" | "unsupported-image" | "invalid-image" | "write-failed"};

/** 先只读文件头核对宽高与像素总数上限，再做一次 1×1 轻量解码校验压缩流未损坏，避免上传与发话时重复跑有损压缩循环。 */
async function inspectValidImage(bytes: Uint8Array): Promise<{readonly width: number; readonly height: number} | null> {
    try {
        const meta = await new Bun.Image(bytes).metadata();
        const {width, height} = meta;
        if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width * height > MAX_IMAGE_PIXELS) {
            return null;
        }
        await new Bun.Image(bytes).resize(1, 1, {fit: "fill"}).png().bytes();
        return {width, height};
    } catch {
        return null;
    }
}

/** 校验文件头与图片尺寸并以 `<sha256>.<ext>` 原子落盘到受控目录。 */
export async function saveImageBytes(directory: string, bytes: Uint8Array): Promise<SavedImageResult> {
    if (bytes.byteLength === 0) return {ok: false, code: "unsupported-image"};
    if (bytes.byteLength > ATTACHMENT_LIMIT_BYTES) return {ok: false, code: "too-large"};
    const format = imageFormat(bytes);
    if (format === null) return {ok: false, code: "unsupported-image"};
    const dimensions = await inspectValidImage(bytes);
    if (dimensions === null) return {ok: false, code: "invalid-image"};
    const {width, height} = dimensions;
    const hash = createHash("sha256").update(bytes).digest("hex");
    const file = `${hash}.${EXT_OF_FORMAT[format]}`;
    const target = join(directory, file);
    try {
        await mkdir(directory, {recursive: true});
        const exists = await stat(target).then((stats) => stats.isFile(), () => false);
        if (!exists) {
            const temp = join(directory, `${file}.${crypto.randomUUID()}.tmp`);
            await writeFile(temp, bytes);
            await rename(temp, target);
        }
        return {ok: true, file, path: target, mime: `image/${format}`, bytes: bytes.byteLength, width, height};
    } catch {
        return {ok: false, code: "write-failed"};
    }
}

/** 删除对话时一并清理该对话对应的未发送草稿暂存目录。 */
export async function clearChatDraftStaging(chatsRoot: string, chatId: string): Promise<void> {
    if (!CHAT_ID_REGEX.test(chatId)) return;
    const draftScope = `draft-${chatId.slice("chat-".length)}`;
    await rm(scopeDirectory(chatsRoot, "draft", draftScope), {recursive: true, force: true}).catch(() => undefined);
}
/** 启动时清理超过 24 小时未发送的草稿暂存目录。 */
export async function sweepExternalChatStaging(chatsRoot: string, nowMs: number): Promise<void> {
    const stagingRoot = join(chatsRoot, STAGING_DIR_NAME);
    const names = await readdir(stagingRoot).catch(() => [] as string[]);
    await Promise.all(names.map(async (name) => {
        if (!DRAFT_SCOPE_REGEX.test(name)) return;
        const dir = join(stagingRoot, name);
        const info = await stat(dir).catch(() => null);
        if (info !== null && nowMs - info.mtimeMs >= STAGING_TTL_MS) {
            await rm(dir, {recursive: true, force: true}).catch(() => undefined);
        }
    }));
}

export interface ExternalChatMediaRoutesOptions {
    readonly chatsRoot: string;
    /** 对话是否存在（含已归档对话，供读取历史缩略图）。 */
    readonly hasChat: (chatId: string) => boolean;
    /** 对话是否存在且可上传新附件（未归档）。 */
    readonly canUploadToChat: (chatId: string) => "ok" | "not-found" | "archived";
}

export function createExternalChatMediaRoutes(options: ExternalChatMediaRoutesOptions): Hono<{Bindings: HttpRouteEnv}> {
    const {chatsRoot, hasChat, canUploadToChat} = options;
    const app = new Hono<{Bindings: HttpRouteEnv}>().onError(rethrowRouteError);
    const error = (code: string, message: string, status: 400 | 403 | 404 | 409 | 413 | 415 | 500) => Response.json({error: {code, message}}, {status});

    app.post("/external-chats/attachments/:scope", async (c) => {
        if (crossSite(c.req.raw)) return error("cross-site", "不接受跨站上传。", 403);
        const scope = c.req.param("scope");
        let stagingScope: string;
        if (DRAFT_SCOPE_REGEX.test(scope)) {
            stagingScope = scope;
        } else if (CHAT_ID_REGEX.test(scope)) {
            const check = canUploadToChat(scope);
            if (check === "not-found") return error("unknown-chat", "这场外部对话不存在。", 404);
            if (check === "archived") return error("archived", "这场外部对话已归档。", 409);
            // 已有对话的新一轮未发草稿同样先落进 `.staging/draft-<uuid>`，避免弃稿或移除附件时污染永久 `media/` 目录。
            stagingScope = `draft-${scope.slice("chat-".length)}`;
        } else {
            return error("invalid-scope", "附件作用域无效。", 400);
        }
        const bytes = await readLimited(c.req.raw);
        if (bytes === "too-large") {
            return error("too-large", `单张图片不能超过 ${String(ATTACHMENT_LIMIT_BYTES / 1024 / 1024)} MB。`, 413);
        }
        const saved = await saveImageBytes(scopeDirectory(chatsRoot, "draft", stagingScope), bytes);
        if (!saved.ok) {
            switch (saved.code) {
                case "too-large": return error("too-large", `单张图片不能超过 ${String(ATTACHMENT_LIMIT_BYTES / 1024 / 1024)} MB。`, 413);
                case "unsupported-image": return error("unsupported-image", "只支持 PNG、JPEG、GIF、WebP 图片。", 415);
                case "invalid-image": return error("invalid-image", "图片已损坏或尺寸超出限制。", 400);
                case "write-failed": return error("write-failed", "保存图片附件失败。", 500);
            }
        }
        return Response.json({
            uri: mediaUri(stagingScope, saved.file),
            kind: "image",
            name: decodeName(c.req.header("x-attachment-name") ?? null) ?? saved.file,
            mime: saved.mime,
            bytes: saved.bytes,
            width: saved.width,
            height: saved.height,
        });
    });

    app.on(["GET", "HEAD"], "/external-chats/media/:scope/:file", async (c) => {
        if (crossSite(c.req.raw)) return error("cross-site", "不接受跨站读取。", 403);
        const scope = c.req.param("scope");
        const file = c.req.param("file");
        if (!FILE_NAME_REGEX.test(file)) return error("invalid-name", "图片地址无效。", 400);
        let kind: "draft" | "chat";
        if (DRAFT_SCOPE_REGEX.test(scope)) kind = "draft";
        else if (CHAT_ID_REGEX.test(scope) && hasChat(scope)) kind = "chat";
        else return error("not-found", "这张图片不在了。", 404);

        const bytes = await readFile(join(scopeDirectory(chatsRoot, kind, scope), file)).catch(() => null);
        if (bytes === null) return error("not-found", "这张图片不在了。", 404);
        const ext = file.slice(file.lastIndexOf(".") + 1);
        const etag = `"${file.slice(0, 64)}"`;
        if (c.req.header("if-none-match") === etag) {
            return new Response(null, {status: 304, headers: {...SAFE_HEADERS, ETag: etag}});
        }
        return new Response(c.req.method === "HEAD" ? null : bytes, {
            headers: {
                ...SAFE_HEADERS,
                "Content-Type": MIME_OF_EXT[ext] ?? "application/octet-stream",
                "Content-Length": String(bytes.byteLength),
                ETag: etag,
                "Cache-Control": "private, immutable, max-age=31536000",
            },
        });
    });

    app.delete("/external-chats/attachments/:scope/:file", async (c) => {
        if (crossSite(c.req.raw)) return error("cross-site", "不接受跨站删除。", 403);
        const scope = c.req.param("scope");
        const file = c.req.param("file");
        if (!DRAFT_SCOPE_REGEX.test(scope) || !FILE_NAME_REGEX.test(file)) {
            return error("invalid-target", "只能清理未发送的草稿暂存图。", 400);
        }
        const dir = scopeDirectory(chatsRoot, "draft", scope);
        await rm(join(dir, file), {force: true}).catch(() => undefined);
        await rmdir(dir).catch(() => undefined);
        return Response.json({ok: true});
    });

    return app;
}

export interface PreparedUserTurnMedia {
    readonly storedText: string;
    readonly storedAttachments: readonly ChatImageAttachment[];
    readonly parts: readonly TurnInputPart[];
    readonly titleText: string;
    readonly cleanupStaging: () => Promise<void>;
}

/**
 * 核对用户这一轮的文字与图片：
 * - 解析 `PromptEditor` 写进文字里的 `![image #N](extchat-media://...)` 与显式传入的 `attachments`；
 * - 将 `draft-*` 暂存图片复制进 `<chatId>/media/` 并把存储文字里的 URI 改写为 `extchat-media://<chatId>/...`；
 * - 按文字与图片在输入中的先后顺序切出 `TurnInputPart[]`，供 Codex（`localImage`）与 Antigravity ACP（base64 `image`）发送；
 * - 返回 `cleanupStaging()`，由调用方在 `events.jsonl` 与 `header.json` 落盘成功后再清理暂存，落盘失败重试时不丢暂存文件。
 */
export async function prepareUserTurnMedia(
    chatsRoot: string,
    chatId: string,
    rawText: string,
    inputAttachments: readonly ChatImageAttachment[] | undefined,
): Promise<{readonly ok: true; readonly value: PreparedUserTurnMedia} | {readonly ok: false; readonly code: "invalid-attachment" | "write-failed"}> {
    const providedByUri = new Map((inputAttachments ?? []).map((item) => [item.uri, item]));
    const inlineLinks = findPromptLinks(rawText).filter((link) => link.image && link.destination.startsWith(`${EXTERNAL_MEDIA_SCHEME}://`));

    for (const item of inputAttachments ?? []) {
        if (parseMediaUri(item.uri) === null) return {ok: false, code: "invalid-attachment"};
    }
    for (const link of inlineLinks) {
        if (parseMediaUri(link.destination) === null) return {ok: false, code: "invalid-attachment"};
    }

    const inlineUriSet = new Set(inlineLinks.map((link) => link.destination));
    const extraAttachments = (inputAttachments ?? []).filter((item) => !inlineUriSet.has(item.uri));
    const totalImages = inlineLinks.length + extraAttachments.length;
    if (totalImages > CHAT_IMAGE_LIMIT) return {ok: false, code: "invalid-attachment"};
    if (totalImages === 0 && rawText.trim() === "") return {ok: false, code: "invalid-attachment"};

    interface VerifiedMedia {
        readonly committedUri: string;
        readonly committedPath: string;
        readonly mime: string;
        readonly bytes: number;
        readonly width?: number;
        readonly height?: number;
        readonly name?: string;
    }

    const verifiedByOriginalUri = new Map<string, VerifiedMedia>();
    const stagedFilesToClean: Array<{readonly dir: string; readonly filePath: string}> = [];
    const targetMediaDir = scopeDirectory(chatsRoot, "chat", chatId);

    const verifyOne = async (originalUri: string): Promise<"ok" | "invalid-attachment" | "write-failed"> => {
        if (verifiedByOriginalUri.has(originalUri)) return "ok";
        const parsed = parseMediaUri(originalUri);
        if (parsed === null) return "invalid-attachment";
        // 不允许跨对话引用别的对话目录里的私有图片。
        if (parsed.kind === "chat" && parsed.scope !== chatId) return "invalid-attachment";
        const sourceDir = scopeDirectory(chatsRoot, parsed.kind, parsed.scope);
        const sourcePath = join(sourceDir, parsed.file);
        const bytes = await readFile(sourcePath).catch(() => null);
        if (bytes === null || bytes.byteLength === 0 || bytes.byteLength > ATTACHMENT_LIMIT_BYTES) return "invalid-attachment";
        const format = imageFormat(bytes);
        if (format === null) return "invalid-attachment";
        const actualHash = createHash("sha256").update(bytes).digest("hex");
        if (!parsed.file.startsWith(`${actualHash}.`)) return "invalid-attachment";
        const dimensions = await inspectValidImage(bytes);
        if (dimensions === null) return "invalid-attachment";
        const {width, height} = dimensions;
        const committedPath = join(targetMediaDir, parsed.file);
        if (parsed.kind === "draft") {
            try {
                await mkdir(targetMediaDir, {recursive: true});
                const exists = await stat(committedPath).then((info) => info.isFile(), () => false);
                if (!exists) {
                    const temp = join(targetMediaDir, `${parsed.file}.${crypto.randomUUID()}.tmp`);
                    await copyFile(sourcePath, temp);
                    await rename(temp, committedPath);
                }
            } catch {
                return "write-failed";
            }
            stagedFilesToClean.push({dir: sourceDir, filePath: sourcePath});
        }
        const hint = providedByUri.get(originalUri);
        verifiedByOriginalUri.set(originalUri, {
            committedUri: mediaUri(chatId, parsed.file),
            committedPath,
            mime: `image/${format}`,
            bytes: bytes.byteLength,
            width: width ?? hint?.width,
            height: height ?? hint?.height,
            ...(hint?.name === undefined ? {} : {name: hint.name}),
        });
        return "ok";
    };

    for (const uri of [...inlineUriSet, ...extraAttachments.map((item) => item.uri)]) {
        const checked = await verifyOne(uri);
        if (checked !== "ok") return {ok: false, code: checked};
    }

    // 从前往后拼接存储正文、更新后的内联区间和发送给引擎的有序输入段，避免改写 draft URI 长度后偏移错位。
    let storedText = "";
    const parts: TurnInputPart[] = [];
    const storedAttachments: ChatImageAttachment[] = [];
    let proseOnly = "";
    let cursor = 0;

    const pushTextPart = (segment: string): void => {
        if (segment === "") return;
        proseOnly += segment;
        if (segment.trim() === "") return;
        const last = parts.at(-1);
        if (last?.kind === "text") parts[parts.length - 1] = {kind: "text", text: `${last.text}${segment}`};
        else parts.push({kind: "text", text: segment});
    };

    for (let index = 0; index < inlineLinks.length; index += 1) {
        const link = inlineLinks[index]!;
        if (link.start < cursor) continue;
        const before = rawText.slice(cursor, link.start);
        storedText += before;
        pushTextPart(before);

        const media = verifiedByOriginalUri.get(link.destination)!;
        const labelMatch = /^!\[([^\]]*)\]/u.exec(rawText.slice(link.start, link.end));
        const label = labelMatch?.[1]?.trim() || `image #${String(index + 1)}`;
        const token = writeInlineLink(label, media.committedUri, true);
        const from = storedText.length;
        storedText += token;
        const to = storedText.length;

        storedAttachments.push({
            uri: media.committedUri,
            ...(media.name === undefined ? {} : {name: media.name}),
            mime: media.mime,
            bytes: media.bytes,
            ...(media.width === undefined ? {} : {width: media.width}),
            ...(media.height === undefined ? {} : {height: media.height}),
            from,
            to,
        });
        parts.push({
            kind: "image",
            uri: media.committedUri,
            path: media.committedPath,
            mime: media.mime,
            bytes: media.bytes,
            ...(media.width === undefined ? {} : {width: media.width}),
            ...(media.height === undefined ? {} : {height: media.height}),
            ...(media.name === undefined ? {} : {name: media.name}),
        });
        cursor = link.end;
    }

    const tail = rawText.slice(cursor);
    storedText += tail;
    pushTextPart(tail);

    // 编程调用只传了 `attachments` 而未把链接写进 `text` 时，按顺序补写标准标签，使历史气泡与编辑器写法完全统一。
    let nextImageNumber = inlineLinks.length + 1;
    for (const extra of extraAttachments) {
        const media = verifiedByOriginalUri.get(extra.uri)!;
        if (storedText !== "" && !storedText.endsWith("\n") && !storedText.endsWith(" ")) storedText += "\n";
        const token = writeInlineLink(`image #${String(nextImageNumber)}`, media.committedUri, true);
        nextImageNumber += 1;
        const from = storedText.length;
        storedText += token;
        const to = storedText.length;
        storedAttachments.push({
            uri: media.committedUri,
            ...(extra.name ?? media.name ? {name: extra.name ?? media.name} : {}),
            mime: media.mime,
            bytes: media.bytes,
            ...(media.width === undefined ? {} : {width: media.width}),
            ...(media.height === undefined ? {} : {height: media.height}),
            from,
            to,
        });
        parts.push({
            kind: "image",
            uri: media.committedUri,
            path: media.committedPath,
            mime: media.mime,
            bytes: media.bytes,
            ...(media.width === undefined ? {} : {width: media.width}),
            ...(media.height === undefined ? {} : {height: media.height}),
            ...(extra.name ?? media.name ? {name: extra.name ?? media.name} : {}),
        });
    }

    const firstAttachmentName = storedAttachments[0]?.name?.trim() ?? "";
    const titleText = proseOnly.trim() !== "" ? proseOnly : firstAttachmentName !== "" ? firstAttachmentName : "图片";

    return {
        ok: true,
        value: {
            storedText,
            storedAttachments,
            parts,
            titleText,
            cleanupStaging: async () => {
                const dirs = new Set<string>();
                for (const {dir, filePath} of stagedFilesToClean) {
                    dirs.add(dir);
                    await rm(filePath, {force: true}).catch(() => undefined);
                }
                for (const dir of dirs) {
                    await rmdir(dir).catch(() => undefined);
                }
            },
        },
    };
}

/** 将 MCP 工具（如 `read`）或引擎工具块交回的图片字节拍成当前对话的受控快照，绝不在 `events.jsonl` 里塞原始 base64。 */
export async function snapshotToolImages(
    chatsRoot: string,
    chatId: string,
    images: readonly (ToolImage & {readonly name?: string})[],
): Promise<readonly ChatToolImage[]> {
    if (images.length === 0) return [];
    const targetDir = scopeDirectory(chatsRoot, "chat", chatId);
    const savedList: ChatToolImage[] = [];
    for (const item of images.slice(0, CHAT_IMAGE_LIMIT)) {
        if (typeof item.data !== "string" || item.data === "" || item.data.length > MAX_TOOL_IMAGE_BASE64_CHARS) continue;
        let bytes: Buffer;
        try {
            bytes = Buffer.from(item.data, "base64");
        } catch {
            continue;
        }
        const saved = await saveImageBytes(targetDir, bytes);
        if (!saved.ok) continue;
        savedList.push({
            uri: mediaUri(chatId, saved.file),
            mime: saved.mime,
            ...(item.name === undefined || item.name === "" ? {} : {name: item.name}),
        });
    }
    return savedList;
}

/** 对话媒体目录里的一张图片：原图字节，与能随工具结果给模型看的缩放版。不在了、读不懂为 null。 */
export async function readChatImage(chatsRoot: string, uri: string): Promise<{readonly file: string; readonly bytes: Uint8Array; readonly tool: ToolImage} | null> {
    const parsed = parseMediaUri(uri);
    if (parsed === null) return null;
    const path = join(scopeDirectory(chatsRoot, parsed.kind, parsed.scope), parsed.file);
    try {
        const [bytes, {data, mimeType}] = await Promise.all([readFile(path), readPreparedPromptImage(path)]);
        return {file: parsed.file, bytes, tool: {data, mime: mimeType}};
    } catch {
        return null;
    }
}

/** 读取已存入对话媒体目录的图片并按模型上限归一化为纯 base64，供 Antigravity ACP `session/prompt` 发送。 */
export async function readPreparedPromptImage(path: string): Promise<{readonly data: string; readonly mimeType: string}> {
    const bytes = await readFile(path);
    const format = imageFormat(bytes);
    if (format === null) throw new Error("Attachment is not a supported image");
    if (await inspectValidImage(bytes) === null) throw new Error("Attachment image is corrupt or exceeds pixel limit");
    const prepared = await prepareImage(bytes, format);
    return {
        data: Buffer.from(prepared.data).toString("base64"),
        mimeType: prepared.mime,
    };
}
