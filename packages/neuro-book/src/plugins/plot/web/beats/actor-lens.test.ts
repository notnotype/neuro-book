import {describe, expect, test} from "bun:test";

import type {SecretRow} from "../../core/author/secrets";
import {actorMarks, leadingMark} from "./actor-lens";

const row = (extra: Partial<SecretRow>): SecretRow => ({
    point: "p", secrecy: "secret", subject: null, people: {}, others: [], othersTotal: 0,
    reader: {degree: "unaware", suspects: null, knows: null}, reveals: [], decisions: [], guards: [], ...extra,
});
const chapters = new Map([["ch1", 0], ["ch2", 1], ["ch3", 2]]);

describe("演员视角", () => {
    test("改变他知情的拍与揭示的拍有标记，别的拍没有；揭示那一拍写到那一章为止的程度", () => {
        const marks = actorMarks([row({
            people: {jin: {degree: "knows", belief: null, turns: [
                {change: "b1", chapter: "ch1", degree: "misbelieves", belief: "哥哥不想回家"},
                {change: "b9", chapter: "ch3", degree: "knows", belief: null},
            ]}},
            reveals: [{plan: "b5", chapter: "ch2", mode: "hint", done: false}],
        })], "jin", chapters);
        expect([...marks.keys()].sort()).toEqual(["b1", "b5", "b9"]);
        expect(marks.get("b5")).toEqual([{point: "p", degree: "misbelieves", belief: "哥哥不想回家", kind: "reveal"}]);
        expect(marks.get("b9")![0]!.degree).toBe("knows");
    });

    test("初值就有的知情不挂在任何一拍上；从不知情的人在揭示的那一拍是没有行", () => {
        const marks = actorMarks([row({
            people: {hui: {degree: "knows", belief: null, turns: [{change: null, chapter: null, degree: "knows", belief: null}]}, jin: {degree: "none", belief: null, turns: []}},
        })], "hui", chapters);
        expect(marks.size).toBe(0);
        expect(actorMarks([row({people: {jin: {degree: "none", belief: null, turns: []}}, reveals: [{plan: "b5", chapter: null, mode: "explicit", done: false}]})], "jin", chapters).get("b5")![0]!.degree).toBe("none");
    });

    test("一拍上几条时先写误信，再是怀疑", () => {
        const at = (degree: "knows" | "misbelieves" | "suspects") => ({point: degree, degree, belief: null, kind: "turn" as const});
        expect(leadingMark([at("knows"), at("suspects"), at("misbelieves")])!.point).toBe("misbelieves");
        expect(leadingMark([])).toBeNull();
    });
});
