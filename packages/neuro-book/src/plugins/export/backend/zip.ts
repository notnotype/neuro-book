/**
 * 纯 TypeScript 无损 ZIP 打包器（docs/specs/export/export.md 输出 5、6、7）。
 *
 * 为什么单独封装而不直接对整个 EPUB 调用 `fflate.zipSync`：
 * EPUB OCF 3.3 要求归档第 1 个条目必须是 `mimetype`，采用 Store（方法 0）无压缩，不使用数据描述符（标志位 bit 3 为 0），
 * 且本地文件头的 Extra Field 长度必须为 0，从而保证归档偏移 30..38 字节精确为 `"mimetype"`、偏移 38..58 字节精确为
 * `"application/epub+zip"`。本模块对每个条目的顺序、压缩方法、UTF-8 文件名标志（`0x0800`）与零扩展头做确定性写出，
 * 同时服务于 EPUB 3 与 Markdown / TXT 分章 `.zip` 归档。
 */

import {crc32, deflateRawSync} from "node:zlib";

export interface ZipEntryInput {
    /** 归档内以 `/` 分隔的相对路径，不含前导 `/`。 */
    readonly path: string;
    readonly data: Uint8Array | string;
    /** 压缩方式：`store`（方法 0，无压缩）或 `deflate`（方法 8，默认）。 */
    readonly compression?: "store" | "deflate";
}

export interface PackZipOptions {
    /** 写入条目头的修改时间；缺省取固定时间 2026-01-01T00:00:00Z 以保证同输入产出确定性字节。 */
    readonly mtime?: Date;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const VERSION_NEEDED = 20;
const VERSION_MADE_BY = 20;
const FLAG_UTF8 = 0x0800;

const encoder = new TextEncoder();

function hasNonAscii(text: string): boolean {
    for (let i = 0; i < text.length; i += 1) {
        if (text.charCodeAt(i) > 0x7f) return true;
    }
    return false;
}

/** 转成 MS-DOS 日期与时间（按 UTC 分量计算，使输出不随机器本地时区漂移）。 */
function dosDateTime(date: Date): {readonly dosTime: number; readonly dosDate: number} {
    const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const hours = date.getUTCHours();
    const minutes = date.getUTCMinutes();
    const seconds = Math.floor(date.getUTCSeconds() / 2);
    return {
        dosTime: (hours << 11) | (minutes << 5) | seconds,
        dosDate: ((year - 1980) << 9) | (month << 5) | day,
    };
}

function normalizeZipPath(raw: string): string {
    const normalized = raw.replaceAll("\\", "/").replace(/^\/+/u, "");
    if (normalized === "" || normalized.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) {
        throw new Error(`Invalid ZIP entry path: ${raw}`);
    }
    return normalized;
}

interface PreparedEntry {
    readonly nameBytes: Uint8Array;
    readonly flags: number;
    readonly method: number;
    readonly crc: number;
    readonly compressed: Uint8Array;
    readonly uncompressedSize: number;
    readonly localOffset: number;
}

export function packZip(entries: ReadonlyArray<ZipEntryInput>, options: PackZipOptions = {}): Uint8Array {
    if (entries.length > 0xffff) {
        throw new Error(`ZIP archive exceeds 65535 entries (${String(entries.length)})`);
    }
    const {dosTime, dosDate} = dosDateTime(options.mtime ?? new Date("2026-01-01T00:00:00Z"));
    const prepared: PreparedEntry[] = [];
    const seenPaths = new Set<string>();
    let offset = 0;

    for (const entry of entries) {
        const cleanPath = normalizeZipPath(entry.path);
        if (seenPaths.has(cleanPath)) {
            throw new Error(`Duplicate ZIP entry path: ${cleanPath}`);
        }
        seenPaths.add(cleanPath);

        const nameBytes = encoder.encode(cleanPath);
        if (nameBytes.byteLength > 0xffff) {
            throw new Error(`ZIP entry path exceeds 65535 bytes: ${cleanPath}`);
        }
        const rawBytes = typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
        if (rawBytes.byteLength > 0x7fffffff) {
            throw new Error(`ZIP entry exceeds 2 GiB non-ZIP64 limit: ${cleanPath}`);
        }
        const flags = hasNonAscii(cleanPath) ? FLAG_UTF8 : 0;
        const crc = crc32(rawBytes) >>> 0;
        const wantStore = entry.compression === "store" || rawBytes.byteLength === 0;
        let method = 0;
        let compressed = rawBytes;

        if (!wantStore) {
            const deflated = new Uint8Array(deflateRawSync(rawBytes, {level: 6}));
            if (deflated.byteLength < rawBytes.byteLength) {
                method = 8;
                compressed = deflated;
            }
        }

        prepared.push({
            nameBytes,
            flags,
            method,
            crc,
            compressed,
            uncompressedSize: rawBytes.byteLength,
            localOffset: offset,
        });

        offset += 30 + nameBytes.byteLength + compressed.byteLength;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const item of prepared) {
        centralSize += 46 + item.nameBytes.byteLength;
    }

    const totalSize = centralOffset + centralSize + 22;
    if (totalSize > 0x7fffffff) {
        throw new Error(`ZIP archive total size (${String(totalSize)}) exceeds 2 GiB non-ZIP64 limit`);
    }
    const output = new Uint8Array(totalSize);
    const view = new DataView(output.buffer);
    let cursor = 0;

    for (const item of prepared) {
        view.setUint32(cursor, SIG_LOCAL, true);
        view.setUint16(cursor + 4, VERSION_NEEDED, true);
        view.setUint16(cursor + 6, item.flags, true);
        view.setUint16(cursor + 8, item.method, true);
        view.setUint16(cursor + 10, dosTime, true);
        view.setUint16(cursor + 12, dosDate, true);
        view.setUint32(cursor + 14, item.crc, true);
        view.setUint32(cursor + 18, item.compressed.byteLength, true);
        view.setUint32(cursor + 22, item.uncompressedSize, true);
        view.setUint16(cursor + 26, item.nameBytes.byteLength, true);
        view.setUint16(cursor + 28, 0, true); // Extra field length = 0 (OCF 3.3 required for mimetype)
        output.set(item.nameBytes, cursor + 30);
        output.set(item.compressed, cursor + 30 + item.nameBytes.byteLength);
        cursor += 30 + item.nameBytes.byteLength + item.compressed.byteLength;
    }

    for (const item of prepared) {
        view.setUint32(cursor, SIG_CENTRAL, true);
        view.setUint16(cursor + 4, VERSION_MADE_BY, true);
        view.setUint16(cursor + 6, VERSION_NEEDED, true);
        view.setUint16(cursor + 8, item.flags, true);
        view.setUint16(cursor + 10, item.method, true);
        view.setUint16(cursor + 12, dosTime, true);
        view.setUint16(cursor + 14, dosDate, true);
        view.setUint32(cursor + 16, item.crc, true);
        view.setUint32(cursor + 20, item.compressed.byteLength, true);
        view.setUint32(cursor + 24, item.uncompressedSize, true);
        view.setUint16(cursor + 28, item.nameBytes.byteLength, true);
        view.setUint16(cursor + 30, 0, true); // Extra field length = 0
        view.setUint16(cursor + 32, 0, true); // File comment length = 0
        view.setUint16(cursor + 34, 0, true); // Disk number start = 0
        view.setUint16(cursor + 36, 0, true); // Internal file attributes
        view.setUint32(cursor + 38, 0, true); // External file attributes
        view.setUint32(cursor + 42, item.localOffset, true);
        output.set(item.nameBytes, cursor + 46);
        cursor += 46 + item.nameBytes.byteLength;
    }

    view.setUint32(cursor, SIG_EOCD, true);
    view.setUint16(cursor + 4, 0, true);
    view.setUint16(cursor + 6, 0, true);
    view.setUint16(cursor + 8, prepared.length, true);
    view.setUint16(cursor + 10, prepared.length, true);
    view.setUint32(cursor + 12, centralSize, true);
    view.setUint32(cursor + 16, centralOffset, true);
    view.setUint16(cursor + 20, 0, true);

    return output;
}
