/** 本机阅读存档的列表与删除；首页“继续阅读”与书架的历史阅读记录共用。 */
import {afterEach, describe, expect, it} from "vitest";

import {listReadingPositions, readReadingPosition, removeReadingPosition, writeReadingPosition} from "./storage";

afterEach(() => {
    localStorage.clear();
});

/** 真的 happy-dom `localStorage`；`failing` 为真时换成所有读写都抛的替身，模拟浏览器禁用存储。 */
function memoryStorage(failing = false): Storage {
    if (!failing) return localStorage;
    const disabled = (): never => {
        throw new Error("storage disabled");
    };
    return {
        get length(): number {
            return disabled();
        },
        key: disabled,
        getItem: disabled,
        setItem: disabled,
        removeItem: disabled,
        clear: disabled,
    } as unknown as Storage;
}

const KEY = (workId: string): string => `nb-site-novels.reading-pos:${workId}`;

describe("listReadingPositions", () => {
    it("按 updatedAt 从新到旧排，相同时按作品 id 定序，不设条数上限", () => {
        const storage = memoryStorage();
        writeReadingPosition(storage, "w_b", {chapterId: "c1", updatedAt: 100});
        writeReadingPosition(storage, "w_old", {chapterId: "c1", updatedAt: 10});
        writeReadingPosition(storage, "w_a", {chapterId: "c1", updatedAt: 100});
        writeReadingPosition(storage, "w_new", {chapterId: "c9", updatedAt: 500});
        for (let index = 0; index < 30; index += 1) writeReadingPosition(storage, `w_bulk_${String(index).padStart(2, "0")}`, {chapterId: "c", updatedAt: 1});

        const list = listReadingPositions(storage);
        expect(list).toHaveLength(34);
        expect(list.slice(0, 4).map((item) => item.workId)).toEqual(["w_new", "w_a", "w_b", "w_old"]);
        expect(list[0]!.position).toMatchObject({chapterId: "c9", updatedAt: 500});
    });

    it("只枚举阅读存档的键，跳过解析不出的数据", () => {
        const storage = memoryStorage();
        storage.setItem("nb-site-novels.reader-prefs", JSON.stringify({chapterId: "not-a-position", updatedAt: 9}));
        storage.setItem("unrelated", "x");
        storage.setItem(KEY("w_ok"), JSON.stringify({chapterId: "c1", updatedAt: 5}));
        storage.setItem(KEY("w_json"), "{not json");
        storage.setItem(KEY("w_null"), "null");
        storage.setItem(KEY("w_nochapter"), JSON.stringify({updatedAt: 5}));
        storage.setItem(KEY("w_emptychapter"), JSON.stringify({chapterId: "", updatedAt: 5}));
        storage.setItem(KEY(""), JSON.stringify({chapterId: "c1", updatedAt: 5}));

        expect(listReadingPositions(storage).map((item) => item.workId)).toEqual(["w_ok"]);
    });

    it("缺 updatedAt 的旧存档当作最旧，排在最后", () => {
        const storage = memoryStorage();
        storage.setItem(KEY("w_legacy"), JSON.stringify({chapterId: "c1"}));
        writeReadingPosition(storage, "w_new", {chapterId: "c1", updatedAt: 7});
        expect(listReadingPositions(storage).map((item) => item.workId)).toEqual(["w_new", "w_legacy"]);
    });
});

describe("removeReadingPosition", () => {
    it("只删这一部作品的存档，写回后原样读得出", () => {
        const storage = memoryStorage();
        const kept = {chapterId: "c1", paragraphKey: "p2", scrollTop: 40, updatedAt: 8};
        writeReadingPosition(storage, "w_gone", {chapterId: "c3", updatedAt: 9});
        writeReadingPosition(storage, "w_kept", kept);

        removeReadingPosition(storage, "w_gone");
        expect(readReadingPosition(storage, "w_gone")).toBeNull();
        expect(listReadingPositions(storage).map((item) => item.workId)).toEqual(["w_kept"]);

        // 撤销移除靠写回同一份存档。
        const restored = readReadingPosition(storage, "w_kept")!;
        removeReadingPosition(storage, "w_kept");
        writeReadingPosition(storage, "w_kept", restored);
        expect(readReadingPosition(storage, "w_kept")).toMatchObject(kept);
    });
});

describe("存储不可用时静默降级", () => {
    it("storage 为 null 或读写都抛时不抛，列表为空", () => {
        for (const storage of [null, memoryStorage(true)]) {
            expect(listReadingPositions(storage)).toEqual([]);
            expect(() => removeReadingPosition(storage, "w_a")).not.toThrow();
            expect(() => writeReadingPosition(storage, "w_a", {chapterId: "c1", updatedAt: 1})).not.toThrow();
            expect(readReadingPosition(storage, "w_a")).toBeNull();
        }
    });
});
