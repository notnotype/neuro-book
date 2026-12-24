/**
 * 作品迁移的运行器与账本（docs/specs/runtime/project-migrations.md）：真实临时目录上跑测试里定义的迁移，与世界日志 2→3 的收编。
 * 转换本身的合同在 `convert-world/convert-world.test.ts`。
 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {appendFile, mkdir, readdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {holdLock} from "@notnotype/nb-file-lock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {logBytes, logDir, openState, placeSample} from "./convert-world/testing/worlds";
import {ProjectMigrationError} from "./migration";
import type {ProjectMigration} from "./migration";
import {inspectProjectMigrations, previewProjectMigrations, runProjectMigrations} from "./runner";
import {treeBytes} from "./testing/tree";

const VERSION = "9.9.9";
const AT = "2026-12-24T10:00:00.000Z";
const options = {version: VERSION, now: () => new Date(AT)};

let tmp: string;
beforeEach(async () => {
    tmp = await createTestTmpRoot("project-migrations");
});
afterEach(async () => {
    await rm(tmp, {recursive: true, force: true});
});

const ledgerFile = (root: string): string => join(root, ".nbook", "migrations.json");
interface LedgerJson {
    readonly schema: number;
    readonly writtenBy: string;
    readonly migrations: ReadonlyArray<Record<string, unknown>>;
}
const readLedger = async (root: string): Promise<LedgerJson> => JSON.parse(await readFile(ledgerFile(root), "utf8")) as LedgerJson;
const hasLedger = async (root: string): Promise<boolean> => (await readdir(join(root, ".nbook"))).includes("migrations.json");
const states = async (root: string): Promise<unknown[]> => (await readLedger(root)).migrations.map(({id, state}) => [id, state]);

async function emptyProject(name = "book"): Promise<string> {
    const root = join(tmp, name);
    await mkdir(join(root, ".nbook"), {recursive: true});
    return root;
}

/** 数据是 `<root>/<file>`：内容是 `old` 时需要迁移，换成 `new`。`onRun` 在账本写成 running 之后、改文件之前调用。 */
function fileMigration(id: string, file: string, onRun: (root: string) => Promise<void> = () => Promise.resolve()): ProjectMigration {
    const read = (root: string) => readFile(join(root, file), "utf8").catch(() => null);
    return {
        id,
        title: file,
        inspect: async (root) => ({state: await read(root) === "old" ? "needed" : "not-needed", detail: file}),
        preview: () => Promise.resolve({changed: true, text: `会改 ${file}`, details: {}, warnings: []}),
        run: async ({root, begin}) => {
            await begin();
            await onRun(root);
            await writeFile(join(root, file), "new");
            return {changed: true, text: `改了 ${file}`, details: {file}, warnings: []};
        },
    };
}

describe("账本", () => {
    test("按清单次序执行：第一次改数据之前已是 running，做完是 applied；不需要的只记账；再跑一个字节都不变", async () => {
        const root = await emptyProject();
        await writeFile(join(root, "a"), "old");
        await writeFile(join(root, "c"), "old");
        const seen: unknown[] = [];
        const look = async (at: string): Promise<void> => {
            seen.push(await states(at));
        };
        const migrations = [fileMigration("0001-a", "a", look), fileMigration("0002-b", "b"), fileMigration("0003-c", "c", look)];
        const outcome = await runProjectMigrations(root, {...options, migrations});
        expect(outcome.ok && outcome.items.map(({id, state, report}) => [id, state, report?.changed ?? null])).toEqual([["0001-a", "applied", true], ["0002-b", "not-needed", null], ["0003-c", "applied", true]]);
        expect(seen).toEqual([[["0001-a", "running"]], [["0001-a", "applied"], ["0002-b", "applied"], ["0003-c", "running"]]]);
        const entry = (id: string) => ({id, state: "applied", version: VERSION, at: AT});
        expect(await readLedger(root)).toEqual({schema: 1, writtenBy: VERSION, migrations: [entry("0001-a"), entry("0002-b"), entry("0003-c")]});

        const before = await treeBytes(root);
        expect(await runProjectMigrations(root, {migrations, version: "10.0.0"})).toMatchObject({ok: true, changed: false});
        expect(await treeBytes(root)).toEqual(before);
    });

    test("失败的保持 running、之后的不执行；修好再运行只做没做完的，账本里多出来的字段原样带着", async () => {
        const root = await emptyProject();
        for (const file of ["a", "b", "c"]) await writeFile(join(root, file), "old");
        await writeFile(ledgerFile(root), JSON.stringify({schema: 1, writtenBy: "0.1.0", migrations: [], future: {keep: true}}));
        let broken = true;
        const migrations = [fileMigration("0001-a", "a"), fileMigration("0002-b", "b", () => (broken ? Promise.reject(new ProjectMigrationError("both-present", "两处都有", {path: "b"})) : Promise.resolve())), fileMigration("0003-c", "c")];
        expect(await runProjectMigrations(root, {...options, migrations})).toEqual({ok: false, reason: "failed", migration: "0002-b", code: "both-present", detail: "两处都有", fields: {path: "b"}});
        expect(await states(root)).toEqual([["0001-a", "applied"], ["0002-b", "running"]]);
        expect(await readFile(join(root, "c"), "utf8")).toBe("old");
        const inspected = await inspectProjectMigrations(root, {migrations});
        expect(inspected.ok && inspected.items.map(({state, interrupted}) => [state, interrupted])).toEqual([["applied", false], ["pending", true], ["pending", false]]);

        broken = false;
        const again = await runProjectMigrations(root, {...options, migrations});
        expect(again.ok && again.items.map(({id, report}) => [id, report !== null])).toEqual([["0001-a", false], ["0002-b", true], ["0003-c", true]]);
        expect(await readLedger(root)).toMatchObject({future: {keep: true}, writtenBy: VERSION});
    });

    test("还没开始改数据就失败：账本不留记录", async () => {
        const root = await emptyProject();
        const refusing: ProjectMigration = {...fileMigration("0001-a", "a"), inspect: () => Promise.resolve({state: "needed", detail: ""}), run: () => Promise.reject(new ProjectMigrationError("confirmation-required", "先问"))};
        expect(await runProjectMigrations(root, {...options, migrations: [refusing]})).toMatchObject({ok: false, code: "confirmation-required"});
        expect(await hasLedger(root)).toBe(false);
    });

    test("读写出错与别的异常给 io-failed、unexpected；清单写错直接抛出", async () => {
        const root = await emptyProject();
        await writeFile(join(root, "a"), "old");
        const failing = (run: () => Promise<void>) => runProjectMigrations(root, {...options, migrations: [fileMigration("0001-a", "a", run)]});
        expect(await failing(async () => void await readFile(join(root, "no-such-file")))).toMatchObject({ok: false, code: "io-failed", detail: expect.stringContaining("ENOENT")});
        expect(await failing(() => Promise.reject(new Error("别的")))).toMatchObject({ok: false, code: "unexpected"});
        await expect(runProjectMigrations(root, {migrations: [fileMigration("first", "a")]})).rejects.toThrow("id 不合规则");
        await expect(runProjectMigrations(root, {migrations: [fileMigration("0001-a", "a"), fileMigration("0001-a", "b")]})).rejects.toThrow("重复");
    });

    test("账本写不出：ledger-write-failed，数据没有动", async () => {
        const root = await emptyProject();
        await writeFile(join(root, "a"), "old");
        // 账本读的时候不在、写的时候位置上是目录：在预检之后才放上去。
        const migration = fileMigration("0001-a", "a");
        let looks = 0;
        const migrations = [{...migration, inspect: async (at: string) => {
            looks += 1;
            if (looks === 2) await mkdir(ledgerFile(at));
            return migration.inspect(at);
        }}];
        expect(await runProjectMigrations(root, {...options, migrations})).toMatchObject({ok: false, migration: "0001-a", code: "ledger-write-failed"});
        expect(await readFile(join(root, "a"), "utf8")).toBe("old");
    });

    const refusals: ReadonlyArray<readonly [name: string, ledger: string, expected: Record<string, unknown>]> = [
        ["不是 JSON", "{", {reason: "ledger-unreadable"}],
        ["根不是对象", "[]", {reason: "ledger-unreadable"}],
        ["schema 不是正整数", JSON.stringify({schema: 0, writtenBy: "x", migrations: []}), {reason: "ledger-unreadable"}],
        ["某一项的 state 不认识", JSON.stringify({schema: 1, writtenBy: "x", migrations: [{id: "0001-a", state: "done"}]}), {reason: "ledger-unreadable"}],
        ["schema 更高", JSON.stringify({schema: 2, writtenBy: "99.0.0"}), {reason: "newer", schema: 2, writtenBy: "99.0.0", unknown: []}],
        ["有不认识的 applied", JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "0009-later", state: "applied", version: "99.0.0"}]}), {reason: "newer", writtenBy: "99.0.0", unknown: [{id: "0009-later", version: "99.0.0"}]}],
        ["有不认识的 running", JSON.stringify({schema: 1, writtenBy: "99.0.0", migrations: [{id: "0009-later", state: "running", version: "99.0.0"}]}), {reason: "newer", unknown: [{id: "0009-later", version: "99.0.0"}]}],
    ];
    for (const [name, ledger, expected] of refusals) test(`${name}：查看、预演、执行都拒绝，作品一个字节不动`, async () => {
        const root = await emptyProject();
        await writeFile(join(root, "a"), "old");
        await writeFile(ledgerFile(root), ledger);
        const before = await treeBytes(root);
        const migrations = [fileMigration("0001-a", "a")];
        for (const run of [inspectProjectMigrations, previewProjectMigrations, runProjectMigrations]) expect(await run(root, {migrations})).toMatchObject({ok: false, ...expected});
        expect(await treeBytes(root)).toEqual(before);
    });

    test("另一个迁移命令占着这部作品：project-locked，什么都不做", async () => {
        const root = await emptyProject();
        await writeFile(join(root, "a"), "old");
        await mkdir(join(root, ".nbook", "locks"));
        const held = await holdLock(join(root, ".nbook", "locks", "migrations.lock"), () => undefined);
        if (!held.ok) throw new Error(held.detail);
        try {
            expect(await runProjectMigrations(root, {migrations: [fileMigration("0001-a", "a")]})).toMatchObject({ok: false, migration: null, code: "project-locked"});
        } finally {
            await held.lock.release();
        }
        expect(await readFile(join(root, "a"), "utf8")).toBe("old");
        expect(await hasLedger(root)).toBe(false);
    }, 30_000);
});

describe("0001：世界日志换成格式 3", () => {
    test("没有世界日志、日志为空：认定不需要，记 applied，不碰世界目录", async () => {
        for (const name of ["none", "empty"]) {
            const root = await emptyProject(name);
            if (name === "empty") {
                await mkdir(logDir(root), {recursive: true});
                await writeFile(join(logDir(root), "000001.jsonl"), "");
            }
            const inspected = await inspectProjectMigrations(root);
            expect(inspected.ok && inspected.items.map(({state}) => state)).toEqual(["not-needed"]);
            expect(await runProjectMigrations(root, options)).toMatchObject({ok: true, changed: false, items: [{id: "0001-world-log-v3", state: "not-needed", report: null}]});
            expect(await states(root)).toEqual([["0001-world-log-v3", "applied"]]);
            expect((await readdir(join(root, ".nbook"))).includes("world")).toBe(name === "empty");
        }
    });

    test("格式 2：查看与预演都不改盘，执行后能打开、有备份与报告，账本记 applied", async () => {
        const root = await placeSample(tmp, "chains");
        const before = await treeBytes(root);
        const old = await logBytes(root);
        expect(await inspectProjectMigrations(root)).toMatchObject({ok: true, items: [{state: "pending", interrupted: false}]});
        expect(await previewProjectMigrations(root)).toMatchObject({ok: true, changed: true, items: [{report: {details: {state: "dry-run", review: {merged: 5}}, text: expect.stringContaining("## 要你核对的")}}]});
        expect(await treeBytes(root)).toEqual(before);

        const outcome = await runProjectMigrations(root, options);
        if (!outcome.ok) throw new Error(outcome.reason);
        const details = outcome.items[0]!.report!.details as {state: string; backup: string; report: string};
        expect(details.state).toBe("converted");
        expect(await readFile(join(details.backup, "000001.jsonl"), "latin1")).toBe(old["000001.jsonl"]!);
        expect(await readFile(details.report, "utf8")).toContain("## 要你核对的");
        expect(await openState(root)).toBe("writable");
        expect(await states(root)).toEqual([["0001-world-log-v3", "applied"]]);

        const after = await treeBytes(root);
        expect(await runProjectMigrations(root)).toMatchObject({ok: true, changed: false});
        expect(await treeBytes(root)).toEqual(after);
    });

    test("账本说做过、日志却从备份换回了格式 2：照样要做，再转换一次", async () => {
        const root = await placeSample(tmp, "chains");
        const first = await runProjectMigrations(root, options);
        if (!first.ok) throw new Error(first.reason);
        const {backup} = first.items[0]!.report!.details as {backup: string};
        await writeFile(join(logDir(root), "000001.jsonl"), await readFile(join(backup, "000001.jsonl")));
        expect(await inspectProjectMigrations(root)).toMatchObject({ok: true, items: [{state: "pending"}]});
        expect(await runProjectMigrations(root, options)).toMatchObject({ok: true, changed: true});
        expect(await openState(root)).toBe("writable");
    });

    test("上一次停在换上期间：查看说待执行，预演不去还原、不改盘，执行收拾好再转换", async () => {
        const root = await placeSample(tmp, "chains");
        const reference = await placeSample(tmp, "chains");
        const first = await runProjectMigrations(reference, options);
        if (!first.ok) throw new Error(first.reason);
        const {backup} = first.items[0]!.report!.details as {backup: string};
        const run = backup.split("/").at(-2)!;
        const digest = async (path: string) => new Bun.CryptoHasher("sha256").update(await readFile(path)).digest("hex");
        // 记录写了、一段也没换：备份在、日志还是旧的。
        await mkdir(join(root, ".nbook", "world", "conversions"), {recursive: true});
        await rename(join(reference, ".nbook", "world", "conversions", run), join(root, ".nbook", "world", "conversions", run));
        await writeFile(join(root, ".nbook", "world", "conversion.json"), JSON.stringify({schema: 1, backup: `conversions/${run}/log`, staging: `converting-${run}`, segments: [{name: "000001.jsonl", before: await digest(join(logDir(root), "000001.jsonl")), after: await digest(join(logDir(reference), "000001.jsonl"))}]}));
        const before = await treeBytes(root);
        expect(await inspectProjectMigrations(root)).toMatchObject({ok: true, items: [{state: "pending", detail: expect.stringContaining("没有收拾完")}]});
        expect(await previewProjectMigrations(root)).toMatchObject({ok: true, items: [{report: {details: {state: "unfinished"}}}]});
        expect(await treeBytes(root)).toEqual(before);
        expect(await runProjectMigrations(root, options)).toMatchObject({ok: true, changed: true, items: [{report: {details: {state: "converted"}}}]});
        expect((await readdir(join(root, ".nbook", "world"))).sort()).toEqual(["conversions", "log"]);
        expect(await openState(root)).toBe("writable");
    });

    test("转换完、暂存目录没删干净：账本已是 applied 也会再收一次", async () => {
        const root = await placeSample(tmp, "chains");
        await runProjectMigrations(root, options);
        const leftover = join(root, ".nbook", "world", "converting-2026-12-20T10-00-00-000Z");
        await mkdir(leftover);
        expect(await runProjectMigrations(root, options)).toMatchObject({ok: true, changed: true});
        expect(await readdir(join(root, ".nbook", "world"))).not.toContain("converting-2026-12-20T10-00-00-000Z");
        expect(await states(root)).toEqual([["0001-world-log-v3", "applied"]]);
    });

    test("日志读不懂：查看说判断不了，执行给转换的失败码，日志与账本都不动", async () => {
        const root = await placeSample(tmp, "chains");
        await appendFile(join(logDir(root), "000001.jsonl"), "坏行\n");
        const bytes = await logBytes(root);
        expect(await inspectProjectMigrations(root)).toMatchObject({ok: true, items: [{state: "blocked", code: "log-invalid"}]});
        expect(await previewProjectMigrations(root)).toMatchObject({ok: false, code: "log-invalid"});
        expect(await runProjectMigrations(root)).toMatchObject({ok: false, migration: "0001-world-log-v3", code: "log-invalid", fields: {segment: "000001.jsonl"}});
        expect(await logBytes(root)).toEqual(bytes);
        expect(await hasLedger(root)).toBe(false);
    });

    test("应用正开着世界：world-locked，日志与账本都不动", async () => {
        const root = await placeSample(tmp, "chains");
        const bytes = await logBytes(root);
        await mkdir(join(root, ".nbook", "locks"), {recursive: true});
        const held = await holdLock(join(root, ".nbook", "locks", "world.lock"), () => undefined);
        if (!held.ok) throw new Error(held.detail);
        try {
            expect(await runProjectMigrations(root)).toMatchObject({ok: false, code: "world-locked"});
        } finally {
            await held.lock.release();
        }
        expect(await logBytes(root)).toEqual(bytes);
        expect(await hasLedger(root)).toBe(false);
    }, 30_000);
});
