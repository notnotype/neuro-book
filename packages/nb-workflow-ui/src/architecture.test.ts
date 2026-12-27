/**
 * 包的边界（packages/nb-workflow-ui/AGENTS.md）：核心只引协议的类型，渲染层只引 vue、nb-ui、协议与核心；两层都不碰运行时模块、第三方图形库，
 * 也不出现任何一个领域的词。画法的几条禁令（侧边色条、斜体）同样在这里读源码核对。
 */

import {describe, expect, it} from "bun:test";
import {readFileSync} from "node:fs";
import {join, relative} from "node:path";

import {scanImports, sourceFiles, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const SOURCE_ROOT = import.meta.dir;
const VUE_ROOT = join(SOURCE_ROOT, "vue");
const PROTOCOL = /^@notnotype\/nb-workflow\/protocol$/u;

const CORE: ImportRule = {packages: [], typeOnly: [PROTOCOL], within: SOURCE_ROOT, excluding: VUE_ROOT};
const VUE: ImportRule = {packages: [/^vue$/u, /^@notnotype\/nb-ui(\/.*)?$/u], typeOnly: [PROTOCOL], within: SOURCE_ROOT};

const files = sourceFiles(SOURCE_ROOT).filter((file) => !file.endsWith(".test.ts"));
const hits = (pattern: RegExp): string[] => files.flatMap((file) => readFileSync(file, "utf8").split("\n").flatMap((line, index) => (pattern.test(line) ? [`${relative(SOURCE_ROOT, file)}:${index + 1} ${line.trim()}`] : [])));

describe("包的边界", () => {
    it("扫到了核心与渲染层的源码", () => {
        expect(files.some((file) => file.endsWith("layout/graph.ts"))).toBe(true);
        expect(files.some((file) => file.endsWith("WorkflowLiveGraph.vue"))).toBe(true);
    });

    it("核心只许 import type 自协议", () => {
        expect(scanImports(sourceFiles(SOURCE_ROOT, new Set(["vue", "testing"])), CORE)).toEqual([]);
    });

    it("渲染层只导入 vue、nb-ui、协议的类型与本包的文件", () => {
        expect(scanImports(sourceFiles(VUE_ROOT), VUE)).toEqual([]);
    });

    it("没有运行时专属模块，也没有第三方图形库", () => {
        expect(hits(/["'](?:node|bun):|\bmermaid\b|@vue-flow|\belkjs\b/iu)).toEqual([]);
    });

    it("没有任何领域的词", () => {
        expect(hits(/小说|章节|正文|写作|起草|初稿|审稿|作品|作者|\b(?:novel|chapter|manuscript|writing|prose|draft)\b/iu)).toEqual([]);
    });

    it("没有侧边与顶边的装饰色条，中文不用斜体", () => {
        expect(hits(/border-(?:left|inline-start|top)(?:-width|-color)?\s*:|\bborder-[lt]-\d|font-style\s*:\s*(?:italic|oblique)|\bitalic\b/u)).toEqual([]);
    });
});
