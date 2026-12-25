/** 版本历史窗口的状态（docs/specs/workspace/history.md 输出 17–21）：先后与换文件时的取舍，按天分组，名字与正文的取法。 */

import {describe, expect, it} from "bun:test";

import type {FileVersion, RestoreOutcome, VersionRef} from "../shared/contracts";
import {bodyOf, createVersionsSession, documentName, versionDays, versionKey} from "./versions";
import type {VersionsApi} from "./versions";

const version = (entry: number, at: string, current = false): FileVersion => ({ref: {entry, side: "after"}, at, source: {kind: "user"}, words: entry, current});
const LIST = [version(3, "2026-12-25T10:00:00.000Z", true), version(2, "2026-12-25T09:00:00.000Z"), version(1, "2026-12-20T09:00:00.000Z")];

function fake(more: Partial<VersionsApi> = {}) {
    const calls: string[] = [];
    const api: VersionsApi = {
        save: async (address) => void calls.push(`save ${address}`),
        versions: async (address) => {
            calls.push(`versions ${address}`);
            return {available: true, versions: LIST};
        },
        text: async (_address, ref) => (ref === null ? "现在" : `第 ${String(ref.entry)} 版`),
        restore: async (_address, ref) => {
            calls.push(`restore ${String(ref.entry)}`);
            return {status: "restored"};
        },
        ...more,
    };
    return {calls, session: createVersionsSession(api)};
}

describe("版本历史窗口的状态", () => {
    it("打开时先保存再列，停在上一版，读到它与现在的正文", async () => {
        const {session, calls} = fake();
        await session.show("project://甲.md", "甲");
        expect(calls).toEqual(["save project://甲.md", "versions project://甲.md"]);
        expect(session.open.value).toBe(true);
        expect(session.selected.value).toBe(LIST[1]!);
        expect(session.texts.value).toEqual({version: "第 2 版", now: "现在"});
    });

    it("读得慢的那一份换走以后才回来：不盖掉新打开的", async () => {
        let release = (): void => undefined;
        const slow = new Promise<void>((resolve) => {
            release = resolve;
        });
        const {session} = fake({versions: async (address) => {
            if (address === "project://慢.md") await slow;
            return {available: true, versions: address === "project://慢.md" ? [version(9, "2026-12-01T00:00:00.000Z")] : LIST};
        }});
        const first = session.show("project://慢.md", "慢");
        await session.show("project://甲.md", "甲");
        release();
        await first;
        expect(session.name.value).toBe("甲");
        expect(session.versions.value).toBe(LIST);
    });

    it("连着换两版，先要的正文后到：显示后选的那一版", async () => {
        const waits = new Map<number, () => void>();
        const {session} = fake({text: async (_address, ref: VersionRef | null) => {
            if (ref?.entry === 1) await new Promise<void>((resolve) => waits.set(1, resolve));
            return ref === null ? "现在" : `第 ${String(ref.entry)} 版`;
        }});
        await session.show("project://甲.md", "甲");
        const slow = session.select(versionKey(LIST[2]!));
        await session.select(versionKey(LIST[1]!));
        waits.get(1)!();
        await slow;
        expect(session.texts.value?.version).toBe("第 2 版");
    });

    it("恢复：成功后重读列表、不再保存一次；失败写原因、留在原来那一版", async () => {
        const outcomes: RestoreOutcome[] = [{status: "documents-blocked", documents: ["project://甲.md"]}, {status: "failed", code: "content-missing"}, {status: "failed", code: "closed"}, {status: "restored"}];
        const {session, calls} = fake({restore: async () => outcomes.shift()!});
        await session.show("project://甲.md", "甲");
        for (const failure of ["documents-blocked", "content-missing", "other"] as const) {
            await session.restore();
            expect(session.failure.value).toBe(failure);
            expect(session.selected.value).toBe(LIST[1]!);
        }
        calls.length = 0;
        await session.restore();
        expect(session.failure.value).toBeNull();
        expect(session.restored.value).toBe(true);
        expect(calls).toEqual(["versions project://甲.md"]);
    });

    it("读不到、不接管账本、没有版本：各是各的状态", async () => {
        const failed = fake({versions: async () => null}).session;
        await failed.show("project://甲.md", "甲");
        expect(failed.status.value).toBe("failed");
        const elsewhere = fake({versions: async () => ({available: false, versions: []})}).session;
        await elsewhere.show("project://甲.md", "甲");
        expect(elsewhere.status.value).toBe("unavailable");
        const empty = fake({versions: async () => ({available: true, versions: []})}).session;
        await empty.show("project://甲.md", "甲");
        expect([empty.status.value, empty.selected.value]).toEqual(["ready", null]);
    });

    it("按天分组；章节用目录名；只看正文时不带开头的 YAML 头", () => {
        const at = (day: number, hour: number): string => new Date(2026, 11, day, hour).toISOString();
        expect(versionDays([version(3, at(25, 20)), version(2, at(25, 1)), version(1, at(24, 23))]).map((day) => day.versions.map((item) => item.ref.entry))).toEqual([[3, 2], [1]]);
        expect(documentName("project://manuscript/001-雨夜/index.md")).toBe("001-雨夜");
        expect(documentName("project://笔记.md")).toBe("笔记");
        expect(bodyOf("---\ntitle: 雨夜\n---\n\n第一段\n")).toBe("第一段\n");
        expect(bodyOf("第一段\n---\n第二段")).toBe("第一段\n---\n第二段");
    });
});
