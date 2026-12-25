/** 开书的草稿、星璃与落盘（docs/specs/writing/book-opening.md）：从作者能看见的结果断言，远程与时钟用替身。 */

import {describe, expect, it} from "bun:test";
import {ref} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import type {TextPort} from "@notnotype/nb-ui/text-port";

import type {OpeningCreateInput} from "nbook/plugins/projects/shared/contracts";

import zhCN from "./locales/zh-CN.json";
import type {ComposeReply} from "./shared/contracts";
import type {Draft} from "./web/draft";
import {editPerson, emptyDraft, releaseField, takeOffer, writeField} from "./web/draft";
import {createOpening} from "./web/opening";
import type {OpeningHost} from "./web/opening";

const TEMPLATES = ["nbook.projects.blank", "nbook.projects.xianxia", "nbook.projects.fantasy", "nbook.projects.urban"].map((id) => ({id, group: "genre", title: id, summary: id, accent: {mood: ""}})) as never;

function lookup(key: string): string {
    const value = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], zhCN);
    if (typeof value !== "string") throw new Error(`没有这个文字键：${key}`);
    return value;
}
const text = {locale: ref("zh-CN"), t: (value: unknown) => {
    if (typeof value === "string") return value;
    const {key, params} = value as {readonly key: string; readonly params?: Record<string, unknown>};
    return lookup(key).replace(/\{\{(\w+)\}\}/gu, (_, name: string) => String(params?.[name] ?? ""));
}} as unknown as TextPort;

type Compose = (input: {readonly act: string; readonly say: string; readonly book: {readonly locked: readonly string[]}}) => Promise<unknown>;

function world(options: {readonly compose?: Compose; readonly inspire?: () => Promise<unknown>; readonly saved?: Draft | null} = {}) {
    const clock = new ManualClock();
    const saves: Array<Draft | null> = [];
    const opened: Array<string | null> = [];
    const opening = createOpening({
        remote: {
            available: async () => ({ok: true, value: {problem: options.compose === undefined && options.inspire === undefined ? "no-model" : null}}),
            compose: options.compose ?? (async () => ({ok: false, code: "no-model", detail: {}})),
            inspire: options.inspire ?? (async () => ({ok: false, code: "no-model", detail: {}})),
        } as unknown as OpeningHost["remote"],
        text,
        clock,
        saved: Promise.resolve(options.saved ?? null),
        save: (draft) => saves.push(draft),
        openModels: (provider) => opened.push(provider),
        report: () => undefined,
    });
    return {opening, clock, saves, opened};
}
const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
};
const reply = (value: Partial<ComposeReply>) => ({ok: true, value: {echo: "", question: null, ...value}});
const star = (opening: ReturnType<typeof createOpening>, id: string) => opening.stars(TEMPLATES).find((item) => item.id === id)!;

async function land(opening: ReturnType<typeof createOpening>): Promise<OpeningCreateInput> {
    let received: OpeningCreateInput | null = null;
    expect(await opening.land(TEMPLATES, async (input) => {
        received = input;
        return {ok: true, id: "book"};
    })).toBe("book");
    return received!;
}
const entriesOf = (input: OpeningCreateInput) => JSON.parse(String(input.sections![0]!.options!.entries)) as {readonly entries: ReadonlyArray<{readonly name: string; readonly kind: string; readonly replaces?: string}>; readonly relations: ReadonlyArray<{readonly from: number; readonly to: number; readonly label: string}>};

describe("没有模型", () => {
    it("四幕都有内容，落盘带着题材的模板、规矩、地点、人物与关系", async () => {
        const {opening} = world();
        await opening.refreshModel();
        expect(opening.model.value).toBe("missing");
        opening.choose(star(opening, "xianxia"));
        expect(opening.draft.act).toBe(1);
        for (const field of Object.values(opening.draft.fields)) expect(field.text).not.toBe("");
        opening.goTo(2);
        opening.goTo(3);
        const input = await land(opening);
        expect(input.template).toBe("nbook.projects.xianxia");
        const {entries, relations} = entriesOf(input);
        const {rules, places, people} = opening.draft;
        for (const item of [...rules, ...places, ...people]) expect(entries.map((entry) => entry.name)).toContain(item.name);
        expect(entries.find((entry) => entry.name === people[0]!.name)?.replaces).toBe("主角");
        expect(relations).toHaveLength(3);
    });

    it("没走到的幕不写进作品", async () => {
        const {opening} = world();
        await opening.refreshModel();
        opening.choose(star(opening, "wuxia"));
        const {entries} = entriesOf(await land(opening));
        expect(entries.some((entry) => entry.kind === zhCN.landing.ruleKind)).toBe(false);
    });

    it("空白手稿不替作者写任何东西；说的话落到还空着的格子", async () => {
        const {opening} = world();
        await opening.refreshModel();
        opening.startBlank();
        expect(Object.values(opening.draft.fields).every((field) => field.text === "")).toBe(true);
        opening.say("一座忘记名字的城");
        expect(opening.draft.fields.premise).toEqual({text: "一座忘记名字的城", by: "human", offer: null});
        opening.goTo(2);
        opening.say("钟响除名：每响一下就少一个名字");
        expect(opening.draft.rules.map(({name, text: words, by}) => ({name, words, by}))).toEqual([{name: "钟响除名", words: "每响一下就少一个名字", by: "human"}]);
    });

    it("移到没去过的地方长出本地的灵感星，同一片不长第二次", async () => {
        const {opening} = world();
        await opening.refreshModel();
        const before = opening.stars(TEMPLATES).length;
        opening.explore(1200, 0);
        const after = opening.stars(TEMPLATES).length;
        expect(after).toBeGreaterThan(before);
        opening.explore(1210, 10);
        expect(opening.stars(TEMPLATES)).toHaveLength(after);
    });
});

describe("手填", () => {
    it("只有书名也能成书；缺书名时拒绝并指到书名", async () => {
        const {opening} = world();
        opening.setMode("manual");
        expect(await opening.land(TEMPLATES, async () => ({ok: true, id: "never"}))).toBeNull();
        expect(opening.refusal.value?.field).toBe("title");
        writeField(opening.draft, "title", "雨钟");
        const input = await land(opening);
        expect(input).toEqual({title: "雨钟", description: "", template: null, sections: []});
    });

    it("主角与挡路的人成为两位人物", async () => {
        const {opening} = world();
        writeField(opening.draft, "title", "雨钟");
        writeField(opening.draft, "hero", "沈照 · 修钟人");
        writeField(opening.draft, "foe", "一场下不完的雨");
        const people = entriesOf(await land(opening)).entries.filter((entry) => entry.kind === "人物").map((entry) => entry.name);
        expect(people).toEqual(["沈照", zhCN.landing.opponent]);
    });
});

describe("星璃共创", () => {
    it("作者写过的格子不被盖掉，另一种写法摆在旁边；采用后算作者的，交还后可以再改", async () => {
        const calls: string[][] = [];
        let title = "雨钟";
        const {opening} = world({compose: async (input) => {
            calls.push([...input.book.locked]);
            return reply({echo: "记下了。", pact: {title, premise: "雨夜响的钟"}});
        }});
        await opening.refreshModel();
        opening.startBlank();
        writeField(opening.draft, "title", "听雨的人");
        opening.redraft();
        await settle();
        expect(calls).toEqual([["title"]]);
        expect(opening.draft.fields.title).toEqual({text: "听雨的人", by: "human", offer: "雨钟"});
        expect(opening.draft.fields.premise.text).toBe("雨夜响的钟");
        takeOffer(opening.draft, "title");
        expect(opening.draft.fields.title).toEqual({text: "雨钟", by: "human", offer: null});
        releaseField(opening.draft, "title");
        title = "钟声以北";
        opening.redraft();
        await settle();
        expect(opening.draft.fields.title.text).toBe("钟声以北");
    });

    it("改过的人物同样不被盖掉", async () => {
        const {opening} = world({compose: async ({act}) => reply(act === "cast" ? {people: [{name: "沈照", role: "修钟人", want: "找回妹妹", secret: ""}]} : {pact: {title: "雨钟"}})});
        await opening.refreshModel();
        opening.startBlank();
        opening.goTo(3);
        opening.redraft();
        await settle();
        const [person] = opening.draft.people;
        editPerson(opening.draft, person!.id, {role: "逃学的钟匠"});
        opening.redraft();
        await settle();
        expect(opening.draft.people[0]).toMatchObject({role: "逃学的钟匠", offer: {role: "修钟人"}});
    });

    it("换了幕，前一幕迟到的回答不再落进来", async () => {
        const pending = Promise.withResolvers<unknown>();
        const {opening} = world({compose: async ({act}) => (act === "pact" ? pending.promise : reply({rules: [{name: "钟响除名", text: "少一个名字", cost: ""}]}))});
        await opening.refreshModel();
        opening.choose(star(opening, "xianxia"));
        expect(opening.thinking.value).toBe(true);
        opening.goTo(2);
        await settle();
        const hero = opening.draft.fields.hero.text;
        expect(hero).not.toBe("");
        pending.resolve(reply({pact: {hero: "迟到的人"}}));
        await settle();
        expect(opening.draft.fields.hero.text).toBe(hero);
        expect(opening.draft.rules.map((rule) => rule.name)).toEqual(["钟响除名"]);
    });

    it("没答成：用内置种子补上、说得出原因；作者说的话不写进草稿也不标手定，再试一次时原样再说、只记一行", async () => {
        const asked: string[] = [];
        let broken = true;
        const {opening, opened} = world({compose: async ({say}) => {
            asked.push(say);
            return broken ? {ok: false, code: "model-failed", detail: {kind: "auth", retryable: false, provider: "deepseek"}} : reply({echo: "听见了。"});
        }});
        await opening.refreshModel();
        opening.choose(star(opening, "xianxia"));
        await settle();
        expect(opening.failed.value).toEqual({reason: "auth", say: "", provider: "deepseek"});
        expect(opening.draft.fields.hero.text).not.toBe("");
        const before = JSON.stringify(opening.draft.fields);
        opening.say("主角能不能是个老人？");
        await settle();
        expect(opening.failed.value).toEqual({reason: "auth", say: "主角能不能是个老人？", provider: "deepseek"});
        expect(JSON.stringify(opening.draft.fields)).toBe(before);
        expect(Object.values(opening.draft.fields).every((field) => field.by === "ai")).toBe(true);
        opening.openFailedProvider();
        expect(opened).toEqual(["deepseek"]);

        broken = false;
        opening.retry();
        await settle();
        expect(opening.failed.value).toBeNull();
        expect(opening.echo.value).toBe("听见了。");
        expect(asked).toEqual(["", "主角能不能是个老人？", "主角能不能是个老人？"]);
        expect(opening.draft.talk.filter((line) => line.who === "author").map((line) => line.text)).toEqual(["主角能不能是个老人？"]);
    });

    it("空白手稿里没答成：哪一格都还是空的；世界与人物也不多出一条", async () => {
        const {opening} = world({compose: async () => ({ok: false, code: "model-failed", detail: {kind: "weird", retryable: false, provider: null}})});
        await opening.refreshModel();
        opening.startBlank();
        for (const act of [1, 2, 3]) {
            opening.goTo(act);
            opening.say("帮我想一个");
            await settle();
            expect(opening.failed.value).toEqual({reason: "other", say: "帮我想一个", provider: null});
        }
        expect(Object.values(opening.draft.fields).map((field) => field.text)).toEqual(["", "", "", "", ""]);
        expect([...opening.draft.rules, ...opening.draft.places, ...opening.draft.people]).toEqual([]);
    });

    it("追问至多三个", async () => {
        const {opening} = world({compose: async () => reply({echo: "嗯。", question: "然后呢？"})});
        await opening.refreshModel();
        opening.startBlank();
        const asked: string[] = [];
        for (let turn = 0; turn < 5; turn += 1) {
            opening.say(`第 ${String(turn)} 句`);
            await settle();
            asked.push(opening.question.value);
        }
        expect(asked.filter((question) => question === "然后呢？")).toHaveLength(3);
    });
});

describe("草稿的保存", () => {
    it("改动停一会儿才存一份，下次打开从那里接着；成书后清掉", async () => {
        const first = world();
        await settle();
        first.opening.choose(star(first.opening, "xianxia"));
        await settle();
        expect(first.saves).toEqual([]);
        first.clock.advance(1000);
        expect(first.saves).toHaveLength(1);
        const second = world({saved: first.saves[0]!});
        await settle();
        expect(second.opening.draft.act).toBe(1);
        expect(second.opening.draft.fields.title.text).toBe(first.opening.draft.fields.title.text);
        await land(second.opening);
        expect(second.saves.at(-1)).toBeNull();
        second.opening.dispose();
        expect(second.saves.at(-1)).toBeNull();
    });

    it("重新开始：回到空的草稿，记录也清掉", async () => {
        const {opening, saves} = world();
        await settle();
        opening.choose(star(opening, "xianxia"));
        opening.startOver();
        expect(opening.draft).toEqual(emptyDraft());
        expect(saves.at(-1)).toBeNull();
    });

    it("落盘被拒：草稿还在，可以再试", async () => {
        const {opening} = world();
        writeField(opening.draft, "title", "雨钟");
        expect(await opening.land(TEMPLATES, async () => ({ok: false, field: "title", message: "同名作品已存在"}))).toBeNull();
        expect(opening.refusal.value).toEqual({field: "title", message: "同名作品已存在"});
        expect(opening.draft.fields.title.text).toBe("雨钟");
    });
});
