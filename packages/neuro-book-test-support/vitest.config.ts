import {fileURLToPath} from "node:url";
import {defineConfig} from "vitest/config";

import {vitestMaxWorkers} from "./src/vitest";

const testSupport = fileURLToPath(new URL("./src/vitest.ts", import.meta.url));

export default defineConfig({
    root: fileURLToPath(new URL(".", import.meta.url)),
    test: {
        environment: "node",
        globals: true,
        maxWorkers: vitestMaxWorkers(),
        // heavy-lock 与 runner-limits 用例会拉起真实 Node / Bun / Vitest / Playwright 子进程，高负载冷启动可超过默认 5s。
        testTimeout: 20_000,
        setupFiles: [testSupport],
        globalSetup: [testSupport],
        include: ["tests/**/*.test.ts"],
    },
});
