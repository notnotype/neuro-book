/** 条目牵着几条伏笔（canon 图鉴墙与筛选用的计数）。 */

import {expect, test} from "bun:test";

import {countForeshadows} from "./entry-foreshadows";

type Row = Parameters<typeof countForeshadows>[0][number];
const row = (id: string, over: Partial<Row> = {}): Row => ({id, dropped: false, objects: [], related: [], nodes: [], ...over});
const node = (ownerKind: "change" | "entry", ownerId: string): Row["nodes"][number] => ({role: "plant", chapter: "c1", written: true, note: null, ownerKind, ownerId, tellingId: "t", markIndex: 0, source: "node", editableTarget: {} as Row["nodes"][number]["editableTarget"]});

test("物件、关联设定与条目上的节点都算，一条伏笔对同一个条目只算一次；放弃的、写在伏笔自己身上的不算", () => {
    const related = [{id: "林晚"}] as unknown as Row["related"];
    const counts = countForeshadows([
        row("f1", {objects: ["怀表"], related, nodes: [node("entry", "怀表"), node("entry", "f1"), node("change", "改动一")]}),
        row("f2", {related}),
        row("f3", {objects: ["怀表"], dropped: true}),
    ]);
    expect(Object.fromEntries(counts)).toEqual({怀表: 1, 林晚: 2});
});
