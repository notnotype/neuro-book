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
        setupFiles: [testSupport],
        globalSetup: [testSupport],
        include: ["tests/**/*.test.ts"],
    },
});
