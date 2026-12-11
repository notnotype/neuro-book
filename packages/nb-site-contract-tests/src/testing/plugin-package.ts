/**
 * 现场打插件包与包说明（格式照 `runtime.plugin-sources` 的“输入与前置条件”）：给假 GitHub 当 Release 附件。不含断言。
 *
 * 坏包分两层，按要测的那一项选：
 * - 包说明与登记或标签对不上（`site.market` 输出 6.1）：直接用别的 `id`、`version` 打，包说明与文件名自己一致；
 * - 包里的清单与包说明对不上（输出 6.4）：`manifest` 覆盖清单字段；
 * - sha256 不符（输出 6.3）：`info: {sha256: …}`；
 * - 路径越界（输出 6.4）：`files: {"../escape.txt": …}`，条目名原样写进 zip。
 *
 * `info` 覆盖了 `id` 或 `version` 时，`file` 跟着重算：`file` 与两者对不上的包说明本身不合格，按 plugin-sources 输出 6
 * 那个 Release 会被当作没有包说明跳过，测不到想测的那一项。
 */

import {createHash} from "node:crypto";

import {zipSync, type Zippable} from "fflate";

export const PACKAGE_INFO_FILE = "nbook-plugin.json";

export interface PluginPackageOptions {
    /** `publisher.name`。 */
    readonly id: string;
    readonly version: string;
    /** 清单与包说明之外的文件；键是包里的条目名。 */
    readonly files?: Readonly<Record<string, string | Uint8Array>>;
    /** 盖在清单（`package.json`）上。 */
    readonly manifest?: Readonly<Record<string, unknown>>;
    /** 盖在包说明上。 */
    readonly info?: Readonly<Record<string, unknown>>;
}

export interface PluginPackage {
    /** 包的文件名，取包说明里的 `file`。 */
    readonly fileName: string;
    readonly bytes: Uint8Array;
    /** 按 `bytes` 算出的 sha256（包说明里写的可能被 `info` 改过）。 */
    readonly sha256: string;
    readonly info: Readonly<Record<string, unknown>>;
    /** Release 的两个附件：包说明与包，直接交给 `FakeRepository.release`。 */
    readonly assets: Readonly<Record<string, string | Uint8Array>>;
}

export function buildPluginPackage(options: PluginPackageOptions): PluginPackage {
    const dot = options.id.indexOf(".");
    const manifest = {
        publisher: options.id.slice(0, dot),
        name: options.id.slice(dot + 1),
        version: options.version,
        engines: {neurobook: ">=0.1.0"},
        entries: {},
        ...options.manifest,
    };
    const encoder = new TextEncoder();
    const entries: Zippable = {"package.json": encoder.encode(JSON.stringify(manifest, null, 2))};
    for (const [name, content] of Object.entries(options.files ?? {})) entries[name] = typeof content === "string" ? encoder.encode(content) : content;
    // 时间戳固定：同样的输入打出同样的字节，sha256 可比。
    const bytes = zipSync(entries, {mtime: new Date(2026, 0, 1)});
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const id = options.info?.id ?? options.id;
    const version = options.info?.version ?? options.version;
    const info: Record<string, unknown> = {
        schema: "nbook.plugin-package/v1",
        id,
        version,
        engines: {neurobook: ">=0.1.0"},
        contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
        file: `${String(id)}-${String(version)}.nbook.zip`,
        size: bytes.byteLength,
        sha256,
        ...options.info,
    };
    const fileName = String(info.file);
    return {fileName, bytes, sha256, info, assets: {[PACKAGE_INFO_FILE]: JSON.stringify(info), [fileName]: bytes}};
}
