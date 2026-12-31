/**
 * 已有作品的开书契约（docs/specs/writing/book-opening.md 的“已有作品的契约”）接在真实的世界服务上：“一起开书”落盘写下的那份读得回来，
 * 在书籍信息里改的写回同一条底稿，没立过时现在就立。书由产品的新建段写，不手写条目。
 */

import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {ENTRIES_SECTION_ID, writeEntries} from "nbook/plugins/canon/backend/entries-section";
import type {CanonClient} from "nbook/plugins/canon/shared/contracts";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {createTestBookPageHost} from "nbook/plugins/projects/web/lab/book-page-host";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import PactPage from "./components/PactPage.vue";
import PactPreview from "./components/PactPreview.vue";
import {addRule, emptyDraft, writeField} from "./draft";
import {landing} from "./landing";
import type {LandingWords} from "./landing";
import {createPactModel} from "./pact";
import type {Pact, PactModel} from "./pact";
import {bookOpeningCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.book-opening": bookOpeningCatalogs});

let tmp: string;
const cleanup: Array<() => Promise<void> | void> = [];
beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-book-opening", "pact");
});
afterEach(async () => {
    for (const run of cleanup.splice(0).reverse()) await run();
    document.body.innerHTML = "";
    await rm(tmp, {recursive: true, force: true});
});

const wordsOf = (catalog: typeof zhCN, tone: string): LandingWords => ({
    notes: catalog.landing.notes, notesKind: catalog.landing.notesKind, ruleKind: catalog.landing.ruleKind, lead: catalog.landing.lead, opponent: catalog.landing.opponent,
    rule: (index) => catalog.landing.rule.replace("{{index}}", String(index)),
    line: (label, text) => catalog.landing.lines[label].replace("{{text}}", text),
    tone,
});

/** 走完“一起开书”的一本书：草稿经产品的落盘函数与新建段写进世界。 */
async function openedBook(catalog: typeof zhCN = zhCN): Promise<void> {
    const draft = emptyDraft();
    writeField(draft, "title", "雾港");
    writeField(draft, "premise", "守灯人等一封不会来的信。");
    writeField(draft, "hero", "陆停，想找回妹妹");
    writeField(draft, "stakes", "灯灭了，城就没了");
    addRule(draft, {name: "点灯", text: "灯只能由守灯人点", cost: "点一次忘一件事"}, "human");
    const root = join(tmp, "Book");
    await mkdir(join(root, ".nbook"), {recursive: true});
    const section = landing(draft, wordsOf(catalog, ["悬疑", "克制"].join(catalog.landing.join)), []).sections.find(({id}) => id === ENTRIES_SECTION_ID)!;
    await writeEntries({root, title: "雾港", options: section.options} as Parameters<typeof writeEntries>[0]);
}

interface Opened {
    readonly canon: CanonClient;
    readonly model: PactModel;
    readonly reports: string[];
    readonly pact: () => Pact;
}
async function openModel(locale: "zh-CN" | "en-US" = "zh-CN"): Promise<Opened> {
    const venue: CanonNodeWorld = await canonNodeWorld(tmp);
    cleanup.push(() => venue.close());
    const {canon} = await venue.window("w1");
    const reports: string[] = [];
    const model = createPactModel({canon, locale: () => locale, requestId: () => crypto.randomUUID(), title: (action) => action, report: (event, message) => reports.push(`${event} ${message}`)});
    cleanup.push(() => model.dispose());
    model.want();
    await vi.waitFor(() => expect(model.state.value.kind).not.toBe("loading"), {timeout: 10_000});
    return {canon, model, reports, pact: () => {
        const state = model.state.value;
        if (state.kind !== "ready") throw new Error(`契约没读到：${state.kind} ${reports.join("；")}`);
        return state.pact;
    }};
}
async function notesText(canon: CanonClient): Promise<string[]> {
    const read = await canon.call("entries", {kinds: ["底稿", "Notes"]});
    if (!read.ok) throw new Error(JSON.stringify(read.failure));
    const blocks = await canon.call("textBlocks", {id: read.value.items[0]!.id});
    if (!blocks.ok || blocks.value === null) throw new Error("读不到底稿");
    return blocks.value.blocks.map(({source}) => source);
}

describe("已有作品的开书契约", () => {
    it.each([["zh-CN", zhCN], ["en-US", enUS as typeof zhCN]] as const)("“一起开书”按 %s 写下的底稿与规矩原样读回来；改动沿用那种语言的前缀", async (_name, catalog) => {
        await openedBook(catalog);
        // 界面语言总是中文：英文建的书也认得。
        const {canon, model, pact} = await openModel();
        expect(pact()).toMatchObject({premise: "守灯人等一封不会来的信。", tone: ["悬疑", "克制"], hero: "陆停，想找回妹妹", foe: "", stakes: "灯灭了，城就没了", rules: [{name: "点灯", text: "灯只能由守灯人点", cost: "点一次忘一件事"}]});
        // 空着的一行插在它该在的位置。
        expect(await model.save("foe", "守钟会", "")).toBeNull();
        expect(await model.save("tone", ["悬疑"], ["悬疑", "克制"])).toBeNull();
        expect(pact()).toMatchObject({foe: "守钟会", tone: ["悬疑"]});
        const {tone, hero, foe, stakes} = catalog.landing.lines;
        expect(await notesText(canon)).toEqual([tone.replace("{{text}}", "悬疑"), hero.replace("{{text}}", "陆停，想找回妹妹"), foe.replace("{{text}}", "守钟会"), stakes.replace("{{text}}", "灯灭了，城就没了")]);
    });

    it("作者在设定里自己加的行读的时候略过、改契约时不动；清空一项就去掉那一行", async () => {
        await openedBook();
        const {canon, model, pact} = await openModel();
        const notes = await canon.call("entries", {kinds: ["底稿"]});
        const id = notes.ok ? notes.value.items[0]!.id : "";
        expect((await canon.call("editEntries", {input: {requestId: "own", by: {kind: "author"}, what: "edit", title: "自己记的", baseVersion: notes.ok ? notes.value.version : 0, ops: [{op: "addBlock", entry: id, source: "第三章之前别写到灯塔。"}]}})).ok).toBe(true);
        expect(await model.save("stakes", "", pact().stakes)).toBeNull();
        expect(await notesText(canon)).toEqual(["基调：悬疑、克制", "主角与所求：陆停，想找回妹妹", "第三章之前别写到灯塔。"]);
        expect(pact().stakes).toBe("");
    });

    it("别处改过同一处时不覆盖，眼前换成新的；别处改的是另一处时照样存上", async () => {
        await openedBook();
        const {canon, model, pact} = await openModel();
        const elsewhere = createPactModel({canon, locale: () => "zh-CN", requestId: () => crypto.randomUUID(), title: (action) => action, report: () => undefined});
        cleanup.push(() => elsewhere.dispose());
        const {hero, premise} = pact();
        expect(await elsewhere.save("hero", "周婆婆", hero)).toBeNull();
        expect(await model.save("hero", "陆停", hero)).toBe("conflict");
        expect(pact().hero).toBe("周婆婆");
        expect(await model.save("premise", "改过的一句话", premise)).toBeNull();
        expect(pact()).toMatchObject({hero: "周婆婆", premise: "改过的一句话"});
    });

    it("规矩能添、能改、能删；没起名字的给一个序号名", async () => {
        await openedBook();
        const {model, pact} = await openModel();
        expect(await model.addRule({name: "", text: "夜里不许说名字", cost: ""})).toBeNull();
        const added = pact().rules.find(({text}) => text === "夜里不许说名字")!;
        expect(added).toMatchObject({name: "规矩 2", cost: ""});
        expect(await model.saveRule({...added, name: "噤声", cost: "说了会被听见"}, added)).toBeNull();
        const changed = pact().rules.find(({id}) => id === added.id)!;
        expect(changed).toMatchObject({name: "噤声", text: "夜里不许说名字", cost: "说了会被听见"});
        expect(await model.removeRule(changed)).toBeNull();
        expect(pact().rules.map(({name}) => name)).toEqual(["点灯"]);
    });

    it("读不到世界时说没读到，不说没立过", async () => {
        const model = createPactModel({canon: null, locale: () => "zh-CN", requestId: () => "r", title: (action) => action, report: () => undefined});
        cleanup.push(() => model.dispose());
        model.want();
        await vi.waitFor(() => expect(model.state.value.kind).toBe("failed"));
    });
});

describe("开书契约的界面", () => {
    const find = <T extends HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
    const click = async (selector: string): Promise<void> => {
        find(selector)!.click();
        await flushPromises();
    };
    const type = async (selector: string, value: string): Promise<void> => {
        const field = find<HTMLInputElement>(`${selector}:is(input, textarea), ${selector} :is(input, textarea)`)!;
        field.value = value;
        field.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
    };
    const showPage = (model: PactModel) => {
        const host = createTestBookPageHost({title: "雾港"});
        const wrapper = mount(PactPage, {props: {model, host}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => wrapper.unmount());
        return {host, wrapper};
    };

    it("没立过：第一页上点“现在立契约”，一句话先取简介，进到契约页直接接着写；之后第一页写的是立好的内容", async () => {
        const {model, pact} = await openModel();
        const opened: string[] = [];
        const preview = mount(PactPreview, {props: {model, host: {title: {value: "雾港"} as never, description: {value: "守灯人的故事"} as never, open: () => opened.push("page")}}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanup.push(() => preview.unmount());
        await click("[data-pact-start]");
        await vi.waitFor(() => expect(opened).toEqual(["page"]));
        expect(pact()).toMatchObject({premise: "守灯人的故事", rules: []});

        const {host} = showPage(model);
        await flushPromises();
        await type("[data-pact-text]", "守灯人等一封不会来的信。");
        expect(host.pending.value?.label).toBe("一句话");
        await click("[data-pact-save]");
        await vi.waitFor(() => expect(pact().premise).toBe("守灯人等一封不会来的信。"));
        await vi.waitFor(() => expect(host.savedCount.value).toBe(1));
        expect(host.pending.value).toBeNull();
        expect(find("[data-pact-editing]")).toBeNull();
        expect(find("[data-pact-made]")!.textContent).toContain("守灯人等一封不会来的信。");
    });

    it("改了没保存就登记给窗口：放弃回到存着的样子；别处刚改过时说明原因，再存一次才换成自己写的", async () => {
        await openedBook();
        const {canon, model, pact} = await openModel();
        const {host} = showPage(model);
        await click("[data-pact-edit='hero']");
        expect(host.pending.value).toBeNull();
        await type("[data-pact-text]", "陆停");
        host.pending.value!.discard();
        await flushPromises();
        expect(find("[data-pact-edit='hero']")!.textContent).toContain("陆停，想找回妹妹");

        await click("[data-pact-edit='hero']");
        await type("[data-pact-text]", "陆停");
        const elsewhere = createPactModel({canon, locale: () => "zh-CN", requestId: () => crypto.randomUUID(), title: (action) => action, report: () => undefined});
        cleanup.push(() => elsewhere.dispose());
        expect(await elsewhere.save("hero", "周婆婆", "陆停，想找回妹妹")).toBeNull();
        await click("[data-pact-save]");
        await vi.waitFor(() => expect(find("[data-pact-editing] [role='alert']")).not.toBeNull());
        expect(pact().hero).toBe("周婆婆");
        await click("[data-pact-save]");
        await vi.waitFor(() => expect(pact().hero).toBe("陆停"));
    });

    it("只填基调不填题材时，题材写“未定”，第一个关键词不会顶成题材", async () => {
        await openedBook();
        const {model, pact} = await openModel();
        showPage(model);
        await click("[data-pact-edit='tone']");
        await type("[data-pact-genre]", "");
        await type("[data-pact-keywords]", "治愈，克制");
        await click("[data-pact-save]");
        await vi.waitFor(() => expect(pact().tone).toEqual(["未定", "治愈", "克制"]));
    });
});
