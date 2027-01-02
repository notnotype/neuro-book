/** 活页夹章节地址的解析。 */

import {describe, expect, it} from "bun:test";

import {firstBinderChapterId, parseBinderChapterId} from "./chapter-address";

describe("活页夹章节地址解析", () => {
    it("解析活页夹里的章节文件，挪进子文件夹的也认；拒绝别的文件", () => {
        expect(parseBinderChapterId("project://manuscripts.binder/00001-好哥哥真难当.md")).toBe("1");
        expect(parseBinderChapterId("project://manuscripts.binder/00012-钟楼.md")).toBe("12");
        expect(parseBinderChapterId("project://manuscripts.binder/binder.xml")).toBeNull();
        expect(parseBinderChapterId("project://notes/00001-草稿.md")).toBeNull();
        expect(parseBinderChapterId("project://manuscripts.binder/sub/00001-嵌套.md")).toBe("1");
        expect(parseBinderChapterId("project://manuscripts.binder/00001-目录/草稿.md")).toBeNull();
        expect(parseBinderChapterId("")).toBeNull();
        expect(firstBinderChapterId(["project://notes/a.md", "project://manuscripts.binder/00003-第三章.md"])).toBe("3");
    });
});
