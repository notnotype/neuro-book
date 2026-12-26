/** 英文界面里时间栏与查找框认的英文写法：读出来的说法与中文写法相同，只认列出的几种。 */

import {describe, expect, it} from "bun:test";

import {GREGORIAN} from "@notnotype/nb-time";

import {parseFindTime} from "./story-beat-find";
import {buildBeatIndex} from "./story-beat-model";
import type {Beat, BeatState} from "./story-beat-model";
import {parseTimeInput} from "./story-beat-time-input";

const beat = (id: string, text: string, at: number): Beat => ({id, text, worldId: "main", sceneId: null, at, causes: [], participants: ["星瑕"], tagIds: [], times: []}) as unknown as Beat;
const beats = [beat("knock", "深夜敲门", 1), beat("self", "星瑕出门", 2)];
const idx = buildBeatIndex({
    bookTitle: "", worlds: [], volumes: [], chapters: [], perspectives: [], tags: [], scenes: [], beats, tellings: [], decisions: [],
    time: {calendar: GREGORIAN, dayOne: {year: 2025, month: GREGORIAN.months[8]!.id, day: 1}},
} as BeatState);
const read = (text: string) => parseTimeInput(text, {idx, selfId: "self", beats, defaultRef: "knock", people: ["星瑕"], peopleNamed: () => []}).map(({statement}) => {
    const {quote: _quote, ...rest} = statement as unknown as Record<string, unknown>;
    return rest;
});

describe("时间栏的英文写法", () => {
    it.each([
        ["day 3", "第 3 天"],
        ["Day 3", "第 3 天"],
        ["3 days later", "3 天后"],
        ["a year ago", "1 年前"],
        ["half a year later", "半年后"],
        ["for 2 weeks", "持续 2 周"],
        ["age 15", "15 岁"],
        ["2 years", "2 年"],
    ])("%s 与“%s”读成一样", (english, chinese) => {
        const expected = read(chinese);
        expect(expected.length).toBeGreaterThan(0);
        expect(read(english)).toEqual(expected);
    });

    it("不认识的英文读不成，交给调用方存成原话", () => {
        for (const text of ["sometime soon", "day three", "for 3 days later"]) expect([text, read(text)]).toEqual([text, []]);
    });
});

describe("查找框的英文时间", () => {
    it("day N 与 days N to M 认成同一段时间，并交回占掉的那一段字", () => {
        const range = (text: string) => {
            const found = parseFindTime(idx, 0, text, false);
            return found?.chip.kind === "time" ? [found.chip.lo, found.chip.hi] : null;
        };
        expect(range("day 42")).toEqual(range("第 42 天"));
        expect(range("days 40 to 45")).toEqual(range("第 40 到 45 天"));
        expect(range("day 42")).not.toBeNull();
        expect(parseFindTime(idx, 0, "rain day 42", false)?.source).toBe("day 42");
    });
});
