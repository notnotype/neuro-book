import {afterEach, describe, expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {resolveAgentTempRoot} from "@notnotype/neuro-book-test-support/paths";

import {
    DEFAULT_MASTER_KEY_FILENAME,
    ENV_SECRET_MASTER_KEY,
    ENV_SECRET_MASTER_KEY_FILE,
    FileSecretStore,
    formatSecretRef,
    SECRET_ENVELOPE_PREFIX,
    SecretStoreError,
} from "./backend/secret-store";

const createdDirs: string[] = [];

function createTempDir(): string {
    const dir = mkdtempSync(join(resolveAgentTempRoot(), "cosmos-secrets-"));
    createdDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (createdDirs.length > 0) {
        const dir = createdDirs.pop()!;
        rmSync(dir, {recursive: true, force: true});
    }
});

describe("cosmos.secrets (FileSecretStore AES-256-GCM v1 + AAD)", () => {
    test("首次写入自动在 secrets/ 目录外原子生成 32B 本地主密钥并完成加解密往返", async () => {
        const dir = createTempDir();
        const secretsRoot = join(dir, "secrets");
        const store = new FileSecretStore({root: secretsRoot, env: {}});

        const preSummary = await store.verifyConfiguration();
        expect(preSummary.source).toBe("local_file");
        expect(preSummary.keyId).toBeNull();

        const ref = formatSecretRef("qq", "bot_default");
        expect(ref).toBe("sec_qq_bot_default");

        const payload = JSON.stringify({httpBaseUrl: "http://127.0.0.1:3000", accessToken: "demo-token-123"});
        await store.put(ref, payload);

        const keyFile = join(dir, DEFAULT_MASTER_KEY_FILENAME);
        expect(existsSync(keyFile)).toBe(true);
        expect(await store.listRefs()).toEqual([ref]);
        expect(await store.has(ref)).toBe(true);

        const rawOnDisk = readFileSync(join(secretsRoot, ref), "utf8");
        expect(rawOnDisk.startsWith(`${SECRET_ENVELOPE_PREFIX}v1:`)).toBe(true);
        expect(rawOnDisk).not.toContain("demo-token-123");

        const decrypted = await store.read(ref);
        expect(decrypted).toBe(payload);

        const postSummary = await store.verifyConfiguration();
        expect(postSummary.keyId).toMatch(/^k[0-9a-f]{12}$/);
    });

    test("防替换 AAD：跨 ref 复制密文文件必须 fail-closed 报错 secret_decrypt_failed", async () => {
        const dir = createTempDir();
        const secretsRoot = join(dir, "secrets");
        const key = randomBytes(32);
        const store = new FileSecretStore({root: secretsRoot, masterKey: key});

        await store.put("sec_rss_alpha", "alpha-secret");
        const alphaCipher = readFileSync(join(secretsRoot, "sec_rss_alpha"), "utf8");
        writeFileSync(join(secretsRoot, "sec_rss_beta"), alphaCipher, "utf8");

        await expect(store.read("sec_rss_beta")).rejects.toMatchObject({
            name: "SecretStoreError",
            code: "secret_decrypt_failed",
        });
    });

    test("更换主密钥读取旧密文报 secret_key_mismatch，本地密钥缺失报 secret_master_key_missing", async () => {
        const dir = createTempDir();
        const secretsRoot = join(dir, "secrets");
        const keyA = randomBytes(32);
        const keyB = randomBytes(32);

        const storeA = new FileSecretStore({root: secretsRoot, masterKey: keyA});
        await storeA.put("sec_qq_group1", "987654321");

        const storeB = new FileSecretStore({root: secretsRoot, masterKey: keyB});
        await expect(storeB.read("sec_qq_group1")).rejects.toMatchObject({
            code: "secret_key_mismatch",
        });

        // 切回默认 local_file（此时没有 secret-master.key），read 必须 fail-closed，但 delete 仍允许清理
        const storeMissing = new FileSecretStore({root: secretsRoot, env: {}});
        await expect(storeMissing.read("sec_qq_group1")).rejects.toMatchObject({
            code: "secret_master_key_missing",
        });
        expect(await storeMissing.delete("sec_qq_group1")).toBe(true);
        expect(await storeMissing.has("sec_qq_group1")).toBe(false);
    });

    test("默认收紧 allowLegacyPlaintext=false：拒绝未加密明文文件", async () => {
        const dir = createTempDir();
        const secretsRoot = join(dir, "secrets");
        const store = new FileSecretStore({root: secretsRoot, masterKey: randomBytes(32)});
        await store.put("sec_rss_init", "ok");
        writeFileSync(join(secretsRoot, "sec_rss_legacy"), "plain-text-value", "utf8");

        await expect(store.read("sec_rss_legacy")).rejects.toMatchObject({
            code: "secret_plaintext_disallowed",
        });
    });

    test("启动期配置校验：双环境变量冲突、弱密钥与显式文件缺失全部 fail-closed", async () => {
        const dir = createTempDir();
        const secretsRoot = join(dir, "secrets");
        const validHex = randomBytes(32).toString("hex");

        const conflictStore = new FileSecretStore({
            root: secretsRoot,
            env: {
                [ENV_SECRET_MASTER_KEY]: validHex,
                [ENV_SECRET_MASTER_KEY_FILE]: join(dir, "custom.key"),
            },
        });
        await expect(conflictStore.verifyConfiguration()).rejects.toMatchObject({
            code: "secret_master_key_conflict",
        });

        const weakKeyStore = new FileSecretStore({
            root: secretsRoot,
            masterKey: "too-short-passphrase",
        });
        await expect(weakKeyStore.verifyConfiguration()).rejects.toMatchObject({
            code: "secret_master_key_invalid",
        });

        const missingFileStore = new FileSecretStore({
            root: secretsRoot,
            masterKeyFile: join(dir, "non-existent.key"),
        });
        await expect(missingFileStore.verifyConfiguration()).rejects.toMatchObject({
            code: "secret_master_key_missing",
        });
    });

    test("拒绝含冒号、路径穿越与空字符串的 secretRef", async () => {
        const dir = createTempDir();
        const store = new FileSecretStore({root: join(dir, "secrets"), masterKey: randomBytes(32)});

        for (const badRef of ["", "../escape", "sub/ref", "secret:colon", "a\\b", "."]) {
            await expect(store.put(badRef, "v")).rejects.toBeInstanceOf(SecretStoreError);
            await expect(store.put(badRef, "v")).rejects.toMatchObject({code: "secret_ref_invalid"});
        }
    });

    test("并发首次写入共享同一自动生成的本地主密钥且不互相覆盖", async () => {
        const dir = createTempDir();
        const secretsRoot = join(dir, "secrets");
        const store1 = new FileSecretStore({root: secretsRoot, env: {}});
        const store2 = new FileSecretStore({root: secretsRoot, env: {}});

        await Promise.all([
            store1.put("sec_rss_one", "value-1"),
            store2.put("sec_rss_two", "value-2"),
        ]);

        const store3 = new FileSecretStore({root: secretsRoot, env: {}});
        expect(await store3.read("sec_rss_one")).toBe("value-1");
        expect(await store3.read("sec_rss_two")).toBe("value-2");
    });
});
