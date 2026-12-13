/**
 * 市场网页静态与架构守卫：
 * 1. 只允许从 `@notnotype/nb-site-market-contract/constants` 导入，绝不导入带 TypeBox 运行时的主入口或后端包；
 * 2. 组件与样式中零字面 hex、零 `cubic-bezier(`、零 `<Banner`；
 * 3. 全包零 `v-html`：插件的说明文字一律按纯文本显示；
 * 4. 零外站地址：内容安全策略只放行本站的图片、字体与脚本，页面里写死的外站地址在线上都是坏的；
 * 5. 站点图标是共用外壳包原件的逐字节副本。
 */
import {describe, expect, it} from "bun:test";
import {readdirSync, readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {join, relative} from "node:path";

const PKG_ROOT = join(import.meta.dir, "..");
const SRC_ROOT = join(PKG_ROOT, "src");

function walkFiles(dir: string, exts: readonly string[]): string[] {
    return readdirSync(dir, {withFileTypes: true, recursive: true})
        .filter((e) => e.isFile() && exts.some((ext) => e.name.endsWith(ext)))
        .map((e) => join(e.parentPath, e.name))
        .filter((p) => !p.endsWith(".test.ts") && !p.endsWith(".dom.test.ts"));
}

describe("nb-site-market-web 静态与边界守卫", () => {
    it("src/ 仅从合同包的 ./constants 导入，不引入 TypeBox 或服务端包", () => {
        const violations: string[] = [];
        for (const file of walkFiles(SRC_ROOT, [".ts", ".vue"])) {
            for (const match of readFileSync(file, "utf8").matchAll(/from\s+["']([^"']+)["']/gu)) {
                const spec = match[1]!;
                const contract = spec.startsWith("@notnotype/nb-site-market-contract") && spec !== "@notnotype/nb-site-market-contract/constants";
                if (contract || spec === "typebox" || spec.startsWith("@notnotype/nb-site-server") || spec.startsWith("@notnotype/nb-site-identity")) {
                    violations.push(`${relative(SRC_ROOT, file)}: ${spec}`);
                }
            }
        }
        expect(violations).toEqual([]);
    });

    it("全包零 v-html", () => {
        const found = walkFiles(SRC_ROOT, [".vue"])
            .filter((file) => /\bv-html\b/u.test(readFileSync(file, "utf8")))
            .map((file) => relative(SRC_ROOT, file));
        expect(found).toEqual([]);
    });

    it("组件与 CSS 零字面 hex、零 cubic-bezier、零 Banner 组件", () => {
        const hex: string[] = [];
        const bezier: string[] = [];
        const banner: string[] = [];
        for (const file of walkFiles(SRC_ROOT, [".vue", ".css"])) {
            const rel = relative(SRC_ROOT, file);
            const text = readFileSync(file, "utf8");
            if (/#[0-9a-fA-F]{3,8}\b/u.test(text)) hex.push(rel);
            if (/cubic-bezier\(/iu.test(text)) bezier.push(rel);
            if (/<Banner\b|\bBanner\b.*@notnotype\/nb-ui/u.test(text)) banner.push(rel);
        }
        expect({hex, bezier, banner}).toEqual({hex: [], bezier: [], banner: []});
    });

    it("源码里没有写死的外站地址（图片、字体、脚本都只能来自本站）", () => {
        const external: string[] = [];
        for (const file of walkFiles(SRC_ROOT, [".vue", ".ts", ".css", ".html"])) {
            // `nb-site-shell` 品牌的外链、示例里的说明文字都不在这里：这里只看本包的源码。
            for (const match of readFileSync(file, "utf8").matchAll(/(?:src|href|url\()\s*=?\s*["']?(https?:\/\/[^"')\s]+)/gu)) {
                external.push(`${relative(SRC_ROOT, file)}: ${match[1]!}`);
            }
        }
        expect(external).toEqual([]);
    });

    it("站点图标与共用外壳包的原件逐字节相同", () => {
        const original = createRequire(join(PKG_ROOT, "package.json")).resolve("@notnotype/nb-site-shell/brand/favicon.svg");
        expect(readFileSync(join(SRC_ROOT, "assets", "favicon.svg")).equals(readFileSync(original))).toBe(true);
    });
});
