/**
 * 生产构建与访客入口的体积预算：真跑一次 `vite build`，从产物里看。
 *
 * 体积量的是入口的静态导入闭包（访客打开任何一页都要先下载的那些脚本），不是入口单个文件：只量一个文件时，拆出去又被静态导入的块不算数。
 * 认法与小说站前端的 `nb-site-novels-web/tests/build.test.ts` 相同：按 sourcemap 的来源认块里有哪些包。共用包的接法坏了（漏了它的样式入口、
 * `vite.config.ts` 的 `treeshake` 漏了它）只有真构建一次才看得出来。
 *
 * 构建只跑一次（`beforeAll`），几条测试读同一份产物。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {readdir, readFile, rm} from "node:fs/promises";
import {createRequire} from "node:module";
import {dirname, join, resolve} from "node:path";
import {gzipSync} from "node:zlib";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");
const VITE = join(dirname(createRequire(join(PACKAGE_ROOT, "package.json")).resolve("vite/package.json")), "bin", "vite.js");

/** 入口静态导入闭包 gzip 之后的上限。确实要加大时改这里并写明为什么。 */
const ENTRY_GZIP_LIMIT = 85 * 1024;

/** 认一个包：块的 sourcemap 里 `sources` 有这个包目录下的文件。Bun 的工作区把包装在 `node_modules/.bun/<包@版本>/node_modules/<包>/` 下，所以中间可以隔几层。 */
const fromPackage = (...names: readonly string[]): RegExp => new RegExp(`(?:^|/)node_modules/(?:.+/node_modules/)?(?:${names.join("|")})/`, "u");
/** 必然在入口里的两样：先确认按来源认得出，免得“不在入口里”那几条因为读不到来源而空过。 */
const ENTRY_PROBES: readonly RegExp[] = [fromPackage("vue-router"), /\/nb-ui\/src\/components\/[^/]+\/Progress\.vue$/u];
/** 访客入口不该带的：对话框与下拉菜单。 */
const POPUP_SOURCES: readonly RegExp[] = [
    new RegExp(`${fromPackage("reka-ui").source}dist/(?:Dialog|AlertDialog|Menu|DropdownMenu)/`, "u"),
    /\/nb-ui\/src\/components\/(?:feedback\/(?:Dialog|AlertDialog)|popup\/DropdownMenu)\.vue$/u,
];
/** 浏览器只从合同包的 `./constants` 取常量，产物里不该有 TypeBox 的运行时。 */
const TYPEBOX_SOURCE = fromPackage("typebox");
/** 清单里的键相对 Vite 的根 `src/`：站点版式与首页都按需加载。 */
const HOME_SOURCE = "pages/HomePage.vue";
const LAYOUT_SOURCE = "layouts/SiteLayout.vue";
/** 控制台与管理区的版式和页面：访客用不到，都按需加载，进了入口闭包就是预算被吃掉的信号。 */
const ACCOUNT_SOURCES = ["layouts/AccountLayout.vue", "pages/ConsolePage.vue", "pages/ConsolePluginPage.vue", "admin/AdminLayout.vue", "admin/QueuePage.vue", "admin/FeaturedPage.vue", "admin/PublishersPage.vue"] as const;
/** 块的原始（未压缩）字节上限：没有哪个块该长到这个数。 */
const CHUNK_LIMIT = 600_000;

/** Vite 清单（`.vite/manifest.json`）里一个块的样子：`imports` 是别的块在清单里的键。 */
interface ManifestChunk {
    readonly file: string;
    readonly isEntry?: boolean;
    readonly isDynamicEntry?: boolean;
    readonly imports?: readonly string[];
}

let root = "";
let outDir = "";
let build: {readonly exitCode: number; readonly stderr: string} | undefined;

beforeAll(async () => {
    root = await createTestTmpRoot("nb-site-market-web-build", "nb-site-market-web vite build");
    outDir = join(root, "dist");
    // `bun test` 把 `NODE_ENV` 设成 `test`，子进程继承下来时 Vite 打出带开发版 Vue 的产物，量到的体积与线上不符。
    const child = Bun.spawn([process.execPath, VITE, "build", "--outDir", outDir, "--emptyOutDir", "--manifest", "--sourcemap", "--logLevel", "warn"], {
        cwd: PACKAGE_ROOT,
        env: {...process.env, NODE_ENV: "production"},
        stdout: "ignore",
        stderr: "pipe",
    });
    const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    build = {exitCode, stderr};
}, 180_000);

afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

async function manifest(): Promise<Readonly<Record<string, ManifestChunk>>> {
    return JSON.parse(await readFile(join(outDir, ".vite", "manifest.json"), "utf8")) as Record<string, ManifestChunk>;
}

/** 从这些块出发、顺着静态导入能到的全部块：浏览器一起下载的那些。 */
function closure(chunks: Readonly<Record<string, ManifestChunk>>, from: readonly string[]): Set<string> {
    const pending = [...from];
    const seen = new Set<string>();
    while (pending.length > 0) {
        const key = pending.pop()!;
        if (seen.has(key)) continue;
        seen.add(key);
        pending.push(...(chunks[key]?.imports ?? []));
    }
    return seen;
}

function entryClosure(chunks: Readonly<Record<string, ManifestChunk>>): Set<string> {
    return closure(chunks, Object.entries(chunks).filter(([, chunk]) => chunk.isEntry === true).map(([key]) => key));
}

/** gzip 之后的大小。去掉 `--sourcemap` 加在末尾的那行注释，与线上的产物一样大。 */
async function gzipBytes(file: string): Promise<number> {
    return gzipSync((await readFile(join(outDir, file), "utf8")).replace(/\n?\/\/# sourceMappingURL=\S+\s*$/u, "")).length;
}

/** 一个块的 sourcemap 里的来源路径。只由虚拟模块组成的块没有 `.map`，末尾也没有那行注释，按没有来源算。 */
async function sourcesOf(file: string): Promise<readonly string[]> {
    const code = await readFile(join(outDir, file), "utf8");
    if (!/\/\/# sourceMappingURL=\S+\s*$/u.test(code)) return [];
    return (JSON.parse(await readFile(join(outDir, `${file}.map`), "utf8")) as {readonly sources: readonly string[]}).sources;
}

async function assetsOf(extension: string): Promise<string[]> {
    return (await readdir(join(outDir, "assets"))).filter((name) => name.endsWith(extension)).map((name) => `assets/${name}`);
}

async function builtCss(): Promise<string> {
    return (await Promise.all((await assetsOf(".css")).map((file) => readFile(join(outDir, file), "utf8")))).join("\n");
}

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(2)} KB`;

describe("vite build", () => {
    test("以 0 退出、标准错误为空；index.html 带首帧的明暗脚本", async () => {
        expect(build).toEqual({exitCode: 0, stderr: ""});
        expect(await readFile(join(outDir, "index.html"), "utf8")).toContain("/appearance.js");
        expect(await readFile(join(outDir, "appearance.js"), "utf8")).toBe(await readFile(join(PACKAGE_ROOT, "src", "public", "appearance.js"), "utf8"));
    });

    test("CSS 里带着共用外壳包的样式", async () => {
        // 过渡类只在 `@notnotype/nb-site-shell/tailwind.css` 里：漏了那条导入时换页没有过渡，页面照样能用，看不出来。
        expect((await builtCss()).includes(".nb-site-page-leave-active")).toBe(true);
    });

    test("版式、首页、控制台与管理区按需加载；访客下载的入口与版式不带对话框与下拉菜单，哪个块都不带 TypeBox", async () => {
        const chunks = await manifest();
        const sourcesIn = async (keys: Iterable<string>): Promise<string[]> => (await Promise.all([...keys].map((key) => sourcesOf(chunks[key]!.file)))).flat();
        const popups = (sources: readonly string[]): string[] => sources.filter((source) => POPUP_SOURCES.some((pattern) => pattern.test(source)));
        for (const key of [HOME_SOURCE, LAYOUT_SOURCE, ...ACCOUNT_SOURCES]) expect({key, lazy: chunks[key]?.isDynamicEntry}).toEqual({key, lazy: true});
        const entrySources = await sourcesIn(entryClosure(chunks));
        for (const probe of ENTRY_PROBES) expect({probe: probe.source, found: entrySources.some((source) => probe.test(source))}).toEqual({probe: probe.source, found: true});
        expect(popups(entrySources)).toEqual([]);
        const layoutSources = await sourcesIn(closure(chunks, [LAYOUT_SOURCE]));
        expect(layoutSources.some((source) => /\/nb-site-shell\/src\/shell\/SiteTopBar\.vue$/u.test(source))).toBe(true);
        expect(popups(layoutSources)).toEqual([]);
        const withTypebox: string[] = [];
        for (const file of await assetsOf(".js")) if ((await sourcesOf(file)).some((source) => TYPEBOX_SOURCE.test(source))) withTypebox.push(file);
        expect(withTypebox).toEqual([]);
    });

    test("每个块的原始体积不超过上限", async () => {
        const sizes = await Promise.all((await assetsOf(".js")).map(async (file) => ({file, bytes: (await readFile(join(outDir, file))).byteLength})));
        expect(sizes.filter((size) => size.bytes > CHUNK_LIMIT)).toEqual([]);
    });

    test("入口静态导入闭包的 gzip 不超过上限", async () => {
        const chunks = await manifest();
        const files = [...entryClosure(chunks)].map((key) => chunks[key]!.file);
        const sizes = await Promise.all(files.map(async (file) => ({file, bytes: await gzipBytes(file)})));
        const total = sizes.reduce((sum, size) => sum + size.bytes, 0);
        console.info(`入口闭包 gzip ${kb(total)}（上限 ${kb(ENTRY_GZIP_LIMIT)}）：${sizes.sort((a, b) => b.bytes - a.bytes).map((size) => `${size.file} ${kb(size.bytes)}`).join("、")}`);
        expect(total).toBeLessThanOrEqual(ENTRY_GZIP_LIMIT);
    });

    test("字体只发 woff2、不内联：没有 woff 文件与 woff 源，也没有 data: 地址的字体", async () => {
        // `endsWith(".woff")` 不会配上 `.woff2`。
        expect((await readdir(outDir, {recursive: true})).filter((name) => name.endsWith(".woff"))).toEqual([]);
        const css = await builtCss();
        expect(css.match(/format\(\s*["']?woff["']?\s*\)/gu)).toBeNull();
        // 服务端的内容安全策略不放行 `data:` 字体，内联进样式表的字片在线上加载不到。
        expect(css.match(/data:(?:application\/)?(?:x-)?font/gu)).toBeNull();
    });
});
