/**
 * Cosmos 零依赖 AES-256-GCM v1 + AAD 静态加密凭据存储（移植自旧仓 ADR-0036）：
 * - 新仓收紧 `allowLegacyPlaintext` 默认为 `false`（严格 fail-closed）；
 * - 支持无冒号 `sec_<domain>_<id>` 规范（兼容消除 Windows NTFS ADS 隐患）；
 * - 本地 32B 主密钥 `secret-master.key` 原子落盘于 `secrets/` 目录之外；
 * - 启动期 `verifyConfiguration()` 对密钥冲突、格式非法或已损坏密钥拒绝放行。
 */

import {createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID} from "node:crypto";
import {access, link, mkdir, open, readdir, readFile, rename, unlink, writeFile} from "node:fs/promises";
import {basename, dirname, isAbsolute, join, relative, resolve} from "node:path";

import type {CosmosSecretsService, SecretMasterKeySource, SecretStoreConfigurationSummary} from "../shared/contracts";

export const SECRET_ENVELOPE_PREFIX = "cosmos-secret:";
export const SECRET_ENVELOPE_VERSION = "v1";
export const DEFAULT_MASTER_KEY_FILENAME = "secret-master.key";
export const ENV_SECRET_MASTER_KEY = "COSMOS_SECRET_MASTER_KEY";
export const ENV_SECRET_MASTER_KEY_FILE = "COSMOS_SECRET_MASTER_KEY_FILE";

/** 推荐的无冒号凭据引用格式：`sec_<domain>_<id>`。 */
export const CANONICAL_SECRET_REF_PATTERN = /^sec_[a-z][a-z0-9-]{0,31}_[a-zA-Z0-9_-]{1,64}$/u;

const ENVELOPE_VERSION_PREFIX = `${SECRET_ENVELOPE_PREFIX}v`;
const ENVELOPE_VERSION_PATTERN = /^cosmos-secret:v([1-9][0-9]*):/;
const KEY_ID_PATTERN = /^k[0-9a-f]{12}$/;
const HEX_32_BYTES_PATTERN = /^[0-9a-fA-F]{64}$/;
const BASE64URL_32_BYTES_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const BASE64_32_BYTES_PATTERN = /^[A-Za-z0-9+/]{43}=?$/;
const BASE64URL_IV_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const BASE64URL_TAG_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const BASE64URL_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;
const UTF8_STRICT_DECODER = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true});
const LINK_UNSUPPORTED_CODES: Record<string, true> = {
    EPERM: true,
    EXDEV: true,
    ENOTSUP: true,
    ENOSYS: true,
    EACCES: true,
};
const MASTER_KEY_READ_RETRY_LIMIT = 5;
const MASTER_KEY_READ_RETRY_DELAY_MS = 10;

export type SecretStoreErrorCode =
    | "secret_ref_invalid"
    | "secret_master_key_conflict"
    | "secret_master_key_invalid"
    | "secret_master_key_missing"
    | "secret_master_key_insecure"
    | "secret_envelope_unsupported"
    | "secret_envelope_invalid"
    | "secret_key_mismatch"
    | "secret_decrypt_failed"
    | "secret_plaintext_disallowed";

export class SecretStoreError extends Error {
    readonly code: SecretStoreErrorCode;

    constructor(code: SecretStoreErrorCode, message: string) {
        super(message);
        this.name = "SecretStoreError";
        this.code = code;
    }
}

export interface SecretStoreLogger {
    info(event: string, fields?: Record<string, unknown>): void;
    warn(event: string, fields?: Record<string, unknown>): void;
}

export interface FileSecretStoreConfig {
    readonly root: string;
    readonly masterKey?: Uint8Array | string;
    readonly masterKeyFile?: string;
    readonly env?: Readonly<Record<string, string | undefined>>;
    /** 默认 `false`：全新 Cosmos 状态根拒绝未加密明文凭据文件。 */
    readonly allowLegacyPlaintext?: boolean;
    readonly logger?: SecretStoreLogger;
}

interface ResolvedMasterKey {
    readonly bytes: Buffer;
    readonly keyId: string;
}

type MasterKeyDescriptor =
    | {readonly kind: "inline"; readonly source: "explicit" | "env"; readonly key: ResolvedMasterKey}
    | {readonly kind: "file"; readonly source: "explicit_file" | "local_file"; readonly path: string; readonly autoCreate: boolean};

interface ParsedEnvelopeV1 {
    readonly keyId: string;
    readonly iv: Buffer;
    readonly tag: Buffer;
    readonly ciphertext: Buffer;
}

export function formatSecretRef(domain: string, id: string): string {
    const ref = `sec_${domain}_${id}`;
    if (!CANONICAL_SECRET_REF_PATTERN.test(ref)) {
        throw new SecretStoreError("secret_ref_invalid", `Secret ref does not match sec_<domain>_<id>: ${ref}`);
    }
    return ref;
}

function readNodeErrorCode(error: unknown): string | undefined {
    if (error instanceof Error && "code" in error && typeof error.code === "string") {
        return error.code;
    }
    return undefined;
}

function readTrimmedEnv(env: Readonly<Record<string, string | undefined>>, key: string): string | null {
    const raw = env[key];
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
}

function deriveKeyId(keyBytes: Buffer): string {
    const digest = createHash("sha256")
        .update("cosmos-secret-key-id:v1:")
        .update(keyBytes)
        .digest("hex")
        .slice(0, 12);
    return `k${digest}`;
}

function parseMasterKeyBytes(input: Uint8Array | string): Buffer {
    if (input instanceof Uint8Array) {
        if (input.byteLength !== 32) {
            throw new SecretStoreError(
                "secret_master_key_invalid",
                "SecretStore master key must be exactly 32 bytes.",
            );
        }
        return Buffer.from(input);
    }

    const trimmed = input.trim();
    if (trimmed.length === 0) {
        throw new SecretStoreError(
            "secret_master_key_invalid",
            "SecretStore master key must decode to exactly 32 bytes (64 hex chars or base64/base64url).",
        );
    }

    if (HEX_32_BYTES_PATTERN.test(trimmed)) {
        return Buffer.from(trimmed, "hex");
    }

    if (BASE64URL_32_BYTES_PATTERN.test(trimmed)) {
        const buf = Buffer.from(trimmed, "base64url");
        if (buf.length === 32 && buf.toString("base64url") === trimmed) {
            return buf;
        }
    }

    if (BASE64_32_BYTES_PATTERN.test(trimmed)) {
        const normalized = trimmed.endsWith("=") ? trimmed : `${trimmed}=`;
        const buf = Buffer.from(normalized, "base64");
        if (buf.length === 32 && buf.toString("base64") === normalized) {
            return buf;
        }
    }

    throw new SecretStoreError(
        "secret_master_key_invalid",
        "SecretStore master key must decode to exactly 32 bytes (64 hex chars or base64/base64url).",
    );
}

function buildEnvelopeAad(keyId: string, secretRef: string): Buffer {
    return Buffer.from(`${SECRET_ENVELOPE_PREFIX}${SECRET_ENVELOPE_VERSION}:${keyId}:${secretRef}`, "utf8");
}

function encryptSecret(secretRef: string, plaintext: string, key: ResolvedMasterKey): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key.bytes, iv, {authTagLength: 16});
    cipher.setAAD(buildEnvelopeAad(key.keyId, secretRef));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${SECRET_ENVELOPE_PREFIX}${SECRET_ENVELOPE_VERSION}:${key.keyId}:${iv.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

function parseEnvelopeV1(raw: string): ParsedEnvelopeV1 {
    const versionMatch = ENVELOPE_VERSION_PATTERN.exec(raw);
    if (!versionMatch) {
        throw new SecretStoreError("secret_envelope_invalid", "Stored secret envelope is malformed.");
    }
    if (versionMatch[1] !== "1") {
        throw new SecretStoreError("secret_envelope_unsupported", "Unsupported secret envelope version.");
    }

    const parts = raw.split(":");
    if (parts.length !== 6 || parts[0] !== "cosmos-secret" || parts[1] !== SECRET_ENVELOPE_VERSION) {
        throw new SecretStoreError("secret_envelope_invalid", "Stored secret envelope is malformed.");
    }

    const [, , keyId, ivB64, tagB64, ctB64] = parts as [string, string, string, string, string, string];
    if (!KEY_ID_PATTERN.test(keyId) || !BASE64URL_IV_PATTERN.test(ivB64) || !BASE64URL_TAG_PATTERN.test(tagB64)) {
        throw new SecretStoreError("secret_envelope_invalid", "Stored secret envelope is malformed.");
    }

    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    if (
        iv.length !== 12
        || iv.toString("base64url") !== ivB64
        || tag.length !== 16
        || tag.toString("base64url") !== tagB64
    ) {
        throw new SecretStoreError("secret_envelope_invalid", "Stored secret envelope is malformed.");
    }

    let ciphertext: Buffer;
    if (ctB64.length === 0) {
        ciphertext = Buffer.alloc(0);
    } else {
        if (!BASE64URL_SEGMENT_PATTERN.test(ctB64)) {
            throw new SecretStoreError("secret_envelope_invalid", "Stored secret envelope is malformed.");
        }
        ciphertext = Buffer.from(ctB64, "base64url");
        if (ciphertext.toString("base64url") !== ctB64) {
            throw new SecretStoreError("secret_envelope_invalid", "Stored secret envelope is malformed.");
        }
    }

    return {keyId, iv, tag, ciphertext};
}

function decryptEnvelopeV1(secretRef: string, envelope: ParsedEnvelopeV1, key: ResolvedMasterKey): string {
    if (key.keyId !== envelope.keyId) {
        throw new SecretStoreError(
            "secret_key_mismatch",
            "Configured SecretStore master key does not match the stored secret keyId.",
        );
    }

    try {
        const decipher = createDecipheriv("aes-256-gcm", key.bytes, envelope.iv, {authTagLength: 16});
        decipher.setAAD(buildEnvelopeAad(envelope.keyId, secretRef));
        decipher.setAuthTag(envelope.tag);
        const plaintextBytes = Buffer.concat([decipher.update(envelope.ciphertext), decipher.final()]);
        return UTF8_STRICT_DECODER.decode(plaintextBytes);
    } catch {
        throw new SecretStoreError(
            "secret_decrypt_failed",
            "Stored secret failed integrity verification or decryption.",
        );
    }
}

/**
 * 读主密钥文件：在同一个文件描述符上先验证是普通文件、且组与其他用户没有任何权限（POSIX），再读内容。
 * 备份恢复或搬动文件后权限常被放宽，此时 AES 密文等于没有保密，所以直接拒绝而不是带病启动。
 * Windows 没有 POSIX 权限位，靠用户配置目录的 ACL，这里不检查。
 */
async function readKeyFileChecked(keyPath: string): Promise<string> {
    const handle = await open(keyPath, "r");
    try {
        if (process.platform !== "win32") {
            const info = await handle.stat();
            if (!info.isFile()) {
                throw new SecretStoreError("secret_master_key_insecure", "SecretStore master key path is not a regular file.");
            }
            if ((info.mode & 0o077) !== 0) {
                throw new SecretStoreError(
                    "secret_master_key_insecure",
                    "SecretStore master key file must not be accessible by group or other users (expected mode 0600).",
                );
            }
        }
        return await handle.readFile("utf8");
    } finally {
        await handle.close();
    }
}

async function readMasterKeyFile(
    keyPath: string,
    source: "explicit_file" | "local_file",
): Promise<ResolvedMasterKey> {
    let raw: string;
    try {
        raw = await readKeyFileChecked(keyPath);
    } catch (error) {
        if (readNodeErrorCode(error) === "ENOENT") {
            const message = source === "explicit_file"
                ? "Configured SecretStore master key file does not exist."
                : "Local SecretStore master key file is missing; cannot decrypt stored secret.";
            throw new SecretStoreError("secret_master_key_missing", message);
        }
        throw error;
    }

    const bytes = parseMasterKeyBytes(raw);
    return {bytes, keyId: deriveKeyId(bytes)};
}

async function readLocalMasterKeyAfterRace(keyPath: string): Promise<ResolvedMasterKey> {
    for (let attempt = 0; attempt <= MASTER_KEY_READ_RETRY_LIMIT; attempt += 1) {
        const raw = await readKeyFileChecked(keyPath);
        if (raw.trim().length > 0 || attempt === MASTER_KEY_READ_RETRY_LIMIT) {
            const bytes = parseMasterKeyBytes(raw);
            return {bytes, keyId: deriveKeyId(bytes)};
        }
        await Bun.sleep(MASTER_KEY_READ_RETRY_DELAY_MS);
    }

    throw new SecretStoreError(
        "secret_master_key_invalid",
        "SecretStore master key must decode to exactly 32 bytes (64 hex chars or base64/base64url).",
    );
}

/**
 * 解析不透明 SecretRef 对应的文件路径，并拒绝逃出 SecretStore 根或包含非法字符的引用。
 * 新仓推荐无冒号的 `sec_<domain>_<id>` 命名以彻底规避 Windows NTFS ADS 隐患。
 */
export function resolveSecretPath(config: FileSecretStoreConfig, secretRef: string): string {
    if (secretRef.length === 0) {
        throw new SecretStoreError("secret_ref_invalid", "Secret ref must not be empty.");
    }
    if (secretRef.includes("\0") || secretRef.includes("/") || secretRef.includes("\\") || secretRef.includes(":")) {
        throw new SecretStoreError(
            "secret_ref_invalid",
            "Secret ref must be a single colon-free filename (recommended: sec_<domain>_<id>).",
        );
    }
    if (secretRef === "." || secretRef === ".." || secretRef.startsWith(".secret-tmp-")) {
        throw new SecretStoreError("secret_ref_invalid", "Secret ref uses a reserved name.");
    }
    const resolvedRoot = resolve(config.root);
    const resolvedPath = resolve(resolvedRoot, secretRef);
    const relativePath = relative(resolvedRoot, resolvedPath);

    if (
        isAbsolute(secretRef)
        || relativePath === ""
        || relativePath.startsWith("..")
        || isAbsolute(relativePath)
    ) {
        throw new SecretStoreError("secret_ref_invalid", "Secret ref escapes the configured SecretStore root.");
    }

    return resolvedPath;
}

export class FileSecretStore implements CosmosSecretsService {
    private cachedKey: ResolvedMasterKey | null = null;
    private pendingKeyCreate: Promise<ResolvedMasterKey> | null = null;

    constructor(private readonly config: FileSecretStoreConfig) {}

    private allowLegacyPlaintext(): boolean {
        return this.config.allowLegacyPlaintext === true;
    }

    private resolveKeyDescriptor(): MasterKeyDescriptor {
        if (this.config.masterKey !== undefined) {
            const bytes = parseMasterKeyBytes(this.config.masterKey);
            return {
                kind: "inline",
                source: "explicit",
                key: {bytes, keyId: deriveKeyId(bytes)},
            };
        }

        if (this.config.masterKeyFile !== undefined) {
            const trimmed = this.config.masterKeyFile.trim();
            if (trimmed.length === 0) {
                throw new SecretStoreError(
                    "secret_master_key_invalid",
                    "Configured SecretStore master key file path must not be empty.",
                );
            }
            return {
                kind: "file",
                source: "explicit_file",
                path: resolve(trimmed),
                autoCreate: false,
            };
        }

        const env = this.config.env ?? process.env;
        const envKey = readTrimmedEnv(env, ENV_SECRET_MASTER_KEY);
        const envKeyFile = readTrimmedEnv(env, ENV_SECRET_MASTER_KEY_FILE);

        if (envKey !== null && envKeyFile !== null) {
            throw new SecretStoreError(
                "secret_master_key_conflict",
                "Configure either COSMOS_SECRET_MASTER_KEY or COSMOS_SECRET_MASTER_KEY_FILE, not both.",
            );
        }
        if (envKey !== null) {
            const bytes = parseMasterKeyBytes(envKey);
            return {
                kind: "inline",
                source: "env",
                key: {bytes, keyId: deriveKeyId(bytes)},
            };
        }
        if (envKeyFile !== null) {
            return {
                kind: "file",
                source: "explicit_file",
                path: resolve(envKeyFile),
                autoCreate: false,
            };
        }

        // 存放于 secrets/ 目录之外（<stateRoot>/secret-master.key），不污染凭据目录列表。
        return {
            kind: "file",
            source: "local_file",
            path: join(dirname(resolve(this.config.root)), DEFAULT_MASTER_KEY_FILENAME),
            autoCreate: true,
        };
    }

    /**
     * 主密钥只允许在没有任何已存凭据时懒生成。已有凭据却找不到主密钥说明密钥丢了：
     * 再生成一把会让同一状态根混着两批互不兼容的凭据，还会盖掉能用备份密钥恢复的密文，
     * 所以拒绝，要求先恢复密钥文件。
     */
    private async assertNoStoredSecrets(): Promise<void> {
        if ((await this.listRefs()).length > 0) {
            throw new SecretStoreError(
                "secret_master_key_missing",
                "Local SecretStore master key file is missing but encrypted secrets already exist; restore the key file instead of generating a new one.",
            );
        }
    }

    private async loadOrCreateLocalMasterKey(keyPath: string): Promise<ResolvedMasterKey> {
        try {
            return await readMasterKeyFile(keyPath, "local_file");
        } catch (error) {
            if (!(error instanceof SecretStoreError) || error.code !== "secret_master_key_missing") {
                throw error;
            }
        }

        try {
            await this.assertNoStoredSecrets();
        } catch (lostKeyError) {
            // 并发的另一个写入者可能刚好在我们读到“缺失”之后建好了密钥并写入了凭据：再读一次区分真丢失。
            try {
                return await readMasterKeyFile(keyPath, "local_file");
            } catch (rereadError) {
                const stillMissing = rereadError instanceof SecretStoreError && rereadError.code === "secret_master_key_missing";
                throw stillMissing ? lostKeyError : rereadError;
            }
        }
        await mkdir(dirname(keyPath), {recursive: true});
        const keyBytes = randomBytes(32);
        const encoded = `${keyBytes.toString("base64url")}\n`;
        const tmpPath = join(dirname(keyPath), `.secret-master-tmp-${process.pid}-${randomUUID()}`);
        let createdByUs = false;

        try {
            await writeFile(tmpPath, encoded, {mode: 0o600});
            try {
                await link(tmpPath, keyPath);
                createdByUs = true;
            } catch (linkError) {
                const code = readNodeErrorCode(linkError);
                if (code === "EEXIST") {
                    createdByUs = false;
                } else if (code !== undefined && LINK_UNSUPPORTED_CODES[code] === true) {
                    try {
                        await writeFile(keyPath, encoded, {flag: "wx", mode: 0o600});
                        createdByUs = true;
                    } catch (wxError) {
                        if (readNodeErrorCode(wxError) === "EEXIST") {
                            createdByUs = false;
                        } else {
                            throw wxError;
                        }
                    }
                } else {
                    throw linkError;
                }
            }
        } finally {
            await unlink(tmpPath).catch(() => undefined);
        }

        if (createdByUs) {
            const key: ResolvedMasterKey = {bytes: keyBytes, keyId: deriveKeyId(keyBytes)};
            this.config.logger?.info("secret_store.master_key.generated", {
                source: "local_file" satisfies SecretMasterKeySource,
                keyId: key.keyId,
            });
            return key;
        }

        return await readLocalMasterKeyAfterRace(keyPath);
    }

    private async resolveMasterKey(createIfMissing: boolean): Promise<ResolvedMasterKey> {
        const descriptor = this.resolveKeyDescriptor();
        if (descriptor.kind === "inline") {
            this.cachedKey = descriptor.key;
            return descriptor.key;
        }

        if (this.cachedKey !== null) {
            return this.cachedKey;
        }

        if (!createIfMissing || !descriptor.autoCreate) {
            const key = await readMasterKeyFile(descriptor.path, descriptor.source);
            this.cachedKey = key;
            return key;
        }

        if (this.pendingKeyCreate !== null) {
            return await this.pendingKeyCreate;
        }

        const promise = this.loadOrCreateLocalMasterKey(descriptor.path);
        this.pendingKeyCreate = promise;
        try {
            const key = await promise;
            this.cachedKey = key;
            return key;
        } finally {
            if (this.pendingKeyCreate === promise) {
                this.pendingKeyCreate = null;
            }
        }
    }

    async verifyConfiguration(): Promise<SecretStoreConfigurationSummary> {
        const descriptor = this.resolveKeyDescriptor();
        if (descriptor.kind === "inline") {
            this.cachedKey = descriptor.key;
            return {
                source: descriptor.source,
                keyId: descriptor.key.keyId,
                keyFilePath: null,
            };
        }

        if (descriptor.source === "explicit_file") {
            const key = await readMasterKeyFile(descriptor.path, "explicit_file");
            this.cachedKey = key;
            return {
                source: "explicit_file",
                keyId: key.keyId,
                keyFilePath: descriptor.path,
            };
        }

        try {
            const key = await readMasterKeyFile(descriptor.path, "local_file");
            this.cachedKey = key;
            return {
                source: "local_file",
                keyId: key.keyId,
                keyFilePath: descriptor.path,
            };
        } catch (error) {
            if (error instanceof SecretStoreError && error.code === "secret_master_key_missing") {
                await this.assertNoStoredSecrets();
                return {
                    source: "local_file",
                    keyId: null,
                    keyFilePath: descriptor.path,
                };
            }
            throw error;
        }
    }

    async put(secretRef: string, value: string): Promise<void> {
        const targetPath = resolveSecretPath(this.config, secretRef);
        const key = await this.resolveMasterKey(true);
        const envelope = encryptSecret(secretRef, value, key);
        await mkdir(dirname(targetPath), {recursive: true, mode: 0o700});

        const tmpPath = join(dirname(targetPath), `.secret-tmp-${process.pid}-${randomUUID()}`);
        try {
            await writeFile(tmpPath, envelope, {mode: 0o600});
            await rename(tmpPath, targetPath);
        } catch (error) {
            await unlink(tmpPath).catch(() => undefined);
            throw error;
        }
    }

    async read(secretRef: string): Promise<string | null> {
        this.resolveKeyDescriptor();
        const targetPath = resolveSecretPath(this.config, secretRef);
        let raw: string;
        try {
            raw = await readFile(targetPath, "utf8");
        } catch (error) {
            if (readNodeErrorCode(error) === "ENOENT") {
                return null;
            }
            throw error;
        }

        if (!raw.startsWith(ENVELOPE_VERSION_PREFIX)) {
            if (!this.allowLegacyPlaintext()) {
                throw new SecretStoreError(
                    "secret_plaintext_disallowed",
                    "Unencrypted legacy secret file is disallowed by configuration.",
                );
            }
            return raw;
        }

        const envelope = parseEnvelopeV1(raw);
        const key = await this.resolveMasterKey(false);
        return decryptEnvelopeV1(secretRef, envelope, key);
    }

    async has(secretRef: string): Promise<boolean> {
        const targetPath = resolveSecretPath(this.config, secretRef);
        try {
            await access(targetPath);
            return true;
        } catch (error) {
            if (readNodeErrorCode(error) === "ENOENT") {
                return false;
            }
            throw error;
        }
    }

    async delete(secretRef: string): Promise<boolean> {
        try {
            await unlink(resolveSecretPath(this.config, secretRef));
            return true;
        } catch (error) {
            if (readNodeErrorCode(error) === "ENOENT") {
                return false;
            }
            throw error;
        }
    }

    async listRefs(): Promise<readonly string[]> {
        try {
            const entries = await readdir(resolve(this.config.root), {withFileTypes: true});
            return entries
                .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
                .map((entry) => basename(entry.name))
                .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
        } catch (error) {
            if (readNodeErrorCode(error) === "ENOENT") {
                return [];
            }
            throw error;
        }
    }
}
