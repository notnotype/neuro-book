/**
 * 市场索引签名文件的类型与常量（docs/specs/site/market.md 输出 13）。
 *
 * 这个文件不导入任何东西：应用的平台档案从这里取值，档案会进浏览器的模块图。验签与签名在 `./signature.ts`。
 */

/**
 * 一种签名文件的两个标记。`schema` 写在 JSON 里，`context` 是被签文字的第一行；两者写法不同（点与连字符），分开给，不互相推导。
 */
export interface SignatureFormat {
    readonly schema: string;
    readonly context: string;
}

export const MARKETPLACE_SIGNATURE: SignatureFormat = Object.freeze({schema: "nbook.marketplace-signature/v1", context: "nbook-marketplace-signature/v1"});

/** 签名文件的地址是索引地址的路径末尾加这个后缀。 */
export const SIGNATURE_SUFFIX = ".sig";
export const SIGNATURE_FILE_MAX_BYTES = 4096;
/** `validUntil` 与 `generatedAt` 的距离。 */
export const SIGNATURE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/** 签名文件的内容。时刻是 RFC 3339 的 UTC 写法，`signature` 是 64 字节 Ed25519 签名的 base64。 */
export interface SignatureFile {
    readonly schema: string;
    readonly keyId: string;
    readonly indexSha256: string;
    readonly generatedAt: string;
    readonly validUntil: string;
    readonly signature: string;
}

/** 解析过的公钥。`text` 是 `ed25519:<32 字节的 base64>`；`keyId` 由这 32 字节算出，不能自定。 */
export interface PublicKey {
    readonly text: string;
    readonly keyId: string;
}
