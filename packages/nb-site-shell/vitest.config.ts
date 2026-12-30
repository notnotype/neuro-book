/**
 * `src/` 下的测试（`*.dom.test.ts`）在 happy-dom 里跑；外观项虽是纯 TS，它的类型取自 nb-ui 的组件入口，要按带 DOM 的 Vue 配置检查，
 * 所以也放在这里。`tests/` 下的边界测试由 `bun test` 跑，包内 `bunfig.toml` 让它跳过前一类。
 * 这里没有样式与布局：过渡的时长、高度与版式要在站点的真实浏览器场景里量。
 */

import {fileURLToPath} from "node:url";

import vue from "@vitejs/plugin-vue";
import {defineConfig} from "vitest/config";

import {vitestMaxWorkers} from "@notnotype/neuro-book-test-support/vitest";

const testSupport = "@notnotype/neuro-book-test-support/vitest";

export default defineConfig({
    root: fileURLToPath(new URL(".", import.meta.url)),
    plugins: [vue()],
    test: {
        environment: "happy-dom",
        maxWorkers: vitestMaxWorkers(),
        execArgv: ["--no-experimental-webstorage"],
        include: ["src/**/*.dom.test.ts"],
        testTimeout: 15_000,
        setupFiles: [testSupport],
        globalSetup: [testSupport],
    },
});
