/**
 * 包的依赖边界（packages/nb-reader/AGENTS.md）：核心不引任何第三方包与 Vue，只许 `import type` 自 `vue`（组件类型字段用得到时）；
 * Vue 渲染层只依赖 `vue`、`@notnotype/nb-ui` 与本包的核心。两层都不许引用宿主的源码：`nbook/…` 应用别名与跨包相对路径都算越界。
 * 扫描的写法与它的取舍见 `@notnotype/neuro-book-test-support/import-boundary`。
 */

import {describe, expect, it} from "bun:test";
import {join} from "node:path";

import {scanImports, sourceFiles, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const SOURCE_ROOT = import.meta.dir;
const VUE_ROOT = join(SOURCE_ROOT, "vue");

const CORE: ImportRule = {packages: [], typeOnly: [/^vue$/u], within: SOURCE_ROOT, excluding: VUE_ROOT};
const VUE: ImportRule = {packages: [/^vue$/u, /^@notnotype\/nb-ui(\/.*)?$/u], within: SOURCE_ROOT};

describe("包的导入", () => {
    it("核心只导入核心自己的文件，另外只许 import type 自 vue", () => {
        expect(scanImports(sourceFiles(SOURCE_ROOT, new Set(["vue"])), CORE)).toEqual([]);
    });

    it("Vue 渲染层只导入 vue、nb-ui 与本包的文件", () => {
        expect(scanImports(sourceFiles(VUE_ROOT), VUE)).toEqual([]);
    });
});
