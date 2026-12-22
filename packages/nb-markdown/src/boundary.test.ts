/**
 * 包的依赖边界（packages/nb-markdown/AGENTS.md）：纯 TS 入口（`src/` 根上的文件）只引 `entities`，后端的字数也用它；
 * 全包不引宿主的源码（`nbook/…` 应用别名、跨包相对路径）与插件内核；源码里 import 的第三方包都要在 package.json 里声明
 * （仓库根目录把依赖全部提升，漏声明时本机照样能跑）。扫描的写法见 `@notnotype/neuro-book-test-support/import-boundary`。
 */

import {describe, expect, it} from "bun:test";
import {existsSync, readdirSync, readFileSync, statSync} from "node:fs";
import {dirname, join, resolve} from "node:path";

import {scanImports, sourceFiles, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const SOURCE_ROOT = import.meta.dir;
const PACKAGE_JSON = JSON.parse(readFileSync(join(SOURCE_ROOT, "..", "package.json"), "utf8")) as {dependencies?: Record<string, string>; peerDependencies?: Record<string, string>; devDependencies?: Record<string, string>};

/** 包名本身与它的子路径：`@tiptap/pm` 也认 `@tiptap/pm/model`。 */
const exactly = (name: string): RegExp => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?:/.*)?$`, "u");
const DECLARED = Object.keys({...PACKAGE_JSON.dependencies, ...PACKAGE_JSON.peerDependencies}).map(exactly);
/** 只给类型检查用的（端口的类型断言引 nb-agent-ui）：只许 `import type`。 */
const DEV_ONLY = Object.keys(PACKAGE_JSON.devDependencies ?? {}).map(exactly);

/** 纯 TS 入口：`src/` 根上的文件；它们之间互相引用，不引子目录。 */
const coreFiles = readdirSync(SOURCE_ROOT, {withFileTypes: true}).filter((entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")).map((entry) => join(SOURCE_ROOT, entry.name));

/** 纯 TS 子路径 `./prompt-text` 的入口与它引到的文件（服务端认 `$` 标签用）：与纯 TS 入口同样的规则。 */
const promptTextFiles = ["text.ts", "prompt-text.ts", "prompt-selection.ts", "prompt-editor.types.ts"].map((name) => join(SOURCE_ROOT, "prompt", name));

/**
 * 纯 TS 子路径 `./marked`（保留兼容再导出，实现位于 `@notnotype/nb-markdown-core/marked`）。
 * 运行时只许引 `@notnotype/nb-markdown-core/marked`。
 */
const MARKED_ROOT = join(SOURCE_ROOT, "marked");
const markedFiles = readdirSync(MARKED_ROOT).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts")).map((name) => join(MARKED_ROOT, name));
const marked: ImportRule = {packages: [/^@notnotype\/nb-markdown-core\/marked$/u], within: SOURCE_ROOT};

/** `@notnotype/nb-ui/text` 是文字值的纯数据层（docs/specs/ui/i18n.md），`@notnotype/nb-markdown-core` 根入口只引 `entities`、不引 `marked`。 */
const core: ImportRule = {packages: [/^entities$/u, /^@notnotype\/nb-ui\/text$/u, /^@notnotype\/nb-markdown-core$/u], typeOnly: [/^@tiptap\//u, /^marked$/u], within: SOURCE_ROOT};

/** `files` 里不满足 `allowed`（按解析后的路径判断）的相对导入。 */
function relativeImportsOutside(files: readonly string[], allowed: (target: string) => boolean): string[] {
    return files.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*"(\.[^"]*)"/gu)]
        .map((match) => match[1]!)
        .filter((specifier) => !allowed(resolve(dirname(file), specifier)))
        .map((specifier) => `${file}: ${specifier}`));
}

/**
 * 静态的运行时导入（不含 `import type`、`export type` 与动态的 `import()`）：打包器按它们把模块放进同一个块。写法同
 * `import-boundary` 的扫描：按文字找，先去掉块注释与整行注释。
 */
const STATIC_SPECIFIER = /(?:(?<![\w.-])from\s*|(?<![\w.-])import\s+)["']([^"']+)["']/gu;
const TYPE_STATEMENT = /\b(?:import|export)\s+type\s[^;]*?\bfrom\s*["'][^"']+["']/gu;

/** 从入口沿静态导入走到的本包源文件与包名（`.css` 这类非脚本文件算走到，不再往里走）。 */
function staticGraph(entry: string): {readonly files: ReadonlySet<string>; readonly packages: ReadonlySet<string>} {
    const files = new Set<string>();
    const packages = new Set<string>();
    const visit = (file: string): void => {
        if (files.has(file)) return;
        files.add(file);
        if (!/\.(?:ts|vue)$/u.test(file)) return;
        const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//gu, " ").replace(/^[ \t]*\/\/.*$/gmu, "").replace(TYPE_STATEMENT, "");
        for (const match of text.matchAll(STATIC_SPECIFIER)) {
            const specifier = match[1]!;
            if (!specifier.startsWith(".")) {
                packages.add(specifier);
                continue;
            }
            const base = resolve(dirname(file), specifier);
            const target = [base, `${base}.ts`, join(base, "index.ts")].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
            if (target === undefined) throw new Error(`${file}: 解析不到 ${specifier}`);
            visit(target);
        }
    };
    visit(entry);
    return {files, packages};
}

describe("包的导入", () => {
    it("纯 TS 入口只引 entities、nb-ui 的纯数据层与 src 根上的文件，编辑内核只许 import type", () => {
        expect(scanImports(coreFiles, core)).toEqual([]);
        // 相对导入解析后要正好是 src 根上的文件：`./host`、`./language` 这类目录入口与 `./chip/chip` 都算子目录。
        const intoSubdirectories = coreFiles.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*"(\.[^"]*)"/gu)]
            .map((match) => match[1]!)
            .filter((specifier) => {
                const target = resolve(dirname(file), specifier);
                return dirname(target) !== SOURCE_ROOT || (existsSync(target) && statSync(target).isDirectory());
            })
            .map((specifier) => `${file}: ${specifier}`));
        expect(intoSubdirectories).toEqual([]);
    });

    it("纯 TS 子路径 prompt-text 同样只引 entities 与 nb-ui 的纯数据层，相对导入只到 src 根上的文件与它自己的几份", () => {
        expect(scanImports(promptTextFiles, core)).toEqual([]);
        const allowed = (target: string): boolean => (dirname(target) === SOURCE_ROOT && !(existsSync(target) && statSync(target).isDirectory())) || promptTextFiles.includes(`${target}.ts`) || promptTextFiles.includes(target);
        expect(relativeImportsOutside(promptTextFiles, allowed)).toEqual([]);
    });

    it("纯 TS 子路径 marked 只再导出 @notnotype/nb-markdown-core/marked，相对导入只到 src/marked 与 src 根上的文件", () => {
        expect(scanImports(markedFiles, marked)).toEqual([]);
        const allowed = (target: string): boolean => markedFiles.includes(`${target}.ts`) || markedFiles.includes(target) || (dirname(target) === SOURCE_ROOT && !(existsSync(target) && statSync(target).isDirectory()));
        expect(relativeImportsOutside(markedFiles, allowed)).toEqual([]);
    });

    it("只读显示入口 display 静态上不引编辑内核：渲染器与缺省语言只经 load-engine 动态加载（只要只读显示的消费方首包里没有 TipTap 与 ProseMirror）", () => {
        const {files, packages} = staticGraph(join(SOURCE_ROOT, "display", "index.ts"));
        expect([...packages].filter((name) => /^@tiptap\/|^prosemirror-/u.test(name))).toEqual([]);
        expect(["display/engine.ts", "display/renderer.ts", "language/syntax/index.ts"].filter((name) => files.has(join(SOURCE_ROOT, name)))).toEqual([]);
        // 走查本身要真的走过展示器与它的加载器，否则上面两条是空过。
        expect(files.has(join(SOURCE_ROOT, "display", "MarkdownDisplay.vue")) && files.has(join(SOURCE_ROOT, "display", "load-engine.ts"))).toBe(true);
    });

    it("全包只引 package.json 里声明的包与本包的文件（宿主源码与插件内核都不在声明里），开发依赖只许 import type", () => {
        expect(scanImports(sourceFiles(SOURCE_ROOT), {packages: DECLARED, typeOnly: DEV_ONLY, within: SOURCE_ROOT})).toEqual([]);
    });
});
