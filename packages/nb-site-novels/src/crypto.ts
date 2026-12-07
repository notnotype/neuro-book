import {createHash, createHmac, randomBytes, timingSafeEqual} from "node:crypto";

const BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** 生成不可变 URL 短 ID（12 字符 base62，约 71 bit 熵）。 */
export function generateId(prefix = ""): string {
    const bytes = randomBytes(12);
    let body = "";
    for (const byte of bytes) body += BASE62[byte % BASE62.length];
    return prefix === "" ? body : `${prefix}_${body}`;
}

export function sha256Hex(input: string | Uint8Array): string {
    return createHash("sha256").update(input).digest("hex");
}

export function sha256Base64Url(domain: string, value: string): string {
    return createHash("sha256").update(domain, "utf8").update("\0", "utf8").update(value, "utf8").digest("base64url");
}

export function hmacBase64Url(secret: string, domain: string, message: string): string {
    const key = createHash("sha256").update(domain, "utf8").update("\0", "utf8").update(secret, "utf8").digest();
    return createHmac("sha256", key).update(message, "utf8").digest("base64url");
}

export function safeStringEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a, "utf8");
    const bb = Buffer.from(b, "utf8");
    return ba.byteLength === bb.byteLength && timingSafeEqual(ba, bb);
}

export function isoTime(ms: number): string {
    return new Date(ms).toISOString();
}
