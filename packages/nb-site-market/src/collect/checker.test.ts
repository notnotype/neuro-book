import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {changeRepository, checkNow} from "../manual-check";
import {claimPublisher} from "../publishers";
import {registerPlugin} from "../registration";
import {approveSource, approveVersions} from "../review";
import {collectKit, HOUR, POLL} from "../testing/collect";
import {release} from "../testing/github";

let tmp: string;
let kit: Awaited<ReturnType<typeof collectKit>>;

beforeAll(async () => {
    tmp = await createTestTmpRoot("market-collect");
});
afterAll(() => rm(tmp, {recursive: true, force: true}));
beforeEach(async () => {
    kit = await collectKit(tmp);
});
afterEach(() => kit.close());

const manual = () => ({db: kit.db, checker: kit.checker, userId: 1, now: kit.clock.now()});
const attempts = (id: string) =>
    kit.db.query<{version: string; attempts: number; crashes: number; gave_up: number; last_reason: string | null}, [string]>(
        `SELECT version, attempts, crashes, gave_up, last_reason FROM check_attempts WHERE plugin_id = ? ORDER BY version`,
    ).all(id);

/** 登记 `acme.tool`、发 1.0.0、收录并批准：之后的版本不用再审。 */
async function included() {
    const repo = kit.github.repo("acme/tool", 7);
    release(repo, "acme.tool", "1.0.0");
    kit.register("acme.tool", "acme/tool");
    await kit.check("acme.tool");
    approveVersions(kit.review(), "acme.tool", ["1.0.0"]);
    return repo;
}

describe("收录", () => {
    it("第一个版本等人批准，之后的版本直接收录", async () => {
        const repo = await included();
        expect(kit.published).toBe(0);
        release(repo, "acme.tool", "1.1.0");
        release(repo, "acme.tool", "2.0.0-beta.1");
        release(repo, "acme.tool", "1.0.0+rebuilt");
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")).toEqual({"1.0.0": "included", "1.1.0": "included"});
        expect(kit.published).toBe(1);
        expect(attempts("acme.tool")).toEqual([]);
    });

    it("带着像密钥的内容的版本停在待批准，记下规则与文件", async () => {
        const repo = await included();
        release(repo, "acme.tool", "1.1.0", {"config.js": `const token = "ghp_${"a1B2".repeat(9)}";`});
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("pending secret");
        const row = kit.db.query<{findings: string}, []>(`SELECT findings_json AS findings FROM versions WHERE version = '1.1.0'`).get()!;
        expect(JSON.parse(row.findings)).toEqual([{rule: "github-token", path: "config.js"}]);
    });

    it("旧版本暂时读不到时新版本照常收录，下一轮补上旧版本", async () => {
        const repo = await included();
        release(repo, "acme.tool", "1.1.0");
        release(repo, "acme.tool", "1.2.0");
        kit.github.faults.set("/download/v1.1.0/", () => new Response("", {status: 500}));
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")).toEqual({"1.0.0": "included", "1.2.0": "included"});
        expect(attempts("acme.tool")).toMatchObject([{version: "1.1.0", attempts: 1}]);

        kit.github.faults.clear();
        kit.advance(POLL);
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("included");
    });

    it("分类与标签（输出 30）：存下的是规范后的值；写成别的形状不让检查不通过；版本项的 8 KiB 额度不算标签", async () => {
        const repo = await included();
        release(repo, "acme.tool", "1.1.0", {}, {categories: ["writing", "nope"], keywords: ["Fantasy", "fantasy", "a b"]});
        release(repo, "acme.tool", "1.2.0", {}, {keywords: 5, categories: "x"});
        // 把版本项撑到差几字节 8 KiB，再加 10 个最长的标签：标签不算进版本项，所以仍然通过。
        release(repo, "acme.tool", "1.3.0", {}, {displayName: "x".repeat(8 * 1024 - 560), keywords: Array.from({length: 10}, (_, index) => `${"k".repeat(23)}${String(index)}`)});
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")).toEqual({"1.0.0": "included", "1.1.0": "included", "1.2.0": "included", "1.3.0": "included"});
        const stored = (version: string) => JSON.parse(kit.db.query<{info: string}, [string]>(`SELECT info_json AS info FROM versions WHERE version = ?`).get(version)!.info) as Record<string, unknown>;
        expect(stored("1.1.0")).toMatchObject({categories: ["writing"], keywords: ["fantasy"]});
        expect(Object.keys(stored("1.2.0"))).not.toContain("categories");
        expect(Object.keys(stored("1.2.0"))).not.toContain("keywords");
        expect((stored("1.3.0").keywords as string[]).length).toBe(10);
    });

    it("发布列表没变化时仍然做到期的尝试", async () => {
        const repo = await included();
        release(repo, "acme.tool", "1.1.0");
        kit.github.faults.set("/download/v1.1.0/", () => new Response("", {status: 500}));
        await kit.check("acme.tool");
        kit.github.faults.clear();
        kit.advance(POLL);
        const before = kit.github.requests.length;
        await kit.check("acme.tool");
        expect(kit.github.requests.slice(before)).toContain("/acme/tool/releases.atom");
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("included");
    });

    it("检查中途停服务不算次数：停三次之后照样收录", async () => {
        const repo = await included();
        release(repo, "acme.tool", "1.1.0");
        for (let round = 0; round < 3; round++) {
            const reached = Promise.withResolvers<void>();
            // 包的下载在子进程里：卡住它，服务在这时停下。
            kit.github.faults.set(".nbook.zip", () => {
                reached.resolve();
                return new Promise<Response>(() => {});
            });
            kit.checker.request("acme.tool");
            await reached.promise;
            await kit.restart();
            expect(attempts("acme.tool")).toMatchObject([{version: "1.1.0", attempts: 0, crashes: 0}]);
        }
        kit.github.faults.clear();
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("included");
    });

    it("子进程三次交不出结果后记为检查不通过", async () => {
        await kit.close();
        kit = await collectKit(tmp, {workerCommand: () => [process.execPath, "-e", "process.exit(3)"]});
        release(kit.github.repo("acme/tool", 7), "acme.tool", "1.0.0");
        kit.register("acme.tool", "acme/tool");
        for (let round = 0; round < 3; round++) {
            await kit.check("acme.tool");
            kit.advance(POLL);
        }
        expect(kit.versions("acme.tool")).toEqual({"1.0.0": "check_failed"});
        const row = kit.db.query<{failure: string}, []>(`SELECT failure_json AS failure FROM versions`).get()!;
        expect(JSON.parse(row.failure)).toMatchObject({code: "worker-crashed"});
    });

    it("检查期间插件被下架，结果丢掉", async () => {
        const repo = await included();
        release(repo, "acme.tool", "1.1.0");
        const zip = repo.releases[0]!.assets["acme.tool-1.1.0.nbook.zip"]!;
        kit.github.faults.set(".nbook.zip", () => {
            kit.db.query(`UPDATE plugins SET delisted = 1`).run();
            return new Response(zip);
        });
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")).toEqual({"1.0.0": "included"});
        expect(kit.published).toBe(0);
    });

    it("一直没有包说明时过一天就不再试，立即检查后重新试", async () => {
        const repo = await included();
        repo.releases.unshift({tag: "v1.1.0", assets: {}});
        await kit.check("acme.tool");
        kit.advance(24 * HOUR);
        await kit.check("acme.tool");
        expect(attempts("acme.tool")).toMatchObject([{version: "1.1.0", gave_up: 1, last_reason: "no-package-info"}]);

        const full = release(kit.github.repo("acme/spare", 8), "acme.tool", "1.1.0");
        repo.releases[0]!.assets = full.assets;
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")["1.1.0"]).toBeUndefined();
        checkNow(manual(), "acme.tool");
        await kit.checker.idle();
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("included");
    });
});

describe("来源变化", () => {
    it("还没收录过的插件换了仓库：先批准来源，才能批准版本", async () => {
        release(kit.github.repo("acme/tool", 7), "acme.tool", "1.0.0");
        kit.register("acme.tool", "acme/tool");
        await kit.check("acme.tool");
        // 同一个地址后面换成了另一个仓库。
        const other = kit.github.repo("acme/tool", 70);
        release(other, "acme.tool", "1.1.0");
        kit.advance(POLL);
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("pending first,source");
        expect(() => approveVersions(kit.review(), "acme.tool", ["1.1.0"])).toThrow(expect.objectContaining({code: "review_stale"}));

        expect(approveSource(kit.review(), "acme.tool", {repoId: 70, path: "acme/tool"})).toBe(false);
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("pending first");
        approveVersions(kit.review(), "acme.tool", ["1.1.0"]);
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("included");
    });

    it("收录过的插件换了仓库：批准来源时只差来源的版本一起收录", async () => {
        await included();
        release(kit.github.repo("acme/tool", 70), "acme.tool", "1.1.0");
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("pending source");
        // 下一轮发布列表没变：来源项还挂着，版本照旧等着。
        kit.advance(POLL);
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")).toEqual({"1.0.0": "included", "1.1.0": "pending source"});
        expect(kit.published).toBe(0);
        expect(approveSource(kit.review(), "acme.tool", {repoId: 70, path: "acme/tool"})).toBe(true);
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("included");
    });

    it("来源又换回原来的仓库：待批准项撤掉，那期间查出的版本重查后照常收录", async () => {
        const original = await included();
        release(kit.github.repo("acme/tool", 70), "acme.tool", "1.1.0");
        await kit.check("acme.tool");
        const back = kit.github.repo("acme/tool", 7);
        back.releases.push(...original.releases);
        release(back, "acme.tool", "1.1.0");
        kit.advance(POLL);
        await kit.check("acme.tool");
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("included");
        expect(kit.db.query(`SELECT source_pending_id AS id FROM plugins`).get()).toEqual({id: null});
    });

    it("管理员看到的来源已经不是现在的：批准不了", async () => {
        await included();
        release(kit.github.repo("acme/tool", 70), "acme.tool", "1.1.0");
        await kit.check("acme.tool");
        expect(() => approveSource(kit.review(), "acme.tool", {repoId: 71, path: "acme/tool"})).toThrow(expect.objectContaining({code: "review_stale"}));
    });

    it("作者申请换仓库后，下一轮还没读到新仓库的版本时申请不丢", async () => {
        await included();
        kit.github.repo("acme/next", 8);
        changeRepository(manual(), "acme.tool", "acme/next");
        await kit.checker.idle();
        kit.advance(POLL);
        await kit.check("acme.tool");
        const plugin = () => kit.db.query<{requested: string | null; path: string}, []>(`SELECT requested_repo AS requested, repo_path AS path FROM plugins`).get()!;
        expect(plugin()).toEqual({requested: "acme/next", path: "acme/tool"});

        changeRepository(manual(), "acme.tool", "acme/tool");
        await kit.checker.idle();
        expect(plugin()).toEqual({requested: null, path: "acme/tool"});
    });
});

describe("检查途中改仓库地址", () => {
    const source = () =>
        kit.db.query<{requested: string | null; pending: number | null; path: string | null}, []>(`SELECT requested_repo AS requested, source_pending_id AS pending, source_pending_path AS path FROM plugins`).get()!;

    /** 把路径里含 `part` 的请求按住，直到 `release()`；`reached` 在它到达时完成。 */
    function hold(part: string) {
        const reached = Promise.withResolvers<void>();
        const gate = Promise.withResolvers<undefined>();
        kit.github.faults.set(part, () => {
            reached.resolve();
            return gate.promise;
        });
        return {reached: reached.promise, release: () => gate.resolve(undefined)};
    }

    it("读发布列表时改了地址：旧来源不挂成待批准，接着按新地址再查一次", async () => {
        await included();
        release(kit.github.repo("acme/next", 8), "acme.tool", "1.1.0");
        const atom = hold("/acme/tool/releases.atom");
        kit.checker.request("acme.tool");
        await atom.reached;
        changeRepository(manual(), "acme.tool", "acme/next");
        atom.release();
        await kit.checker.idle();
        expect(source()).toEqual({requested: "acme/next", pending: 8, path: "acme/next"});
        expect(kit.versions("acme.tool")["1.1.0"]).toBe("pending source");
    });

    it("下载新仓库的包时撤销了申请：结果丢掉，原仓库的同号版本照常收录", async () => {
        const original = await included();
        release(kit.github.repo("acme/next", 8), "acme.tool", "1.1.0");
        const zip = hold("/acme/next/releases/download/v1.1.0/acme.tool-1.1.0.nbook.zip");
        changeRepository(manual(), "acme.tool", "acme/next");
        await zip.reached;
        release(original, "acme.tool", "1.1.0");
        changeRepository(manual(), "acme.tool", "acme/tool");
        zip.release();
        await kit.checker.idle();
        expect(source()).toEqual({requested: null, pending: null, path: null});
        expect(kit.versions("acme.tool")).toEqual({"1.0.0": "included", "1.1.0": "included"});
    });
});

describe("排队", () => {
    it("一个账号最多排 10 个检查，同时进行的名额轮着给不同账号", async () => {
        claimPublisher(kit.db, 2, "other", kit.clock.now());
        const held = Promise.withResolvers<Response>();
        kit.github.faults.set("releases.atom", () => held.promise);
        for (let index = 0; index < 11; index++) {
            kit.register(`acme.p${String(index)}`, `acme/p${String(index)}`);
            kit.checker.request(`acme.p${String(index)}`);
        }
        expect(kit.checker.isChecking("acme.p9")).toBe(true);
        expect(kit.checker.isChecking("acme.p10")).toBe(false);
        expect(() => checkNow(manual(), "acme.p10")).toThrow(expect.objectContaining({code: "rate_limited"}));

        registerPlugin(kit.db, 2, {id: "other.tool", repository: "other/tool"}, kit.clock.now());
        kit.checker.request("other.tool");
        expect(kit.checker.isChecking("other.tool")).toBe(true);
        // 前 4 个已经在做。放走它们之后，空出的名额先给手上没有检查在做的账号。
        kit.github.faults.set("releases.atom", () => new Response("", {status: 503}));
        held.resolve(new Response("", {status: 503}));
        await kit.checker.idle();
        const atoms = kit.github.requests.filter((path) => path.endsWith("releases.atom"));
        expect(atoms).toHaveLength(11);
        expect(atoms.indexOf("/other/tool/releases.atom")).toBeLessThan(6);
    });
});
