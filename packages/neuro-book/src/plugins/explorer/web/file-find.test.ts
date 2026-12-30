/** 文件视图的查找：两个根一起找、停手才问、晚到的旧结果不盖新的、关掉就清空。 */

import {describe, expect, it} from "bun:test";

import type {FilesService} from "nbook/plugins/files/shared/contracts";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createFileFind} from "./file-find";

const NAMES = ["project://manuscripts.binder/00001-好哥哥真难当.md", "project://notes/哥哥.md", "user://profiles/哥哥.json"];

function setup(gate: (query: string) => Promise<void> = () => Promise.resolve()) {
    const asked: string[] = [];
    const find: FilesService["find"] = async (directory, query) => {
        asked.push(`${directory}${query}`);
        await gate(query);
        const items = NAMES.filter((address) => address.startsWith(directory) && address.includes(query)).map((address) => ({address, name: address.slice(address.lastIndexOf("/") + 1)}));
        return {ok: true, value: {items, truncated: false}};
    };
    return {asked, find: createFileFind({find})};
}

describe("createFileFind", () => {
    it("作品与用户资产一起找，写出所在的文件夹；连着打字只问最后一次；清空、关掉都回到没有结果", async () => {
        const {asked, find} = setup();
        find.setOpen(true);
        find.setQuery("哥");
        find.setQuery(" 哥哥 ");
        await waitUntil("找到", () => find.state.value.matches !== null);
        expect(asked).toEqual(["project://哥哥", "user://哥哥"]);
        expect(find.state.value.matches?.map((match) => [match.name, match.folder])).toEqual([["00001-好哥哥真难当.md", "manuscripts.binder"], ["哥哥.md", "notes"], ["哥哥.json", "profiles"]]);
        find.setQuery("");
        expect(find.state.value).toMatchObject({open: true, matches: null});
        find.setOpen(false);
        expect(find.state.value).toMatchObject({open: false, query: "", matches: null});
    });

    it("先问的后到：不盖住后问的结果", async () => {
        const late = Promise.withResolvers<void>();
        const {asked, find} = setup((query) => (query === "00001" ? late.promise : Promise.resolve()));
        find.setOpen(true);
        find.setQuery("00001");
        await waitUntil("问出第一次", () => asked.length === 2);
        find.setQuery("notes");
        await waitUntil("第二次的结果", () => find.state.value.matches?.length === 1);
        late.resolve();
        await Promise.resolve();
        await Promise.resolve();
        expect(find.state.value.matches?.[0]?.folder).toBe("notes");
    });
});
