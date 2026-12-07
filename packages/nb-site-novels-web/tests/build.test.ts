import {describe, expect, it} from "bun:test";
import {existsSync, readdirSync, readFileSync, statSync} from "node:fs";
import {join} from "node:path";
import {gzipSync} from "node:zlib";

const PKG_ROOT = join(import.meta.dir, "..");
const DIST_DIR = join(PKG_ROOT, "dist");
const ENTRY_GZIP_LIMIT_BYTES = 90 * 1024;

describe("nb-site-novels-web 生产构建与体积预算", () => {
    it("vite build 零 stderr 警告，产出 index.html、appearance.js，且入口 JS gzip <= 90 KB", async () => {
        const proc = Bun.spawn([process.execPath, "run", "--silent", "build"], {
            cwd: PKG_ROOT,
            stdout: "pipe",
            stderr: "pipe",
        });
        const [code, stdout, stderr] = await Promise.all([
            proc.exited,
            new Response(proc.stdout).text(),
            new Response(proc.stderr).text(),
        ]);
        expect({code, stderr, stdoutHead: stdout.slice(0, 200)}).toMatchObject({code: 0, stderr: ""});

        const indexHtml = readFileSync(join(DIST_DIR, "index.html"), "utf8");
        expect(indexHtml).toContain("/appearance.js");
        expect(existsSync(join(DIST_DIR, "appearance.js"))).toBe(true);

        const entryMatch = indexHtml.match(/<script type="module"[^>]+src="([^"]+)"/u);
        expect(entryMatch).not.toBeNull();
        const entryPath = join(DIST_DIR, entryMatch![1]!.replace(/^\//u, ""));
        const entryRaw = readFileSync(entryPath);
        const entryGzip = gzipSync(entryRaw).byteLength;
        expect(entryGzip).toBeLessThanOrEqual(ENTRY_GZIP_LIMIT_BYTES);

        // 入口块不包含 TypeBox 运行时特征
        expect(entryRaw.toString("utf8")).not.toContain("TypeBox");
        // 确认懒加载拆块生效（assets 目录存在多个 js chunk）
        const jsChunks = readdirSync(join(DIST_DIR, "assets")).filter((f) => f.endsWith(".js"));
        expect(jsChunks.length).toBeGreaterThanOrEqual(3);
        expect(statSync(entryPath).size).toBeGreaterThan(0);
    }, 60_000);
});
