/**
 * `nbstory qa migrate`（docs/specs/story/qa.md 的会话日志与迁移）与它和 `qa rm` 的配合。命令在进程内经 `main` 跑，书库是
 * 导入了样例书的临时目录，里面放换引擎之前真实跑出来的对话（tests/fixtures/legacy-qa-logs/）。
 */

import {afterEach, describe, expect, test} from "bun:test";
import {createHash} from "node:crypto";
import {copyFile, mkdir, readdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {problem} from "../contract/problems";
import {StoryError} from "../core/errors";
import {Library as StoryLibrary, type BookMeta} from "../core/library";
import {LEGACY_LOGS_DIR, newQaRecordId, type QaConversation} from "../core/qa-records";
import {migrateQaLogs} from "../migrate/qa-logs";
import {createQaService} from "../server/qa-service";
import {openTestBook, type TestBook} from "../../testing/api";
import {main} from "./main";

const FIXTURES = join(import.meta.dir, "..", "..", "tests", "fixtures", "legacy-qa-logs");
const SCENARIOS = ["graph-structured", "markdown-recheck", "position-change", "aborted", "failed", "full-read"] as const;

const books: TestBook[] = [];

afterEach(async () => {
    for (const book of books.splice(0)) await book.close();
});

async function nbstory(library: string, args: readonly string[]): Promise<{code: number; stdout: string; stderr: string}> {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main([...args, "--library", library], {stdout: text => out.push(text), stderr: text => err.push(text)});
    return {code, stdout: out.join("\n"), stderr: err.join("\n")};
}

/** 书目录的 `qa/` 下每个文件（含子目录）的内容，用来断言没写任何东西。 */
async function snapshot(dir: string): Promise<Record<string, string>> {
    const files: Record<string, string> = {};
    for (const entry of await readdir(dir, {recursive: true, withFileTypes: true})) {
        if (entry.isFile()) {
            const path = join(entry.parentPath, entry.name);
            files[path.slice(dir.length + 1)] = await readFile(path, "utf8");
        }
    }
    return files;
}

interface Library {
    book: TestBook;
    qaDir: string;
    /** 场景 → 对话 id。 */
    ids: Record<string, string>;
    /** 场景 → 旧日志的原文件名。 */
    logs: Record<string, string>;
    broken: string;
    oneQuestion: string;
}

/**
 * 样例书的书库，放进六个旧格式的对话（记录换成这本书的这一代），加一个一问一条的旧记录（没有会话日志）与一个读不懂的旧日志
 * （有问答没写过的压缩条目）。
 */
async function legacyLibrary(name: string): Promise<Library> {
    const book = await openTestBook(name);
    books.push(book);
    const {generation} = await book.api.library.readMeta("fox");
    const qaDir = join(book.library, "fox", "qa");
    await mkdir(qaDir);
    const ids: Record<string, string> = {};
    const logs: Record<string, string> = {};
    for (const scenario of SCENARIOS) {
        const dir = join(FIXTURES, scenario);
        const files = await readdir(dir);
        const recordFile = files.find(file => file.endsWith(".json") && file !== "scenario.json")!;
        const logFile = files.find(file => file.endsWith(".session.jsonl"))!;
        const record = JSON.parse(await readFile(join(dir, recordFile), "utf8")) as QaConversation;
        await writeFile(join(qaDir, recordFile), JSON.stringify({...record, generation}, null, 2));
        await copyFile(join(dir, logFile), join(qaDir, logFile));
        ids[scenario] = record.id;
        logs[scenario] = logFile;
    }

    const oneQuestion = newQaRecordId(new Date("2026-10-01T10:00:00Z"));
    const graph = JSON.parse(await readFile(join(qaDir, `${ids["graph-structured"]}.json`), "utf8")) as QaConversation;
    const {reply: _reply, logFrom: _logFrom, ...turn} = graph.turns[0]!;
    await writeFile(join(qaDir, `${oneQuestion}.json`), JSON.stringify({id: oneQuestion, book: "fox", generation, at: graph.at, mode: "graph", ...turn}));

    const broken = newQaRecordId(new Date("2026-10-02T10:00:00Z"));
    const brokenLog = `${broken}.1-abcdef.session.jsonl`;
    const jsonl = [
        {kind: "session_snapshot", seq: 1, at: "2026-10-02T10:00:00.000Z", profile: {key: "story-qa", version: "4"}, initial: {}, tools: []},
        {kind: "agent_message", seq: 2, at: "2026-10-02T10:00:01.000Z", message: {role: "user", content: "问"}},
        {kind: "compaction", seq: 3, at: "2026-10-02T10:00:02.000Z", summary: "……"},
    ]
        .map(line => `${JSON.stringify(line)}\n`)
        .join("");
    await writeFile(join(qaDir, brokenLog), jsonl);
    await writeFile(join(qaDir, `${broken}.json`), JSON.stringify({...graph, id: broken, turns: [{...graph.turns[0]!, question: "问"}], log: {file: brokenLog, sha256: createHash("sha256").update(jsonl).digest("hex")}}));
    return {book, qaDir, ids, logs, broken, oneQuestion};
}

interface Report {
    apply: boolean;
    books: {book: string; conversations: {id: string; status: string; problem?: string}[]}[];
    counts: Record<string, number>;
}

function reportOf(stdout: string): Report {
    const parsed = JSON.parse(stdout) as {ok: true; data: Report};
    expect(parsed.ok).toBe(true);
    return parsed.data;
}

const statusOf = (report: Report, id: string) => report.books.flatMap(book => book.conversations).find(item => item.id === id);

describe("nbstory qa migrate", () => {
    test("缺省只报告：逐个对话说可迁移、无日志或失败的原因，有失败时退出码 1；书库里什么都不写", async () => {
        const lib = await legacyLibrary("qa-migrate-report");
        const before = await snapshot(lib.qaDir);

        const run = await nbstory(lib.book.library, ["qa", "migrate", "--json"]);
        expect(run.code).toBe(1);
        const report = reportOf(run.stdout);
        expect(report).toMatchObject({apply: false, counts: {"migratable": 6, "migrated": 0, "already-migrated": 0, "no-log": 1, "failed": 1}});
        for (const scenario of SCENARIOS) expect(statusOf(report, lib.ids[scenario]!)).toEqual({id: lib.ids[scenario], status: "migratable"});
        expect(statusOf(report, lib.oneQuestion)).toEqual({id: lib.oneQuestion, status: "no-log"});
        expect(statusOf(report, lib.broken)).toMatchObject({status: "failed", problem: expect.stringContaining("compaction")});
        expect(await snapshot(lib.qaDir)).toEqual(before);

        const text = await nbstory(lib.book.library, ["qa", "migrate", "--book", "fox"]);
        expect(text.code).toBe(1);
        expect(text.stdout).toContain("可迁移 6");
        expect(text.stdout).toContain("--apply");
    });

    test("--apply：先备份旧日志再换成新格式；失败的对话原样不动；之后能在网页上看、不能续问；重跑跳过已迁移的；qa rm 连备份一起删", async () => {
        const lib = await legacyLibrary("qa-migrate-apply");
        const brokenBefore = {record: await readFile(join(lib.qaDir, `${lib.broken}.json`), "utf8"), log: await readFile(join(lib.qaDir, `${lib.broken}.1-abcdef.session.jsonl`), "utf8")};
        const oneBefore = await readFile(join(lib.qaDir, `${lib.oneQuestion}.json`), "utf8");

        const run = await nbstory(lib.book.library, ["qa", "migrate", "--apply", "--json"]);
        expect(run.code).toBe(1);
        expect(reportOf(run.stdout)).toMatchObject({apply: true, counts: {"migrated": 6, "no-log": 1, "failed": 1}});

        // 备份与原文件逐字节相同；失败的与没有日志的原样留着。
        for (const scenario of SCENARIOS) {
            const original = await readFile(join(FIXTURES, scenario, lib.logs[scenario]!), "utf8");
            expect(await readFile(join(lib.qaDir, LEGACY_LOGS_DIR, lib.logs[scenario]!), "utf8")).toBe(original);
        }
        expect(await readFile(join(lib.qaDir, `${lib.broken}.json`), "utf8")).toBe(brokenBefore.record);
        expect(await readFile(join(lib.qaDir, `${lib.broken}.1-abcdef.session.jsonl`), "utf8")).toBe(brokenBefore.log);
        expect(await readFile(join(lib.qaDir, `${lib.oneQuestion}.json`), "utf8")).toBe(oneBefore);
        expect((await readdir(join(lib.qaDir, LEGACY_LOGS_DIR))).sort()).toEqual(SCENARIOS.map(scenario => lib.logs[scenario]!).sort());

        // 网页的 qa.get 读得出日志；续问的说明是早先版本（只能查看）。
        const service = createQaService({api: lib.book.api, configPath: join(lib.book.root, "no-config.json")});
        for (const scenario of SCENARIOS) {
            const got = await service.call("qa.get", {book: "fox", id: lib.ids[scenario]!});
            if (!got.ok) throw new Error(got.error.message);
            expect(got.value.log).toMatchObject({ok: true});
            expect(got.value.continuable).toMatchObject({ok: false, reason: expect.stringContaining("早先版本")});
        }

        const again = await nbstory(lib.book.library, ["qa", "migrate", "--json"]);
        expect(reportOf(again.stdout).counts).toMatchObject({"already-migrated": 6, "migratable": 0, "failed": 1});

        const id = lib.ids["position-change"]!;
        expect((await nbstory(lib.book.library, ["qa", "rm", id])).code).toBe(0);
        expect((await readdir(join(lib.qaDir, LEGACY_LOGS_DIR))).some(name => name.startsWith(`${id}.`))).toBe(false);
        expect((await readdir(lib.qaDir)).some(name => name.startsWith(`${id}.`))).toBe(false);
        expect((await readdir(join(lib.qaDir, LEGACY_LOGS_DIR))).length).toBe(SCENARIOS.length - 1);
    });

    test("备份已在且内容不同：不覆盖，这个对话按失败报告、不换；其余照常迁移", async () => {
        const lib = await legacyLibrary("qa-migrate-backup-clash");
        await mkdir(join(lib.qaDir, LEGACY_LOGS_DIR));
        const clash = lib.logs["failed"]!;
        await writeFile(join(lib.qaDir, LEGACY_LOGS_DIR, clash), "别的内容\n");
        const recordBefore = await readFile(join(lib.qaDir, `${lib.ids["failed"]}.json`), "utf8");

        const run = await nbstory(lib.book.library, ["qa", "migrate", "--apply", "--json"]);
        const report = reportOf(run.stdout);
        expect(statusOf(report, lib.ids["failed"]!)).toMatchObject({status: "failed", problem: expect.stringContaining("备份")});
        expect(report.counts).toMatchObject({"migrated": 5});
        expect(await readFile(join(lib.qaDir, `${lib.ids["failed"]}.json`), "utf8")).toBe(recordBefore);
        expect(await readFile(join(lib.qaDir, clash), "utf8")).toBe(await readFile(join(FIXTURES, "failed", clash), "utf8"));
        expect(await readFile(join(lib.qaDir, LEGACY_LOGS_DIR, clash), "utf8")).toBe("别的内容\n");
    });

    test("书库格式不认识：--apply 在备份之前就报失败，书目录里什么都不写", async () => {
        const lib = await legacyLibrary("qa-migrate-unwritable");
        await writeFile(join(lib.book.library, "library.json"), `${JSON.stringify({format: 999})}\n`);
        const before = await snapshot(lib.qaDir);

        const run = await nbstory(lib.book.library, ["qa", "migrate", "--apply", "--json"]);
        expect(run.code).toBe(1);
        const report = reportOf(run.stdout);
        expect(report.counts).toMatchObject({"migrated": 0, "migratable": 0, "no-log": 1});
        for (const scenario of SCENARIOS) expect(statusOf(report, lib.ids[scenario]!)).toMatchObject({status: "failed", problem: expect.stringContaining("书库格式")});
        expect(await snapshot(lib.qaDir)).toEqual(before);
        expect((await readdir(lib.qaDir)).includes(LEGACY_LOGS_DIR)).toBe(false);
    });

    test("缺省遍历每本书时，某本在中途被删：它记成失败，别的书照常迁移，报告照常交出", async () => {
        const lib = await legacyLibrary("qa-migrate-book-vanished");
        class VanishingLibrary extends StoryLibrary {
            // 先列出一本随后就被删掉的书：`readMeta` 读它时已经不在了。
            override async listBooks(): Promise<BookMeta[]> {
                return [{id: "ghost"} as BookMeta, ...(await super.listBooks())];
            }
            override async readMeta(id: string): Promise<BookMeta> {
                if (id === "ghost") throw new StoryError(problem("book-missing", {book: "ghost"}));
                return super.readMeta(id);
            }
        }
        const report = await migrateQaLogs({library: new VanishingLibrary(lib.book.library), apply: true});
        expect(report.books.map(item => item.book)).toEqual(["ghost", "fox"]);
        expect(report.books[0]).toMatchObject({book: "ghost", conversations: [], problem: expect.stringContaining("ghost")});
        expect(report.counts).toMatchObject({"migrated": 6, "failed": 2, "no-log": 1});
        expect((await readdir(join(lib.qaDir, LEGACY_LOGS_DIR))).length).toBe(SCENARIOS.length);
    });

    test("用法：--apply 只给 migrate；migrate 不带记录 id", async () => {
        const book = await openTestBook("qa-migrate-usage");
        books.push(book);
        expect((await nbstory(book.library, ["qa", "--apply"])).code).toBe(2);
        expect((await nbstory(book.library, ["qa", "rm", "x", "--apply"])).code).toBe(2);
        expect((await nbstory(book.library, ["qa", "migrate", "x"])).code).toBe(2);
        const empty = await nbstory(book.library, ["qa", "migrate", "--json"]);
        expect(empty.code).toBe(0);
        expect(reportOf(empty.stdout).counts).toMatchObject({"migratable": 0, "failed": 0});
    });
});
