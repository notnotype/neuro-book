import {describe, expect, test} from "bun:test";

import {dockTurn} from "./use-dock";
import type {DockInput, DockPage, DockTurn} from "./use-dock";

const idle: DockInput = {page: "items", unsaved: false, split: null, write: null, reply: false, outdated: false, elsewhere: false};
/** 底栏能说的每一件事，排在前面的先说。同一排的先后也照这里。 */
const ORDER: readonly (readonly [string, Partial<DockInput>, DockTurn])[] = [
    ["正在拆", {split: "busy"}, "draft"],
    ["正在对、正在写", {write: "busy"}, "write"],
    ["粗纲没存上", {unsaved: true}, "draft"],
    ["没拆成", {split: "failed"}, "draft"],
    ["没对成、没写成", {write: "failed"}, "write"],
    ["刚改了什么", {reply: true}, "reply"],
    ["刚拆完", {split: "done"}, "split"],
    ["刚对完", {write: "done"}, "write"],
    ["粗纲有新内容", {outdated: true}, "draft"],
    ["写过几条、还没对", {write: "plain"}, "write"],
    ["节拍写了几条", {}, "count"],
];

describe("底栏同一时间只说一件事", () => {
    for (const [at, [name, first, turn]] of ORDER.entries()) {
        test(`${name}：排在后面的几件同时有，也先说它`, () => {
            for (const [, later] of ORDER.slice(at)) expect(dockTurn({...idle, ...later, ...first})).toBe(turn);
        });
    }

    test("没拆成而作者在别的页：盖过平常状态，让着正在写、没写成、刚改了什么", () => {
        for (const page of ["outline", null] as const) {
            const away: DockInput = {...idle, page, split: "failed", elsewhere: true};
            for (const write of ["plain", "done", null] as const) expect(dockTurn({...away, write})).toBe("elsewhere");
            expect([dockTurn({...away, write: "busy"}), dockTurn({...away, write: "failed"}), dockTurn({...away, reply: true})]).toEqual(["write", "write", "reply"]);
        }
        expect(dockTurn({...idle, page: "outline", unsaved: true, split: "failed", elsewhere: true})).toBe("draft");
    });

    test("稿子那张：整条归它自己，别的事都不来插话", () => {
        for (const [, other] of ORDER) expect(dockTurn({...idle, page: "prose", ...other})).toBe("prose");
    });

    test("粗纲那张：正在对也说；没对成、对上几条不说，留给粗纲自己的", () => {
        const page: DockPage = "draft";
        expect(dockTurn({...idle, page, write: "busy"})).toBe("write");
        for (const write of ["failed", "done", "plain", null] as const) expect(dockTurn({...idle, page, write})).toBe("draft");
        expect(dockTurn({...idle, page, write: "done", reply: true})).toBe("reply");
    });
});
