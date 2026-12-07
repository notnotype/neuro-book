/**
 * 封面图片全结构安全校验（`site.novels` 输出 5、I17）：
 * 零外部原生库依赖，仅收 PNG / JPEG / WebP，拒绝 SVG、伪装扩展名、截断/损坏结构，
 * 校验分辨率 1..4096×1..4096（WebP VP8X 同时核对画布与内含实际帧尺寸）。
 */

import {NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract";

import {NovelsFailure} from "./errors";

export interface ValidatedCover {
    readonly mime: "image/png" | "image/jpeg" | "image/webp";
    readonly ext: "png" | "jpg" | "webp";
    readonly width: number;
    readonly height: number;
}

const MAX_DIM = NOVELS_LIMITS.coverMaxDimension;

function rejectCover(reason: string): never {
    throw new NovelsFailure("unsupported_media_type", reason);
}

function readU16BE(buf: Uint8Array, off: number): number {
    return (buf[off]! << 8) | buf[off + 1]!;
}

function readU16LE(buf: Uint8Array, off: number): number {
    return buf[off]! | (buf[off + 1]! << 8);
}

function readU24LE(buf: Uint8Array, off: number): number {
    return buf[off]! | (buf[off + 1]! << 8) | (buf[off + 2]! << 16);
}

function readU32BE(buf: Uint8Array, off: number): number {
    return ((buf[off]! << 24) | (buf[off + 1]! << 16) | (buf[off + 2]! << 8) | buf[off + 3]!) >>> 0;
}

function readU32LE(buf: Uint8Array, off: number): number {
    return (buf[off]! | (buf[off + 1]! << 8) | (buf[off + 2]! << 16) | (buf[off + 3]! << 24)) >>> 0;
}

function ascii4(buf: Uint8Array, off: number): string {
    return String.fromCharCode(buf[off]!, buf[off + 1]!, buf[off + 2]!, buf[off + 3]!);
}

function checkDimensions(width: number, height: number): void {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > MAX_DIM || height > MAX_DIM) {
        rejectCover("cover image dimensions out of allowed range (1..4096)");
    }
}

function validatePng(buf: Uint8Array): ValidatedCover {
    if (buf.byteLength < 33) rejectCover("truncated PNG");
    // 跳过 8 字节 PNG 签名，逐 chunk 校验直到 IEND
    let offset = 8;
    let width = 0;
    let height = 0;
    let sawIhdr = false;
    let sawIdat = false;
    let sawIend = false;
    let chunkCount = 0;
    while (offset < buf.byteLength) {
        chunkCount += 1;
        if (chunkCount > 10_000) rejectCover("too many PNG chunks");
        if (offset + 12 > buf.byteLength) rejectCover("truncated PNG chunk header");
        const length = readU32BE(buf, offset);
        const type = ascii4(buf, offset + 4);
        const dataStart = offset + 8;
        const nextOffset = dataStart + length + 4; // +4 CRC
        if (nextOffset > buf.byteLength || nextOffset < dataStart) rejectCover("PNG chunk overflows buffer");
        if (!sawIhdr) {
            if (type !== "IHDR" || length !== 13) rejectCover("PNG missing valid IHDR chunk");
            width = readU32BE(buf, dataStart);
            height = readU32BE(buf, dataStart + 4);
            checkDimensions(width, height);
            sawIhdr = true;
        }
        if (type === "IDAT" && length > 0) {
            sawIdat = true;
        }
        if (type === "IEND") {
            if (length !== 0) rejectCover("PNG IEND chunk must be empty");
            sawIend = true;
            offset = nextOffset;
            break;
        }
        offset = nextOffset;
    }
    if (!sawIhdr || !sawIdat || !sawIend) rejectCover("PNG missing IHDR, IDAT, or IEND");
    return {mime: "image/png", ext: "png", width, height};
}

function validateJpeg(buf: Uint8Array): ValidatedCover {
    if (buf.byteLength < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) rejectCover("invalid JPEG header");
    let offset = 2;
    let width = 0;
    let height = 0;
    let sawSof = false;
    let sawSos = false;
    let sawEoi = false;

    while (offset < buf.byteLength) {
        // 跳过可选的 0xFF 填充字节
        if (buf[offset] !== 0xff) {
            if (!sawSos) rejectCover("corrupt JPEG marker stream");
            // 处于熵编码扫描数据内，寻找下一个标记
            while (offset < buf.byteLength && buf[offset] !== 0xff) offset += 1;
            continue;
        }
        while (offset < buf.byteLength && buf[offset] === 0xff) offset += 1;
        if (offset >= buf.byteLength) rejectCover("truncated JPEG marker");
        const marker = buf[offset]!;
        offset += 1;

        if (marker === 0x00) {
            // 扫描数据内的字节填充 0xFF 0x00
            if (!sawSos) rejectCover("unexpected stuffed byte before SOS");
            continue;
        }
        if (marker === 0xd9) {
            sawEoi = true;
            break;
        }
        // RST0..RST7 或 TEM 无长度字段
        if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
        if (offset + 2 > buf.byteLength) rejectCover("truncated JPEG segment length");
        const segLen = readU16BE(buf, offset);
        if (segLen < 2 || offset + segLen > buf.byteLength) rejectCover("invalid JPEG segment length");

        // SOF0 / SOF1 / SOF2（baseline / extended / progressive）
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
            if (segLen < 7) rejectCover("truncated JPEG SOF segment");
            height = readU16BE(buf, offset + 3);
            width = readU16BE(buf, offset + 5);
            checkDimensions(width, height);
            sawSof = true;
        } else if (marker === 0xda) {
            sawSos = true;
        }
        offset += segLen;
    }

    if (!sawSof || !sawSos || !sawEoi) rejectCover("incomplete JPEG structure");
    return {mime: "image/jpeg", ext: "jpg", width, height};
}

function parseVp8Dimensions(chunk: Uint8Array): {readonly width: number; readonly height: number} {
    if (chunk.byteLength < 10) rejectCover("truncated WebP VP8 chunk");
    // 关键帧标志（bit 0 == 0）且 3 字节帧起始码 0x9d 0x01 0x2a
    if ((chunk[0]! & 1) !== 0 || chunk[3] !== 0x9d || chunk[4] !== 0x01 || chunk[5] !== 0x2a) {
        rejectCover("invalid WebP VP8 keyframe");
    }
    const width = readU16LE(chunk, 6) & 0x3fff;
    const height = readU16LE(chunk, 8) & 0x3fff;
    checkDimensions(width, height);
    return {width, height};
}

function parseVp8lDimensions(chunk: Uint8Array): {readonly width: number; readonly height: number} {
    if (chunk.byteLength < 5 || chunk[0] !== 0x2f) rejectCover("invalid WebP VP8L header");
    const bits = readU32LE(chunk, 1);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    checkDimensions(width, height);
    return {width, height};
}

function validateWebp(buf: Uint8Array): ValidatedCover {
    if (buf.byteLength < 20) rejectCover("truncated WebP");
    if (ascii4(buf, 0) !== "RIFF" || ascii4(buf, 8) !== "WEBP") rejectCover("invalid WebP header");
    const riffSize = readU32LE(buf, 4);
    if (riffSize + 8 > buf.byteLength || riffSize < 12) rejectCover("WebP RIFF size mismatch");

    const end = riffSize + 8;
    let offset = 12;
    let canvasWidth: number | null = null;
    let canvasHeight: number | null = null;
    let frameWidth: number | null = null;
    let frameHeight: number | null = null;
    let chunkCount = 0;

    while (offset < end) {
        chunkCount += 1;
        if (chunkCount > 10_000) rejectCover("too many WebP chunks");
        if (offset + 8 > end) rejectCover("truncated WebP chunk header");
        const tag = ascii4(buf, offset);
        const size = readU32LE(buf, offset + 4);
        const dataStart = offset + 8;
        const paddedEnd = dataStart + size + (size & 1);
        if (dataStart + size > end || paddedEnd > buf.byteLength) rejectCover("WebP chunk overflows RIFF container");
        const payload = buf.subarray(dataStart, dataStart + size);

        if (tag === "VP8X") {
            if (size < 10) rejectCover("truncated WebP VP8X chunk");
            canvasWidth = readU24LE(payload, 4) + 1;
            canvasHeight = readU24LE(payload, 7) + 1;
            checkDimensions(canvasWidth, canvasHeight);
        } else if (tag === "VP8 ") {
            const dims = parseVp8Dimensions(payload);
            frameWidth = dims.width;
            frameHeight = dims.height;
        } else if (tag === "VP8L") {
            const dims = parseVp8lDimensions(payload);
            frameWidth = dims.width;
            frameHeight = dims.height;
        }
        offset = paddedEnd;
    }

    if (frameWidth === null || frameHeight === null) rejectCover("WebP missing image bitstream chunk");
    const width = canvasWidth ?? frameWidth;
    const height = canvasHeight ?? frameHeight;
    checkDimensions(width, height);
    return {mime: "image/webp", ext: "webp", width, height};
}

export function validateCoverBytes(bytes: Uint8Array): ValidatedCover {
    if (bytes.byteLength === 0) rejectCover("empty cover image");
    if (bytes.byteLength > NOVELS_LIMITS.coverMaxBytes) {
        throw new NovelsFailure("payload_too_large", "cover image exceeds 5 MB limit");
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes.byteLength >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
    ) {
        return validatePng(bytes);
    }
    // JPEG: FF D8
    if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
        return validateJpeg(bytes);
    }
    // WebP: RIFF....WEBP
    if (bytes.byteLength >= 12 && ascii4(bytes, 0) === "RIFF" && ascii4(bytes, 8) === "WEBP") {
        return validateWebp(bytes);
    }
    rejectCover("unsupported cover format; only PNG, JPEG, and WebP are accepted");
}
