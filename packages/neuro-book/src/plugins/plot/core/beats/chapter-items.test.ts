/** “本章剧情”改条目（docs/specs/plot/author-ui.md 输出 35），接在真实的 `World` 上：写进去以后再读一次看次序与确定度。 */

import {describe, expect, test} from "bun:test";

import {buildMarkRegistry} from "@notnotype/nb-canon";
import type {ComponentDeclaration, TellingDraft} from "@notnotype/nb-canon";

import {MARK_IDS, PLOT_MARKS, PLOT_PLUGIN_ID} from "../../shared/declarations";
import {composeSetBeatText} from "./beats";
import {composeMoveItemToChapter, composeReorderItem, composeSetAsideItem, composeSetItemKey, isKeyTelling} from "./chapter-items";
import {chapter, PlotWorld} from "../../testing/world";
import {chapterTellingsView} from "./read";
import type {BeatComposeResult, BeatWriteContext} from "./types";

const MONEY: ComponentDeclaration = {id: "test.money", label: "钱", namespace: "money", version: 1, fields: [{id: "存款", label: "存款", kind: "number"}]};
const CHAPTERS = ["ch1", "ch2", "ch3"];
const outline = (id: string, order?: number): TellingDraft => ({source: "outline", chapter: id, anchor: "细纲", ...(order === undefined ? {} : {order})});

function world() {
    const w = new PlotWorld(CHAPTERS, [MONEY]);
    const ctx = (): BeatWriteContext => ({view: w.view(), chapters: CHAPTERS, by: {kind: "author"}, baseVersion: w.world.version});
    const write = (result: BeatComposeResult): void => {
        if (!result.ok) throw new Error(JSON.stringify(result));
        if (result.puts.length > 0) w.publish(result.puts);
    };
    const told = (id: string): string[] => chapterTellingsView(w.view(), id).map((item) => item.changeId);
    return {w, ctx, write, told, items: (id: string) => [...new Set(told(id))]};
}
const plan = {kind: "plan" as const};

describe("换次序", () => {
    test("往前、往后、放到最后；放回原处不写", () => {
        const {w, ctx, write, items} = world();
        const [a, b, c] = [1, 2, 3].map((order) => w.change(chapter("ch1", order), {...plan, told: [outline("ch1", order)]})) as [string, string, string];
        write(composeReorderItem(ctx(), {chapter: "ch1", beatId: c, before: a}));
        expect(items("ch1")).toEqual([c, a, b]);
        write(composeReorderItem(ctx(), {chapter: "ch1", beatId: c, before: b}));
        expect(items("ch1")).toEqual([a, c, b]);
        write(composeReorderItem(ctx(), {chapter: "ch1", beatId: a, before: null}));
        expect(items("ch1")).toEqual([c, b, a]);
        expect(composeReorderItem(ctx(), {chapter: "ch1", beatId: c, before: b})).toMatchObject({ok: true, puts: []});
        expect(composeReorderItem(ctx(), {chapter: "ch1", beatId: a, before: null})).toMatchObject({ok: true, puts: []});
    });

    test("讲了两次的拍往后移过自己的第二次时，那一次跟着走，移完停在放下的地方；往前移只动第一次", () => {
        const {w, ctx, write, told, items} = world();
        const a = w.change(chapter("ch1", 1), {...plan, told: [outline("ch1", 1), outline("ch1", 3)]});
        const b = w.change(chapter("ch1", 2), {...plan, told: [outline("ch1", 2)]});
        const c = w.change(chapter("ch1", 3), {...plan, told: [outline("ch1", 4)]});
        expect(told("ch1")).toEqual([a, b, a, c]);
        write(composeReorderItem(ctx(), {chapter: "ch1", beatId: a, before: null}));
        expect(items("ch1")).toEqual([b, c, a]);
        write(composeReorderItem(ctx(), {chapter: "ch1", beatId: a, before: b}));
        expect(told("ch1")).toEqual([a, b, c, a]);
    });
});

describe("挪到另一章", () => {
    test("本章的几次讲述一起挪，放在开头或末尾；别的章的不动", () => {
        const {w, ctx, write, told} = world();
        const a = w.change(chapter("ch1", 1), {...plan, told: [outline("ch1", 1), outline("ch1", 3), outline("ch3")]});
        const b = w.change(chapter("ch1", 2), {...plan, told: [outline("ch1", 2)]});
        const c = w.change(chapter("ch2", 1), {...plan, told: [outline("ch2")]});
        write(composeMoveItemToChapter(ctx(), {chapter: "ch1", beatId: a, to: "ch2", at: "start"}));
        expect([told("ch1"), told("ch2"), told("ch3")]).toEqual([[b], [a, a, c], [a]]);
        write(composeMoveItemToChapter(ctx(), {chapter: "ch1", beatId: b, to: "ch2", at: "end"}));
        expect(told("ch2")).toEqual([a, a, c, b]);
    });

    test("写进正文的不能挪、不能收起", () => {
        const {w, ctx} = world();
        w.texts.set("ch1", "早餐桌上，两个人都没说话。");
        const a = w.change(chapter("ch1"), {told: [{source: "chapter", chapter: "ch1", quote: "两个人都没说话"}]});
        expect(composeMoveItemToChapter(ctx(), {chapter: "ch1", beatId: a, to: "ch2", at: "start"})).toMatchObject({ok: false, code: "telling-written"});
        expect(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: a})).toMatchObject({ok: false, code: "telling-written"});
    });
});

describe("先收起", () => {
    test("只在这一章讲的变成设想、不再算数；有别的拍接着它时也收得起来", () => {
        const {w, ctx, write, told} = world();
        const xia = w.entry({type: "人物", parent: null, folder: "", order: 1, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {money: {type: "test.money", version: 1, enabled: true, fields: {存款: 19_800}}}}});
        const spend = w.change(chapter("ch1"), {...plan, patches: [{op: "add", at: {entry: xia, path: "money.存款"}, value: -10_000}], told: [outline("ch1")]});
        const after = w.change(chapter("ch2"), {...plan, causedBy: [{change: spend}], told: [outline("ch2")]});
        const savings = (): unknown => {
            const read = w.view().entry(xia, {kind: "chapter", chapter: "ch3", edge: "end"}, "planned");
            return read === null || typeof read === "string" ? null : read.namespaces["money"]!.fields["存款"]!.value;
        };
        expect(savings()).toBe(9_800);
        write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: spend}));
        expect(told("ch1")).toEqual([]);
        expect(savings()).toBe(19_800);
        expect(w.view().object({kind: "change", id: spend})).toMatchObject({certainty: "idea"});
        expect(told("ch2")).toEqual([after]);
    });

    test("改着数的也收得起来：数引的是细纲里那句话，话跟着讲述走了，数留下、记成作者给的", () => {
        const {w, ctx, write} = world();
        const money = w.entry({type: "人物", parent: null, folder: "", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {money: {type: MONEY.id, version: 1, enabled: true, fields: {存款: 40_000}}}}});
        const spend = (quote: string) => ({op: "add" as const, at: {entry: money, path: "money.存款"}, value: -10_000, basis: {kind: "quote" as const, quote}});
        const said = (id: string, quote: string): TellingDraft => ({...outline(id, 1), quote});
        const once = w.change(chapter("ch1", 1), {...plan, patches: [spend("给她一万")], told: [said("ch1", "给她一万零花钱")]});
        write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: once}));
        expect(w.view().object({kind: "change", id: once})).toMatchObject({certainty: "idea", told: [], patches: [{value: -10_000, basis: {kind: "author"}}]});

        const twice = w.change(chapter("ch2", 1), {...plan, patches: [spend("再给一万")], told: [said("ch2", "再给一万"), said("ch3", "上次再给一万的事")]});
        write(composeSetAsideItem(ctx(), {chapter: "ch2", beatId: twice}));
        expect(w.view().object({kind: "change", id: twice})).toMatchObject({patches: [{basis: {kind: "quote", quote: "再给一万"}}]});
    });

    test("别的章还讲着的只是这一章不讲，照样算数", () => {
        const {w, ctx, write, told} = world();
        const a = w.change(chapter("ch1"), {...plan, told: [outline("ch1"), outline("ch2")]});
        write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: a}));
        expect([told("ch1"), told("ch2")]).toEqual([[], [a]]);
        expect(w.view().object({kind: "change", id: a})).not.toMatchObject({certainty: "idea"});
    });
});

describe("重点", () => {
    /** 某一章里标着重点的拍，按讲述数：一拍标了两次也看得出来。 */
    const keys = (w: PlotWorld, id: string): string[] => chapterTellingsView(w.view(), id).filter((item) => isKeyTelling(item.telling)).map((item) => item.changeId);

    test("设与取消只动这一章的那一次讲述；同一拍在别的章不受影响；原来就是那样时不写", () => {
        const {w, ctx, write, told} = world();
        const a = w.change(chapter("ch1"), {...plan, told: [outline("ch1", 1), outline("ch1", 2), outline("ch2")]});
        write(composeSetItemKey(ctx(), {chapter: "ch1", beatId: a, on: true}));
        expect([keys(w, "ch1"), keys(w, "ch2")]).toEqual([[a], []]);
        expect(told("ch1")).toEqual([a, a]);
        expect(composeSetItemKey(ctx(), {chapter: "ch1", beatId: a, on: true})).toMatchObject({ok: true, puts: []});
        write(composeSetItemKey(ctx(), {chapter: "ch2", beatId: a, on: true}));
        write(composeSetItemKey(ctx(), {chapter: "ch1", beatId: a, on: false}));
        expect([keys(w, "ch1"), keys(w, "ch2")]).toEqual([[], [a]]);
        expect(composeSetItemKey(ctx(), {chapter: "ch3", beatId: a, on: true})).toMatchObject({ok: false, code: "not-found"});
    });

    test("换次序、挪章时跟着走；先收起时一起去掉", () => {
        const {w, ctx, write} = world();
        const a = w.change(chapter("ch1", 1), {...plan, told: [outline("ch1", 1), outline("ch2")]});
        const b = w.change(chapter("ch1", 2), {...plan, told: [outline("ch1", 2)]});
        write(composeSetItemKey(ctx(), {chapter: "ch1", beatId: a, on: true}));
        write(composeReorderItem(ctx(), {chapter: "ch1", beatId: a, before: null}));
        expect(keys(w, "ch1")).toEqual([a]);
        write(composeMoveItemToChapter(ctx(), {chapter: "ch1", beatId: a, to: "ch3", at: "start"}));
        expect([keys(w, "ch1"), keys(w, "ch2"), keys(w, "ch3")]).toEqual([[], [], [a]]);
        write(composeSetItemKey(ctx(), {chapter: "ch1", beatId: b, on: true}));
        write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: b}));
        expect(w.view().object({kind: "change", id: b})).toMatchObject({told: []});
    });

    test("不认识这种标志的旧版本：照常读、照常改字与挪章，标志原样留着，回到新版本还在", () => {
        const {w, ctx, write, told} = world();
        const a = w.change(chapter("ch1"), {...plan, text: "原来的字", told: [outline("ch1")]});
        write(composeSetItemKey(ctx(), {chapter: "ch1", beatId: a, on: true}));
        const now = w.world.options;
        const known = PLOT_MARKS.filter((declaration) => declaration.id !== MARK_IDS.key);
        w.world = w.world.withOptions({...now, marks: buildMarkRegistry(known.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})))});
        expect(told("ch1")).toEqual([a]);
        write(composeSetBeatText(ctx(), a, "旧版本改的字"));
        write(composeMoveItemToChapter(ctx(), {chapter: "ch1", beatId: a, to: "ch2", at: "end"}));
        w.world = w.world.withOptions({...w.world.options, marks: now.marks!});
        expect(w.view().object({kind: "change", id: a})).toMatchObject({text: "旧版本改的字"});
        expect(keys(w, "ch2")).toEqual([a]);
    });
});
