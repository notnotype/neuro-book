/**
 * 迁移 0002（docs/specs/runtime/state-migrations.md 输出 7、实现合同）：从上一版真实写出的 `nbook.plugins/v1` 登记表起步
 * （夹具 `fixtures/plugin-registry-v1/`，来源见它的 README），产物用产品自己的 `readRecord` 读回，不只比字节。
 * 与 `nbook plugin` 互斥靠同一把写入锁：用登记表写入的 `withRecordLock` 占着锁来验证，不比对路径字符串。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {cp, mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {readRecord, withRecordLock} from "nbook/plugin-platform/backend/record";
import {prepareInstalledPlugins} from "nbook/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";

import {createPluginRegistryV2, pluginRegistryV2} from "./0002-plugin-registry-origin";
import {STATE_MIGRATIONS} from "./migrations";
import {migrateStateRoot} from "./runner";
import {filesUnder, FIXTURES} from "./testing/upgrade-fixtures";

const ID = "0002-plugin-registry-origin";
const FIXTURE = join(FIXTURES, "plugin-registry-v1", "plugins");
let tmp = "";
let sequence = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-state-migrations", "0002-plugin-registry-origin");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 把夹具放成一个新的状态根（`plugins/` 里是 v1 登记表与安装目录）。 */
async function stateRootFromFixture(): Promise<string> {
    sequence += 1;
    const stateRoot = join(tmp, `case-${String(sequence)}`, "state");
    await cp(FIXTURE, join(stateRoot, "plugins"), {recursive: true});
    return stateRoot;
}

const registryOf = (stateRoot: string): string => join(stateRoot, "plugins", "plugins.json");
const backupOf = (stateRoot: string): string => join(stateRoot, "migration-backups", ID, "plugins.json");
const fixtureText = (): Promise<string> => readFile(join(FIXTURE, "plugins.json"), "utf8");
const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

function migrate(stateRoot: string, migrations = STATE_MIGRATIONS) {
    return migrateStateRoot({stateRoot, version: "9.9.9", migrations, report: () => undefined});
}

/** 状态根下全部文件的内容（含账本与迁移日志）：比较两次之间有没有变。 */
async function everything(stateRoot: string): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    for (const [path, bytes] of await filesUnder(stateRoot)) result[path] = bytes.toString("base64");
    return result;
}

describe("从夹具（上一版真实写出的 v1 登记表）升级", () => {
    it("产物用 readRecord 读得回：四项的版本、待切换版本与状态原样，每项补全字段；安装目录一个字节不动；原件备份在 migration-backups", async () => {
        const stateRoot = await stateRootFromFixture();
        const v1 = JSON.parse(await fixtureText()) as {schema: string; plugins: Record<string, {version: string; pendingVersion: string | null; state: "enabled" | "disabled" | "uninstalling"; deleteData: boolean}>};
        expect(v1.schema).toBe("nbook.plugins/v1");
        const installsBefore = await filesUnder(join(stateRoot, "plugins", "example.pend"));

        expect(await migrate(stateRoot)).toMatchObject({ok: true, applied: expect.arrayContaining([ID]), leftData: []});

        const read = await readRecord(join(stateRoot, "plugins"), NEUROBOOK_PROFILE);
        if (!read.ok) throw new Error(read.detail);
        expect(read.record.schema).toBe("nbook.plugins/v2");
        expect(Object.keys(read.record.plugins)).toEqual(Object.keys(v1.plugins));
        for (const [id, old] of Object.entries(v1.plugins)) {
            expect(read.record.plugins[id], id).toEqual({
                version: old.version,
                pendingVersion: old.pendingVersion,
                state: old.state,
                deleteData: old.deleteData,
                origin: {kind: "local", path: null, file: false},
                pinned: false,
                contentHash: null,
                pendingContentHash: null,
                extra: null,
            });
        }
        // 夹具里确有待切换版本与非启用状态，上面的比较才不是空转。
        expect(read.record.plugins["example.pend"]).toMatchObject({pendingVersion: "1.1.0"});
        expect(read.record.plugins["example.off"]).toMatchObject({state: "disabled"});
        expect(read.record.plugins["example.gone"]).toMatchObject({state: "uninstalling"});

        expect((await filesUnder(join(stateRoot, "plugins", "example.pend"))).size).toBe(installsBefore.size);
        for (const [path, bytes] of await filesUnder(join(stateRoot, "plugins", "example.pend"))) expect(bytes.equals(installsBefore.get(path)!), path).toBe(true);
        expect(await readFile(backupOf(stateRoot), "utf8")).toBe(await fixtureText());
    });

    it("再跑一遍不改状态根里的一个字节（含账本与迁移日志）", async () => {
        const stateRoot = await stateRootFromFixture();
        expect(await migrate(stateRoot)).toMatchObject({ok: true});
        const once = await everything(stateRoot);
        expect(await migrate(stateRoot)).toMatchObject({ok: true, applied: []});
        expect(await everything(stateRoot)).toEqual(once);
        // 直接再跑这条迁移（账本不拦它）也不改字节：已是 v2 什么都不改。
        await pluginRegistryV2.run({stateRoot, note: () => { throw new Error("不该留下数据"); }});
        expect(await everything(stateRoot)).toEqual(once);
    });

    it("迁移之后的启动照常：待切换版本切过去，指纹跟着挪（迁移来的为 null），卸载中的移除", async () => {
        const stateRoot = await stateRootFromFixture();
        expect(await migrate(stateRoot)).toMatchObject({ok: true});
        const prepared = await prepareInstalledPlugins({root: join(stateRoot, "plugins"), profile: NEUROBOOK_PROFILE, safeMode: false});
        expect(prepared.startup.registryProblem).toBeNull();
        expect(prepared.startup.plugins.map((plugin) => [plugin.id, plugin.version, plugin.descriptor !== null])).toEqual([
            ["example.hello", "1.0.0", true],
            ["example.off", "2.3.4", false],
            ["example.pend", "1.1.0", true],
        ]);
        const read = await readRecord(join(stateRoot, "plugins"), NEUROBOOK_PROFILE);
        if (!read.ok) throw new Error(read.detail);
        expect(read.record.plugins["example.pend"]).toMatchObject({version: "1.1.0", pendingVersion: null, contentHash: null, pendingContentHash: null});
        expect(Object.keys(read.record.plugins)).not.toContain("example.gone");
    });
});

describe("没有要迁的东西", () => {
    it("没有登记表（全新状态根、插件目录里没有 plugins.json）：什么都不建，登记表以后由命令行直接写 v2", async () => {
        sequence += 1;
        const empty = join(tmp, `case-${String(sequence)}`, "state");
        await mkdir(empty, {recursive: true});
        expect(await migrate(empty)).toMatchObject({ok: true, leftData: []});
        expect(await exists(join(empty, "plugins"))).toBe(false);
        expect(await exists(join(empty, "migration-backups"))).toBe(false);

        sequence += 1;
        const bare = join(tmp, `case-${String(sequence)}`, "state");
        await mkdir(join(bare, "plugins", "example.x", "1.0.0"), {recursive: true});
        expect(await migrate(bare)).toMatchObject({ok: true});
        expect(await readdir(join(bare, "plugins"))).toEqual(["example.x"]);
        expect(await exists(join(bare, "migration-backups"))).toBe(false);
    });

    it("已经是 v2（命令行先写的）：不改登记表，不建备份", async () => {
        const stateRoot = await stateRootFromFixture();
        const v2 = `${JSON.stringify({schema: "nbook.plugins/v2", plugins: {}}, null, 4)}\n`;
        await writeFile(registryOf(stateRoot), v2);
        expect(await migrate(stateRoot)).toMatchObject({ok: true, leftData: []});
        expect(await readFile(registryOf(stateRoot), "utf8")).toBe(v2);
        expect(await exists(join(stateRoot, "migration-backups"))).toBe(false);
    });
});

describe("读不懂的形状：留着、记留下的数据、说明要改成什么样；这条迁移照样算完成", () => {
    interface ShapeCase {readonly name: string; readonly text: string; readonly note: string}
    const cases: ShapeCase[] = [
        {name: "不是合法 JSON", text: "{\"schema\": ", note: "registry-unreadable"},
        {name: "schema 是没见过的值", text: JSON.stringify({schema: "nbook.plugins/v7", plugins: {}}), note: "registry-schema-unknown"},
        {name: "v1 里多了字段的一项", text: JSON.stringify({schema: "nbook.plugins/v1", plugins: {"example.a": {version: "1.0.0", pendingVersion: null, state: "enabled", deleteData: false, extra: 1}}}), note: "registry-shape-unknown"},
        {name: "v1 里 state 不认识", text: JSON.stringify({schema: "nbook.plugins/v1", plugins: {"example.a": {version: "1.0.0", pendingVersion: null, state: "paused", deleteData: false}}}), note: "registry-shape-unknown"},
        {name: "顶层多了字段", text: JSON.stringify({schema: "nbook.plugins/v1", plugins: {}, note: "手写"}), note: "registry-shape-unknown"},
    ];
    it.each<ShapeCase>(cases)("$name", async ({text, note}) => {
        const stateRoot = await stateRootFromFixture();
        await writeFile(registryOf(stateRoot), text);
        const outcome = await migrate(stateRoot);
        expect(outcome).toMatchObject({ok: true, applied: expect.arrayContaining([ID]), leftData: [{id: ID, event: note}]});
        if (!outcome.ok) return;
        // 说明写清要改成 v2 的哪些字段：迁移不会再跑，用户直接改成 v2。
        expect(String(outcome.leftData[0]?.fields.fix)).toContain("nbook.plugins/v2");
        expect(String(outcome.leftData[0]?.fields.fix)).toContain("pendingContentHash");
        expect(await readFile(registryOf(stateRoot), "utf8")).toBe(text);
        expect(await exists(join(stateRoot, "migration-backups"))).toBe(false);
    });
});

describe("备份用 wx，重跑收敛", () => {
    it("备份已在且内容相同（上次备份后、替换前被杀）：跳过，接着做完", async () => {
        const stateRoot = await stateRootFromFixture();
        await mkdir(join(stateRoot, "migration-backups", ID), {recursive: true});
        await writeFile(backupOf(stateRoot), await fixtureText());
        expect(await migrate(stateRoot)).toMatchObject({ok: true});
        expect(await readFile(backupOf(stateRoot), "utf8")).toBe(await fixtureText());
        expect((await readRecord(join(stateRoot, "plugins"), NEUROBOOK_PROFILE)).ok).toBe(true);
    });

    it("备份写到一半（原件的一段前缀）：重写，不卡住", async () => {
        const stateRoot = await stateRootFromFixture();
        await mkdir(join(stateRoot, "migration-backups", ID), {recursive: true});
        await writeFile(backupOf(stateRoot), (await fixtureText()).slice(0, 40));
        expect(await migrate(stateRoot)).toMatchObject({ok: true});
        expect(await readFile(backupOf(stateRoot), "utf8")).toBe(await fixtureText());
    });

    it("备份已在、内容不同：失败 backup-conflict，登记表与备份都不动", async () => {
        const stateRoot = await stateRootFromFixture();
        await mkdir(join(stateRoot, "migration-backups", ID), {recursive: true});
        await writeFile(backupOf(stateRoot), "别人放的文件");
        expect(await migrate(stateRoot)).toMatchObject({ok: false, reason: "failed", migration: ID, code: "backup-conflict"});
        expect(await readFile(registryOf(stateRoot), "utf8")).toBe(await fixtureText());
        expect(await readFile(backupOf(stateRoot), "utf8")).toBe("别人放的文件");
    });
});

describe("与 nbook plugin 互斥：同一把写入锁", () => {
    it("命令行占着登记表的写入锁（用 record.ts 自己的 withRecordLock 取）：迁移等到时限后 io-failed，登记表不动；锁放开后重试成功", async () => {
        const stateRoot = await stateRootFromFixture();
        const migration = createPluginRegistryV2({lockBudgetMs: 300});
        const held = await withRecordLock(join(stateRoot, "plugins"), () => undefined, async () => migrate(stateRoot, [migration]));
        // 锁路径与 record.ts 不一致时，迁移不会被挡住，这里就是 ok。
        expect(held).toMatchObject({ok: true, value: {ok: false, reason: "failed", migration: ID, code: "io-failed"}});
        expect(await readFile(registryOf(stateRoot), "utf8")).toBe(await fixtureText());
        expect(await migrate(stateRoot, [migration])).toMatchObject({ok: true});
    });

    it("命令行在写（占锁一小会儿就放）：迁移等锁，之后照常迁完", async () => {
        const stateRoot = await stateRootFromFixture();
        // 迁移每次没取到锁就调一次 sleep：第一次调用就是“它已经在等锁”的可观察信号。
        let waiting!: () => void;
        const startedWaiting = new Promise<void>((resolve) => { waiting = resolve; });
        const migration = createPluginRegistryV2({
            lockBudgetMs: 10_000,
            sleep: () => { waiting(); return new Promise((resolve) => setImmediate(resolve)); },
        });
        let migrating: ReturnType<typeof migrate> | null = null;
        await withRecordLock(join(stateRoot, "plugins"), () => undefined, async () => {
            migrating = migrate(stateRoot, [migration]);
            await startedWaiting;
            // 仍在等锁：登记表还是 v1。
            expect(await readFile(registryOf(stateRoot), "utf8")).toBe(await fixtureText());
        });
        expect(await migrating).toMatchObject({ok: true});
        expect((await readRecord(join(stateRoot, "plugins"), NEUROBOOK_PROFILE)).ok).toBe(true);
    });
});
