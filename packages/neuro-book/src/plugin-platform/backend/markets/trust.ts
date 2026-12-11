/**
 * 一个市场认哪些钥，以及一份签名文件此刻算不算数（docs/specs/runtime/plugin-marketplace.md 输出 19 到 22）。不做输入输出：
 * 取签名文件在 `refresh.ts`，记下的代号与缓存在 `cache.ts`。
 */

import {parsePublicKey, signatureTime, verifySignature} from "@notnotype/nb-plugin-format/signature";
import type {PublicKey, SignatureFile} from "@notnotype/nb-plugin-format/signature";
import {Type} from "typebox";
import {Value} from "typebox/value";

import type {PlatformProfile} from "../../shared/profile";

/** 签发时刻比本机时间晚这么多以上就拒收：差这么多多半是时钟错了，收下它会让之后的正常签名都显得“更旧”。 */
const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000;

export interface TrustedKey extends PublicKey {
    /** 官方公钥表的代号；第三方市场的钥没有换代，记 0。 */
    readonly generation: number;
}

/** 一个带签名的市场认的钥。不带签名的市场没有这个对象。 */
export interface MarketSigners {
    readonly official: boolean;
    readonly keys: ReadonlyArray<TrustedKey>;
}

export type SignatureFailureCode = "index-signature-invalid" | "index-expired";

const EnvKeys = Type.Array(Type.Object({generation: Type.Integer({minimum: 1}), publicKey: Type.String()}));

function trusted(entries: ReadonlyArray<{readonly generation: number; readonly publicKey: string}>): TrustedKey[] | null {
    const keys: TrustedKey[] = [];
    for (const entry of entries) {
        const key = parsePublicKey(entry.publicKey);
        if (key === null) return null;
        keys.push({...key, generation: entry.generation});
    }
    return keys;
}

/**
 * 官方市场的公钥表。环境变量只在官方地址也被环境变量换掉时生效；写错时是空表（一把钥也不认），不退回内置的表：
 * 运行者以为换成了测试钥，实际却在认正式钥，两边都难发现。
 */
export function officialSigners(profile: PlatformProfile, env: Readonly<Record<string, string | undefined>>, report: (event: string, error: unknown) => void): MarketSigners {
    const spec = profile.officialMarket;
    const given = env[spec.keysEnv]?.trim();
    if ((env[spec.urlEnv]?.trim() ?? "") !== "" && given !== undefined && given !== "") {
        let parsed: unknown;
        try {
            parsed = JSON.parse(given);
        } catch {
            parsed = null;
        }
        const keys = Value.Check(EnvKeys, parsed) ? trusted(parsed) : null;
        if (keys === null) report("markets.keys-invalid", new Error(`${spec.keysEnv} 写错了，官方市场一把钥也不认`));
        return {official: true, keys: keys ?? []};
    }
    return {official: true, keys: trusted(spec.keys) ?? []};
}

/** 第三方市场：添加时填了公钥才验签。`publicKey` 已在读市场源时核对过写法。 */
export function thirdPartySigners(publicKey: string | undefined): MarketSigners | null {
    if (publicKey === undefined) return null;
    return {official: false, keys: trusted([{generation: 0, publicKey}]) ?? []};
}

export interface SignatureContext {
    readonly now: number;
    /** 缓存里那份签名的签发时刻；没有缓存为 null。 */
    readonly cachedGeneratedAt: string | null;
    /** 接受过的最大代号；第三方市场是 0。 */
    readonly minGeneration: number;
}

export type SignatureCheck =
    | {readonly ok: true; readonly generation: number}
    | {readonly ok: false; readonly code: SignatureFailureCode; readonly detail: string};

const invalid = (detail: string): SignatureCheck => ({ok: false, code: "index-signature-invalid", detail});
const expired = (detail: string): SignatureCheck => ({ok: false, code: "index-expired", detail});

/** 先认钥、验签，再看代号与时刻：没验过的文件里写什么时刻都不作数。 */
export function checkSignature(profile: PlatformProfile, signers: MarketSigners, file: SignatureFile, context: SignatureContext): SignatureCheck {
    const key = signers.keys.find((candidate) => candidate.keyId === file.keyId);
    if (key === undefined) return invalid(signers.official ? `签名用的钥不认识，需要更新 ${profile.productName}` : "签名用的钥与添加这个市场时填的公钥不一致");
    if (!verifySignature(profile.marketSignature, file, key)) return invalid("索引的签名验不过");
    if (key.generation < context.minGeneration) return invalid("这个市场已经换用了更新的钥，不再接受旧钥的签名");
    // 两个时刻的写法在读签名文件时核对过。
    const generatedAt = signatureTime(file.generatedAt)!;
    const cached = context.cachedGeneratedAt === null ? null : signatureTime(context.cachedGeneratedAt);
    if (cached !== null && generatedAt < cached) return invalid("市场给出的索引比已有的索引旧");
    if (generatedAt - context.now > FUTURE_TOLERANCE_MS) return expired(`索引的签发时刻（${file.generatedAt}）比本机时间晚太多，检查本机时钟`);
    if (signatureTime(file.validUntil)! <= context.now) return expired(`索引已过期（有效到 ${file.validUntil}）`);
    return {ok: true, generation: key.generation};
}
