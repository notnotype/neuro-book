/**
 * 签名文件（docs/specs/site/market.md 输出 13）。第一条按 Spec 的字面手拼被签文字与钥 id，用 `node:crypto` 独立验一遍：
 * 拼法变一个字节，已经发布的签名就会跟着验不过。
 */

import {describe, expect, test} from "bun:test";
import {createHash, createPrivateKey, createPublicKey, verify} from "node:crypto";

import {generateSigningKey, MARKETPLACE_SIGNATURE, parsePublicKey, parseSignatureFile, publicKeyOfPrivate, signatureTime, signIndex, verifySignature} from "./signature";
import type {SignatureFile} from "./signature";

/** 从固定的 32 字节种子拼出 PKCS#8 私钥（测试专用，免得仓库里放一段 PEM）。 */
const FIXED_PEM = createPrivateKey({key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.alloc(32, 7)]), format: "der", type: "pkcs8"}).export({type: "pkcs8", format: "pem"}) as string;
const INDEX = new TextEncoder().encode('{"schema":"nbook.marketplace/v1","plugins":[]}\n');
const AT = Date.parse("2026-12-11T00:00:00.000Z");

const sign = (): SignatureFile => signIndex(MARKETPLACE_SIGNATURE, {indexBytes: INDEX, privateKeyPem: FIXED_PEM, generatedAtMs: AT});
const bytes = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

describe("签名与验签", () => {
    test("被签的是五行固定文字，有效期 7 天", () => {
        const file = sign();
        const publicKey = publicKeyOfPrivate(FIXED_PEM);
        expect(file).toMatchObject({schema: "nbook.marketplace-signature/v1", keyId: publicKey.keyId, generatedAt: "2026-12-11T00:00:00.000Z", validUntil: "2026-12-18T00:00:00.000Z"});
        const text = `nbook-marketplace-signature/v1\n${file.keyId}\n${file.indexSha256}\n${file.generatedAt}\n${file.validUntil}\n`;
        const raw = Buffer.from(publicKey.text.slice("ed25519:".length), "base64");
        expect(publicKey.keyId).toBe(createHash("sha256").update(raw).digest("hex").slice(0, 16));
        expect(file.indexSha256).toBe(createHash("sha256").update(INDEX).digest("hex"));
        const key = createPublicKey({key: {kty: "OKP", crv: "Ed25519", x: raw.toString("base64url")}, format: "jwk"});
        expect(verify(null, Buffer.from(text), key, Buffer.from(file.signature, "base64"))).toBe(true);
    });

    test("签出的文件读得回、验得过；改任何一个被签字段都验不过", () => {
        const file = sign();
        const publicKey = publicKeyOfPrivate(FIXED_PEM);
        const read = parseSignatureFile(MARKETPLACE_SIGNATURE, bytes({...file, extra: 1}));
        expect(read).toEqual({ok: true, file});
        expect(verifySignature(MARKETPLACE_SIGNATURE, file, publicKey)).toBe(true);
        const tampered: Array<Partial<SignatureFile>> = [
            {indexSha256: "0".repeat(64)},
            {generatedAt: "2026-12-12T00:00:00.000Z"},
            {validUntil: "2027-12-18T00:00:00.000Z"},
            {keyId: "0".repeat(16)},
            {signature: `${file.signature.startsWith("A") ? "B" : "A"}${file.signature.slice(1)}`},
        ];
        for (const change of tampered) expect(verifySignature(MARKETPLACE_SIGNATURE, {...file, ...change}, publicKey)).toBe(false);
        expect(verifySignature(MARKETPLACE_SIGNATURE, file, generateSigningKey().publicKey)).toBe(false);
        expect(verifySignature({...MARKETPLACE_SIGNATURE, context: "other/v1"}, file, publicKey)).toBe(false);
    });

    test("读不懂的签名文件", () => {
        const file = sign();
        const cases: unknown[] = [
            {...file, schema: "nbook.marketplace-signature/v2"},
            {...file, indexSha256: "AB".repeat(32)},
            {...file, generatedAt: "2026-12-11 00:00:00"},
            {...file, validUntil: "2026-12-18T00:00:00+08:00"},
            {...file, signature: "abc"},
            {...file, keyId: "k1\n"},
            {...file, signature: undefined},
        ];
        for (const value of cases) expect(parseSignatureFile(MARKETPLACE_SIGNATURE, bytes(value)).ok).toBe(false);
        expect(parseSignatureFile(MARKETPLACE_SIGNATURE, new TextEncoder().encode("{")).ok).toBe(false);
        expect(parseSignatureFile(MARKETPLACE_SIGNATURE, bytes({...file, pad: "x".repeat(4096)})).ok).toBe(false);
    });
});

describe("公钥", () => {
    test("写法与钥 id", () => {
        const {publicKey} = generateSigningKey();
        expect(parsePublicKey(publicKey.text)).toEqual(publicKey);
        expect(publicKey.keyId).toMatch(/^[0-9a-f]{16}$/u);
        for (const text of ["", publicKey.text.slice("ed25519:".length), "ed25519:AAAA", `${publicKey.text} `, `rsa:${"A".repeat(43)}=`, `ed25519:${"A".repeat(42)}B=`]) expect(parsePublicKey(text)).toBeNull();
    });

    test("不是 Ed25519 的私钥不收", () => {
        expect(() => publicKeyOfPrivate("not a key")).toThrow();
    });

    test("时刻只认 UTC 写法", () => {
        expect(signatureTime("2026-12-11T00:00:00Z")).toBe(AT);
        expect(signatureTime("2026-12-11")).toBeNull();
        expect(signatureTime("2026-13-01T00:00:00Z")).toBeNull();
    });
});
