/**
 * 公开子路径 `./manifest-file`：读一个插件文件夹根上的清单、查它列出的入口文件与消息目录，核对清单与发布说明是不是同一个插件
 * 版本。应用安装时与市场收录时查的是同一套：少查一项，市场就会收下装不上的包。只给后端。
 */

import {lstat, readFile} from "node:fs/promises";
import {join} from "node:path";

import type {ManifestFormat, PluginManifest} from "@notnotype/nb-runtime/plugin-manifest";

import {brief, errno} from "./error-text";

export * from "./catalogs";

/** 清单文件的大小上限；正常的 `package.json` 远小于它。 */
export const MANIFEST_LIMIT = 1024 * 1024;

export type ManifestFileRead =
    | {readonly ok: true; readonly raw: unknown; readonly manifest: PluginManifest}
    /** `raw` 是能解析出来时的 JSON，调用方据此给出比“清单无效”更具体的原因。 */
    | {readonly ok: false; readonly code: "manifest-invalid" | "path-rejected"; readonly detail: string; readonly problems?: ReadonlyArray<string>; readonly raw?: unknown};

/** 读插件文件夹根上的 `package.json` 并按第三方插件的规则校验清单；`package.json` 本身是符号链接时拒绝。 */
export async function installedManifest(directory: string, format: ManifestFormat): Promise<ManifestFileRead> {
    const file = join(directory, "package.json");
    let text: string;
    try {
        const info = await lstat(file);
        if (info.isSymbolicLink()) return {ok: false, code: "path-rejected", detail: "package.json 是符号链接"};
        if (!info.isFile()) return {ok: false, code: "manifest-invalid", detail: "插件文件夹根上没有 package.json"};
        if (info.size > MANIFEST_LIMIT) return {ok: false, code: "manifest-invalid", detail: `package.json 超过 ${String(MANIFEST_LIMIT)} 字节`};
        text = await readFile(file, "utf8");
    } catch (error) {
        return {ok: false, code: "manifest-invalid", detail: errno(error) === "ENOENT" ? "插件文件夹根上没有 package.json" : `读取 package.json 失败：${brief(error)}`};
    }
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return {ok: false, code: "manifest-invalid", detail: "package.json 不是合法 JSON"};
    }
    const read = format.read(raw);
    if (read.status !== "valid") {
        const problems = read.problems.map((problem) => `${problem.path === "" ? "（根）" : problem.path}：${problem.message}`);
        // 启动时的“没有登记”原因只有这一句（不带问题列表），写出第一处问题。
        const more = problems.length > 1 ? `，另有 ${String(problems.length - 1)} 处` : "";
        return {ok: false, code: "manifest-invalid", detail: `清单有错误：${problems[0] ?? ""}${more}`, problems, raw};
    }
    return {ok: true, raw, manifest: read.manifest};
}

/** 清单里入口文件不是普通文件的那些 `main`。 */
export async function missingEntries(directory: string, manifest: PluginManifest): Promise<string[]> {
    const missing: string[] = [];
    for (const entry of manifest.entries) {
        try {
            if (!(await lstat(join(directory, entry.main))).isFile()) missing.push(entry.main);
        } catch {
            missing.push(entry.main);
        }
    }
    return missing;
}

/**
 * 包里清单的 id、版本与发布方说的（包说明或市场索引）对不上时交回说明，对得上交回 null。发布说明是选版本的依据，对不上说明
 * 发布有误或被调换。`source` 写进说明，指出另一边是哪份文件。
 */
export function manifestMismatch(source: "包说明" | "索引", expected: {readonly id: string; readonly version: string}, manifest: PluginManifest): string | null {
    if (manifest.id === expected.id && manifest.version === expected.version) return null;
    return `${source}写的是 ${expected.id}@${expected.version}，包里的清单是 ${manifest.id}@${manifest.version}`;
}
