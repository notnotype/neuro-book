/**
 * 从 PNG 里取酒馆卡的两个文字块。只认 `tEXt` 里的 `chara` 与 `ccv3`，不解压像素，也不认压缩的文字块（酒馆不写它们）。
 * 每一步都先核对声称的长度落在文件里再取，内存只随实际字节增长。
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = Uint32Array.from({length: 256}, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value >>> 0;
});

export function crc32(bytes: Uint8Array): number {
    let value = 0xffffffff;
    for (const byte of bytes) value = CRC_TABLE[(value ^ byte) & 0xff]! ^ (value >>> 8);
    return (value ^ 0xffffffff) >>> 0;
}

export function isPng(bytes: Uint8Array): boolean {
    return SIGNATURE.every((byte, index) => bytes[index] === byte);
}

/** 两个文字块的原文（Base64）；文件截断、长度越界或校验不过时为 null。 */
export function readCardChunks(bytes: Uint8Array): {readonly chara?: string; readonly ccv3?: string} | null {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const bytesToText = new TextDecoder("windows-1252");
    const found: {chara?: string; ccv3?: string} = {};
    let offset = SIGNATURE.length;
    while (offset + 12 <= bytes.length) {
        const length = view.getUint32(offset);
        const end = offset + 12 + length;
        if (end > bytes.length) return null;
        const type = bytesToText.decode(bytes.subarray(offset + 4, offset + 8));
        if (type === "IEND") return found;
        if (type === "tEXt") {
            if (crc32(bytes.subarray(offset + 4, offset + 8 + length)) !== view.getUint32(end - 4)) return null;
            const data = bytes.subarray(offset + 8, offset + 8 + length);
            const split = data.indexOf(0);
            const keyword = split < 0 ? "" : bytesToText.decode(data.subarray(0, split)).toLowerCase();
            if (keyword === "chara" || keyword === "ccv3") found[keyword] = bytesToText.decode(data.subarray(split + 1));
        }
        offset = end;
    }
    return null;
}
