/**
 * 作品导出下载流客户端与文件大小格式化（docs/specs/export/export.md 输出 11）。
 *
 * 注意：本模块被 `web/plugin.ts` 引用，也在后端 `tsc` 检查范围内，因此浏览器 DOM 触发保存的部分只访问运行时全局对象，
 * 或由组件/宿主在浏览器上下文中调用，不暴露依赖 DOM lib 的公开签名。
 */

import {EXPORT_DOWNLOAD_PATH, sanitizeExportFileName} from "../shared/contracts";
import type {ExportDownloadRequest} from "../shared/contracts";

export type ExportDownloadOutcome =
    | {readonly ok: true; readonly fileName: string; readonly mime: string; readonly bytes: Uint8Array}
    | {readonly ok: false; readonly code: string; readonly detail: string};

export type ExportDownloadTransport = (
    request: ExportDownloadRequest,
    options?: {readonly onProgress?: (loadedBytes: number) => void; readonly signal?: AbortSignal},
) => Promise<ExportDownloadOutcome>;

export type ExportFileSaver = (artifact: {readonly fileName: string; readonly mime: string; readonly bytes: Uint8Array}) => void;

/** 人类可读的字节尺寸（B / KB / MB）。 */
export function formatExportBytes(bytes: number): string {
    const safe = Number.isFinite(bytes) && bytes > 0 ? Math.floor(bytes) : 0;
    if (safe < 1024) return `${String(safe)} B`;
    if (safe < 1024 * 1024) {
        const kb = safe / 1024;
        return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
    }
    const mb = safe / (1024 * 1024);
    return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
}

function decodePercentComponent(encoded: string): string | null {
    try {
        return decodeURIComponent(encoded);
    } catch {
        return null;
    }
}

/** 从响应头（优先 `X-Export-Filename`，其次 RFC 5987 `Content-Disposition`）提取安全下载文件名。 */
export function parseDownloadFileName(headers: Pick<Headers, "get">, fallbackExtension: string, fallbackStem = "book"): string {
    const fallback = sanitizeExportFileName(`${fallbackStem}.${fallbackExtension}`, fallbackExtension);
    const direct = headers.get("x-export-filename");
    if (direct !== null && direct.trim() !== "") {
        const decoded = decodePercentComponent(direct.trim());
        if (decoded !== null && decoded.trim() !== "") {
            return sanitizeExportFileName(decoded, fallbackExtension);
        }
    }
    const disposition = headers.get("content-disposition");
    if (disposition !== null) {
        const starMatch = /filename\*\s*=\s*UTF-8''([^;\s]+)/iu.exec(disposition);
        if (starMatch?.[1] !== undefined) {
            const decoded = decodePercentComponent(starMatch[1]);
            if (decoded !== null && decoded.trim() !== "") {
                return sanitizeExportFileName(decoded, fallbackExtension);
            }
        }
        const plainMatch = /filename\s*=\s*"([^"]+)"/iu.exec(disposition);
        if (plainMatch?.[1] !== undefined && plainMatch[1].trim() !== "") {
            return sanitizeExportFileName(plainMatch[1], fallbackExtension);
        }
    }
    return fallback;
}

async function readStreamBytes(
    response: Response,
    onProgress?: (loadedBytes: number) => void,
): Promise<Uint8Array> {
    if (response.body === null) {
        const buffer = new Uint8Array(await response.arrayBuffer());
        onProgress?.(buffer.byteLength);
        return buffer;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const step = await reader.read();
        if (step.done) break;
        chunks.push(step.value);
        total += step.value.byteLength;
        onProgress?.(total);
    }
    if (chunks.length === 1) return chunks[0]!;
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}

/** 经同源 HTTP 流请求导出产物字节。 */
export const fetchExportDownload: ExportDownloadTransport = async (request, options) => {
    let response: Response;
    try {
        response = await fetch(EXPORT_DOWNLOAD_PATH, {
            method: "POST",
            headers: {"content-type": "application/json"},
            body: JSON.stringify(request),
            ...(options?.signal === undefined ? {} : {signal: options.signal}),
        });
    } catch (error) {
        return {ok: false, code: "network", detail: error instanceof Error ? error.message : String(error)};
    }

    if (!response.ok) {
        const payload = await response.json().catch(() => null) as {
            readonly code?: string;
            readonly detail?: string;
            readonly error?: {readonly code?: string; readonly message?: string};
        } | null;
        return {
            ok: false,
            code: payload?.code ?? payload?.error?.code ?? "format-failed",
            detail: payload?.detail ?? payload?.error?.message ?? response.statusText,
        };
    }

    try {
        const bytes = await readStreamBytes(response, options?.onProgress);
        const mime = response.headers.get("content-type") ?? "application/octet-stream";
        const fileName = parseDownloadFileName(response.headers, "bin");
        return {ok: true, fileName, mime, bytes};
    } catch (error) {
        return {ok: false, code: "network", detail: error instanceof Error ? error.message : String(error)};
    }
};

/** 触发标准浏览器 Blob 下载保存并延迟回收 Object URL。 */
export const browserSaveExportFile: ExportFileSaver = ({fileName, mime, bytes}) => {
    const doc = (globalThis as {readonly document?: {createElement(tag: string): {href: string; download: string; style: {display: string}; click(): void; remove(): void}; readonly body?: {appendChild(node: unknown): void}}}).document;
    if (doc === undefined) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], {type: mime});
    const url = URL.createObjectURL(blob);
    const anchor = doc.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.style.display = "none";
    doc.body?.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
};
