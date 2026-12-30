import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {defineConfig} from "vitest/config";
import {vitestMaxWorkers} from "@notnotype/neuro-book-test-support/vitest";

const repositoryRoot = resolve(fileURLToPath(new URL("../", import.meta.url)));

export default defineConfig({
    root: repositoryRoot,
    resolve: {
        alias: {
            "#scripts": resolve(repositoryRoot, "scripts"),
        },
    },
    test: {
        environment: "node",
        globals: true,
        maxWorkers: vitestMaxWorkers(process.env, {ciDefault: 2}),
        hookTimeout: 60_000,
        globalSetup: ["@notnotype/neuro-book-test-support/vitest"],
        setupFiles: ["@notnotype/neuro-book-test-support/vitest"],
        include: [
            "scripts/ci/**/*.test.ts",
            "scripts/cli/**/*.test.ts",
            "scripts/git/**/*.test.ts",
            "scripts/utils/**/*.test.ts",
            "scripts/release/**/*.test.ts",
        ],
    },
});
