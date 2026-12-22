import {lstat, readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {ARTIFACT_ID_PATTERN, MAX_ARTIFACT_ID_LENGTH} from "./artifacts.js";
import {ATTACHMENT_KEY_PATTERN, ATTACHMENT_TYPES, type AttachmentMime} from "./attachments.js";
import {systemErrorCode} from "./errors.js";
import {TASK_ID_PATTERN, WORK_ID_PATTERN} from "./ids.js";
import {AGENT_LOCAL_ROOT} from "./registry.js";

/**
 * 已提交答复的图片存在哪里：主工作区的 `.local/agent/answer-attachments/<Work>/<Task>/<产物>/<答复 id>/<序号>.<扩展名>`。
 *
 * 不进 Git：截图一张就有几百 KB 到几 MB，入库后仓库只增不减（开发者 2026-12-22 定，事项 #86）。代价是图只在提交答复的那台机器上有，
 * 答复文件里仍记着文件名、种类与大小，别处读到时按“本地附件不存在”显示。
 * 不放 `run/` 下：那里是用完可清的运行时数据，草稿暂存满 7 天就删；这里的图没有别的副本，nbdev 从不清理。
 */
export const ANSWER_ATTACHMENTS_ROOT = `${AGENT_LOCAL_ROOT}/answer-attachments`;

export type AttachmentOwner = {workId: string; taskId: string; artifactId: string};

/** 相对主工作区根的路径；`owner` 与 `key` 要已经校验过（写入由 nbdev 生成，读答复时由 `parseAttachments` 校验）。 */
export function attachmentLocalPath(owner: AttachmentOwner, key: string): string {
    return `${ANSWER_ATTACHMENTS_ROOT}/${owner.workId}/${owner.taskId}/${owner.artifactId}/${key}`;
}

/** 是不是一个在的普通文件；符号链接不算，免得把别处的文件当图片交出去。 */
export async function attachmentExists(absolutePath: string): Promise<boolean> {
    try {
        return (await lstat(absolutePath)).isFile();
    } catch (error) {
        if (systemErrorCode(error) === "ENOENT" || systemErrorCode(error) === "ENOTDIR") return false;
        throw error;
    }
}

/** 按请求里的各段读一张图；任何一段不合格式、或这台机器上没有，都给 null。 */
export async function readAnswerAttachment(mainRoot: string, owner: AttachmentOwner, key: string): Promise<{bytes: Uint8Array<ArrayBuffer>; mime: AttachmentMime} | null> {
    const extension = ATTACHMENT_KEY_PATTERN.exec(key)?.[3];
    const mime = (Object.keys(ATTACHMENT_TYPES) as AttachmentMime[]).find((type) => ATTACHMENT_TYPES[type] === extension);
    const ownerOk = WORK_ID_PATTERN.test(owner.workId) && TASK_ID_PATTERN.test(owner.taskId)
        && ARTIFACT_ID_PATTERN.test(owner.artifactId) && owner.artifactId.length <= MAX_ARTIFACT_ID_LENGTH;
    if (!mime || !ownerOk) return null;
    const path = resolve(mainRoot, attachmentLocalPath(owner, key));
    if (!await attachmentExists(path)) return null;
    return {bytes: new Uint8Array(await readFile(path)), mime};
}
