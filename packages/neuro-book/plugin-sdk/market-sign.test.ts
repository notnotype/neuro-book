/**
 * `nbooke market keygen|sign`（plugin-marketplace 输出 23、验收场景 14）：命令行签出的索引，应用的市场客户端认。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";

import {mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {NEUROBOOK_PROFILE} from "../src/plugin-platform-profile";
import {marketIndexDocument} from "../src/plugin-platform/testing/fake-market";
import {marketsWorld} from "../src/plugin-platform/testing/markets-world";
import type {MarketsWorld} from "../src/plugin-platform/testing/markets-world";

const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.ts");
let tmp = "";
let world: MarketsWorld;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-sdk", "market-sign");
    world = await marketsWorld();
});

afterAll(async () => {
    await world.cleanup();
    await rm(tmp, {recursive: true, force: true});
});

async function run(cwd: string, ...args: string[]): Promise<{readonly code: number; readonly stdout: string; readonly stderr: string}> {
    const child = Bun.spawn(["bun", cli, "market", ...args], {cwd, stdout: "pipe", stderr: "pipe"});
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return {code, stdout, stderr};
}

async function directory(name: string): Promise<string> {
    const path = join(tmp, name);
    await mkdir(path, {recursive: true});
    return path;
}

const publicKeyIn = (stdout: string): string => /^公钥：(\S+)$/mu.exec(stdout)![1]!;

describe("nbooke market", () => {
    it("keygen 出的钥签名后按公钥添加成功；改了索引不重签，已添加的仍是旧内容、新添加被拒；重签后取到新内容", async () => {
        const cwd = await directory("publish");
        const generated = await run(cwd, "keygen");
        expect(generated.code).toBe(0);
        const publicKey = publicKeyIn(generated.stdout);
        const index = join(cwd, "nbook-marketplace.json");
        const url = "https://market.example/nbook-marketplace.json";
        // 假市场照着目录里的两个文件发：签名由命令行出，不由假市场代签。
        const publish = async (...files: Array<"" | ".sig">): Promise<void> => {
            for (const suffix of files) world.market.put(`/nbook-marketplace.json${suffix}`, {body: await readFile(`${index}${suffix}`, "utf8")});
        };
        const write = (displayName: string): Promise<void> => writeFile(index, JSON.stringify(marketIndexDocument(NEUROBOOK_PROFILE, "mine", {displayName})));
        const sign = async (): Promise<void> => {
            expect((await run(cwd, "sign", "nbook-marketplace.json", "--key", "nbook-market.key")).code).toBe(0);
            // 命令行按系统时间签，客户端也要按系统时间看时效。
            world.clock.now = Date.now();
        };

        await write("第一版");
        await sign();
        await publish("", ".sig");
        const markets = world.build({profile: NEUROBOOK_PROFILE, mirrors: world.mirrorOf("market.example")});
        const shown = async (): Promise<unknown> => {
            const listed = await markets.list();
            return listed.ok ? listed.markets.find((market) => market.key === "mine")?.displayName : listed.code;
        };
        expect(await markets.add(url, publicKey)).toMatchObject({ok: true, market: {key: "mine", displayName: "第一版"}});

        await write("第二版");
        await publish("");
        expect(await markets.refresh("mine")).toMatchObject([{key: "mine", ok: true, kind: "not-modified"}]);
        expect(await shown()).toBe("第一版");

        await sign();
        await publish(".sig");
        expect(await markets.refresh("mine")).toMatchObject([{key: "mine", ok: true, kind: "updated"}]);
        expect(await shown()).toBe("第二版");

        await write("第三版");
        await publish("");
        expect(await markets.remove("mine")).toEqual({ok: true});
        expect(await markets.add(url, publicKey)).toMatchObject({ok: false, code: "index-signature-invalid"});
        // 临时文件不留下。
        expect((await readdir(cwd)).sort()).toEqual(["nbook-market.key", "nbook-marketplace.json", "nbook-marketplace.json.sig"]);
    }, 120_000);

    it("keygen 写出的私钥只有本人可读，文件已在时不覆盖", async () => {
        const cwd = await directory("keygen");
        expect((await run(cwd, "keygen", "--out", "mine.key")).code).toBe(0);
        const written = await readFile(join(cwd, "mine.key"), "utf8");
        expect(written).toContain("BEGIN PRIVATE KEY");
        if (process.platform !== "win32") expect((await stat(join(cwd, "mine.key"))).mode & 0o777).toBe(0o600);

        const again = await run(cwd, "keygen", "--out", "mine.key");
        expect(again.code).toBe(1);
        expect(again.stderr).toContain("不覆盖");
        expect(await readFile(join(cwd, "mine.key"), "utf8")).toBe(written);
    }, 60_000);

    it("sign 拒签不是市场索引的文件与读不出的私钥（退出码 1，不写签名），用法不对时退出码 2", async () => {
        const cwd = await directory("refuse");
        expect((await run(cwd, "keygen")).code).toBe(0);
        await writeFile(join(cwd, "other.json"), JSON.stringify({schema: "nbook.plugin-package/v1"}));
        await writeFile(join(cwd, "index.json"), JSON.stringify(marketIndexDocument(NEUROBOOK_PROFILE, "mine")));
        await writeFile(join(cwd, "bad.key"), "不是私钥");

        const wrong = await run(cwd, "sign", "other.json", "--key", "nbook-market.key");
        expect(wrong.code).toBe(1);
        expect(wrong.stderr).toContain("不签");
        const noKey = await run(cwd, "sign", "index.json", "--key", "bad.key");
        expect(noKey.code).toBe(1);
        expect(noKey.stderr).toContain("读不出 Ed25519 私钥");
        expect((await readdir(cwd)).filter((name) => name.endsWith(".sig"))).toEqual([]);
        expect((await run(cwd, "sign", "index.json")).code).toBe(2);
        expect((await run(cwd, "frobnicate")).code).toBe(2);
    }, 60_000);
});
