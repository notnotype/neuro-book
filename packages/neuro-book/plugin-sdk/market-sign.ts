/**
 * 市场维护者的签名命令 `nbooke market keygen|sign`（docs/specs/runtime/plugin-marketplace.md 输出 23）。
 *
 * 签什么、怎么验在 `@notnotype/nb-plugin-format`，应用的市场客户端用同一份；这里只做读写文件。
 */

import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {resolve} from "node:path";

import {generateSigningKey, signIndex, SIGNATURE_SUFFIX} from "@notnotype/nb-plugin-format/signature";
import type {PublicKey, SignatureFile} from "@notnotype/nb-plugin-format/signature";

import {NEUROBOOK_PROFILE} from "../src/plugin-platform-profile";
import {MARKET_INDEX_MAX_BYTES, readMarketplace} from "../src/plugin-platform/shared/marketplace-format";

export const MARKET_KEY_FILE = "nbook-market.key";

/** 可以照着改的失败：命令行打一行原因、以 1 退出。 */
export class MarketSignError extends Error {}

/** 生成一对钥匙，私钥写进 `out`。`out` 已经在时不覆盖：盖掉私钥就再也签不出用户认得的索引。 */
export async function createMarketKey(out: string): Promise<{readonly file: string; readonly publicKey: PublicKey}> {
    const file = resolve(out);
    const key = generateSigningKey();
    try {
        // Windows 不认这个权限位，文件沿用所在目录的权限。
        await writeFile(file, key.privateKeyPem, {flag: "wx", mode: 0o600});
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new MarketSignError(`文件已经在了，不覆盖：${file}`);
        throw error;
    }
    return {file, publicKey: key.publicKey};
}

/** 给 `index` 签名，写到它旁边的 `.sig`。客户端整份不收的索引拒签。 */
export async function signMarketIndex(index: string, keyFile: string, now: () => number = Date.now): Promise<{readonly file: string; readonly signature: SignatureFile}> {
    const path = resolve(index);
    const bytes = await readFile(path);
    if (bytes.length > MARKET_INDEX_MAX_BYTES) throw new MarketSignError(`索引超过 ${String(MARKET_INDEX_MAX_BYTES)} 字节，用户读不了`);
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        throw new MarketSignError(`索引不是合法的 JSON：${path}`);
    }
    // 地址只用来解析索引里的相对下载链接；这里只问整份收不收，用一个占位的公开地址。
    const read = readMarketplace(NEUROBOOK_PROFILE, parsed, {baseUrl: "https://market.invalid/"});
    if (!read.ok) throw new MarketSignError(`不签：${read.detail}`);
    const pem = await readFile(resolve(keyFile), "utf8");
    let signature: SignatureFile;
    try {
        signature = signIndex(NEUROBOOK_PROFILE.marketSignature, {indexBytes: bytes, privateKeyPem: pem, generatedAtMs: now()});
    } catch {
        throw new MarketSignError(`读不出 Ed25519 私钥（要不带口令的 PKCS#8 PEM）：${resolve(keyFile)}`);
    }
    const file = `${path}${SIGNATURE_SUFFIX}`;
    // 先写临时文件再改名：索引目录常被静态服务直接读，不能让它读到半份签名。
    const temporary = `${file}.${String(process.pid)}.tmp`;
    try {
        await writeFile(temporary, `${JSON.stringify(signature, null, 4)}\n`);
        await rename(temporary, file);
    } finally {
        await rm(temporary, {force: true});
    }
    return {file, signature};
}
