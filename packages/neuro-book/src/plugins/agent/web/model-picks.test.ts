/** 标星与最近用过（model-picks.ts）：记录经真实的 `updateRecord` 规则读写，存储是内存里的一份。 */

import {describe, expect, test} from "bun:test";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {updateRecord} from "nbook/shared/storage";
import type {RecordHandle, RecordSnapshot} from "nbook/shared/storage";

import {createModelPicks} from "./model-picks";

type Picks = ReturnType<ReturnType<typeof createModelPicks>["current"]>;

/** 内存里的一份记录；`gate` 按住第一次读。 */
function memory(initial: Picks | null, gate: Promise<void> = Promise.resolve()) {
    let revision = 0;
    let value = initial;
    const handle: Pick<RecordHandle<Picks>, "read" | "save" | "update"> = {
        read: async () => {
            await gate;
            return (value === null ? {status: "missing", revision: null} : {status: "ok", value, revision: String(revision)}) as RecordSnapshot<Picks>;
        },
        save: async (next, {expect: expected}) => {
            if (expected !== (value === null ? null : String(revision))) return {ok: false, code: "conflict", detail: "stale"} as never;
            value = next;
            revision += 1;
            return {ok: true, revision: String(revision)} as never;
        },
        update: (change) => updateRecord(handle, change),
    };
    return {handle, value: () => value};
}
const settled = async (check: () => boolean): Promise<void> => {
    await waitUntil("记录跟上", check, {timeoutMs: 5_000});
};

describe("标星与最近用过", () => {
    test("新的在前、不重复；最近只留 8 个；落盘之后另一个窗口读得到", async () => {
        const store = memory(null);
        const picks = createModelPicks(async () => store.handle, () => undefined);
        for (const key of ["a", "b", "a", "c"]) picks.used(key);
        picks.star("x", true);
        picks.star("y", true);
        picks.star("x", false);
        expect(picks.current()).toEqual({starred: ["y"], recent: ["c", "a", "b"]});
        for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "9"]) picks.used(key);
        expect(picks.current().recent).toEqual(["9", "8", "7", "6", "5", "4", "3", "2"]);
        await settled(() => store.value()?.recent[0] === "9");
        expect(store.value()).toEqual(picks.current());
        const other = createModelPicks(async () => store.handle, () => undefined);
        await settled(() => other.current().recent.length === 8);
        expect(other.current()).toEqual(picks.current());
    });

    test("还没读到存着的就标了星：不丢这一次，也不盖掉存着的", async () => {
        const gate = Promise.withResolvers<void>();
        const store = memory({starred: ["old"], recent: ["r"]}, gate.promise);
        const picks = createModelPicks(async () => store.handle, () => undefined);
        picks.star("new", true);
        expect(picks.current().starred).toEqual(["new"]);
        gate.resolve();
        await settled(() => picks.current().starred.length === 2);
        expect(picks.current()).toEqual({starred: ["new", "old"], recent: ["r"]});
        await settled(() => store.value()?.starred[0] === "new");
        expect(store.value()).toEqual({starred: ["new", "old"], recent: ["r"]});
    });

    test("存储打不开：这个窗口里照样能用", async () => {
        const problems: string[] = [];
        const picks = createModelPicks(() => Promise.reject(new Error("no storage")), (message) => problems.push(message));
        picks.star("a", true);
        await settled(() => problems.length > 0);
        expect(picks.current().starred).toEqual(["a"]);
    });
});
