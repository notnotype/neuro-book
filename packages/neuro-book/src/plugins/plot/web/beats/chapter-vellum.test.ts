/** 页边写作提醒的条目：排列、去重与只看某个人（docs/specs/ui/workbench-shell.md 输出 46）。读取跟着真实服务测，在 `ide-carriers.dom.test.ts`。 */

import {describe, expect, it} from "bun:test";

import type {CheatBeat, CheatForeshadow, CheatGuard, StageKnowing, StagePerson} from "./chapter-cheat";
import {saidInline, vellumNotes} from "./chapter-vellum";
import type {VellumSource} from "./chapter-vellum";

const knowing = (pointId: string, more: Partial<StageKnowing> = {}): StageKnowing => ({pointId, pointName: pointId, degree: "knows", belief: null, gap: null, redline: false, ...more});
const person = (id: string, items: readonly StageKnowing[]): StagePerson => ({id, name: id, present: true, knowing: items});
const beat = (id: string, orderIndex: number, status: CheatBeat["status"]): CheatBeat => ({beat: {id, text: `${id} 的一句话`}, telling: {id: `${id}-t`}, orderIndex, status, sceneTitle: null, perspectiveHue: "#456"} as unknown as CheatBeat);
const foreshadow = (id: string, more: Partial<CheatForeshadow>): CheatForeshadow => ({id, name: id, group: "planted", role: "plant", written: false, note: null, silentChapters: null, plantedIn: null, lastMentioned: null, ...more});
const guard = (title: string, kind: CheatGuard["kind"]): CheatGuard => ({key: `${kind}:${title}`, kind, title, detail: ""});

const source: VellumSource = {
    people: [
        person("星瑕", [knowing("身世", {gap: "读者还不知道"}), knowing("旧信", {redline: true})]),
        person("星瑾", [knowing("旧信", {redline: true, degree: "misbelieves", belief: "是别人写的"}), knowing("人人都知道的事")]),
    ],
    guards: [guard("旧信", "guard"), guard("寄信人是谁", "overdue-decision")],
    foreshadows: [foreshadow("碎片", {}), foreshadow("红绳", {group: "silent", role: null, silentChapters: 7})],
    beats: [beat("a", 1, "written"), beat("b", 2, "planned")],
    castOfBeat: (id) => (id === "a" ? ["星瑕"] : ["星瑕", "星瑾"]),
};
const lines = (who: string | null): readonly string[] => vellumNotes(source, who).map((note) => `${note.kind}:${note.title}`);

describe("页边写作提醒的条目", () => {
    it("保密的在最前，随后是知道得不一样的、要留意的、伏笔与拍；人人都知道的不列，已经按秘密列过的不再提醒一遍", () => {
        expect(lines(null)).toEqual(["redline:旧信", "gap:身世", "guard:寄信人是谁", "foreshadow:碎片", "silent:红绳", "beat:a 的一句话", "beat:b 的一句话"]);
        const [secret] = vellumNotes(source, null);
        expect(secret!.knowing.map((item) => [item.name, item.degree, item.belief])).toEqual([["星瑕", "knows", null], ["星瑾", "misbelieves", "是别人写的"]]);
    });

    it("只看一个人：秘密只留他知道多少，拍只留有他的；伏笔与要留意的事说的是整章，仍在", () => {
        expect(lines("星瑾")).toEqual(["redline:旧信", "guard:寄信人是谁", "foreshadow:碎片", "silent:红绳", "beat:b 的一句话"]);
        expect(vellumNotes(source, "星瑾")[0]!.knowing.map((item) => item.name)).toEqual(["星瑾"]);
    });

    it("正文行下已经写出来的不再说：只去掉那几个人与写进正文的伏笔，剩下的只有知道的人时整条不列；关掉那一类就照旧全列", () => {
        const anchor = {quote: "句子", context: null};
        const said = {
            knowing: [{anchor, point: "旧信", degree: "misbelieves" as const, people: ["星瑾"], belief: "是别人写的"}],
            foreshadows: [{anchor, foreshadow: "碎片", role: "plant" as const, dropped: false, next: null, planted: null, origin: null, payoff: null, summary: null, note: null}],
        };
        const both = saidInline(said, {knowing: true, foreshadow: true});
        const shown = (at: VellumSource): readonly string[] => vellumNotes(at, null, both).map((note) => `${note.kind}:${note.title}`);
        // 碎片还没写进正文，行下不可能写着它：仍列。旧信不会改从“要留意的事”里再冒出来。
        expect(shown(source)).toEqual(["gap:身世", "guard:寄信人是谁", "foreshadow:碎片", "silent:红绳", "beat:a 的一句话", "beat:b 的一句话"]);
        expect(shown({...source, foreshadows: [foreshadow("碎片", {written: true})]})).not.toContain("foreshadow:碎片");
        const third = {...source, people: [...source.people, person("彗", [knowing("旧信", {redline: true, degree: "unaware"})])]};
        expect(vellumNotes(third, null, both)[0]!.knowing.map((item) => item.name)).toEqual(["星瑕", "彗"]);
        expect(vellumNotes(source, null, saidInline(said, {knowing: false, foreshadow: false}))).toEqual(vellumNotes(source, null));
    });

    it("伏笔与拍各带写了没有；很久没提的带隔了几章、不说写没写", () => {
        expect(vellumNotes(source, null).slice(3).map((note) => [note.status, note.role, note.silentChapters, note.order])).toEqual([
            ["planned", "plant", null, null],
            [null, null, 7, null],
            ["written", null, null, 1],
            ["planned", null, null, 2],
        ]);
    });
});
