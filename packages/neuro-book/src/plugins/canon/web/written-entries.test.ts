/**
 * 写设定结果行里新建的条目（docs/specs/canon/agent-tools.md 输出 11、29）：名字与种类取自参数，id 取自结果的 `details.ids`，对不上的不列。
 */

import {describe, expect, test} from "bun:test";

import {writtenResult} from "./written-entries";

describe("写设定的结果", () => {
    test("新建的条目按参数里的先后，id 按代号对上：写了 key 的用 key，没写的用“#第几项”", () => {
        const args = {title: "建", edits: [
            {op: "create", key: "xia", name: "星瑕", kind: "人物"},
            {op: "set", entry: "星瑕", field: "a.b", value: 1},
            {op: "create", name: "学院", kind: "组织"},
        ]};
        const details = {revision: "r2", version: 3, project: "p1", ids: {"tmp:xia": "e1", "tmp:#3": "e2"}};
        expect(writtenResult(args, details)).toEqual({
            created: [{id: "e1", name: "星瑕", kind: "人物"}, {id: "e2", name: "学院", kind: "组织"}],
            revision: "r2",
            project: "p1",
        });
    });

    test("结果里没有的 id、读不懂的参数、旧记录里没有 project 都不抛，只是列不出", () => {
        expect(writtenResult({edits: [{op: "create", key: "k", name: "甲", kind: "人物"}]}, {revision: "r1", ids: {}})).toEqual({created: [], revision: "r1", project: null});
        expect(writtenResult(undefined, undefined)).toEqual({created: [], revision: null, project: null});
        expect(writtenResult({edits: "坏的"}, {ids: "坏的"})).toEqual({created: [], revision: null, project: null});
        expect(writtenResult({edits: [{op: "create", key: "k", name: "甲", kind: "人物"}]}, {ids: {k: "e9"}}).created).toEqual([{id: "e9", name: "甲", kind: "人物"}]);
    });
});
