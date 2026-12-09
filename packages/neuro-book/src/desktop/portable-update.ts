/**
 * 更新器不可用时的“有新版本”检查（docs/specs/runtime/desktop-update.md 输出 10 的便携部分）。
 *
 * Electrobun 2.0.8 的更新器在程序不在 `%LOCALAPPDATA%\<标识>\<通道>\app` 下（便携包）时整个不可用，连检查也经它，
 * 于是便携版没有提示。这里让壳自己取更新清单 `<baseUrl>/<通道>-<系统>-<架构>-update.json`（与更新器取的是同一个文件，命名规则
 * 见 Hutch 产物与 `scripts/release/verify-update-feed.ts` 的 `PLATFORM_PREFIX`），只读版本，交给既有的 `UpdateController`
 * 的 `notify-only` 模式去判断“只升不降”和提示。下载与换上照旧不可用：`download`、`apply` 恒失败，`results` 为空。
 *
 * 网络请求由适配层（`desktop/src/bun/index.ts`）经 `readManifest` 注入，本文件不碰网络，Linux 上能测。
 */

import type {CheckResult, UpdaterPort, UpdateTarget} from "./update-install";

/** Electrobun 的系统与架构名（清单文件名里的两段）；不认识的平台没有清单可取。 */
const OS_NAMES: Readonly<Record<string, string>> = {win32: "win", darwin: "macos", linux: "linux"};
const ARCH_NAMES: Readonly<Record<string, string>> = {x64: "x64", arm64: "arm64"};

/** 清单的大小上限：真实的清单只有几百字节，超过它的不是清单。适配层读响应体时用同一个上限。 */
export const MANIFEST_LIMIT_BYTES = 64 * 1024;

/** 取 `version.json` 里的更新源 `baseUrl`；缺失、不是字符串或不是 http(s) 地址时为空串。 */
export function parseBaseUrl(text: string): string {
    let document: unknown;
    try {
        document = JSON.parse(text);
    } catch {
        return "";
    }
    if (typeof document !== "object" || document === null || Array.isArray(document)) return "";
    const value = (document as Record<string, unknown>).baseUrl;
    if (typeof value !== "string") return "";
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:" ? value : "";
    } catch {
        return "";
    }
}

/**
 * 更新清单的地址；更新源、通道为空或平台不认识时 null（调用方记日志、不检查）。
 * `platform`、`arch` 取 `process.platform` 与 `process.arch`。
 */
export function updateManifestUrl(source: {readonly baseUrl: string; readonly channel: string}, platform: string, arch: string): string | null {
    const os = OS_NAMES[platform];
    const architecture = ARCH_NAMES[arch];
    if (os === undefined || architecture === undefined || source.baseUrl === "" || source.channel === "" || !/^[A-Za-z0-9_-]+$/u.test(source.channel)) return null;
    return `${source.baseUrl.replace(/\/+$/u, "")}/${source.channel}-${os}-${architecture}-update.json`;
}

/**
 * 读清单里的版本与哈希。只做形状上的核对（是 JSON 对象、两个字段是非空字符串）；版本是不是稳定版本号、是不是更高，
 * 由 `UpdateController` 判断（与更新器路径同一处）。
 */
export function parseUpdateManifest(text: string): CheckResult {
    let document: unknown;
    try {
        document = JSON.parse(text);
    } catch {
        return {ok: false, error: "the update manifest is not JSON"};
    }
    if (typeof document !== "object" || document === null || Array.isArray(document)) return {ok: false, error: "the update manifest is not an object"};
    const {version, hash} = document as Record<string, unknown>;
    if (typeof version !== "string" || version === "") return {ok: false, error: "the update manifest has no version"};
    if (typeof hash !== "string" || hash === "") return {ok: false, error: "the update manifest has no hash"};
    return {ok: true, version, hash};
}

export interface ManifestOnlyUpdaterOptions {
    readonly local: UpdateTarget;
    readonly manifestUrl: string;
    /** 取这个地址的正文（适配层的网络请求）；失败、状态不是 200、超过 `MANIFEST_LIMIT_BYTES` 时抛错。 */
    readonly readManifest: (url: string) => Promise<string>;
}

/** 只会检查的更新器：下载、换上恒失败（便携版不自动更新），所以控制器只能是 `notify-only` 模式。方法都不抛错。 */
export function createManifestOnlyUpdater(options: ManifestOnlyUpdaterOptions): UpdaterPort {
    const unsupported = "the updater is unavailable; this build can only be told about new versions";
    return {
        local: options.local,
        async check() {
            try {
                return parseUpdateManifest(await options.readManifest(options.manifestUrl));
            } catch (error) {
                return {ok: false, error: error instanceof Error ? error.message : String(error)};
            }
        },
        download: () => Promise.resolve({ok: false, error: unsupported}),
        apply: () => Promise.resolve({failed: unsupported}),
        results: () => Promise.resolve([]),
        helperRunning: () => Promise.resolve(false),
    };
}
