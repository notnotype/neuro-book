/**
 * 站点图标是外壳包里原件的一份拷贝：`index.html` 引站点自己的文件（Vite 只处理本包 `src/` 里的静态资源引用），原件换了而这里
 * 没跟着换时两个站的图标就对不上。
 */

import {describe, expect, it} from "bun:test";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

describe("品牌资源", () => {
    it("站点图标与外壳包里的原件逐字节相同", () => {
        const original = fileURLToPath(import.meta.resolve("@notnotype/nb-site-shell/brand/favicon.svg"));
        const copy = join(import.meta.dir, "..", "src", "assets", "favicon.svg");
        expect(readFileSync(copy).equals(readFileSync(original))).toBe(true);
    });
});
