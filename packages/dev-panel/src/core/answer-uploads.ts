import {randomBytes} from "node:crypto";
import {mkdir, readdir, readFile, rename, rm, stat, writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {inspectImage, imageProblemText, attachmentName, type AttachmentMime} from "./attachments.js";
import {NbdevError, systemErrorCode} from "./errors.js";
import {agentPaths} from "./lock.js";

/**
 * 面板上贴进答复草稿、还没提交的图片（运行时数据，不入库；提交后的图另存在 answer-attachments.ts 的目录里，不受这里的清理影响）：`.local/agent/run/answer-uploads/<uploadId>.{bin,json}`。
 *
 * 为什么先暂存、提交时再落位：贴图的那一刻就要有缩略图、能当场报“不是图片”“太大”；草稿存在浏览器里，离开页面、
 * 面板重启后回来还在，草稿里只记 `uploadId`，图也得活过这些。提交答复时面板按 `uploadId` 取出原图交给 `submitAnswer`，
 * 在写事务里按文件头重新认一遍再落位（暂存区在 `.local/` 下，不可信），成功后删掉暂存。
 * 没提交的暂存过 7 天清掉：每次暂存新图时顺带扫一遍，不另起定时器。
 */

export const ANSWER_UPLOAD_SCHEMA = "nbdev.answer-upload/v1";
export const UPLOAD_ID_PATTERN = /^[0-9a-f]{32}$/u;
export const UPLOAD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type UploadMeta = {
    schema: typeof ANSWER_UPLOAD_SCHEMA;
    uploadId: string;
    name: string;
    mime: AttachmentMime;
    size: number;
    width: number | null;
    height: number | null;
    createdAt: string;
};

export function uploadsDir(mainRoot: string): string {
    return resolve(agentPaths(mainRoot).agentRoot, "run", "answer-uploads");
}

function filesOf(mainRoot: string, uploadId: string): {bytes: string; meta: string} {
    const dir = uploadsDir(mainRoot);
    return {bytes: resolve(dir, `${uploadId}.bin`), meta: resolve(dir, `${uploadId}.json`)};
}

/** 先写同目录的临时文件再改名：读的一方要么看不到，要么看到完整的文件。 */
async function writeAtomic(path: string, content: string | Uint8Array): Promise<void> {
    const temporary = `${path}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
    await writeFile(temporary, content, {flag: "wx"});
    await rename(temporary, path);
}

/** 认图、落盘，返回描述。认不出的报 `invalid_attachment`（`details.reason` 是 `ImageProblem`）。 */
export async function stageUpload(mainRoot: string, input: {bytes: Uint8Array; name: string; now?: Date}): Promise<UploadMeta> {
    const inspected = inspectImage(input.bytes);
    const name = attachmentName(input.name, 1);
    if ("problem" in inspected) {
        throw new NbdevError("invalid_attachment", `${name}${imageProblemText(inspected.problem)}`, {details: {name, reason: inspected.problem}});
    }
    const now = input.now ?? new Date();
    const dir = uploadsDir(mainRoot);
    await mkdir(dir, {recursive: true});
    await sweepUploads(mainRoot, now);
    const uploadId = randomBytes(16).toString("hex");
    const meta: UploadMeta = {schema: ANSWER_UPLOAD_SCHEMA, uploadId, name, mime: inspected.mime, size: input.bytes.byteLength, width: inspected.width, height: inspected.height, createdAt: now.toISOString()};
    const files = filesOf(mainRoot, uploadId);
    // 先写图再写描述：读取以描述为准，描述在、图一定在。
    await writeAtomic(files.bytes, input.bytes);
    await writeAtomic(files.meta, `${JSON.stringify(meta, null, 4)}\n`);
    return meta;
}

/** 按 id 读回；id 不合格式、文件不在或描述读不出都当没有（null）。 */
export async function readUpload(mainRoot: string, uploadId: string): Promise<{meta: UploadMeta; bytes: Uint8Array<ArrayBuffer>} | null> {
    if (!UPLOAD_ID_PATTERN.test(uploadId)) return null;
    const files = filesOf(mainRoot, uploadId);
    let meta: UploadMeta;
    try {
        const parsed = JSON.parse(await readFile(files.meta, "utf8")) as Partial<UploadMeta>;
        if (parsed.schema !== ANSWER_UPLOAD_SCHEMA || parsed.uploadId !== uploadId) return null;
        meta = parsed as UploadMeta;
    } catch (error) {
        if (systemErrorCode(error) === "ENOENT" || error instanceof SyntaxError) return null;
        throw error;
    }
    try {
        return {meta, bytes: new Uint8Array(await readFile(files.bytes))};
    } catch (error) {
        if (systemErrorCode(error) === "ENOENT") return null;
        throw error;
    }
}

/** 读回一批，缺了哪张报 `upload_not_found`（`details.uploadId`）：草稿里的图过期被清掉了，要重新贴。 */
export async function requireUploads(mainRoot: string, uploadIds: readonly string[]): Promise<Array<{meta: UploadMeta; bytes: Uint8Array}>> {
    const found = [];
    for (const uploadId of uploadIds) {
        const upload = await readUpload(mainRoot, uploadId);
        if (!upload) throw new NbdevError("upload_not_found", "有一张图片已经不在面板的暂存里（超过 7 天没提交会被清掉）；删掉它重新贴", {details: {uploadId}});
        found.push(upload);
    }
    return found;
}

/** 提交成功后删掉暂存；删不掉不影响已写下的答复，留给过期清理。 */
export async function removeUploads(mainRoot: string, uploadIds: readonly string[]): Promise<void> {
    for (const uploadId of uploadIds) {
        if (!UPLOAD_ID_PATTERN.test(uploadId)) continue;
        const files = filesOf(mainRoot, uploadId);
        await rm(files.meta, {force: true});
        await rm(files.bytes, {force: true});
    }
}

/** 暂存写到一半的文件（临时文件、还没有描述的图）多久以后算崩溃残留；远大于一次写入的耗时，不会删掉正在写的。 */
const ORPHAN_AGE_MS = 60 * 60 * 1000;

/** 清掉超过 7 天的暂存（按描述里的 `createdAt`），以及超过一小时的临时文件与没有描述的图（崩溃残留）。 */
export async function sweepUploads(mainRoot: string, now: Date): Promise<string[]> {
    const dir = uploadsDir(mainRoot);
    let names: string[];
    try {
        names = await readdir(dir);
    } catch (error) {
        if (systemErrorCode(error) === "ENOENT") return [];
        throw error;
    }
    const removed: string[] = [];
    const cutoff = now.getTime() - UPLOAD_TTL_MS;
    const present = new Set(names);
    for (const name of names) {
        const id = name.slice(0, 32);
        if (!UPLOAD_ID_PATTERN.test(id)) continue;
        if (name === `${id}.json`) {
            const upload = await readUpload(mainRoot, id);
            const createdAt = upload ? Date.parse(upload.meta.createdAt) : Number.NaN;
            if (!upload || !(createdAt >= cutoff)) {
                await removeUploads(mainRoot, [id]);
                removed.push(id);
            }
            continue;
        }
        const orphan = name.includes(".tmp-") || (name === `${id}.bin` && !present.has(`${id}.json`));
        if (!orphan) continue;
        const modified = await stat(resolve(dir, name)).then((stats) => stats.mtimeMs, (error: unknown) => {
            if (systemErrorCode(error) === "ENOENT") return null;
            throw error;
        });
        if (modified !== null && modified < now.getTime() - ORPHAN_AGE_MS) await rm(resolve(dir, name), {force: true});
    }
    return removed;
}
