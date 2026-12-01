/**
 * 密码的两种存法（`password.ts` 文件头；`site.accounts` 输出 4、21）。用真的 `Bun.password` 与真的 `crypto.scrypt`。
 *
 * 旧站格式分两类样本：`LEGACY_VECTORS` 是旧站自己的代码生成的（出处与命令见它的注释），证明新站认得旧站真实写出的哈希；其余
 * 用例里的样本是这里用 `crypto.scrypt` 按同一写法造的，用来覆盖盐的各种写法与格式不对的串。
 */

import {describe, expect, it} from "bun:test";
import {scrypt} from "node:crypto";

import {recordingLog} from "./testing/library";
import {hashPassword, needsRehash, verifyPassword} from "./password";

const PASSWORD = "correct horse battery staple";

/** 按旧站的写法造一份哈希：Node 缺省参数，盐按字符串用，64 字节。 */
function legacyHash(password: string, salt: string): Promise<string> {
    return new Promise((resolve, reject) => {
        scrypt(password, salt, 64, (error, key) => (error ? reject(error) : resolve(`scrypt:${salt}:${key.toString("hex")}`)));
    });
}

function context() {
    const log = recordingLog();
    return {log, verify: {accountId: 42, log}};
}

describe("新格式", () => {
    it("是 argon2id 19 MiB、2 轮的 PHC 串；对的密码校验为真，错的为假", async () => {
        const {verify} = context();
        const stored = await hashPassword(PASSWORD);
        expect(stored.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
        expect(await verifyPassword(PASSWORD, stored, verify)).toBe(true);
        expect(await verifyPassword(`${PASSWORD}!`, stored, verify)).toBe(false);
    });

    it("同一个密码两次的哈希不同（每次随机盐），都能校验", async () => {
        const {verify} = context();
        const first = await hashPassword(PASSWORD);
        const second = await hashPassword(PASSWORD);
        expect(first).not.toBe(second);
        expect(await verifyPassword(PASSWORD, first, verify)).toBe(true);
        expect(await verifyPassword(PASSWORD, second, verify)).toBe(true);
    });

    it("参数从串里读：较低参数存的 argon2id 照样校验", async () => {
        const {verify} = context();
        const older = await Bun.password.hash(PASSWORD, {algorithm: "argon2id", memoryCost: 4096, timeCost: 1});
        expect(await verifyPassword(PASSWORD, older, verify)).toBe(true);
        expect(await verifyPassword("wrong", older, verify)).toBe(false);
    });
});

/**
 * 旧站代码生成的哈希（w00037 t12 计划第 5 节第 2 片）。旧站 `notnotype/neuro-book-site@d1005bc4` 的 `server/utils/password.ts`
 * 原样拷进一个空目录，在 Node v26.13.0 上用它的 `hashUserPassword` 对下面两个密码各算一次（盐是随机的，所以这两串不会再生成第二次）：
 *
 * ```sh
 * cat > gen.mts <<'EOF'
 * import {hashUserPassword, verifyUserPassword} from "./password.ts";
 * for (const password of ["legacy-PW-a1B2c3", "旧站密码-Ünïcödé-🔐🐉"]) {
 *     const stored = await hashUserPassword(password);
 *     console.log(JSON.stringify({password, stored, selfCheck: await verifyUserPassword(password, stored)}));
 * }
 * EOF
 * node gen.mts
 * ```
 *
 * 两行的 `selfCheck` 都是 true（旧站自己的校验认它们）。
 */
const LEGACY_VECTORS = [
    {
        password: "legacy-PW-a1B2c3",
        stored: "scrypt:a250d5fd26481306586cd16761061efe:06994cc569f4a64b9d57464e0ca79d75d07c8b5a5132d52b54d15f27a9fe3326c1837c7545acd9c87e7772f45db91bcd471df850f0add9a5f7500cc1305902bf",
    },
    {
        password: "旧站密码-Ünïcödé-🔐🐉",
        stored: "scrypt:abb36dc6447c1a311e9f665dbb0c2eb1:a7a4a81126e310c7126da065a8c0ca7e9d0e8a93b147c98a056c321dbf96ebcc2ca90b53e53219a920c1d029dffe644b34c239a5269c3aa008d47c46f7d22d59",
    },
] as const;

describe("旧站格式（输出 21）", () => {
    it("旧站代码生成的哈希：对的密码校验为真，错一个字符为假，要换成新格式（ASCII、非 ASCII 与表情）", async () => {
        const {verify} = context();
        for (const {password, stored} of LEGACY_VECTORS) {
            // 换掉最后一个码点：表情是代理对，按码点切才不会留下半个。
            const wrong = `${[...password].slice(0, -1).join("")}x`;
            expect({password, right: await verifyPassword(password, stored, verify), wrong: await verifyPassword(wrong, stored, verify), rehash: needsRehash(stored)}).toEqual({
                password,
                right: true,
                wrong: false,
                rehash: true,
            });
        }
    });

    it("对的密码校验为真，错的为假", async () => {
        const {verify} = context();
        const stored = await legacyHash(PASSWORD, "Q3x9sLtZ");
        expect(await verifyPassword(PASSWORD, stored, verify)).toBe(true);
        expect(await verifyPassword(`${PASSWORD}!`, stored, verify)).toBe(false);
    });

    it("盐按字符串用：看起来像十六进制的盐也不解码；盐里有冒号与非 ASCII 字符也认", async () => {
        const {verify} = context();
        // `a1b2c3d4` 解成十六进制是 4 个字节，按字符串是 8 个字节，两种派生出的值不同。
        for (const salt of ["a1b2c3d4", "盐:with:colons"]) {
            const stored = await legacyHash(PASSWORD, salt);
            expect(await verifyPassword(PASSWORD, stored, verify)).toBe(true);
        }
    });

    it("值写成大写的十六进制也认", async () => {
        const {verify} = context();
        const stored = await legacyHash(PASSWORD, "salt");
        const upper = `scrypt:salt:${stored.slice("scrypt:salt:".length).toUpperCase()}`;
        expect(await verifyPassword(PASSWORD, upper, verify)).toBe(true);
    });
});

describe("未知格式", () => {
    it("校验恒为假，每次记一行 identity.password_format_unknown，只带账号 id", async () => {
        const {log, verify} = context();
        const bcrypt = await Bun.password.hash(PASSWORD, {algorithm: "bcrypt", cost: 4});
        const argon2i = await Bun.password.hash(PASSWORD, {algorithm: "argon2i", memoryCost: 4096, timeCost: 1});
        const legacy = await legacyHash(PASSWORD, "salt");
        const unknown = [
            "",
            PASSWORD,
            bcrypt,
            argon2i,
            // 库缺省的 `十六进制盐:十六进制值`（计划探针 p1）。
            `${"ab".repeat(16)}:${"cd".repeat(64)}`,
            // 旧站前缀，但值不是 64 字节的十六进制，或没有盐。
            legacy.slice(0, -2),
            `${legacy.slice(0, -1)}g`,
            `scrypt::${"0".repeat(128)}`,
        ];
        for (const stored of unknown) expect(await verifyPassword(PASSWORD, stored, verify)).toBe(false);
        expect(log.lines).toEqual(unknown.map(() => ({level: "warn", event: "identity.password_format_unknown", fields: {accountId: 42}})));
    });
});

describe("needsRehash", () => {
    it("旧站格式为真；当前参数的 argon2id 为假；内存或轮数低于当前参数的 argon2id 为真；未知格式为假", async () => {
        expect(needsRehash(await legacyHash(PASSWORD, "salt"))).toBe(true);
        expect(needsRehash(await hashPassword(PASSWORD))).toBe(false);
        expect(needsRehash(await Bun.password.hash(PASSWORD, {algorithm: "argon2id", memoryCost: 4096, timeCost: 2}))).toBe(true);
        expect(needsRehash(await Bun.password.hash(PASSWORD, {algorithm: "argon2id", memoryCost: 19456, timeCost: 1}))).toBe(true);
        expect(needsRehash(await Bun.password.hash(PASSWORD, {algorithm: "bcrypt", cost: 4}))).toBe(false);
    });

    it("换出来的新格式能用同一个密码校验，且不再需要换", async () => {
        const {verify} = context();
        const legacy = await legacyHash(PASSWORD, "salt");
        expect(await verifyPassword(PASSWORD, legacy, verify)).toBe(true);
        const renewed = await hashPassword(PASSWORD);
        expect(await verifyPassword(PASSWORD, renewed, verify)).toBe(true);
        expect(needsRehash(renewed)).toBe(false);
    });
});
