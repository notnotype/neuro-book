import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";
import {mkdtemp, readdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {generateSigningKey} from "@notnotype/nb-plugin-format/signature";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {delistPlugin} from "../moderation";
import {IndexPublisher} from "../publish/publisher";
import {includeVersion, insertPlugin, openMarketDb} from "../testing/db";
import {FakeGithub} from "../testing/github";
import {HostedStore} from "./hosted";
import {checkLinks} from "./links";
import {hostedUrl, packageRoutes} from "./routes";

const HOUR = 3_600_000;
const ORIGIN = "https://market.test";
const BYTES = "package bytes";
const SHA = createHash("sha256").update(BYTES).digest("hex");

let tmp: string;
let github: FakeGithub;
beforeAll(async () => {
    tmp = await createTestTmpRoot("market-distribution");
});
afterAll(() => rm(tmp, {recursive: true, force: true}));
beforeEach(() => {
    github = new FakeGithub();
});
afterEach(() => github.stop());

/** 库里有一个已收录的版本，下载地址在假 GitHub 上。 */
async function world(options: {readonly freeBytes?: number} = {}) {
    const root = await mkdtemp(join(tmp, "site-"));
    const db = openMarketDb(join(root, "market.db"));
    insertPlugin(db, "alice.demo");
    includeVersion(db, "alice.demo", "1.0.0");
    db.query(`UPDATE versions SET sha256 = ?, info_json = json_set(info_json, '$.sha256', ?)`).run(SHA, SHA);
    const repo = github.repo("o/r", 1);
    const asset = "alice.demo-1.0.0.nbook.zip";
    repo.releases.push({tag: "v1.0.0", assets: {[asset]: BYTES}});
    let now = Date.parse("2026-12-11T00:00:00.000Z");
    const key = generateSigningKey();
    const publisher = new IndexPublisher({
        db,
        directory: join(root, "public"),
        privateKeyPem: key.privateKeyPem,
        publicKey: key.publicKey,
        clock: {now: () => now},
        log: {info: () => {}, warn: () => {}, error: () => {}},
        urlOf: (version) => (version.hosted ? hostedUrl(ORIGIN, version.pluginId, version.version) : version.assetUrl),
    });
    publisher.publishNow();
    const events: string[] = [];
    const log = {info: () => {}, warn: (event: string) => void events.push(event), error: () => {}};
    const directory = join(root, "blobs");
    const store = new HostedStore({
        db,
        log,
        directory,
        tmpDir: join(root, "tmp"),
        testGithub: github.url,
        signal: new AbortController().signal,
        clock: {now: () => now},
        inSlot: (work) => work(),
        publish: () => publisher.publishNow(),
        ...(options.freeBytes === undefined ? {} : {freeBytes: () => options.freeBytes!}),
    });
    const routes = packageRoutes({origin: ORIGIN, directory, publisher});
    const path = new URL(hostedUrl(ORIGIN, "alice.demo", "1.0.0")).pathname.replace(/^\/packages/u, "");
    return {
        db,
        repo,
        asset,
        events,
        directory,
        publisher,
        store,
        fetchCopy: (at = path) => routes.request(at),
        links: () => checkLinks({db, clock: {now: () => now}, log, testGithub: github.url, signal: new AbortController().signal}),
        advance: (ms: number) => {
            now += ms;
        },
        row: () => db.query<{state: string; hosted: string | null; problem: string | null; reason: string | null}, []>(
            `SELECT state, hosted_sha256 AS hosted, hosted_problem AS problem, withdrawn_reason AS reason FROM versions`,
        ).get()!,
        indexText: () => new TextDecoder().decode(publisher.snapshot()!.index.bytes),
    };
}

describe("外链检查的轮次", () => {
    it("一直问不到的版本不占着队首：下一轮轮到别的版本", async () => {
        const w = await world();
        for (let patch = 0; patch < 50; patch++) includeVersion(w.db, "alice.demo", `0.0.${String(patch)}`);
        github.faults.set("/download/v0.0.", () => new Response("", {status: 500}));
        const asked = () => github.requests.filter((path) => path.includes("/download/v1.0.0/")).length;
        await w.links();
        expect(asked()).toBe(0);
        await w.links();
        expect(asked()).toBe(1);
    });
});

describe("副本（site.market 输出 17）", () => {
    it("补上副本后索引换成本站地址，能按它下载到同样的字节；下架后就 404", async () => {
        const w = await world();
        expect((await w.fetchCopy()).status).toBe(404);
        await w.store.fill();
        expect(w.indexText()).toContain(hostedUrl(ORIGIN, "alice.demo", "1.0.0"));
        const response = await w.fetchCopy();
        expect(response.status).toBe(200);
        expect(await response.text()).toBe(BYTES);
        expect(response.headers.get("ETag")).toBe(`"${SHA}"`);
        expect((await w.fetchCopy("/alice.demo/1.0.0/other.zip")).status).toBe(404);

        delistPlugin(w.db, "alice.demo", {kind: "admin", userId: 1, reason: "test", at: 0});
        w.publisher.publishNow();
        expect((await w.fetchCopy()).status).toBe(404);
    });

    it("附件被换过：记在版本上、继续用外链、以后不再下载", async () => {
        const w = await world();
        w.repo.releases[0]!.assets = {[w.asset]: "something else"};
        await w.store.fill();
        expect(w.row()).toMatchObject({state: "included", hosted: null, problem: "checksum-mismatch"});
        expect(w.db.query(`SELECT hosted_problem_at AS at FROM versions`).get()).toEqual({at: Date.parse("2026-12-11T00:00:00.000Z")});
        expect(w.indexText()).toContain("github.com");
        const asked = github.requests.length;
        await w.store.fill();
        expect(github.requests.length).toBe(asked);
        expect(await readdir(w.directory)).toEqual([]);
    });

    it("暂时下载不到：不记问题，下一次再试", async () => {
        const w = await world();
        github.faults.set(".nbook.zip", () => new Response("", {status: 502}));
        await w.store.fill();
        expect(w.row()).toMatchObject({hosted: null, problem: null});
        github.faults.clear();
        await w.store.fill();
        expect(w.row()).toMatchObject({hosted: SHA});
    });

    it("数据盘快满时不存", async () => {
        const w = await world({freeBytes: 512 * 1024 * 1024});
        await w.store.fill();
        expect(github.requests).toEqual([]);
        expect(w.events).toEqual(["market.hosted_low_disk"]);
    });
});

describe("外链可达（site.market 输出 10）", () => {
    const gone = () => new Response("", {status: 404});

    it("隔了一天还是 404 才撤下", async () => {
        const w = await world();
        github.faults.set(".nbook.zip", gone);
        expect(await w.links()).toBe(0);
        // 不到一天不再问。
        w.advance(HOUR);
        const asked = github.requests.length;
        await w.links();
        expect(github.requests.length).toBe(asked);
        w.advance(23 * HOUR);
        expect(await w.links()).toBe(1);
        expect(w.row()).toMatchObject({state: "withdrawn", reason: "下载地址已失效"});
    });

    it("中间好过一次就重新数", async () => {
        const w = await world();
        github.faults.set(".nbook.zip", gone);
        await w.links();
        github.faults.clear();
        w.advance(24 * HOUR);
        await w.links();
        github.faults.set(".nbook.zip", gone);
        w.advance(24 * HOUR);
        expect(await w.links()).toBe(0);
        expect(w.row()).toMatchObject({state: "included"});
    });

    it("别的失败不动版本", async () => {
        const w = await world();
        github.faults.set(".nbook.zip", () => new Response("", {status: 500}));
        for (let day = 0; day < 3; day += 1) {
            await w.links();
            w.advance(24 * HOUR);
        }
        expect(w.row()).toMatchObject({state: "included"});
    });
});
