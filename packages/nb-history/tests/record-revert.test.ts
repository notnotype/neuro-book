/**
 * 宿主提交时记账(`record`)、按分组与会话取条目(`changes`)、撤回登记与“已撤回”的推导,以及只算内容的撤回
 * (`planRevert`):docs/specs/workspace/history.md 输出 1–11、验收 2、3。
 */

import {Database} from "bun:sqlite";
import {describe, expect, test} from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import nodePath from "node:path";

import {FORMAT_VERSION, HistoryFormatError, WorkspaceHistory} from "../src";
import type {OperationActor, OperationGroup, RevertStep} from "../src";
import {sha256Hex} from "../src/hash";
import {createContext} from "./helpers";

const encoder = new TextEncoder();
const AGENT: OperationActor = {kind: "agent", sessionId: "s1", entryId: "inv-1"};
const AUTHOR: OperationActor = {kind: "user", userId: "local"};

function side(content: string | Uint8Array | null) {
    if (content === null) return null;
    const bytes = typeof content === "string" ? encoder.encode(content) : content;
    return {hash: sha256Hex(bytes), bytes};
}

/** 记一条:改前与改后都给内容,与宿主在锁里交来的一样。 */
function record(h: WorkspaceHistory, actor: OperationActor, path: string, before: string | Uint8Array | null, after: string | Uint8Array | null, group?: OperationGroup) {
    return h.record({actor, path, before: side(before), after: side(after), ...(group === undefined ? {} : {group})});
}

const group = (id: string): OperationGroup => ({id, title: `组 ${id}`});

async function plan(h: WorkspaceHistory, entryIds: number[], current: Record<string, string | Uint8Array | null>): Promise<RevertStep[]> {
    const entries = (await h.entriesById(entryIds)).filter((entry) => !entry.reverted);
    const map = new Map(Object.entries(current).map(([path, content]) => [path, typeof content === "string" ? encoder.encode(content) : content]));
    return h.planRevert(entries, map);
}

const text = (step: RevertStep | undefined) => (step?.kind === "restore" ? new TextDecoder().decode(step.bytes) : null);

describe("record", () => {
    test("账上没有的既有文件第一次被改只记一条,改前作基准;末态不一致时先补一条外部", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const first = await record(h, AGENT, "ch1.md", "甲\n", "甲改\n", group("g1"));
            expect(first.operation).toEqual({type: "file.edit", path: "ch1.md", beforeHash: sha256Hex(encoder.encode("甲\n")), afterHash: sha256Hex(encoder.encode("甲改\n"))});
            expect(first.actor).toEqual(AGENT);
            expect(first.group).toEqual(group("g1"));
            expect(await h.timeline("ch1.md")).toHaveLength(1);

            // 中间被外部工具改成“甲改再改”,这次交来的改前就是它:先补外部条目。
            await record(h, AUTHOR, "ch1.md", "甲改再改\n", "甲改再改，作者\n");
            const kinds = (await h.timeline("ch1.md")).map((item) => [item.entry.actor.kind, item.entry.operation.type]);
            expect(kinds).toEqual([["agent", "file.edit"], ["external", "file.edit"], ["user", "file.edit"]]);
        } finally {
            await ctx.dispose();
        }
    });

    test("删除与还原标记:改后为空记删除;还原的操作者带 restore,读回一致", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            await record(h, AGENT, "a.md", null, "新\n");
            const deleted = await record(h, {kind: "user", userId: "local", restore: true}, "a.md", "新\n", null, group("r"));
            expect(deleted.operation.type).toBe("file.delete");
            const [entry] = (await h.changes({groupIds: ["r"]}));
            expect(entry!.actor).toEqual({kind: "user", userId: "local", restore: true});
        } finally {
            await ctx.dispose();
        }
    });

    test("超过上限的一侧只记哈希,之后拿到内容时补上", async () => {
        const ctx = await createContext({maxSnapshotBytes: 8});
        try {
            const h = ctx.history;
            const big = "很长很长的一段\n";
            await h.record({actor: AGENT, path: "b.md", before: {hash: sha256Hex(encoder.encode(big)), bytes: null}, after: side("短\n")});
            expect(await h.snapshotBody(sha256Hex(encoder.encode(big)))).toBeNull();
            expect(await h.snapshotBody(sha256Hex(encoder.encode("短\n")))).toEqual(encoder.encode("短\n"));
        } finally {
            await ctx.dispose();
        }
    });
});

describe("changes 与已撤回", () => {
    test("按会话与调用取条目;撤回之后算已撤回,撤回那组撤回(重做)之后不再算", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const a = await record(h, {kind: "agent", sessionId: "s1", entryId: "inv-1"}, "ch1.md", "甲\n", "甲改\n", group("g1"));
            await record(h, {kind: "agent", sessionId: "s1", entryId: "inv-2"}, "ch2.md", "乙\n", "乙改\n", group("g2"));
            await record(h, {kind: "agent", sessionId: "s2", entryId: "inv-1"}, "ch3.md", "丙\n", "丙改\n", group("g3"));

            expect((await h.changes({sessionId: "s1", entryIds: ["inv-1"]})).map((entry) => entry.id)).toEqual([a.id]);
            expect((await h.changes({sessionId: "s1"})).map((entry) => entry.group?.id)).toEqual(["g1", "g2"]);

            const undo = await record(h, {kind: "user", userId: "local", restore: true}, "ch1.md", "甲改\n", "甲\n", group("undo"));
            await h.linkRevert("undo", [a.id]);
            expect((await h.changes({groupIds: ["g1"]}))[0]!.reverted).toBe(true);

            await record(h, {kind: "user", userId: "local", restore: true}, "ch1.md", "甲\n", "甲改\n", group("redo"));
            await h.linkRevert("redo", [undo.id]);
            expect((await h.changes({groupIds: ["undo"]}))[0]!.reverted).toBe(true);
            expect((await h.changes({groupIds: ["g1"]}))[0]!.reverted).toBe(false);
        } finally {
            await ctx.dispose();
        }
    });

    test("重做只做成一部分:做成了的文件上原条目不再算已撤回,没做成的仍算", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const a = await record(h, AGENT, "a.md", "甲\n", "甲改\n", group("g1"));
            const b = await record(h, AGENT, "b.md", "乙\n", "乙改\n", group("g1"));
            const undoA = await record(h, {kind: "user", userId: "local", restore: true}, "a.md", "甲改\n", "甲\n", group("undo"));
            const undoB = await record(h, {kind: "user", userId: "local", restore: true}, "b.md", "乙改\n", "乙\n", group("undo"));
            await h.linkRevert("undo", [a.id, b.id]);
            // 重做:a 做成了,b 冲突没写,只登记 a 上的撤回条目。
            await record(h, {kind: "user", userId: "local", restore: true}, "a.md", "甲\n", "甲改\n", group("redo"));
            await h.linkRevert("redo", [undoA.id]);
            expect((await h.entriesById([a.id, b.id, undoA.id, undoB.id])).map((entry) => entry.reverted)).toEqual([false, true, true, false]);
            expect((await plan(h, [a.id, b.id], {"a.md": "甲改\n", "b.md": "乙\n"})).map((step) => step.kind)).toEqual(["restore"]);
        } finally {
            await ctx.dispose();
        }
    });

    test("撤回组没有条目(文件本来就是撤回后的样子)时,登记的条目一直算已撤回", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const a = await record(h, AGENT, "ch1.md", "甲\n", "甲改\n", group("g1"));
            await h.linkRevert("empty", [a.id]);
            expect((await h.entriesById([a.id]))[0]!.reverted).toBe(true);
        } finally {
            await ctx.dispose();
        }
    });
});

describe("planRevert", () => {
    const before = "第一段\n第二段\n第三段\n第四段\n第五段\n";
    const after = "第一段\n第二段，AI 改\n第三段\n第四段\n第五段\n";

    test("之后没人动过:直接换回改前", async () => {
        const ctx = await createContext();
        try {
            const e = await record(ctx.history, AGENT, "c.md", before, after);
            const [step] = await plan(ctx.history, [e.id], {"c.md": after});
            expect(text(step)).toBe(before);
        } finally {
            await ctx.dispose();
        }
    });

    test("作者之后改了远处的段:撤回保留作者的改动(验收 2 前半)", async () => {
        const ctx = await createContext();
        try {
            const e = await record(ctx.history, AGENT, "c.md", before, after);
            const later = after.replace("第五段", "第五段，作者");
            const [step] = await plan(ctx.history, [e.id], {"c.md": later});
            expect(text(step)).toBe(before.replace("第五段", "第五段，作者"));
        } finally {
            await ctx.dispose();
        }
    });

    test("作者改了同一段或相邻段:冲突(验收 2 后半)", async () => {
        const ctx = await createContext();
        try {
            const e = await record(ctx.history, AGENT, "c.md", before, after);
            for (const later of [after.replace("AI 改", "AI 改，作者又改"), after.replace("第三段", "第三段，作者")]) {
                expect((await plan(ctx.history, [e.id], {"c.md": later}))[0]!.kind).toBe("conflict");
            }
        } finally {
            await ctx.dispose();
        }
    });

    test("最晚的选中条目是删除、中间夹着作者的改动:按删除前的内容重建,作者的改动保留(输出 8)", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const e1 = await record(h, AGENT, "d.md", before, after);
            const authored = after.replace("第五段", "第五段，作者");
            await record(h, AUTHOR, "d.md", after, authored);
            const e2 = await record(h, AGENT, "d.md", authored, null);
            const [step] = await plan(h, [e1.id, e2.id], {"d.md": null});
            expect(step).toMatchObject({kind: "restore", current: null});
            expect(text(step)).toBe(before.replace("第五段", "第五段，作者"));
        } finally {
            await ctx.dispose();
        }
    });

    test("AI 新建、作者往里写过、AI 又删掉,两条都选中:冲突,不重建也不当成已撤回", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const e1 = await record(h, AGENT, "n.md", null, "新\n");
            await record(h, AUTHOR, "n.md", "新\n", "新\n作者\n");
            const e2 = await record(h, AGENT, "n.md", "新\n作者\n", null);
            expect((await plan(h, [e1.id, e2.id], {"n.md": null}))[0]!.kind).toBe("conflict");
        } finally {
            await ctx.dispose();
        }
    });

    test("同一文件上的两条改动夹着作者的改动:倒序逐条撤,作者的保留", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const e1 = await record(h, AGENT, "c.md", before, after);
            const authored = after.replace("第四段", "第四段，作者");
            await record(h, AUTHOR, "c.md", after, authored);
            const second = authored.replace("第一段", "第一段，AI 再改");
            const e2 = await record(h, AGENT, "c.md", authored, second);
            const [step] = await plan(h, [e1.id, e2.id], {"c.md": second});
            expect(text(step)).toBe(before.replace("第四段", "第四段，作者"));
        } finally {
            await ctx.dispose();
        }
    });

    test("新建:没人写过就删除;新建后作者写字、AI 再改则冲突、不删(验收 3)", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const made = await record(h, AGENT, "new.md", null, "AI 写的\n");
            expect((await plan(h, [made.id], {"new.md": "AI 写的\n"}))[0]!.kind).toBe("delete");

            await record(h, AUTHOR, "new.md", "AI 写的\n", "AI 写的\n作者写的\n");
            const fixed = await record(h, AGENT, "new.md", "AI 写的\n作者写的\n", "AI 写的。\n作者写的\n");
            expect((await plan(h, [made.id, fixed.id], {"new.md": "AI 写的。\n作者写的\n"}))[0]!.kind).toBe("conflict");
        } finally {
            await ctx.dispose();
        }
    });

    test("文件现在不在:missing;删除的撤回在文件不在时按改前重建", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const e = await record(h, AGENT, "c.md", before, after);
            expect((await plan(h, [e.id], {"c.md": null}))[0]!.kind).toBe("missing");
            const gone = await record(h, AGENT, "d.md", "要删的\n", null);
            const [step] = await plan(h, [gone.id], {"d.md": null});
            expect(step).toMatchObject({kind: "restore", current: null});
            expect(text(step)).toBe("要删的\n");
        } finally {
            await ctx.dispose();
        }
    });

    test("字节保真:BOM、CRLF、末行无换行在合并后原样;二进制没人动过时整份换回、动过则 unavailable", async () => {
        const ctx = await createContext();
        try {
            const h = ctx.history;
            const bom = "\uFEFF甲\r\n乙\r\n中\r\n间\r\n丙";
            const e = await record(h, AGENT, "w.md", bom, bom.replace("乙", "乙改"));
            const [step] = await plan(h, [e.id], {"w.md": bom.replace("乙", "乙改").replace("丙", "丙，作者")});
            expect(step?.kind === "restore" ? step.bytes : null).toEqual(encoder.encode(bom.replace("丙", "丙，作者")));

            const png = new Uint8Array([137, 80, 78, 71, 0, 1, 2]);
            const png2 = new Uint8Array([137, 80, 78, 71, 0, 9, 9]);
            const b = await record(h, AGENT, "i.png", png, png2);
            const [same] = await plan(h, [b.id], {"i.png": png2});
            expect(same?.kind === "restore" ? same.bytes : null).toEqual(png);
            expect((await plan(h, [b.id], {"i.png": new Uint8Array([0, 0])}))[0]!.kind).toBe("unavailable");
        } finally {
            await ctx.dispose();
        }
    });

    test("需要的版本没存内容:unavailable", async () => {
        const ctx = await createContext({maxSnapshotBytes: 4});
        try {
            const e = await record(ctx.history, AGENT, "c.md", before, after);
            expect((await plan(ctx.history, [e.id], {"c.md": after}))[0]!.kind).toBe("unavailable");
        } finally {
            await ctx.dispose();
        }
    });
});

describe("账本格式", () => {
    async function withDir(run: (dir: string) => Promise<void>): Promise<void> {
        const dir = await fs.mkdtemp(nodePath.join(os.tmpdir(), "nb-history-format-"));
        try {
            await run(dir);
        } finally {
            await fs.rm(dir, {recursive: true, force: true});
        }
    }

    test("旧应用留下的库(没有版本号、少列):打开时补齐,旧记录照常读出", async () => {
        await withDir(async (dir) => {
            const path = nodePath.join(dir, "history.sqlite");
            const old = new Database(path, {create: true});
            old.exec(`CREATE TABLE operation_log (id INTEGER PRIMARY KEY AUTOINCREMENT, occurred_at TEXT NOT NULL, actor_kind TEXT NOT NULL, actor_user_id TEXT,
                actor_session_id TEXT, actor_source TEXT, op_type TEXT NOT NULL, path TEXT NOT NULL, from_path TEXT, before_hash TEXT, after_hash TEXT,
                reverted_entry_ids TEXT, source_entry_id INTEGER);
                CREATE TABLE file_snapshot (hash TEXT PRIMARY KEY, body BLOB, byte_size INTEGER NOT NULL, created_at TEXT NOT NULL);
                INSERT INTO file_snapshot VALUES ('h1', X'E794B20A', 4, '2026-01-01T00:00:00.000Z');
                INSERT INTO operation_log (occurred_at, actor_kind, actor_session_id, op_type, path, after_hash) VALUES ('2026-01-01T00:00:00.000Z', 'agent', 's0', 'file.create', 'old.md', 'h1');`);
            old.close();

            const h = await WorkspaceHistory.open({databasePath: path});
            try {
                expect((await h.timeline("old.md"))[0]!.entry.actor).toEqual({kind: "agent", sessionId: "s0"});
                expect(await h.snapshotBody("h1")).toEqual(encoder.encode("甲\n"));
                await record(h, AGENT, "old.md", "甲\n", "甲改\n", group("g"));
                expect((await h.changes({groupIds: ["g"]}))).toHaveLength(1);
            } finally {
                await h.close();
            }
            const check = new Database(path, {readonly: true});
            expect(check.query<{user_version: number}, []>("PRAGMA user_version").get()!.user_version).toBe(FORMAT_VERSION);
            check.close();
        });
    });

    test("版本比本程序新:拒绝打开,不改这个库", async () => {
        await withDir(async (dir) => {
            const path = nodePath.join(dir, "history.sqlite");
            const future = new Database(path, {create: true});
            future.run(`PRAGMA user_version = ${String(FORMAT_VERSION + 1)}`);
            future.close();
            const bytes = await fs.readFile(path);
            await expect(WorkspaceHistory.open({databasePath: path})).rejects.toBeInstanceOf(HistoryFormatError);
            expect(Buffer.compare(await fs.readFile(path), bytes)).toBe(0);
        });
    });
});
