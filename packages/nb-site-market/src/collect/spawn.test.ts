import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {CheckRequest} from "./protocol";
import {runCheckProcess} from "./spawn";

let tmp: string;
beforeAll(async () => {
    tmp = await createTestTmpRoot("market-spawn");
});
afterAll(() => rm(tmp, {recursive: true, force: true}));

const request = (name: string): CheckRequest => ({url: "https://github.com/o/r/releases/download/v1/p.zip", id: "o.p", version: "1.0.0", sha256: "0".repeat(64), size: 1, workDir: join(tmp, name), testGithub: null});

describe("检查子进程拿到的环境（site.market 时序：私钥不经环境变量交给子进程）", () => {
    it("服务进程里的私钥路径与配置不进子进程，只有家目录与临时目录两个变量", async () => {
        process.env.NB_SITE_MARKET_SIGNING_KEY_FILE = "/run/secrets/market.pem";
        process.env.NB_SITE_MARKET_DISTRIBUTION = "hosted";
        try {
            // 子进程把自己的环境放进结果里交回。
            const script = `console.log(JSON.stringify({kind: "passed", findings: [Object.keys(process.env).sort()]}))`;
            const run = await runCheckProcess([process.execPath, "--no-env-file", "-e", script], request("env"), new AbortController().signal);
            if (run.kind !== "passed") throw new Error(`expected a result, got ${run.kind}`);
            const names = run.findings[0] as unknown as string[];
            expect(names).toEqual(expect.arrayContaining(["HOME", "TMPDIR"]));
            expect(names.filter((name) => name.startsWith("NB_SITE"))).toEqual([]);
        } finally {
            delete process.env.NB_SITE_MARKET_SIGNING_KEY_FILE;
            delete process.env.NB_SITE_MARKET_DISTRIBUTION;
        }
    });

    it("超过内存上限时被结束，记超限", async () => {
        const script = `const hold = Buffer.alloc(80 * 1024 * 1024, 1); await new Promise(() => setInterval(() => hold.length, 1000))`;
        const run = await runCheckProcess([process.execPath, "--no-env-file", "-e", script], request("memory"), new AbortController().signal, {timeoutMs: 30_000, rssBytes: 60 * 1024 * 1024});
        expect(run).toEqual({kind: "crashed", code: "resources-exceeded"});
    });

    it("超过时限时被结束，记超限", async () => {
        const run = await runCheckProcess([process.execPath, "--no-env-file", "-e", `await new Promise(() => setInterval(() => {}, 1000))`], request("timeout"), new AbortController().signal, {timeoutMs: 300, rssBytes: 1024 ** 3});
        expect(run).toEqual({kind: "crashed", code: "resources-exceeded"});
    });
});
