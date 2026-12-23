/** 双章对比的纯函数（docs/specs/canon/author-ui.md 的“双章对比”）：两份 `entry` 读取折成带变化标记的行。 */

import {describe, expect, test} from "bun:test";

import type {EntryView, FieldDeclaration, FieldState} from "@notnotype/nb-canon/schema";

import {diffEntryBetweenChapters} from "./entry-diff";
import type {EntryDiffRow} from "./entry-diff";

const declarations: Record<string, readonly FieldDeclaration[]> = {
    wallet: [{id: "deposit", label: "存款", kind: "number", unit: "枚"}, {id: "mood", label: "心情", kind: "text"}],
};
const view = (fields: Record<string, FieldState>, extra: Partial<EntryView> = {}): EntryView => ({
    id: "xingxia", deleted: false, appeared: true, name: "星瑕", aliases: ["小瑕"], summary: "旧书店的帮工", text: [], upcoming: [], components: ["demo.wallet"],
    namespaces: {wallet: {type: "demo.wallet", version: 1, fields}},
    ...extra,
});
const rowsOf = (diff: ReturnType<typeof diffEntryBetweenChapters>): Map<string, EntryDiffRow> => new Map(diff.groups.flatMap((group) => group.rows).map((row) => [row.path, row]));

describe("同一个条目在两个位置上的差别", () => {
    test("数给出差值，字段按声明的先后排，没变的行也在", () => {
        const diff = diffEntryBetweenChapters(
            {view: view({mood: {value: "平静"}, deposit: {value: 500}}), declarations},
            {view: view({mood: {value: "平静"}, deposit: {value: 200}}), declarations},
        );
        expect(diff.groups.map((group) => group.rows.map((row) => row.path))).toEqual([["name", "aliases", "summary"], ["wallet.deposit", "wallet.mood"]]);
        expect(rowsOf(diff).get("wallet.deposit")).toMatchObject({label: "存款", changed: true, delta: -300});
        expect(rowsOf(diff).get("wallet.mood")!.changed).toBe(false);
        expect([diff.changed, diff.total]).toEqual([1, 5]);
    });

    test("基准那一侧模块还没启用：标成没有，算变了；两侧都未知不算", () => {
        const diff = diffEntryBetweenChapters(
            {view: view({}, {namespaces: {}}), declarations},
            {view: view({deposit: {value: 200}, mood: {value: null}}), declarations},
        );
        expect(rowsOf(diff).get("wallet.deposit")).toMatchObject({before: {kind: "absent"}, after: {kind: "value", value: 200}, changed: true});
        const unknown = diffEntryBetweenChapters({view: view({mood: {value: null}})}, {view: view({mood: {value: null}})});
        expect(rowsOf(unknown).get("wallet.mood")!.changed).toBe(false);
    });

    test("条目在基准位置上还不在：每一行都是新有的", () => {
        const diff = diffEntryBetweenChapters({view: null}, {view: view({deposit: {value: 1}}), declarations});
        expect(diff.changed).toBe(diff.total);
        expect(diff.textChanged).toBe(false);
    });

    test("列表与引用按内容比，键的先后不算变化；语义档多记了一句算变了", () => {
        const item = (value: unknown) => ({bag: {value}});
        const reordered = diffEntryBetweenChapters({view: view(item([{id: "a", label: "钥匙"}]))}, {view: view(item([{label: "钥匙", id: "a"}]))});
        expect(rowsOf(reordered).get("wallet.bag")!.changed).toBe(false);
        const noted = diffEntryBetweenChapters(
            {view: view({mood: {value: null, notReduced: true, unreduced: {anchor: "戒备", events: 1}}})},
            {view: view({mood: {value: null, notReduced: true, unreduced: {anchor: "戒备", events: 2}}})},
        );
        expect(rowsOf(noted).get("wallet.mood")!.changed).toBe(true);
    });

    test("没有声明也没有显示名的字段不拿 id 当名字", () => {
        expect(rowsOf(diffEntryBetweenChapters({view: view({odd: {value: 1}})}, {view: view({odd: {value: 1}})})).get("wallet.odd")!.label).toBeNull();
    });
});
