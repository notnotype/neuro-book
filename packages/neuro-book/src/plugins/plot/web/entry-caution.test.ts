/** 名字小卡片里那一条提醒：挑哪一条、怎么写。 */

import {expect, test} from "bun:test";

import type {AuthorDegree, AuthorKnowing} from "../core/author/knowing";
import {cautionOf, entryCautionSource} from "./entry-caution";

const row = (point: string, degree: AuthorDegree, belief: string | null = null): AuthorKnowing => ({point, degree, belief, how: null, from: null, origin: null});
const name = (point: string): string | null => (point === "gone" ? null : `《${point}》`);

test("信错了的最前，写他以为的；再是明写了不知道的，最后是保密的事里没有记录的", () => {
    const secrets = [row("a", "none"), row("b", "unaware"), row("c", "knows")];
    expect(cautionOf("星瑾", {secrets, others: [row("d", "misbelieves", " 哥哥不想回家 ")]}, name)?.text).toBe("哥哥不想回家");
    expect(cautionOf("星瑾", {secrets, others: []}, name)?.text).toBe("《b》");
    expect(cautionOf("星瑾", {secrets: [row("a", "none")], others: []}, name)?.text).toBe("《a》");
});

test("都知道、只是怀疑，或那件事已经删掉时没有提醒；普通的事没有记录不算", () => {
    expect(cautionOf("星瑾", {secrets: [row("a", "knows"), row("b", "suspects"), row("gone", "unaware")], others: [row("c", "none")]}, name)).toBeNull();
});

test("名字从同一次读取里取；已经删掉的事不写，读不到时没有提醒", async () => {
    const answer = (value: unknown) => ({call: async () => value}) as unknown as Parameters<typeof entryCautionSource>[0];
    const person = {ok: true, value: {secrets: [row("a", "unaware"), row("b", "unaware")], others: [], names: {a: {name: "旧事", type: "知识点", deleted: true}, b: {name: "那封信", type: "知识点"}}}};
    const at = {kind: "chapter", chapter: "1", edge: "start"} as const;
    expect((await entryCautionSource(answer(person)).caution("jin", at))?.text).toBe("那封信");
    expect(await entryCautionSource(answer({ok: false, failure: {code: "disconnected"}})).caution("jin", at)).toBeNull();
});
