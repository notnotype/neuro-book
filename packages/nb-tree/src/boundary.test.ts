/**
 * 包的依赖边界（packages/nb-tree/AGENTS.md）：核心不依赖任何包（只许 import type 自 vue），服务端与别的宿主都能用；Vue 层只依赖
 * `vue`、`@notnotype/nb-ui`、`@notnotype/nb-layout`（拖动会话，只经它的 `.` 与 `./vue`）与核心。两层都不许引用宿主的源码。
 */

import {describe, expect, it} from "bun:test";
import {join} from "node:path";

import {scanImports, sourceFiles, type ImportRule} from "@notnotype/neuro-book-test-support/import-boundary";

const SOURCE_ROOT = import.meta.dir;
const VUE_ROOT = join(SOURCE_ROOT, "vue");

const CORE: ImportRule = {packages: [], typeOnly: [/^vue$/u], within: SOURCE_ROOT, excluding: VUE_ROOT};
const VUE: ImportRule = {packages: [/^vue$/u, /^@notnotype\/nb-ui(\/(components|composables|text))?$/u, /^@notnotype\/nb-layout(\/vue)?$/u], within: SOURCE_ROOT};

describe("包的导入", () => {
    it("核心只导入核心自己的文件，另外只许 import type 自 vue", () => {
        expect(scanImports(sourceFiles(SOURCE_ROOT, new Set(["vue"])), CORE)).toEqual([]);
    });
    it("Vue 层只导入 vue、nb-ui、nb-layout 与本包的文件", () => {
        expect(scanImports(sourceFiles(VUE_ROOT), VUE)).toEqual([]);
    });
});
