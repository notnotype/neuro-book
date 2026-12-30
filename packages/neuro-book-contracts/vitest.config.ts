import {defineConfig} from "vitest/config";

import {vitestMaxWorkers} from "@notnotype/neuro-book-test-support/vitest";

export default defineConfig({
    test: {
        root: import.meta.dirname,
        environment: "node",
        maxWorkers: vitestMaxWorkers(),
        setupFiles: ["@notnotype/neuro-book-test-support/vitest"],
        globalSetup: ["@notnotype/neuro-book-test-support/vitest"],
        include: ["src/**/*.test.ts"],
    },
});
