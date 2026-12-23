/** 章节目录的微摘：按章数拍、数写了的拍、按讲述次序连成一行。 */

import {describe, expect, it} from "bun:test";

import {chapterDigests} from "./chapter-digest";
import type {Beat, Telling} from "./story-beat-model";

const beat = (id: string, text: string): Beat => ({id, text, worldId: "main", causes: [], participants: []}) as unknown as Beat;
const telling = (id: string, beatId: string, chapterId: string, order: number, writtenEffective = false): Telling => ({id, beatId, chapterId, order, perspectiveId: "", written: writtenEffective, writtenEffective, breakBefore: false});

describe("chapterDigests", () => {
    it("按讲述次序连成一行，数出写了几拍；没有拍的章不在表里", () => {
        const got = chapterDigests({
            beats: [beat("a", "煎蛋焦了"), beat("b", "星瑾出门"), beat("c", "滤镜散开")],
            tellings: [telling("t2", "b", "1", 2), telling("t1", "a", "1", 1, true), telling("t3", "c", "2", 1)],
        });
        expect(got.get("1")).toEqual({beats: 2, written: 1, line: "煎蛋焦了；星瑾出门"});
        expect(got.get("2")).toEqual({beats: 1, written: 0, line: "滤镜散开"});
        expect(got.has("3")).toBe(false);
    });

    it("指向已经不在的拍的讲述不算；长章的微摘只取开头几拍，拍数照实数", () => {
        const beats = Array.from({length: 9}, (_, at) => beat(String(at), `拍${String(at)}`));
        const got = chapterDigests({beats, tellings: [...beats.map((item, at) => telling(`t${item.id}`, item.id, "1", at + 1)), telling("lost", "gone", "1", 99)]});
        expect(got.get("1")?.beats).toBe(9);
        expect(got.get("1")?.line).toBe("拍0；拍1；拍2；拍3");
    });
});
