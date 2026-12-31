/**
 * 停在标记上出小卡片的时机（docs/specs/workbench/prose-marks.md 的“小卡片”）：真实的 Tiptap 编辑器与标记，指针事件的目标由用例给
 * （happy-dom 没有布局），时钟由用例推进。
 */

import {Editor} from "@tiptap/core";
import {afterEach, expect, it} from "vitest";

import {defaultChipEnv} from "@notnotype/nb-markdown/chip";
import {createMarkdownEditorExtensions} from "@notnotype/nb-markdown/editor";
import {codecFor, defaultMarkdownLanguage} from "@notnotype/nb-markdown/language";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {AnnotationCard, AnnotationProvider, AnnotationResult, AnnotationTarget} from "../../contracts";
import type {ActiveAnnotation} from "./catalog";
import {CARD_DELAY_MS, CARD_GRACE_MS, CARD_TIMEOUT_MS, HoverCard, NOTE_CARD_DELAY_MS} from "./hover-card";
import {MarkdownAnnotations, paintAnnotations} from "./paint";
import type {PaintedNote} from "./paint";

const language = defaultMarkdownLanguage();
const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

const cardFor = (title: string): AnnotationResult<AnnotationCard> => ({ok: true, value: {items: [{title, tone: "person", rows: []}]}});

/** 正文里的“星瑕”“星瑾”都标上；`星瑕` 的“瑕”带注音，画成两片。 */
function open(describe: AnnotationProvider["describe"], noted: ReadonlySet<string> = new Set()) {
    const host = document.createElement("div");
    document.body.append(host);
    const editor = new Editor({element: host, extensions: [...createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => null, assets: null, chips: defaultChipEnv}, commentMarkerLabel: null}), MarkdownAnnotations]});
    editor.commands.setContent(codecFor(editor.schema, language).read("星<ruby>瑕<rt>xiá</rt></ruby>看着星瑾。\n").doc.toJSON());
    const provider: AnnotationProvider = {scan: async () => ({ok: true, value: []}), ...(describe === undefined ? {} : {describe})};
    const kind: ActiveAnnotation = {id: "test.names", declaration: {title: "名字", channel: "name", setting: "test/on", order: 1, sample: {text: "样", tone: "person"}}, setting: {} as ActiveAnnotation["setting"], provider: () => provider};
    paintAnnotations(editor, kind.id, {channel: "name", warning: false}, [{pos: 0, hits: [{from: 0, to: 2, tone: "person", detail: "xia"}, {from: 4, to: 6, tone: "person", detail: "jin"}]}]);
    // 行下的一条小字；真的由 `AnnotationNoteLayer` 画。
    const small = document.createElement("button");
    const note: PaintedNote = {kind: kind.id, tone: "caution", from: 5, to: 7, detail: "jin", note: {text: "星瑾还不知道", topics: []}};
    const clock = new ManualClock();
    const problems: string[] = [];
    let kinds: ReadonlyArray<ActiveAnnotation> = [kind];
    let onTheWay = false;
    const hover = new HoverCard({clock, report: (_kind, code) => problems.push(code), kinds: () => kinds, onTheWay: () => onTheWay, noteAt: (node) => (node === small ? note : null), noted: () => noted});
    hover.attach(editor, "甲", "project://a.md");
    cleanups.push(() => {
        hover.detach();
        editor.destroy();
        host.remove();
    });
    let x = 0;
    const over = (target: Element, init: PointerEventInit = {}): void => {
        x += 10;
        const event = new PointerEvent("pointermove", {clientX: x, clientY: 10, pointerType: "mouse", ...init});
        Object.defineProperty(event, "target", {value: target});
        hover.move(event);
    };
    const mark = (text: string): Element => [...host.querySelectorAll(".nb-mark-name")].find((item) => item.textContent === text)!;
    return {small, note, editor, host, hover, clock, problems, over, mark, plain: host.querySelector("p")!, setKinds: (next: typeof kinds) => (kinds = next), setOnTheWay: (next: boolean) => (onTheWay = next)};
}

const ready = (hover: HoverCard, title: string) => waitUntil(`${title} 的卡片出来`, () => {
    const card = hover.shown.value?.card;
    return card?.items[0]?.title === title ? true : null;
});

it("停够半秒才问，问的是整个名字；半路移开就不问", async () => {
    const asked: AnnotationTarget[] = [];
    const {hover, clock, over, mark, plain} = open(async (target) => {
        asked.push(target);
        return cardFor("星瑕");
    });
    over(mark("星"));
    clock.advance(CARD_DELAY_MS - 1);
    over(plain);
    clock.advance(CARD_DELAY_MS);
    expect(asked).toEqual([]);
    over(mark("星"));
    clock.advance(CARD_DELAY_MS / 2);
    // 在同一个名字里挪动、挪到它的读音上，都不重新计时。
    over(mark("瑕").closest("ruby")!.querySelector("rt")!);
    clock.advance(CARD_DELAY_MS / 2);
    expect(asked).toEqual([{binding: "甲", address: "project://a.md", text: "星瑕", detail: "xia"}]);
    await ready(hover, "星瑕");
});

it("读得慢先出骨架，读到换成内容；没读到能再试；一直没回来算没读到", async () => {
    const replies: Array<(result: AnnotationResult<AnnotationCard>) => void> = [];
    const {hover, clock, over, mark, problems} = open(() => new Promise((resolve) => replies.push(resolve)));
    over(mark("星"));
    clock.advance(CARD_DELAY_MS);
    expect(hover.shown.value).toBeNull();
    clock.advance(CARD_GRACE_MS);
    expect(hover.shown.value?.state).toBe("loading");
    replies[0]!({ok: false, code: "busy"});
    await waitUntil("写没读到", () => (hover.shown.value?.state === "failed" ? true : null));
    hover.retry();
    replies[1]!(cardFor("星瑕"));
    await ready(hover, "星瑕");
    hover.retry();
    clock.advance(CARD_TIMEOUT_MS);
    expect(hover.shown.value?.state).toBe("failed");
    expect(problems).toEqual(["busy", "card-timeout"]);
});

it("移开稍等再收，进了卡片不收；去卡片的路上多等一会儿", async () => {
    const {hover, clock, over, mark, plain, setOnTheWay} = open(async () => cardFor("星瑕"));
    over(mark("星"));
    clock.advance(CARD_DELAY_MS);
    await ready(hover, "星瑕");
    over(plain);
    clock.advance(100);
    hover.stay();
    clock.advance(1000);
    expect(hover.shown.value).not.toBeNull();
    setOnTheWay(true);
    hover.leave();
    clock.advance(200);
    expect(hover.shown.value).not.toBeNull();
    setOnTheWay(false);
    hover.leave();
    clock.advance(200);
    expect(hover.shown.value).toBeNull();
});

it("一打字当场收，指针不动就不再出；动了重新计时", async () => {
    let asked = 0;
    const {hover, clock, over, mark} = open(async () => {
        asked += 1;
        return cardFor("星瑕");
    });
    over(mark("星"));
    clock.advance(CARD_DELAY_MS);
    await ready(hover, "星瑕");
    hover.mute();
    expect(hover.shown.value).toBeNull();
    over(mark("星"), {clientX: 11});
    clock.advance(CARD_DELAY_MS * 2);
    expect(asked).toBe(1);
    over(mark("星"), {clientX: 200});
    clock.advance(CARD_DELAY_MS);
    await ready(hover, "星瑕");
    expect(asked).toBe(2);
});

it("卡片出着时选上了字就收，不和选中菜单叠着；只挪光标不收", async () => {
    const {editor, hover, clock, over, mark} = open(async () => cardFor("星瑕"));
    over(mark("星"));
    clock.advance(CARD_DELAY_MS);
    await ready(hover, "星瑕");
    editor.commands.setTextSelection(2);
    hover.changed(false);
    expect(hover.shown.value).not.toBeNull();
    editor.commands.setTextSelection({from: 1, to: 3});
    hover.changed(false);
    expect(hover.shown.value).toBeNull();
});

it("迟到的内容不顶替现在这一处", async () => {
    const replies = new Map<string, (result: AnnotationResult<AnnotationCard>) => void>();
    const {hover, clock, over, mark} = open(({detail}) => new Promise((resolve) => replies.set(detail, resolve)));
    over(mark("星"));
    clock.advance(CARD_DELAY_MS);
    over(mark("星瑾"));
    clock.advance(CARD_DELAY_MS);
    replies.get("jin")!(cardFor("星瑾"));
    await ready(hover, "星瑾");
    replies.get("xia")!(cardFor("星瑕"));
    // 迟到的那条要走完它自己的几层 Promise。
    await new Promise((resolve) => setImmediate(resolve));
    expect(hover.shown.value?.card?.items[0]?.title).toBe("星瑾");
});

it("按着鼠标选字、选着字、触屏、不给 describe、半秒里被停用：都不出", async () => {
    const asked: string[] = [];
    const {editor, hover, clock, over, mark, plain, setKinds} = open(async ({detail}) => {
        asked.push(detail);
        return cardFor("星瑕");
    });
    over(mark("星"), {buttons: 1});
    clock.advance(CARD_DELAY_MS);
    over(mark("星"), {pointerType: "touch"});
    clock.advance(CARD_DELAY_MS);
    editor.commands.setTextSelection({from: 1, to: 3});
    over(mark("星瑾"));
    clock.advance(CARD_DELAY_MS);
    editor.commands.setTextSelection(1);
    over(plain);
    over(mark("星"));
    setKinds([]);
    clock.advance(CARD_DELAY_MS);
    expect(asked).toEqual([]);
    expect(hover.shown.value).toBeNull();

    const silent = open(undefined);
    silent.over(silent.mark("星"));
    silent.clock.advance(CARD_DELAY_MS + CARD_GRACE_MS);
    expect(silent.hover.shown.value).toBeNull();
});

it("不合格的内容与抛错都写没读到，各记一条诊断", async () => {
    const replies: Array<() => Promise<AnnotationResult<AnnotationCard>>> = [async () => ({ok: true, value: {items: []}}), async () => {
        throw new Error("坏了");
    }];
    const {hover, clock, over, mark, problems} = open(() => replies.shift()!());
    over(mark("星"));
    clock.advance(CARD_DELAY_MS);
    await waitUntil("第一次没读到", () => (problems.length === 1 && hover.shown.value?.state === "failed" ? true : null));
    hover.retry();
    await waitUntil("第二次没读到", () => (problems.length === 2 && hover.shown.value?.state === "failed" ? true : null));
    expect(problems).toEqual(["bad-card", "threw"]);
});

it("停在行下的小字上短一些就出；点一下当场出；选着字时都不出", async () => {
    const asked: AnnotationTarget[] = [];
    const {editor, hover, clock, over, small, note} = open(async (target) => {
        asked.push(target);
        return cardFor("那件事");
    });
    over(small);
    clock.advance(NOTE_CARD_DELAY_MS - 1);
    expect(asked).toEqual([]);
    clock.advance(1);
    await ready(hover, "那件事");
    expect(asked).toMatchObject([{text: "星瑾", detail: "jin"}]);
    hover.close();
    hover.pick(note);
    await ready(hover, "那件事");
    expect(asked).toHaveLength(2);
    hover.close();
    editor.commands.setTextSelection({from: 1, to: 3});
    hover.pick(note);
    expect(hover.shown.value).toBeNull();
    expect(asked).toHaveLength(2);
});

it("行下的小字正写着的那件事，名字的卡片不再写；从小字自己打开的照写", async () => {
    const rows = [{label: "误以为", text: "哥哥不想回家", topic: "这件事"}, {label: "不知道", text: "另一件", topic: "别的事"}, {label: "状态", text: "生气"}];
    const {hover, clock, over, mark, note} = open(async () => ({ok: true, value: {items: [{title: "星瑾", tone: "person", rows}]}}), new Set(["这件事"]));
    over(mark("星瑾"));
    clock.advance(CARD_DELAY_MS);
    await ready(hover, "星瑾");
    expect(hover.shown.value!.card!.items[0]!.rows.map(({label}) => label)).toEqual(["不知道", "状态"]);
    hover.close();
    hover.pick(note);
    await ready(hover, "星瑾");
    expect(hover.shown.value!.card!.items[0]!.rows).toHaveLength(3);
});
