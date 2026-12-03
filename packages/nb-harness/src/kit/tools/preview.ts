/**
 * 审批预览（docs/specs/agent/builtin-tools.md 输出 26）：用户批准之前看这次调用会改出什么。只读：按当前磁盘试算，不写盘、不激活
 * 任何提供方（工具是懒包装，审批前建实现会提前激活），也不写日志（预览加上参数会把事件撑过内联上限）。
 *
 * 一批审批是一起问的、还没执行：同一个文件前面还有别的调用时，按当前磁盘算的可能算不出来（行锚对不上），得 `failed`。
 * 算出来的也可能和实际执行不同，以实际执行为准。
 */

import {shown} from "../files/index.js";
import type {SessionFiles} from "../files/index.js";
import type {FilePreview} from "../shapes.js";
import {previewEdit} from "./edit.js";
import type {SessionEditStores} from "./snapshot.js";

/** 单个文件超过它不预览：diff 在浏览器主线程上算，通道也要分段。 */
export const PREVIEW_FILE_BYTES = 256 * 1024;

/** 试算哪种写法：`write` 整份写，另两种是 `edit` 的行锚与替换。宿主按自己的工具 id 选。 */
export type PreviewKind = "write" | "hashline" | "replace";

type PreviewFile = FilePreview["files"][number];

/** 改前的内容按文字解；解不了（图片这类）得 `failed`，`write` 覆盖它时用户也该知道这不是文字。`address` 是给用户看的写法。 */
function fileEntry(address: string, before: Uint8Array, after: string): PreviewFile {
    const bytes = Math.max(before.byteLength, Buffer.byteLength(after));
    if (bytes > PREVIEW_FILE_BYTES) return {address, kind: "too-large", bytes};
    try {
        return {address, kind: "diff", before: new TextDecoder("utf-8", {fatal: true}).decode(before), after};
    } catch {
        return {address, kind: "failed", code: "not-text"};
    }
}

export async function previewChanges(kind: PreviewKind, args: Readonly<Record<string, unknown>>, files: SessionFiles, stores: SessionEditStores, sessionId: string, signal: AbortSignal): Promise<FilePreview> {
    if (kind === "write") return {files: [await previewWrite(args, files, signal)]};
    const held = stores.acquire(sessionId);
    try {
        // 试算与读原文件按全局地址（引擎按它对账）；组装预览时才换成会话写法（docs/specs/agent/builtin-tools.md 输出 1）。
        const {written, tooLarge, failure} = await previewEdit(kind, args, files, held.store, PREVIEW_FILE_BYTES, signal);
        const entries: PreviewFile[] = [...tooLarge].map(([address, bytes]) => ({address: shown(files, address), kind: "too-large", bytes}));
        for (const [address, after] of written) {
            const read = await files.read(address, {signal});
            entries.push(read.ok ? fileEntry(shown(files, address), read.value.bytes, after) : {address: shown(files, address), kind: "failed", code: read.code});
        }
        for (const address of failure?.targets ?? []) entries.push({address: shown(files, address), kind: "failed", code: failure!.code});
        return {files: entries};
    } finally {
        held.release();
    }
}

async function previewWrite(args: Readonly<Record<string, unknown>>, files: SessionFiles, signal: AbortSignal): Promise<PreviewFile> {
    const path = args.path as string;
    const expanded = files.expand(path);
    if (!expanded.ok) return {address: path, kind: "failed", code: expanded.code};
    const read = await files.read(expanded.address, {signal});
    const display = shown(files, expanded.address);
    if (read.ok) return fileEntry(display, read.value.bytes, args.content as string);
    return read.code === "not-found" ? fileEntry(display, new Uint8Array(), args.content as string) : {address: display, kind: "failed", code: read.code};
}
