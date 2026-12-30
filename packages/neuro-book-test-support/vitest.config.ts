import {fileURLToPath} from "node:url";
import {defineConfig} from "vitest/config";

import {vitestMaxWorkers} from "./src/vitest";

export default defineConfig({
    root: fileURLToPath(new URL(".", import.meta.url)),
    test: {
        environment: "node",
        globals: true,
        maxWorkers: vitestMaxWorkers(),
        include: ["tests/**/*.test.ts"],
    },
});
