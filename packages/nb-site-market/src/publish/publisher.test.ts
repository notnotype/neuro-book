import {Database} from "bun:sqlite";
import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {readMarketplace} from "@notnotype/nb-plugin-format/marketplace";
import {NEUROBOOK_DISTRIBUTION} from "@notnotype/nb-plugin-format/neurobook";
import {generateSigningKey, parseSignatureFile, signatureTime, verifySignature} from "@notnotype/nb-plugin-format/signature";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {readMeta, writeMeta} from "../meta";
import {includeVersion, insertBan, insertPlugin, openMarketDb} from "../testing/db";
import {IndexPublisher} from "./publisher";

const DAY = 24 * 3_600_000;
const START = Date.parse("2026-12-11T00:00:00.000Z");

let tmp: string;
beforeAll(async () => {
    tmp = await createTestTmpRoot("market-publisher");
});
afterAll(async () => {
    await rm(tmp, {recursive: true, force: true});
});

async function world() {
    const root = await mkdtemp(join(tmp, "site-"));
    const database = join(root, "market.db");
    const db = openMarketDb(database);
    const directory = join(root, "public");
    const key = generateSigningKey();
    const clock = {value: START};
    const events: string[] = [];
    const record = (event: string): void => void events.push(event);
    /** 读版本行时跑一次，用来在一次发布的中途插进别的事。 */
    const during: {read: (() => void) | null} = {read: null};
    const start = (options: {readonly db?: Database; readonly key?: ReturnType<typeof generateSigningKey>} = {}): IndexPublisher => {
        const used = options.key ?? key;
        const publisher = new IndexPublisher({
            db: options.db ?? db,
            directory,
            privateKeyPem: used.privateKeyPem,
            publicKey: used.publicKey,
            clock: {now: () => clock.value},
            log: {info: record, warn: record, error: record},
            urlOf: (version) => {
                const run = during.read;
                during.read = null;
                run?.();
                return version.assetUrl;
            },
        });
        publisher.load();
        publisher.publishNow();
        return publisher;
    };
    const published = async () => {
        const index = await readFile(join(directory, "nbook-marketplace.json"));
        const signature = await readFile(join(directory, "nbook-marketplace.json.sig"));
        const parsed = parseSignatureFile(NEUROBOOK_DISTRIBUTION.marketSignature, signature);
        if (!parsed.ok) throw new Error(parsed.detail);
        return {index: index.toString("utf8"), file: parsed.file, generatedAt: signatureTime(parsed.file.generatedAt)!};
    };
    return {db, database, directory, key, clock, events, during, start, published};
}

describe("发布与签名（site.market 输出 12 到 16）", () => {
    it("写出的两个文件客户端读得懂、验得过；内容没变时不重写", async () => {
        const w = await world();
        insertPlugin(w.db, "alice.demo");
        includeVersion(w.db, "alice.demo", "1.0.0");
        const publisher = w.start();
        const first = await w.published();
        expect(verifySignature(NEUROBOOK_DISTRIBUTION.marketSignature, first.file, w.key.publicKey)).toBe(true);
        const read = readMarketplace(NEUROBOOK_DISTRIBUTION, JSON.parse(first.index), {baseUrl: "https://market.test/nbook-marketplace.json"});
        expect(read).toMatchObject({ok: true, problems: []});
        expect(publisher.snapshot()!.downloads.size).toBe(1);

        w.clock.value += 60_000;
        // 库有改动但不影响索引：重建一遍发现字节一样，不重签。
        writeMeta(w.db, "public_key", w.key.publicKey.text);
        publisher.publishNow();
        expect((await w.published()).file).toEqual(first.file);
    });

    it("改动立即重签；同一时刻的两次签发时刻仍然递增；别的连接写的改动也看得到", async () => {
        const w = await world();
        const publisher = w.start();
        const first = await w.published();
        insertBan(w.db, "bad.plugin");
        publisher.publishNow();
        const second = await w.published();
        expect(second.generatedAt).toBe(first.generatedAt + 1000);
        expect(second.index).toContain("bad.plugin");

        const other = openOther(w.database);
        insertBan(other, "worse.plugin");
        other.close();
        publisher.publishNow();
        expect((await w.published()).index).toContain("worse.plugin");
    });

    it("发布途中别的进程改了库：这一版没带上的，下一次发布带上", async () => {
        const w = await world();
        const publisher = w.start();
        insertPlugin(w.db, "alice.demo");
        includeVersion(w.db, "alice.demo", "1.0.0");
        // 版本行读完之后才下架：这一版里还有它。
        w.during.read = () => {
            const other = openOther(w.database);
            other.query(`UPDATE plugins SET delisted = 1`).run();
            other.close();
        };
        publisher.publishNow();
        expect((await w.published()).index).toContain("alice.demo");
        publisher.publishNow();
        expect((await w.published()).index).not.toContain("alice.demo");
    });

    it("超过两天没签成时每小时告警一次；恢复未对齐时另提醒一次要跑的命令", async () => {
        const w = await world();
        w.start();
        const first = await w.published();
        writeMeta(w.db, "last_generated_at", String(first.generatedAt - 60_000));
        const publisher = w.start();
        publisher.publishNow();
        expect(w.events).toEqual(["market.restore_pending"]);

        w.clock.value += 2 * DAY + 1;
        publisher.publishNow();
        publisher.publishNow();
        w.clock.value += DAY / 24;
        publisher.publishNow();
        expect(w.events).toEqual(["market.restore_pending", "market.sign_stale", "market.sign_stale"]);
    });

    it("满一天没有改动也重签：索引字节不变", async () => {
        const w = await world();
        const publisher = w.start();
        const first = await w.published();
        w.clock.value += DAY;
        publisher.publishNow();
        const second = await w.published();
        expect(second.generatedAt).toBe(START + DAY);
        expect(second.index).toBe(first.index);
    });

    it("本机时间比上次签发早一天以上时拒签，原来那一对照发", async () => {
        const w = await world();
        const publisher = w.start();
        const first = await w.published();
        w.clock.value -= 2 * DAY;
        insertBan(w.db, "bad.plugin");
        publisher.publishNow();
        publisher.publishNow();
        expect((await w.published()).file).toEqual(first.file);
        expect(publisher.state().lastPublishError).toBe("clock_behind");
        expect(w.events.filter((event) => event === "market.sign_refused")).toHaveLength(1);
        expect(publisher.snapshot()!.indexSha256).toBe(first.file.indexSha256);
    });

    it("盘上那一对对不上时当没发布过：只换了签名、索引被改过、换过钥", async () => {
        const w = await world();
        w.start();
        const index = join(w.directory, "nbook-marketplace.json");
        await writeFile(index, "{\"tampered\":true}");
        w.clock.value += 5000;
        expect(w.start().snapshot()!.generatedAtMs).toBe(START + 5000);

        w.clock.value += 5000;
        const rotated = generateSigningKey();
        w.start({key: rotated});
        const published = await w.published();
        expect(published.file.keyId).toBe(rotated.publicKey.keyId);
    });

    it("库里记了签发时刻、文件没写成时重启照常发布，不当作回滚", async () => {
        const w = await world();
        w.start();
        writeMeta(w.db, "last_generated_at", String(START + 5000));
        insertBan(w.db, "bad.plugin");
        const publisher = w.start();
        expect(publisher.state().restorePending).toBe(false);
        expect((await w.published()).generatedAt).toBe(START + 6000);
    });

    it("库比盘上的索引旧（从备份恢复）：只发盘上那一对，直到库里的时刻对齐", async () => {
        const w = await world();
        w.start();
        const first = await w.published();
        writeMeta(w.db, "last_generated_at", String(first.generatedAt - 60_000));
        insertBan(w.db, "bad.plugin");
        w.clock.value += DAY;
        const publisher = w.start();
        expect(publisher.state().restorePending).toBe(true);
        expect((await w.published()).file).toEqual(first.file);

        writeMeta(w.db, "last_generated_at", String(first.generatedAt));
        publisher.publishNow();
        expect(publisher.state().restorePending).toBe(false);
        expect((await w.published()).index).toContain("bad.plugin");
    });

    it("启动时重签失败：照发盘上原来那一对并报出，之后能签了就换新的", async () => {
        const w = await world();
        w.start();
        const first = await w.published();
        insertBan(w.db, "bad.plugin");
        const locker = openOther(w.database);
        locker.exec("BEGIN IMMEDIATE");
        const publisher = w.start();
        expect(publisher.state().lastPublishError).toBe("sign_failed");
        expect(publisher.snapshot()!.indexSha256).toBe(first.file.indexSha256);

        locker.exec("ROLLBACK");
        locker.close();
        publisher.publishNow();
        expect(publisher.state().lastPublishError).toBeNull();
        expect((await w.published()).index).toContain("bad.plugin");
    });

    it("索引超过客户端读得下的大小（只可能是封禁绕过了预算）时拒签", async () => {
        const w = await world();
        const publisher = w.start();
        const first = await w.published();
        w.db.transaction(() => {
            for (let position = 0; position < 5000; position += 1) insertBan(w.db, `bad.p${String(position)}`, "*", "长".repeat(600));
        })();
        publisher.publishNow();
        expect(publisher.state().lastPublishError).toBe("index_too_large");
        expect((await w.published()).file).toEqual(first.file);
        expect(readMeta(w.db, "last_generated_at")).toBe(String(first.generatedAt));
    });
});

/** 第二条连接：应急命令行、别的进程。 */
function openOther(path: string): Database {
    return new Database(path);
}
