import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {generateSigningKey, signIndex} from "@notnotype/nb-plugin-format/signature";
import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {readMeta} from "./meta";
import {buildIndex} from "./publish/index-file";
import {IndexPublisher} from "./publish/publisher";
import {readIndexInput} from "./publish/read-index-input";
import {restoreFromIndex} from "./restore";
import {includeVersion, insertBan, insertPlugin, openMarketDb} from "./testing/db";

const START = Date.parse("2026-12-11T00:00:00.000Z");
const HOUR = 3_600_000;

let tmp: string;
beforeAll(async () => {
    tmp = await createTestTmpRoot("market-restore");
});
afterAll(() => rm(tmp, {recursive: true, force: true}));

/**
 * 备份时库里有 `alice.demo` 1.0.0、1.1.0 与 `bob.tool` 1.0.0；备份之后撤下了 1.1.0、下架了 `bob.tool`、收录了 1.2.0、
 * 封禁了 `evil.thing`。`publish` 按备份之后的状态签出索引，再把库退回备份时的样子。
 */
async function world(options: {readonly trimBytes?: number; readonly key?: ReturnType<typeof generateSigningKey>} = {}) {
    const directory = await mkdtemp(join(tmp, "site-"));
    const db = openMarketDb(join(directory, "market.db"));
    const key = generateSigningKey();
    const start = () => {
        const publisher = new IndexPublisher({
            db,
            directory,
            privateKeyPem: key.privateKeyPem,
            publicKey: key.publicKey,
            clock: {now: () => START + 3 * HOUR},
            log: {info: () => {}, warn: () => {}, error: () => {}},
            urlOf: (version) => version.assetUrl,
        });
        publisher.load();
        publisher.publishNow();
        return publisher;
    };
    insertPlugin(db, "alice.demo");
    insertPlugin(db, "bob.tool");
    includeVersion(db, "alice.demo", "1.0.0");
    includeVersion(db, "alice.demo", "1.1.0");
    includeVersion(db, "bob.tool", "1.0.0");
    // 备份时还在待批准，之后批准了。
    includeVersion(db, "alice.demo", "0.9.0");
    db.query(`UPDATE versions SET state = 'pending' WHERE plugin_id = 'alice.demo' AND version = '0.9.0'`).run();
    // 库里记的公钥是服务第一次启动时写的。
    db.query(`INSERT INTO market_meta (key, value) VALUES ('public_key', ?), ('last_generated_at', ?)`).run(key.publicKey.text, String(START));

    db.exec("SAVEPOINT after_backup");
    db.query(`UPDATE versions SET state = 'withdrawn' WHERE plugin_id = 'alice.demo' AND version = '1.1.0'`).run();
    db.query(`UPDATE plugins SET delisted = 1 WHERE id = 'bob.tool'`).run();
    includeVersion(db, "alice.demo", "1.2.0");
    db.query(`UPDATE versions SET state = 'included' WHERE plugin_id = 'alice.demo' AND version = '0.9.0'`).run();
    insertPlugin(db, "carol.new");
    includeVersion(db, "carol.new", "1.0.0");
    insertBan(db, "evil.thing", "*", "malware", START);
    const index = buildIndex(readIndexInput(db, (version) => version.assetUrl), options.trimBytes).bytes;
    db.exec("ROLLBACK TO after_backup");
    db.exec("RELEASE after_backup");

    const path = join(directory, "nbook-marketplace.json");
    const publish = async (bytes: Uint8Array = index, generatedAtMs = START + 2 * HOUR) => {
        const signature = signIndex(NEUROBOOK_DISTRIBUTION.marketSignature, {indexBytes: bytes, privateKeyPem: (options.key ?? key).privateKeyPem, generatedAtMs});
        await writeFile(path, bytes);
        await writeFile(`${path}.sig`, JSON.stringify(signature));
    };
    const run = (apply: boolean) => restoreFromIndex(db, {path, baseUrl: "https://market.test/", apply, now: START + 3 * HOUR});
    const dump = () => ({
        versions: db.query(`SELECT plugin_id, version, state, pending_reasons FROM versions ORDER BY 1, 2`).all(),
        plugins: db.query(`SELECT id, delisted FROM plugins ORDER BY id`).all(),
        bans: db.query(`SELECT plugin_id, note FROM bans`).all(),
    });
    return {db, index, path, publish, run, dump, start};
}

describe("从备份恢复（site.market 输出 20）", () => {
    it("不带 --apply 只做只增不减的部分，列出差异", async () => {
        const w = await world();
        await w.publish();
        const before = w.dump();
        expect(w.run(false)).toEqual({
            bansAdded: 1,
            bansKnown: 0,
            versionsQueued: 1,
            missingVersions: ["alice.demo@1.1.0"],
            unknownPlugins: ["carol.new"],
            heldVersions: ["alice.demo@0.9.0"],
            missingPlugins: ["bob.tool"],
            extraBans: [],
            applied: false,
        });
        expect(w.dump()).toEqual({...before, bans: [{plugin_id: "evil.thing", note: "从索引补回"}]});
        expect(w.db.query(`SELECT tag, version FROM check_attempts`).all()).toEqual([{tag: "v1.2.0", version: "1.2.0"}]);
        // 再跑一次不重复补。
        expect(w.run(false)).toMatchObject({bansAdded: 0, bansKnown: 1});
    });

    it("--apply 退回与下架索引里没有的，之后服务重新从库发布", async () => {
        const w = await world();
        await w.publish();
        const held = w.start();
        expect(held.state().restorePending).toBe(true);
        w.run(true);
        expect(w.dump().versions).toContainEqual({plugin_id: "alice.demo", version: "1.1.0", state: "pending", pending_reasons: '["restore"]'});
        expect(w.dump().plugins).toEqual([{id: "alice.demo", delisted: 0}, {id: "bob.tool", delisted: 1}]);
        expect(w.db.query(`SELECT delisted_by_kind AS kind, delisted_by_user AS user, delisted_reason AS reason, delisted_at AS at FROM plugins WHERE id = 'bob.tool'`).get()).toEqual({kind: "cli", user: null, reason: "索引里没有，下架", at: expect.any(Number)});
        expect(readMeta(w.db, "last_generated_at")).toBe(String(START + 2 * HOUR));
        held.publishNow();
        expect(held.state().restorePending).toBe(false);
        const published = new TextDecoder().decode(held.snapshot()!.index.bytes);
        expect(published).toContain("evil.thing");
        expect(published).not.toContain("bob.tool");
        expect(published).not.toContain("1.1.0");
    });

    it("索引放不下而略去过插件时，不在索引里的插件只列出、不下架", async () => {
        const w = await world({trimBytes: 1});
        await w.publish();
        expect(w.run(true).missingPlugins.length).toBeGreaterThan(0);
        expect(w.dump().plugins).toEqual([{id: "alice.demo", delisted: 0}, {id: "bob.tool", delisted: 0}]);
    });

    it("裁掉的老版本不退回：只认比列出的最低版本还低的", async () => {
        const w = await world();
        const document = JSON.parse(new TextDecoder().decode(w.index)) as {plugins: {id: string; versions: {version: string}[]; olderVersionsOmitted?: boolean}[]};
        const alice = document.plugins.find((plugin) => plugin.id === "alice.demo")!;
        alice.olderVersionsOmitted = true;
        await w.publish(new TextEncoder().encode(JSON.stringify(document)));
        // 列着 1.2.0 与 1.0.0：缺的 1.1.0 夹在中间，不是裁掉的。
        expect(w.run(false).missingVersions).toEqual(["alice.demo@1.1.0"]);
        alice.versions = alice.versions.filter((version) => version.version === "1.2.0");
        await w.publish(new TextEncoder().encode(JSON.stringify(document)));
        expect(w.run(false).missingVersions).toEqual([]);
    });

    it.each([
        ["别的钥签的", async () => {
            const w = await world({key: generateSigningKey()});
            await w.publish();
            return w;
        }],
        ["比库里记的旧", async () => {
            const w = await world();
            await w.publish(w.index, START - HOUR);
            return w;
        }],
        ["签名之后索引被改过", async () => {
            const w = await world();
            await w.publish();
            await writeFile(w.path, new TextEncoder().encode(`${new TextDecoder().decode(w.index)} `));
            return w;
        }],
        ["本站签的但不是市场索引", async () => {
            const w = await world();
            await w.publish(new TextEncoder().encode(`{"plugins":[]}`));
            return w;
        }],
    ])("整次拒绝、库不变：%s", async (_name, make) => {
        const w = await make();
        const before = w.dump();
        expect(() => w.run(true)).toThrow(expect.objectContaining({code: "bad_request"}));
        expect(w.dump()).toEqual(before);
    });
});
