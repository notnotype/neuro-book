import {describe, expect, test} from "bun:test";
import {computed, effectScope, nextTick, ref, shallowRef} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {SecretRow} from "../../core/author/secrets";
import type {PlotAuthorClient} from "../author";
import {actorMarks, leadingMark, useActorLens} from "./actor-lens";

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

    test("后台不发读取；版本与选项未变时切走再切回不重读，后台世界版本推进后切回才补读一次", async () => {
        const active = ref(false);
        const version = ref<number | null>(1);
        const person = shallowRef<string | null>("jin");
        let calls = 0;
        const client = {
            call: async () => {
                calls += 1;
                return {
                    ok: true as const,
                    value: {
                        version: version.value ?? 1,
                        inputDigest: "d1",
                        line: "main",
                        people: ["jin"],
                        candidates: ["jin"],
                        counts: {all: 1, readerOnly: 0, readerUnaware: 1, noPlan: 1},
                        names: {jin: {name: "星瑾", kind: "人物"}, p: {name: "软禁真相", kind: "知识点"}},
                        items: [row({
                            people: {jin: {degree: "misbelieves", belief: "哥哥不想回家", turns: [{change: "b1", chapter: "ch1", degree: "misbelieves", belief: "哥哥不想回家"}]}},
                        })],
                    },
                };
            },
        } as unknown as PlotAuthorClient;
        const reads = {
            connection: shallowRef("online" as const),
            version: computed(() => version.value),
        } as unknown as CanonReads;

        const scope = effectScope();
        const lens = scope.run(() => useActorLens({
            client,
            reads,
            line: () => "main",
            person,
            chapters: () => [{id: "ch1"}],
            active: () => active.value,
        }))!;
        try {
            await nextTick();
            expect(calls).toBe(0);
            version.value = 2;
            await nextTick();
            expect(calls).toBe(0);

            active.value = true;
            await nextTick();
            await Promise.resolve();
            expect(calls).toBe(1);
            expect(lens.marks.value.get("b1")?.[0]?.degree).toBe("misbelieves");

            // 版本、线与人物都没变：切去别的页签再切回来不重复发 secrets 请求
            active.value = false;
            await nextTick();
            active.value = true;
            await nextTick();
            await Promise.resolve();
            expect(calls).toBe(1);

            // 后台期间世界版本推进：后台不读，回到前台只补读一次
            active.value = false;
            await nextTick();
            version.value = 3;
            await nextTick();
            expect(calls).toBe(1);

            active.value = true;
            await nextTick();
            await Promise.resolve();
            expect(calls).toBe(2);
        } finally {
            scope.stop();
        }
    });
});
