/**
 * 包里的 `v-html` 守卫：块 HTML 由宿主净化、阅读器不再净化，所以只允许一个组件把字符串当 HTML 渲染，
 * 它的契约文档要写明这个前提。再加一处就要先回答它的输入由谁净化。
 */

import {describe, expect, it} from "bun:test";
import {readFileSync} from "node:fs";
import {join, relative} from "node:path";

import {sourceFiles} from "@notnotype/neuro-book-test-support/import-boundary";

const SOURCE_ROOT = import.meta.dir;
const ALLOWED = "vue/ReaderBlockHtml.vue";
/**
 * 模板里的 `v-html=` 与脚本里把字符串写成 HTML 的 DOM 出口；只出现在注释里的“v-html”不算。
 * `innerHTML:` 是渲染函数 `h("div", {innerHTML: …})` 的写法，`setHTMLUnsafe` 是不经净化的新式出口。
 */
const HTML_SINKS = /\bv-html\s*=|\.innerHTML\b|\.outerHTML\b|\binnerHTML\s*:|\bouterHTML\s*:|insertAdjacentHTML|setHTMLUnsafe/u;

describe("v-html 守卫", () => {
    it("整个包里只有 ReaderBlockHtml.vue 把字符串当 HTML 渲染", () => {
        const files = sourceFiles(SOURCE_ROOT);
        // 先确认扫得到允许的那个，免得路径写错时空过。
        expect(files.map((file) => relative(SOURCE_ROOT, file))).toContain(ALLOWED);
        const offenders = files.filter((file) => HTML_SINKS.test(readFileSync(file, "utf8")));
        expect(offenders.map((file) => relative(SOURCE_ROOT, file))).toEqual([ALLOWED]);
    });

    it("契约文档写明传入的 HTML 已净化这个前提", () => {
        const doc = readFileSync(join(SOURCE_ROOT, "vue", "ReaderBlockHtml.md"), "utf8");
        expect(doc).toContain("已净化");
        expect(doc).toContain("v-html");
    });
});
