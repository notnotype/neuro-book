/**
 * 市场索引签名文件的解析、验签与签名（docs/specs/site/market.md 输出 13）。
 *
 * 被签的是五行固定文字（`signedText`），不是 JSON：索引只经它的原始字节 sha256 进入签名，两边都不需要 JSON 规范化。
 * 应用的市场客户端验签，`nbooke market sign` 与官方市场服务端签名，三方都经这里。
 */

import {createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify} from "node:crypto";
import type {KeyObject} from "node:crypto";

import {Type} from "typebox";
import {Value} from "typebox/value";

import {SIGNATURE_FILE_MAX_BYTES, SIGNATURE_LIFETIME_MS} from "./format";
import type {PublicKey, SignatureFile, SignatureFormat} from "./format";

export * from "./format";

const PUBLIC_KEY_PREFIX = "ed25519:";
/** 32 字节的标准 base64：43 个字符加一个 `=`。 */
const PUBLIC_KEY_PATTERN = /^ed25519:([A-Za-z0-9+/]{43}=)$/u;
const TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u;

const FileSchema = Type.Object({
    schema: Type.String(),
    keyId: Type.String({pattern: "^[0-9a-f]{16}$"}),
    indexSha256: Type.String({pattern: "^[0-9a-f]{64}$"}),
    generatedAt: Type.String({maxLength: 40}),
    validUntil: Type.String({maxLength: 40}),
    /** 64 字节的标准 base64。 */
    signature: Type.String({pattern: "^[A-Za-z0-9+/]{86}==$"}),
});

const keyIdOf = (raw: Uint8Array): string => createHash("sha256").update(raw).digest("hex").slice(0, 16);

const publicKeyOfRaw = (raw: Buffer): PublicKey => ({text: `${PUBLIC_KEY_PREFIX}${raw.toString("base64")}`, keyId: keyIdOf(raw)});

/** `ed25519:<base64>`；写法不对得到 null。只认规范的 base64，同一把钥只有一种写法。 */
export function parsePublicKey(text: string): PublicKey | null {
    const encoded = PUBLIC_KEY_PATTERN.exec(text)?.[1];
    if (encoded === undefined) return null;
    const raw = Buffer.from(encoded, "base64");
    return raw.length === 32 && raw.toString("base64") === encoded ? publicKeyOfRaw(raw) : null;
}

/** 签名文件里的时刻；不是 RFC 3339 的 UTC 写法得到 null。 */
export function signatureTime(text: string): number | null {
    if (!TIME_PATTERN.test(text)) return null;
    const time = Date.parse(text);
    return Number.isNaN(time) ? null : time;
}

/** 读签名文件。不认识的字段忽略（它们不在被签文字里，也没有读它们的地方）。 */
export function parseSignatureFile(format: SignatureFormat, bytes: Uint8Array): {readonly ok: true; readonly file: SignatureFile} | {readonly ok: false; readonly detail: string} {
    if (bytes.length > SIGNATURE_FILE_MAX_BYTES) return {ok: false, detail: `签名文件超过 ${String(SIGNATURE_FILE_MAX_BYTES)} 字节`};
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));
    } catch {
        return {ok: false, detail: "签名文件不是合法的 JSON"};
    }
    return readSignatureFile(format, parsed);
}

/** 同 `parseSignatureFile`，输入是已经解析的 JSON 值（缓存里存的那份读回来时用）。 */
export function readSignatureFile(format: SignatureFormat, value: unknown): {readonly ok: true; readonly file: SignatureFile} | {readonly ok: false; readonly detail: string} {
    if (!Value.Check(FileSchema, value)) return {ok: false, detail: "签名文件缺字段或写法不对"};
    if (value.schema !== format.schema) return {ok: false, detail: `签名文件的格式是 ${value.schema}，不是 ${format.schema}`};
    if (signatureTime(value.generatedAt) === null || signatureTime(value.validUntil) === null) return {ok: false, detail: "签名文件里的时刻写法不对"};
    const {schema, keyId, indexSha256, generatedAt, validUntil, signature} = value;
    return {ok: true, file: {schema, keyId, indexSha256, generatedAt, validUntil, signature}};
}

function signedText(format: SignatureFormat, file: Omit<SignatureFile, "schema" | "signature">): Buffer {
    return Buffer.from([format.context, file.keyId, file.indexSha256, file.generatedAt, file.validUntil].map((line) => `${line}\n`).join(""), "utf8");
}

/** 这份签名文件是不是 `publicKey` 签的。只验签名，不看时刻与钥 id 之外的任何规则。 */
export function verifySignature(format: SignatureFormat, file: SignatureFile, publicKey: PublicKey): boolean {
    if (file.keyId !== publicKey.keyId) return false;
    const raw = Buffer.from(publicKey.text.slice(PUBLIC_KEY_PREFIX.length), "base64");
    let key: KeyObject;
    try {
        key = createPublicKey({key: {kty: "OKP", crv: "Ed25519", x: raw.toString("base64url")}, format: "jwk"});
    } catch {
        return false;
    }
    return verify(null, signedText(format, file), key, Buffer.from(file.signature, "base64"));
}

/** 读 PKCS#8 PEM 的 Ed25519 私钥；别的钥或读不懂时抛出。 */
function privateKey(pem: string): KeyObject {
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== "ed25519") throw new Error(`不是 Ed25519 私钥：${String(key.asymmetricKeyType)}`);
    return key;
}

const publicKeyOfKey = (key: KeyObject): PublicKey => publicKeyOfRaw(Buffer.from((createPublicKey(key).export({format: "jwk"}) as {x: string}).x, "base64url"));

export function publicKeyOfPrivate(privateKeyPem: string): PublicKey {
    return publicKeyOfKey(privateKey(privateKeyPem));
}

export function generateSigningKey(): {readonly privateKeyPem: string; readonly publicKey: PublicKey} {
    const pair = generateKeyPairSync("ed25519");
    const privateKeyPem = pair.privateKey.export({type: "pkcs8", format: "pem"}) as string;
    return {privateKeyPem, publicKey: publicKeyOfKey(pair.privateKey)};
}

/** 给一份索引的原始字节签名。`generatedAtMs` 由调用方定（服务端要保证它只增）。 */
export function signIndex(format: SignatureFormat, input: {readonly indexBytes: Uint8Array; readonly privateKeyPem: string; readonly generatedAtMs: number}): SignatureFile {
    const key = privateKey(input.privateKeyPem);
    const fields = {
        keyId: publicKeyOfKey(key).keyId,
        indexSha256: createHash("sha256").update(input.indexBytes).digest("hex"),
        generatedAt: new Date(input.generatedAtMs).toISOString(),
        validUntil: new Date(input.generatedAtMs + SIGNATURE_LIFETIME_MS).toISOString(),
    };
    return {schema: format.schema, ...fields, signature: sign(null, signedText(format, fields), key).toString("base64")};
}
