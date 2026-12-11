/**
 * 启动期核对前端产物目录里的 `legal-manifest.json`（`site.operations` 输出 1、输出 12、输出 15；w00059 t03）：
 * 仅在 `serve` 时调用（`migrate`/`backup`/模块命令不检查）。
 *
 * - 清单文件不存在（`ENOENT`）：放行（兼容不含条款清单的最小测试夹具目录）；
 * - 存在但路径逃逸（符号链接指向目录外）、断链、非普通文件、不可读、JSON/schema 无效或版本不是真实日期：
 *   报对应目录环境变量（`NB_SITE_WEB_DIR`、`NB_SITE_NOVELS_WEB_DIR` 或 `NB_SITE_MARKET_WEB_DIR`）的 `bad_format`；
 * - 清单里的 `termsVersion` 与 `NB_SITE_IDENTITY_TERMS_VERSION` 不一致：
 *   报 `NB_SITE_IDENTITY_TERMS_VERSION` 的 `legal_version_mismatch`。
 */

import {lstatSync, readFileSync, realpathSync, statSync} from "node:fs";
import {join} from "node:path";

import type {ConfigProblem} from "./module";
import {isInsideDir} from "./paths";

export const LEGAL_MANIFEST_FILE = "legal-manifest.json";
export const LEGAL_MANIFEST_SCHEMA = "nbook.site-legal-manifest/v1";

const DATE = /^\d{4}-\d{2}-\d{2}$/u;

function isRealDate(value: string): boolean {
    if (!DATE.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * 核对已通过 `parseWebDir` 校验的产物目录中的 `legal-manifest.json` 与 `expectedTermsVersion`。
 * `expectedTermsVersion` 为 `undefined` 时仍会校验清单存在时的格式，但不做版本比对。
 */
export function checkLegalManifest(
    webDir: string,
    expectedTermsVersion: string | undefined,
    envName: "NB_SITE_WEB_DIR" | "NB_SITE_NOVELS_WEB_DIR" | "NB_SITE_MARKET_WEB_DIR" = "NB_SITE_WEB_DIR",
): ConfigProblem | undefined {
    const manifestPath = join(webDir, LEGAL_MANIFEST_FILE);
    try {
        lstatSync(manifestPath);
    } catch (error) {
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        if (code === "ENOENT") return undefined;
        return {name: envName, problem: "bad_format"};
    }

    let raw: string;
    try {
        const real = realpathSync(manifestPath);
        if (!isInsideDir(webDir, real) || !statSync(real).isFile()) {
            return {name: envName, problem: "bad_format"};
        }
        raw = readFileSync(real, "utf8");
    } catch {
        return {name: envName, problem: "bad_format"};
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {name: envName, problem: "bad_format"};
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return {name: envName, problem: "bad_format"};
    }
    const keys = Object.keys(parsed);
    const {schema, termsVersion} = parsed as {schema?: unknown; termsVersion?: unknown};
    if (keys.length !== 2 || schema !== LEGAL_MANIFEST_SCHEMA || typeof termsVersion !== "string" || !isRealDate(termsVersion)) {
        return {name: envName, problem: "bad_format"};
    }
    if (expectedTermsVersion !== undefined && termsVersion !== expectedTermsVersion) {
        return {name: "NB_SITE_IDENTITY_TERMS_VERSION", problem: "legal_version_mismatch"};
    }
    return undefined;
}
