/**
 * Vue 组件测试（`*.dom.test.ts`）：沿用前端 Vite 配置，在 happy-dom 中挂载组件。
 */

import {fileURLToPath} from "node:url";

import {defineConfig, mergeConfig} from "vitest/config";

import {vitestMaxWorkers} from "@notnotype/neuro-book-test-support/vitest";

import viteConfig from "./vite.config";

const packageRoot = fileURLToPath(new URL(".", import.meta.url));
const testSupport = "@notnotype/neuro-book-test-support/vitest";

export default mergeConfig(viteConfig, defineConfig({
    root: packageRoot,
    test: {
        environment: "happy-dom",
        maxWorkers: vitestMaxWorkers(),
        testTimeout: 30_000,
        execArgv: ["--no-experimental-webstorage"],
        include: ["src/**/*.dom.test.ts"],
        setupFiles: [testSupport],
        alias: {
            "bun:sqlite": fileURLToPath(import.meta.resolve("@notnotype/neuro-book-test-support/bun-sqlite")),
        },
        globalSetup: [testSupport],
    },
}));
