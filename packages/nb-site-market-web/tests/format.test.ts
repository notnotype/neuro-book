import {describe, expect, it} from "bun:test";

import {byteSize, fullDate, shortDate} from "../src/catalog/format";

describe("公开页的日期与大小", () => {
    it("日期按本地时区：用正午的时刻，任何时区都落在同一天", () => {
        expect(shortDate("2026-12-10T12:00:00.000Z")).toBe("12月10日");
        expect(fullDate("2026-08-02T12:00:00.000Z")).toBe("2026.08.02");
    });

    it("解析不了的时刻原样返回，不显示 NaN", () => {
        expect(shortDate("不是时刻")).toBe("不是时刻");
        expect(fullDate("")).toBe("");
    });

    it("大小取整到合适的单位", () => {
        expect(byteSize(12)).toBe("12 B");
        expect(byteSize(2048)).toBe("2 KB");
        expect(byteSize(1_887_437)).toBe("1.8 MB");
    });
});
