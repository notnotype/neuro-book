/**
 * 生产构建与访客入口的体积预算：真跑一次 `vite build`，从产物里看。
 *
 * 体积量的是入口的静态导入闭包（访客打开任何一页都要先下载的那些脚本），不是入口单个文件：只量一个文件时，拆出去又被静态导入的块
 * 不算数。认法与账号站的 `nb-site-web/tests/build.test.ts` 相同。只给登录用户的菜单与按需加载的页面不该在闭包里，按 sourcemap 的
 * 来源认。共用包的接法坏了（漏了它的样式入口、`vite.config.ts` 的 `treeshake` 漏了它）只有真构建一次才看得出来。
 *
 * 构建只跑一次（`beforeAll`），几条测试读同一份产物。构建要几秒：测的就是构建本身，没有更快的等价做法。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {readdir, readFile, rm, stat} from "node:fs/promises";
import {createRequire} from "node:module";
import {dirname, join, resolve} from "node:path";
import {gzipSync} from "node:zlib";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");
const VITE = join(dirname(createRequire(join(PACKAGE_ROOT, "package.json")).resolve("vite/package.json")), "bin", "vite.js");

/** 阅读字体样式表与它引的上游包：上游的字面数、版权行与许可全文都从这里现读，升级字体包时测试跟着上游走。 */
const FONTS_CSS = createRequire(join(PACKAGE_ROOT, "package.json")).resolve("@notnotype/nb-reader/fonts.css");
const upstream = createRequire(FONTS_CSS);
const FONT_FACE = /@font-face\s*\{([^}]*)\}/gu;
/** 阅读字体的两个族名；别的字体（站点标题用的拉丁字体）不算。压缩后族名可能不带引号。 */
const READING_FAMILY = /font-family:\s*["']?(?:Noto Serif SC|LXGW WenKai GB Screen)["']?\s*[;}]/u;

/** 入口静态导入闭包 gzip 之后的上限。确实要加大时改这里并写明为什么。 */
const ENTRY_GZIP_LIMIT = 90 * 1024;

/**
 * 认一个包：块的 sourcemap 里 `sources` 有这个包目录下的文件。Bun 的工作区把包装在 `node_modules/.bun/<包@版本>/node_modules/<包>/`
 * 下，所以中间可以隔几层。
 */
const fromPackage = (...names: readonly string[]): RegExp => new RegExp(`(?:^|/)node_modules/(?:.+/node_modules/)?(?:${names.join("|")})/`, "u");
/** 必然在入口里的两样：先确认按来源认得出，免得“不在入口里”那几条因为读不到来源而空过。 */
const ENTRY_PROBES: readonly RegExp[] = [fromPackage("vue-router"), /\/nb-ui\/src\/components\/[^/]+\/Progress\.vue$/u];
/** 访客入口不该带的：账号菜单与它的下拉菜单、对话框。 */
const POPUP_SOURCES: readonly RegExp[] = [
    new RegExp(`${fromPackage("reka-ui").source}dist/(?:Dialog|AlertDialog|Menu|DropdownMenu)/`, "u"),
    /\/nb-ui\/src\/components\/(?:feedback\/(?:Dialog|AlertDialog)|popup\/DropdownMenu)\.vue$/u,
    /\/nb-site-shell\/src\/shell\/AvatarMenu\.vue$/u,
];
/** 浏览器只从合同包的 `./constants` 取常量（`tests/design-guards.test.ts`），产物里不该有 TypeBox 的运行时。 */
const TYPEBOX_SOURCE = fromPackage("typebox");
/** 写作台的编辑器栈：只有写作台页面这一条动态导入链该带，访客的入口与版式闭包里出现任何一个都是漏进来了。 */
const EDITOR_SOURCES: readonly RegExp[] = [fromPackage("@tiptap/[^/]+", "prosemirror-[^/]+"), /\/packages\/nb-markdown(?:-core)?\/src\//u];
/** 清单里的键相对 Vite 的根 `src/`。首页、站点版式与写作台都按需加载。 */
const HOME_SOURCE = "pages/LibraryPage.vue";
const LAYOUT_SOURCE = "layouts/SiteLayout.vue";
const STUDIO_SOURCE = "pages/StudioWorkPage.vue";
/**
 * 块的原始（未压缩）字节上限。`vite.config.ts` 的 `chunkSizeWarningLimit: 1100`（千字节）是为写作台块放开的，但那是全局的：
 * 别的块长到 600 kB 以上也不再有警告。这里把意图写成断言：写作台块的上限比实测（约 966 kB）多出约 15%，其余每块仍守原来的 600 kB。
 */
const STUDIO_CHUNK_LIMIT = 1_110_000;
const OTHER_CHUNK_LIMIT = 600_000;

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
    root = await createTestTmpRoot("nb-site-novels-web-build", "nb-site-novels-web vite build");
    outDir = join(root, "dist");
    // `bun test` 把 `NODE_ENV` 设成 `test`，子进程继承下来时 Vite 打出带开发版 Vue 的产物（入口大三成多），量到的体积与线上不符。
    // `--manifest` 按源文件认块；`--sourcemap` 按来源认块里有哪些包，只多出 `.map` 文件与每块末尾一行注释。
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

/** 样式表里阅读字体的 `@font-face` 块内容。 */
function readingFaces(css: string): string[] {
    return [...css.matchAll(FONT_FACE)].map((match) => `${match[1]!};`).filter((face) => READING_FAMILY.test(face));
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
        const css = await builtCss();
        // 过渡类只在 `@notnotype/nb-site-shell/tailwind.css` 里：漏了那条导入时换页没有过渡，页面照样能用，看不出来。
        expect(css.includes(".nb-site-page-leave-active")).toBe(true);
    });

    test("版式与首页按需加载；访客下载的入口与版式不带账号菜单与对话框，哪个块都不带 TypeBox", async () => {
        const chunks = await manifest();
        const sourcesIn = async (keys: Iterable<string>): Promise<string[]> => (await Promise.all([...keys].map((key) => sourcesOf(chunks[key]!.file)))).flat();
        const popups = (sources: readonly string[]): string[] => sources.filter((source) => POPUP_SOURCES.some((pattern) => pattern.test(source)));
        for (const key of [HOME_SOURCE, LAYOUT_SOURCE]) expect({key, lazy: chunks[key]?.isDynamicEntry}).toEqual({key, lazy: true});
        const entrySources = await sourcesIn(entryClosure(chunks));
        for (const probe of ENTRY_PROBES) expect({probe: probe.source, found: entrySources.some((source) => probe.test(source))}).toEqual({probe: probe.source, found: true});
        expect(popups(entrySources)).toEqual([]);
        // 版式是每个访客都要下载的第二批：账号菜单只在登录后另行加载（`layouts/user-menu.ts`）。
        const layoutSources = await sourcesIn(closure(chunks, [LAYOUT_SOURCE]));
        expect(layoutSources.some((source) => /\/nb-site-shell\/src\/shell\/SiteTopBar\.vue$/u.test(source))).toBe(true);
        expect(popups(layoutSources)).toEqual([]);
        const withTypebox: string[] = [];
        for (const file of await assetsOf(".js")) if ((await sourcesOf(file)).some((source) => TYPEBOX_SOURCE.test(source))) withTypebox.push(file);
        expect(withTypebox).toEqual([]);
    });

    test("编辑器栈（TipTap、ProseMirror、nb-markdown）只在写作台页面的块里，不进访客的入口与版式", async () => {
        const chunks = await manifest();
        const sourcesIn = async (keys: Iterable<string>): Promise<string[]> => (await Promise.all([...keys].map((key) => sourcesOf(chunks[key]!.file)))).flat();
        const editorSources = (sources: readonly string[]): string[] => sources.filter((source) => EDITOR_SOURCES.some((pattern) => pattern.test(source)));
        expect({key: STUDIO_SOURCE, lazy: chunks[STUDIO_SOURCE]?.isDynamicEntry}).toEqual({key: STUDIO_SOURCE, lazy: true});
        // 先确认写作台那条链里按来源认得出编辑器栈，免得下面两条因为读不到来源而空过。
        expect(editorSources(await sourcesIn(closure(chunks, [STUDIO_SOURCE]))).length).toBeGreaterThan(0);
        expect(editorSources(await sourcesIn(entryClosure(chunks)))).toEqual([]);
        expect(editorSources(await sourcesIn(closure(chunks, [LAYOUT_SOURCE])))).toEqual([]);
    });

    test("块的原始体积：写作台块不超过放宽的上限，其余每块不超过 600 kB（放开警告阈值不能放过别的块）", async () => {
        const chunks = await manifest();
        const studioFile = chunks[STUDIO_SOURCE]!.file;
        const sizes = await Promise.all((await assetsOf(".js")).map(async (file) => ({file, bytes: (await stat(join(outDir, file))).size})));
        const studio = sizes.find((size) => size.file === studioFile)!;
        console.info(`写作台块 ${studio.file} 原始 ${studio.bytes} 字节（上限 ${STUDIO_CHUNK_LIMIT}）`);
        expect(studio.bytes).toBeLessThanOrEqual(STUDIO_CHUNK_LIMIT);
        expect(sizes.filter((size) => size.file !== studioFile && size.bytes > OTHER_CHUNK_LIMIT)).toEqual([]);
    });

    test("入口静态导入闭包的 gzip 不超过上限", async () => {
        const chunks = await manifest();
        const files = [...entryClosure(chunks)].map((key) => chunks[key]!.file);
        const sizes = await Promise.all(files.map(async (file) => ({file, bytes: await gzipBytes(file)})));
        const total = sizes.reduce((sum, size) => sum + size.bytes, 0);
        console.info(`入口闭包 gzip ${kb(total)}（上限 ${kb(ENTRY_GZIP_LIMIT)}）：${sizes.sort((a, b) => b.bytes - a.bytes).map((size) => `${size.file} ${kb(size.bytes)}`).join("、")}`);
        expect(total).toBeLessThanOrEqual(ENTRY_GZIP_LIMIT);
    });

    test("字体只发 woff2：没有 woff 文件与 woff 源，上游的每个字面都还有一个取得到的 woff2", async () => {
        // `endsWith(".woff")` 不会配上 `.woff2`。
        expect((await readdir(outDir, {recursive: true})).filter((name) => name.endsWith(".woff"))).toEqual([]);
        const css = await builtCss();
        expect(css.match(/format\(\s*["']?woff["']?\s*\)|data:(?:application\/)?(?:x-)?font[/-]woff[;,]/gu)).toBeNull();
        const imports = [...(await readFile(FONTS_CSS, "utf8")).matchAll(/^@import "([^"]+)";$/gmu)].map((match) => match[1]!);
        let expected = 0;
        for (const specifier of imports) expected += readingFaces(await readFile(upstream.resolve(specifier), "utf8")).length;
        expect(expected).toBeGreaterThan(0);
        const faces = readingFaces(css);
        // 小于 Vite 内联阈值的字片是 data 地址，其余是带哈希的文件；两样合起来一片不少。
        const files: string[] = [];
        let inlined = 0;
        for (const face of faces) {
            const file = /url\(["']?\/(assets\/[^"')]+\.woff2)["']?\)/u.exec(face)?.[1];
            if (file !== undefined) files.push(file);
            else if (/url\(["']?data:font\/woff2;/u.test(face)) inlined += 1;
        }
        expect({faces: faces.length, withWoff2: new Set(files).size + inlined}).toEqual({faces: expected, withWoff2: expected});
        const emitted = new Set(await assetsOf(".woff2"));
        expect(files.filter((file) => !emitted.has(file))).toEqual([]);
        console.info(`阅读字体 ${expected} 个字面：woff2 文件 ${files.length}，内联 ${inlined}`);
    });

    test("产物带着字体许可：两款字体的版权行与 OFL 全文", async () => {
        const text = await readFile(join(outDir, "font-licenses.txt"), "utf8");
        // 宋体：上游 `LICENSE` 首行是分发方署名，其后是许可全文；字体文件内嵌的版权行是 Adobe 的（woff 的 name 表，这里照抄）。
        const license = await readFile(upstream.resolve("@fontsource/noto-serif-sc/LICENSE"), "utf8");
        expect(text).toContain(license.split("\n", 1)[0]!);
        expect(text).toContain("(c) 2017-2024 Adobe (http://www.adobe.com/).");
        expect(text).toContain(license.slice(license.indexOf("This Font Software is licensed")).trimEnd());
        // 楷体：包里没有许可文件，版权行在样式表头注释的 `copyright` 字段里，构建时随注释一起被压掉。
        const kai = await readFile(upstream.resolve("lxgw-wenkai-screen-web/lxgwwenkaigbscreen/result.css"), "utf8");
        const lines = /\ncopyright: ([\s\S]*?)\nfontFamily:/u.exec(kai)?.[1]?.split("\n") ?? [];
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) expect(text).toContain(line);
    });
});
