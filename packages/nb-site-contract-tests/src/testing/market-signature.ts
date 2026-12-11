/**
 * 市场签名钥与签名文件的核对，照 `site.market` 输出 13 自己用 `node:crypto` 写，不借被测系统或共用格式包的实现。不含断言。
 */

import {createHash, generateKeyPairSync, sign, verify, type KeyObject} from "node:crypto";

export const SIGNATURE_SCHEMA = "nbook.marketplace-signature/v1";

export interface SigningKey {
    /** PKCS#8 PEM，写进 `NB_SITE_MARKET_SIGNING_KEY_FILE` 指的文件。 */
    readonly privatePem: string;
    readonly publicKey: KeyObject;
    readonly privateKey: KeyObject;
    /** 32 字节公钥的 sha256 的前 16 位十六进制。 */
    readonly keyId: string;
}

export interface SignatureFile {
    readonly schema: string;
    readonly keyId: string;
    readonly indexSha256: string;
    readonly generatedAt: string;
    readonly validUntil: string;
    readonly signature: string;
}

export function generateSigningKey(): SigningKey {
    const {publicKey, privateKey} = generateKeyPairSync("ed25519");
    const raw = Buffer.from(publicKey.export({format: "jwk"}).x!, "base64url");
    return {
        privatePem: privateKey.export({format: "pem", type: "pkcs8"}).toString(),
        publicKey,
        privateKey,
        keyId: createHash("sha256").update(raw).digest("hex").slice(0, 16),
    };
}

/** 被签的五行文字，每行以 `\n` 结尾。 */
export function signedText(file: Pick<SignatureFile, "keyId" | "indexSha256" | "generatedAt" | "validUntil">): string {
    return `nbook-marketplace-signature/v1\n${file.keyId}\n${file.indexSha256}\n${file.generatedAt}\n${file.validUntil}\n`;
}

/** `signature` 是不是这把钥对这五行的签名。只验签；索引哈希、时效与钥 id 由用例分别断言。 */
export function verifiesWith(file: SignatureFile, key: Pick<SigningKey, "publicKey">): boolean {
    const signature = Buffer.from(file.signature, "base64");
    return signature.byteLength === 64 && verify(null, Buffer.from(signedText(file), "utf8"), key.publicKey, signature);
}

/** 照同一套规则签一份，给自测当正向样本。 */
export function signSample(key: SigningKey, index: Uint8Array, generatedAt: Date): SignatureFile {
    const fields = {
        keyId: key.keyId,
        indexSha256: createHash("sha256").update(index).digest("hex"),
        generatedAt: generatedAt.toISOString(),
        validUntil: new Date(generatedAt.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };
    return {schema: SIGNATURE_SCHEMA, ...fields, signature: sign(null, Buffer.from(signedText(fields), "utf8"), key.privateKey).toString("base64")};
}
