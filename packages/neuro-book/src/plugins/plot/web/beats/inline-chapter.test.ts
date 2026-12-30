/** 正文里的 AI 拿到的本章参考（docs/specs/workbench/inline-ai.md 输出 11）：哪些拍算没写、哪些知情要提醒。 */

import {describe, expect, it} from "bun:test";

import {boundText} from "nbook/shared/use-plugin-text";
import {testTextPort} from "nbook/shared/testing/text-port";

import type zhCN from "../../locales/zh-CN.json";
import {MARK_IDS} from "../../shared/declarations";
import {plotCatalogs} from "../text";
import type {CheatBeat, StageKnowing, StagePerson} from "./chapter-cheat";
import {inlineBeats, inlineKnowing, pointPassages} from "./inline-chapter";

const text = boundText<typeof zhCN>(testTextPort("zh-CN", {"nbook.plot": plotCatalogs}), "nbook.plot");
const beat = (id: string, orderIndex: number, status: CheatBeat["status"], more: object = {}): CheatBeat =>
    ({beat: {id, text: `${id} 的一句话`, participants: [], ...more}, telling: {id: `${id}-t`}, orderIndex, status, sceneTitle: "钟楼"} as unknown as CheatBeat);
const knowing = (pointName: string, more: Partial<StageKnowing>): StageKnowing => ({pointId: pointName, pointName, degree: "knows", belief: null, gap: null, redline: false, ...more});
const person = (name: string, items: readonly StageKnowing[]): StagePerson => ({id: name, name, present: true, knowing: items});

describe("本章的拍", () => {
    it("只有排了还没写的算没写：写过、正文挪走了的再起稿会写重", () => {
        expect(inlineBeats([beat("a", 1, "written"), beat("b", 2, "planned"), beat("c", 3, "lost")], new Map([["a-t", "他掏出一叠钱"], ["c-t", "早就删掉的一句"]]), text).map((item) => [item.order, item.written, item.quote])).toEqual([[1, true, "他掏出一叠钱"], [2, false, null], [3, true, null]]);
    });

    it("交给模型的说法带说明、人物与地点；拍没写地点时用它那一场的", () => {
        const [plain, full] = inlineBeats([beat("a", 1, "planned"), beat("b", 2, "planned", {description: "他先看见灯", participants: ["星瑕", "星瑾"], place: "码头"})], new Map(), text);
        expect(plain!.detail).toBe("a 的一句话 · 钟楼");
        expect(full!.detail).toBe("b 的一句话 · 他先看见灯 · 星瑕、星瑾 · 码头");
    });
});

describe("在场的人还不知道的事", () => {
    it("知道的不提醒；不知道、忘了、起疑、信错的各有说法，标了保密的在最前", () => {
        const items = inlineKnowing([
            person("星瑾", [knowing("灯塔是谁点的", {degree: "unaware"}), knowing("旧信", {degree: "suspects"}), knowing("人人都知道的事", {})]),
            person("林汐", [knowing("哥哥的下落", {degree: "misbelieves", belief: "他出海了"}), knowing("星瑕的身世", {degree: "forgot", redline: true})]),
        ], new Map(), text);
        expect(items.map((item) => [item.text, item.guarded])).toEqual([
            ["林汐还不知道星瑕的身世", true],
            ["星瑾还不知道灯塔是谁点的", false],
            ["星瑾只是起疑：旧信", false],
            ["林汐以为他出海了，其实是哥哥的下落", false],
        ]);
    });

    it("带上正文里露出它的原句与讲到它的拍：讲述标了揭示的，或那一拍让在场的人知道了的；没标的不带", () => {
        const passages = pointPassages([
            {told: [{id: "t1", source: "chapter", quote: " 镜子里那个少年散开了 ", marks: [{kind: MARK_IDS.reveal, version: 1, point: "身世", mode: "hint"}]}, {id: "t2", source: "chapter", quote: "他关上门"}]},
            {marks: [{kind: MARK_IDS.presentLearns, version: 1, point: "旧信"}], told: [{id: "t3", source: "outline"}]},
        ] as unknown as Parameters<typeof pointPassages>[0]);
        const items = inlineKnowing([person("星瑾", [knowing("身世", {degree: "unaware"}), knowing("旧信", {degree: "unaware"}), knowing("灯塔", {degree: "unaware"})])], passages, text);
        expect(items.map((item) => [item.passages, item.beats])).toEqual([[["身世", "镜子里那个少年散开了"], ["t1"]], [["旧信"], ["t3"]], [["灯塔"], []]]);
    });
});
