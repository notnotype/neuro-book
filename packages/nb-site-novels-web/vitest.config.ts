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
