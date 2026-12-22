import {imageMeta} from "image-meta";

/**
 * 答复的图片附件：开发者在评审板上贴的截图、参考图，随答复一起写进 `answers/attachments/<答复 id>/` 并入库。
 * 格式见 docs/file-formats.md 的“答复的图片附件”。
 *
 * 本模块只放纯函数与常量（类型白名单、魔数识别、文件名与存放路径的规则），前端也直接导入它做上传前的检查，
 * 所以不能加 `node:` 依赖。识别用 `image-meta` 读文件头，不信请求头与文件名：浏览器按扩展名给的类型，
 * 改了扩展名的 PNG 会自称 JPEG，按声明的类型存就会落成打不开的文件。
 */

/** 收哪几种图片，以及各自落盘的扩展名。不收 SVG：它能带脚本，产物来源会把它当页面回。 */
export const ATTACHMENT_TYPES = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif"} as const;
export type AttachmentMime = keyof typeof ATTACHMENT_TYPES;
/** 单张上限 10 MiB：够一张 4K 截图的 PNG，又不至于让一份答复把仓库撑大。 */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** 一份答复最多带几张。 */
export const MAX_ATTACHMENTS_PER_ANSWER = 20;
/** 原文件名只用于显示，超长截断。 */
export const MAX_ATTACHMENT_NAME_LENGTH = 120;

/**
 * 答复文件里的一条附件。`path` 相对产物目录（与发布记录的 `files` 同一个基准），由 nbdev 在锁内按答复 id 与序号生成，
 * 不来自用户输入；读取时按 `ATTACHMENT_PATH_PATTERN` 校验并要求目录名就是这份答复的 id，手改的文件指不到别处。
 * `questionId` 为 null 表示附在整份答复的备注上。
 */
export type AnswerAttachment = {
    path: string;
    questionId: string | null;
    name: string;
    mime: AttachmentMime;
    size: number;
    width: number | null;
    height: number | null;
};

export const ATTACHMENT_PATH_PATTERN = /^answers\/attachments\/([0-9]{8}T[0-9]{9}Z-[0-9a-f]{8})\/([1-9][0-9]{0,2})\.(png|jpg|webp|gif)$/u;

const TYPE_BY_META: Record<string, AttachmentMime> = {png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif"};

export type ImageProblem = "empty" | "too_large" | "unsupported_type";
export type InspectedImage = {mime: AttachmentMime; extension: string; width: number | null; height: number | null};

export function isAttachmentMime(value: unknown): value is AttachmentMime {
    return typeof value === "string" && Object.hasOwn(ATTACHMENT_TYPES, value);
}

/** 按文件头认出图片的种类与尺寸；不是白名单里的图片、空文件、超过上限的都给原因。 */
export function inspectImage(bytes: Uint8Array): InspectedImage | {problem: ImageProblem} {
    if (bytes.byteLength === 0) return {problem: "empty"};
    if (bytes.byteLength > MAX_ATTACHMENT_BYTES) return {problem: "too_large"};
    let meta;
    try {
        meta = imageMeta(bytes);
    } catch {
        // image-meta 认不出种类或文件头残缺时抛错：一律当成不收的类型。
        return {problem: "unsupported_type"};
    }
    const mime = meta.type === undefined ? undefined : TYPE_BY_META[meta.type];
    if (!mime) return {problem: "unsupported_type"};
    const dimension = (value: number | undefined) => (value !== undefined && Number.isInteger(value) && value > 0 ? value : null);
    return {mime, extension: ATTACHMENT_TYPES[mime], width: dimension(meta.width), height: dimension(meta.height)};
}

export function imageProblemText(problem: ImageProblem): string {
    if (problem === "empty") return "是空文件";
    if (problem === "too_large") return `超过 ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`;
    return "不是 PNG、JPEG、WebP 或 GIF 图片";
}

/**
 * 原文件名只留最后一段（剪贴板与拖拽给的可能带路径），去掉控制字符、收成一行并截断；空了用“图片 N”。
 * 它只用于显示，落盘的文件名另按序号生成，所以这里不必防路径穿越。
 */
export function attachmentName(raw: string, index: number): string {
    const base = (raw.split(/[/\\]/u).at(-1) ?? "").replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim();
    const name = [...base].slice(0, MAX_ATTACHMENT_NAME_LENGTH).join("");
    return name === "" ? `图片 ${index}` : name;
}

/** 第 `index` 张（从 1 起）落在哪里，相对产物目录。 */
export function attachmentPath(answerId: string, index: number, extension: string): string {
    return `answers/attachments/${answerId}/${index}.${extension}`;
}

/** 读回答复文件里的附件列表；形状不对时给原因（整份答复按读不出处理，与别的字段一致）。旧答复没有这个字段，读成空列表。 */
export function parseAttachments(value: unknown, answerId: string, isQuestionId: (id: string) => boolean): {attachments: AnswerAttachment[]} | {problem: string} {
    if (value === undefined) return {attachments: []};
    if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS_PER_ANSWER) return {problem: "attachments 不是数组或超过上限"};
    const attachments: AnswerAttachment[] = [];
    const seen = new Set<string>();
    for (const entry of value as unknown[]) {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return {problem: "attachments 的元素不是对象"};
        const item = entry as Record<string, unknown>;
        const match = typeof item.path === "string" ? ATTACHMENT_PATH_PATTERN.exec(item.path) : null;
        if (!match || match[1] !== answerId || seen.has(item.path as string)) return {problem: "attachments 的 path 不合规"};
        seen.add(item.path as string);
        if (item.questionId !== null && (typeof item.questionId !== "string" || !isQuestionId(item.questionId))) return {problem: "attachments 的 questionId 不合规"};
        if (typeof item.name !== "string" || !isAttachmentMime(item.mime) || ATTACHMENT_TYPES[item.mime] !== match[3]) return {problem: "attachments 的 name 或 mime 不合规"};
        const positive = (size: unknown) => typeof size === "number" && Number.isInteger(size) && size > 0;
        if (!positive(item.size) || (item.width !== null && !positive(item.width)) || (item.height !== null && !positive(item.height))) return {problem: "attachments 的 size、width 或 height 不合规"};
        attachments.push({path: item.path as string, questionId: item.questionId as string | null, name: item.name, mime: item.mime, size: item.size as number, width: item.width as number | null, height: item.height as number | null});
    }
    return {attachments};
}
