import {spawn, type ChildProcess} from "node:child_process";
import {rm, writeFile} from "node:fs/promises";
import {availableParallelism, cpus} from "node:os";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

import {afterEach, beforeEach, describe, expect, it} from "vitest";

import {
    DEFAULT_LOCAL_PLAYWRIGHT_WORKERS,
    DEFAULT_LOCAL_VITEST_MAX_WORKERS,
    isCiEnvironment,
    playwrightWorkers,
    vitestMaxWorkers,
} from "../src/runner-limits";
import {createTestTmpRoot} from "../src/tmp";

const REPO_ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const VITEST_BIN = resolve(REPO_ROOT, "node_modules/vitest/vitest.mjs");
const VITEST_SUPPORT_MODULE = fileURLToPath(new URL("../src/vitest.ts", import.meta.url));
const SCRIPTS_VITEST_CONFIG = resolve(REPO_ROOT, "scripts/vitest.config.ts");

let tmpRoot = "";
const children: ChildProcess[] = [];

beforeEach(async () => {
    tmpRoot = await createTestTmpRoot("runner-limits", "packages/neuro-book-test-support/tests/runner-limits.test.ts");
});

afterEach(async () => {
    for (const child of children.splice(0)) {
        child.kill("SIGKILL");
    }
    await rm(tmpRoot, {recursive: true, force: true});
});

function runVitestResolvedMaxWorkers(
    configPath: string,
    extraEnv: Record<string, string | undefined>,
    extraArgs: readonly string[] = [],
): Promise<{code: number | null; stdout: string; stderr: string; resolvedMaxWorkers: unknown}> {
    return new Promise((resolveRun) => {
        const env: NodeJS.ProcessEnv = {
            PATH: process.env.PATH ?? "",
            HOME: process.env.HOME ?? tmpRoot,
            TMPDIR: tmpRoot,
            TEMP: tmpRoot,
            TMP: tmpRoot,
            NBOOK_HEAVY_SLOTS: "0",
        };
        for (const [key, value] of Object.entries(extraEnv)) {
            if (value !== undefined) env[key] = value;
        }
        const child = spawn(process.execPath, [VITEST_BIN, "run", "--config", configPath, ...extraArgs], {
            env,
            stdio: ["ignore", "pipe", "pipe"],
        });
        children.push(child);
        let stdout = "";
        let stderr = "";
        child.stdout?.on("data", (chunk: Buffer) => {
            stdout += chunk.toString("utf8");
        });
        child.stderr?.on("data", (chunk: Buffer) => {
            stderr += chunk.toString("utf8");
        });
        child.once("close", (code) => {
            const line = `${stdout}\n${stderr}`.split("\n").find((entry) => entry.startsWith("RESOLVED_MAX_WORKERS="));
            const resolvedMaxWorkers = line === undefined ? undefined : JSON.parse(line.slice("RESOLVED_MAX_WORKERS=".length));
            resolveRun({code, stdout, stderr, resolvedMaxWorkers});
        });
    });
}

describe("runner-limits 进程并发上限", () => {
    it("本机默认限制 Vitest 为 2、Playwright 为 1", () => {
        expect(isCiEnvironment({})).toBe(false);
        expect(isCiEnvironment({CI: ""})).toBe(false);
        expect(isCiEnvironment({CI: "0"})).toBe(false);
        expect(isCiEnvironment({CI: "false"})).toBe(false);

        expect(vitestMaxWorkers({})).toBe(DEFAULT_LOCAL_VITEST_MAX_WORKERS);
        expect(vitestMaxWorkers({CI: "false"})).toBe(2);
        expect(playwrightWorkers({})).toBe(DEFAULT_LOCAL_PLAYWRIGHT_WORKERS);
        expect(playwrightWorkers({CI: "0"})).toBe(1);
    });

    it("CI 环境并发与 master 一致：Playwright 保持 1，未显式限制的 Vitest 保持默认，scripts/vitest.config.ts 保持 2", async () => {
        expect(isCiEnvironment({CI: "true"})).toBe(true);
        expect(isCiEnvironment({CI: "1"})).toBe(true);

        // master 上 19 份包 Vitest 配置未设 maxWorkers（CI 走 Vitest 默认并发），8 份 Playwright 配置均为 workers: 1。
        expect(vitestMaxWorkers({CI: "true"})).toBeUndefined();
        expect(vitestMaxWorkers({CI: "1"})).toBeUndefined();
        expect(playwrightWorkers({CI: "true"})).toBe(1);
        expect(playwrightWorkers({CI: "1"})).toBe(1);

        // master 上 scripts/vitest.config.ts 显式写了 maxWorkers: 2，CI 下也必须保持 2。
        const probe = `
            const previousCi = process.env.CI;
            process.env.CI = "true";
            delete process.env.NBOOK_VITEST_MAX_WORKERS;
            delete process.env.VITEST_MAX_WORKERS;
            const mod = await import(${JSON.stringify(SCRIPTS_VITEST_CONFIG)});
            console.log(JSON.stringify({maxWorkers: mod.default?.test?.maxWorkers ?? null}));
            if (previousCi === undefined) delete process.env.CI;
            else process.env.CI = previousCi;
        `;
        const scriptsConfigResult = await new Promise<{code: number | null; stdout: string; stderr: string}>((resolveRun) => {
            const child = spawn(process.execPath, ["--input-type=module", "-e", probe], {
                env: {PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? tmpRoot, TMPDIR: tmpRoot, CI: "true"},
                stdio: ["ignore", "pipe", "pipe"],
            });
            children.push(child);
            let stdout = "";
            let stderr = "";
            child.stdout?.on("data", (chunk: Buffer) => {
                stdout += chunk.toString("utf8");
            });
            child.stderr?.on("data", (chunk: Buffer) => {
                stderr += chunk.toString("utf8");
            });
            child.once("close", (code) => resolveRun({code, stdout, stderr}));
        });
        expect(scriptsConfigResult.code, scriptsConfigResult.stderr).toBe(0);
        expect(JSON.parse(scriptsConfigResult.stdout.trim())).toEqual({maxWorkers: 2});
    });

    it("可通过环境变量放宽或取消限制，专用环境变量优先于通用变量", () => {
        expect(vitestMaxWorkers({VITEST_MAX_WORKERS: "4"})).toBe(4);
        expect(vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: "6", VITEST_MAX_WORKERS: "2"})).toBe(6);
        expect(vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: "50%"})).toBe("50%");
        expect(vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: "0"})).toBeUndefined();

        expect(playwrightWorkers({PLAYWRIGHT_WORKERS: "2"})).toBe(2);
        expect(playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: "3", PLAYWRIGHT_WORKERS: "1"})).toBe(3);
        expect(playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: "100%"})).toBe("100%");
        expect(playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: "0"})).toBeUndefined();

        // CI 下显式设置环境变量仍可按需覆盖。
        expect(vitestMaxWorkers({CI: "true", NBOOK_VITEST_MAX_WORKERS: "3"})).toBe(3);
        expect(playwrightWorkers({CI: "true", NBOOK_PLAYWRIGHT_WORKERS: "2"})).toBe(2);
    });

    it("非法环境变量值尽早报错，不静默回退", () => {
        for (const invalid of ["-1", "1.5", "many", "0%", "101%", "%"]) {
            expect(() => vitestMaxWorkers({NBOOK_VITEST_MAX_WORKERS: invalid})).toThrow(/NBOOK_VITEST_MAX_WORKERS/u);
            expect(() => playwrightWorkers({NBOOK_PLAYWRIGHT_WORKERS: invalid})).toThrow(/NBOOK_PLAYWRIGHT_WORKERS/u);
        }
    });

    it("真实 Vitest 进程中 NBOOK_VITEST_MAX_WORKERS 盖过 VITEST_MAX_WORKERS，百分比按核数算，0 不覆盖为 0", async () => {
        const probeSetupPath = join(tmpRoot, "probe-setup.mjs");
        const configPath = join(tmpRoot, "vitest.config.mjs");
        const testPath = join(tmpRoot, "ok.test.mjs");

        await writeFile(
            probeSetupPath,
            `export function setup(project) { console.error("RESOLVED_MAX_WORKERS=" + JSON.stringify(project.vitest.config.maxWorkers ?? null)); }\n`,
        );
        await writeFile(
            configPath,
            `import {vitestMaxWorkers} from ${JSON.stringify(VITEST_SUPPORT_MODULE)};\n`
                + `export default { test: { root: ${JSON.stringify(tmpRoot)}, include: ["ok.test.mjs"], maxWorkers: vitestMaxWorkers(), globalSetup: [${JSON.stringify(probeSetupPath)}] } };\n`,
        );
        await writeFile(testPath, `import {it, expect} from "vitest";\nit("ok", () => expect(1).toBe(1));\n`);

        const cpuCount = typeof availableParallelism === "function" ? availableParallelism() : cpus().length;
        const expected50Percent = Math.max(1, Math.min(cpuCount, Math.round(0.5 * cpuCount)));

        // heavy 会默认导出 VITEST_MAX_WORKERS=2；用户设 NBOOK_VITEST_MAX_WORKERS=4 时必须真正生效为 4。
        const overrideFromHeavy = await runVitestResolvedMaxWorkers(configPath, {
            VITEST_MAX_WORKERS: "2",
            NBOOK_VITEST_MAX_WORKERS: "4",
        });
        expect(overrideFromHeavy.code, overrideFromHeavy.stderr).toBe(0);
        expect(overrideFromHeavy.resolvedMaxWorkers).toBe(4);

        // VITEST_MAX_WORKERS=50% 不能被 Vitest parseInt 成 50，必须按核心数 50% 计算。
        const percentViaGeneric = await runVitestResolvedMaxWorkers(configPath, {
            VITEST_MAX_WORKERS: "50%",
        });
        expect(percentViaGeneric.code, percentViaGeneric.stderr).toBe(0);
        expect(percentViaGeneric.resolvedMaxWorkers).toBe(expected50Percent);

        // NBOOK_VITEST_MAX_WORKERS=50% 同样按百分比算，且盖过 VITEST_MAX_WORKERS=2。
        const percentViaNbook = await runVitestResolvedMaxWorkers(configPath, {
            VITEST_MAX_WORKERS: "2",
            NBOOK_VITEST_MAX_WORKERS: "50%",
        });
        expect(percentViaNbook.code, percentViaNbook.stderr).toBe(0);
        expect(percentViaNbook.resolvedMaxWorkers).toBe(expected50Percent);

        // VITEST_MAX_WORKERS=0 表示放开回 Vitest 默认并发（resolved.maxWorkers 为 null/undefined，不能变成 0）。
        const unlimitedViaZero = await runVitestResolvedMaxWorkers(configPath, {
            VITEST_MAX_WORKERS: "0",
        });
        expect(unlimitedViaZero.code, unlimitedViaZero.stderr).toBe(0);
        expect(unlimitedViaZero.resolvedMaxWorkers).toBeNull();
    }, 60_000);
});
