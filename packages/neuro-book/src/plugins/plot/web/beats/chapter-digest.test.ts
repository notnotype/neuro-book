/** 章节目录的微摘：按章数拍、数写了的拍、按讲述次序连成一行。 */

import {describe, expect, it} from "bun:test";

import {beatSpots, chapterDigests} from "./chapter-digest";
import type {Beat, Telling} from "./story-beat-model";

const beat = (id: string, text: string): Beat => ({id, text, worldId: "main", causes: [], participants: []}) as unknown as Beat;
const telling = (id: string, beatId: string, chapterId: string, order: number, writtenEffective = false): Telling => ({id, beatId, chapterId, order, perspectiveId: "", written: writtenEffective, writtenEffective, breakBefore: false});

describe("chapterDigests", () => {
    it("按讲述次序连成一行，数出写了几拍；没有拍的章不在表里", () => {
        const got = chapterDigests({
            beats: [beat("a", "煎蛋焦了"), beat("b", "星瑾出门"), beat("c", "滤镜散开")],
            tellings: [telling("t2", "b", "1", 2), telling("t1", "a", "1", 1, true), telling("t3", "c", "2", 1)],
        });
        expect(got.get("1")).toMatchObject({beats: 2, written: 1, line: "煎蛋焦了；星瑾出门"});
        expect(got.get("2")).toMatchObject({beats: 1, written: 0, line: "滤镜散开"});
        expect(got.has("3")).toBe(false);
    });

    it("逐拍给出清单：写了没有按真实的先后各在原位；正文里找得到的带原句，没写的、失联的不带", () => {
        const spots = beatSpots([
            {telling: {id: "t1", quote: "锅里的蛋煎得有点焦"}, located: {kind: "found", count: 1, occurrence: {chapter: "1", paragraph: 1, offset: 0}}},
            {telling: {id: "t2", quote: "找不到的一句"}, located: {kind: "lost", reason: "quote-not-found"}},
        ] as unknown as Parameters<typeof beatSpots>[0]);
        const got = chapterDigests({
            beats: [beat("a", "煎蛋焦了"), beat("b", "星瑾出门")],
            tellings: [telling("t2", "b", "1", 1), telling("t1", "a", "1", 2, true)],
        }, spots);
        expect(got.get("1")?.list).toEqual([
            {id: "t2", text: "星瑾出门", written: false},
            {id: "t1", text: "煎蛋焦了", written: true, spot: {paragraph: 1, offset: 0, quote: "锅里的蛋煎得有点焦"}},
        ]);
    });

    it("同一拍在一章里分几处讲只列一行、算一拍；有一处写了就算写了，原句取第一处找得到的", () => {
        const spots = beatSpots([
            {telling: {id: "t1", quote: "找不到的一句"}, located: {kind: "lost", reason: "quote-not-found"}},
            {telling: {id: "t3", quote: "她没去碰那张卡"}, located: {kind: "found", count: 1, occurrence: {chapter: "2", paragraph: 5, offset: 3}}},
            {telling: {id: "t4", quote: "帽子"}, located: {kind: "found", count: 1, occurrence: {chapter: "2", paragraph: 9, offset: 0}}},
        ] as unknown as Parameters<typeof beatSpots>[0]);
        const got = chapterDigests({
            beats: [beat("a", "那张卡"), beat("b", "星瑾出门")],
            tellings: [telling("t4", "a", "2", 4, true), telling("t1", "a", "2", 1, true), telling("t2", "b", "2", 2), telling("t3", "a", "2", 3, true), telling("t5", "a", "3", 1)],
        }, spots);
        expect(got.get("2")).toEqual({beats: 2, written: 1, line: "那张卡；星瑾出门", list: [
            {id: "t1", text: "那张卡", written: true, spot: {paragraph: 5, offset: 3, quote: "她没去碰那张卡"}},
            {id: "t2", text: "星瑾出门", written: false},
        ]});
        expect(got.get("3")).toMatchObject({beats: 1, written: 0});
    });

    it("指向已经不在的拍的讲述不算；长章的微摘只取开头几拍，拍数照实数", () => {
        const beats = Array.from({length: 9}, (_, at) => beat(String(at), `拍${String(at)}`));
        const got = chapterDigests({beats, tellings: [...beats.map((item, at) => telling(`t${item.id}`, item.id, "1", at + 1)), telling("lost", "gone", "1", 99)]});
        expect(got.get("1")?.beats).toBe(9);
        expect(got.get("1")?.line).toBe("拍0；拍1；拍2；拍3");
    });
});
