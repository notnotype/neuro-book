/**
 * 官方小说站前端静态与架构守卫（t06 计划 I1、I5、I13）：
 * 1. 只允许从 `@notnotype/nb-site-novels-contract/constants` 导入，绝不导入带 TypeBox 运行时的主入口或后端包；
 * 2. 组件与样式中零字面 hex（`#rgb`/`#rrggbb`）、零 `cubic-bezier(`、零 `<Banner`；
 * 3. 全包仅 `SanitizedBlockHtml.vue` 允许绑定 `v-html`。
 */
import {describe, expect, it} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {join, relative} from "node:path";

const PKG_ROOT = join(import.meta.dir, "..");
const SRC_ROOT = join(PKG_ROOT, "src");

function walkFiles(dir: string, exts: readonly string[]): string[] {
    return readdirSync(dir, {withFileTypes: true, recursive: true})
        .filter((e) => e.isFile() && exts.some((ext) => e.name.endsWith(ext)))
        .map((e) => join(e.parentPath, e.name))
        .filter((p) => !p.endsWith(".test.ts") && !p.endsWith(".dom.test.ts"));
}

describe("nb-site-novels-web 静态与边界守卫", () => {
    it("src/ 仅从 @notnotype/nb-site-novels-contract/constants 导入，不引入 TypeBox 或服务端包", () => {
        const files = walkFiles(SRC_ROOT, [".ts", ".vue"]);
        const violations: string[] = [];
        for (const file of files) {
            const text = readFileSync(file, "utf8");
            for (const match of text.matchAll(/from\s+["']([^"']+)["']/gu)) {
                const spec = match[1]!;
                if (spec === "@notnotype/nb-site-novels-contract" || spec === "typebox" || spec.startsWith("@notnotype/nb-site-novels") && spec !== "@notnotype/nb-site-novels-contract/constants") {
                    violations.push(`${relative(SRC_ROOT, file)}: ${spec}`);
                }
                if (spec.startsWith("@notnotype/nb-site-server") || spec.startsWith("@notnotype/nb-site-identity")) {
                    violations.push(`${relative(SRC_ROOT, file)}: ${spec}`);
                }
            }
        }
        expect(violations).toEqual([]);
    });

    it("全包仅 SanitizedBlockHtml.vue 允许使用 v-html", () => {
        const vueFiles = walkFiles(SRC_ROOT, [".vue"]);
        const vHtmlFiles = vueFiles
            .filter((file) => /\bv-html\b/u.test(readFileSync(file, "utf8")))
            .map((file) => relative(SRC_ROOT, file));
        expect(vHtmlFiles).toEqual(["components/SanitizedBlockHtml.vue"]);
    });

    it("组件与 CSS 零字面 hex、零 cubic-bezier、零 Banner 组件", () => {
        const files = walkFiles(SRC_ROOT, [".vue", ".css"]);
        const hexViolations: string[] = [];
        const bezierViolations: string[] = [];
        const bannerViolations: string[] = [];

        for (const file of files) {
            const rel = relative(SRC_ROOT, file);
            const text = readFileSync(file, "utf8");
            // 排除 placeholder="#4a6b5d" 这种表单示例属性与正则字面量
            const stripped = text
                .replace(/placeholder=["']#[0-9a-fA-F]{3,8}["']/gu, "")
                .replace(/\/\^#\[0-9a-fA-F\]\{[^}]+\}\$\/u/gu, "");
            if (/#[0-9a-fA-F]{3,8}\b/u.test(stripped)) {
                hexViolations.push(rel);
            }
            if (/cubic-bezier\(/iu.test(text)) {
                bezierViolations.push(rel);
            }
            if (/<Banner\b|\bBanner\b.*@notnotype\/nb-ui/u.test(text)) {
                bannerViolations.push(rel);
            }
        }
        expect(hexViolations).toEqual([]);
        expect(bezierViolations).toEqual([]);
        expect(bannerViolations).toEqual([]);
    });
});
