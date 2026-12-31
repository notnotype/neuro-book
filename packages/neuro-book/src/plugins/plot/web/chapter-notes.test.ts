/**
 * 行下两类提醒的贡献方（docs/specs/plot/author-ui.md 的“正文里的提醒”）：小字怎么写、在正文里找到哪一处、两类怎么共用一份读取。
 * 文字用真实的中文目录；读取层用一个能手动换结果的响应式状态代替，它自己的合并与重读在 canon 里测。
 */

import {describe, expect, test} from "bun:test";
import {computed, shallowRef} from "vue";


import type {CanonReads, ReadState} from "nbook/plugins/canon/shared/reads";
import {boundText} from "nbook/shared/use-plugin-text";

import type {ForeshadowNote, KnowingNote} from "../core/author/chapter-notes";
import zhCN from "../locales/zh-CN.json";
import type {AuthorOutputs} from "./author";
import {createChapterNoteProviders, foreshadowLine, knowingLine} from "./chapter-notes";

type Notes = AuthorOutputs["chapterNotes"];

const NAMES: Record<string, string> = {xia: "星瑕", jin: "星瑾", hui: "彗", ye: "夜莺", brother: "哥哥就是星瑕", card: "那张卡", tips: "彗的五条建议"};
const nameOf = (id: string): string => NAMES[id]!;
const lookup = (key: string): unknown => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], zhCN);
const text = boundText<typeof zhCN>({t: (ref) => {
    const {key, params} = ref as {readonly key: string; readonly params?: Record<string, unknown>};
    return String(lookup(key.replace(/^nbook\.plot[/:.]/u, ""))).replace(/\{\{(\w+)\}\}/gu, (_all, name: string) => String(params?.[name]));
}} as Parameters<typeof boundText>[0], "nbook.plot");

const anchor = (quote: string) => ({quote, context: null});
const knowing = (over: Partial<KnowingNote> = {}): KnowingNote => ({anchor: anchor("散开了"), point: "brother", degree: "unaware", people: ["jin"], belief: null, ...over});
const foreshadow = (over: Partial<ForeshadowNote> = {}): ForeshadowNote => ({anchor: anchor("压在蛋糕旁边的那张卡"), foreshadow: "card", role: "plant", dropped: false, next: null, planted: null, origin: {chapter: 2, quote: "压在蛋糕旁边的那张卡"}, payoff: null, summary: null, note: null, ...over});

describe("小字怎么写", () => {
    test("知情：一人、两人写全，再多写前两个加人数；信错了的写他以为的，去掉句末的句号", () => {
        const say = (over: Partial<KnowingNote>): string => knowingLine(knowing(over), 0, nameOf, text).text;
        expect(say({})).toBe("星瑾还不知道哥哥就是星瑕");
        expect(say({people: ["jin", "hui"], degree: "forgot"})).toBe("星瑾和彗忘了哥哥就是星瑕");
        expect(say({people: ["jin", "hui", "ye"]})).toBe("星瑾、彗等 3 人还不知道哥哥就是星瑕");
        expect(say({degree: "misbelieves", belief: "哥哥那几年不想回家。"})).toBe("星瑾以为哥哥那几年不想回家");
    });

    test("伏笔：回收在哪一章、哪一章埋的、放弃了的；原句看不出是哪条时才写名字", () => {
        const say = (over: Partial<ForeshadowNote>): string => foreshadowLine(foreshadow(over), 0, nameOf, text).text;
        expect(say({next: {role: "payoff", chapter: 3, written: false}})).toBe("埋下，第 3 章回收");
        expect(say({role: "payoff", planted: 1, foreshadow: "tips", anchor: anchor("第二条，好像也不太对")})).toBe("回收第 1 章埋下的五条建议");
        expect(say({dropped: true})).toBe("埋下，不打算回收");
        expect(say({})).toBe("埋下：那张卡");
        expect(say({role: "echo", planted: 1})).toBe("提到第 1 章埋下的那张卡");
    });
});

function setup(notes: Partial<Notes> = {}) {
    const answer = (over: Partial<Notes>): Notes => ({version: 1, inputDigest: "d", line: "main", names: Object.fromEntries(Object.entries(NAMES).map(([id, name]) => [id, {name}])) as unknown as Notes["names"], knowing: [], foreshadows: [], ...over});
    const state = shallowRef<ReadState<Notes>>({data: undefined, error: null, loading: true, stale: true});
    const asked: unknown[] = [];
    const reads = {useExternal: (_method: string, input: () => unknown) => {
        asked.push(input());
        return computed(() => state.value);
    }} as unknown as Pick<CanonReads, "useExternal">;
    const providers = createChapterNoteProviders({reads, client: {call: async () => ({ok: false, failure: {code: "unused"}})}, text, switchKnowing: async () => true, switchForeshadow: async () => true});
    const load = (over: Partial<Notes>): void => {
        state.value = {data: answer(over), error: null, loading: false, stale: false};
    };
    return {providers, asked, state, load, first: () => load(notes)};
}

const ADDRESS = "project://manuscripts.binder/00002-用钱说话.md";
const flush = async (): Promise<void> => {
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

describe("在正文里找原句", () => {
    test("两类共用一份读取；读到才算打开，原句在哪一段就标哪一段", async () => {
        const {providers, asked, first} = setup({knowing: [knowing()], foreshadows: [foreshadow()]});
        const {signal} = new AbortController();
        const opened = Promise.all([providers.knowing.open!({binding: "a", address: ADDRESS}, signal), providers.foreshadow.open!({binding: "a", address: ADDRESS}, signal)]);
        await flush();
        first();
        expect(await opened).toEqual([{ok: true, value: {status: "ready"}}, {ok: true, value: {status: "ready"}}]);
        expect(asked).toEqual([{chapter: "2"}]);
        const blocks = [{key: "0", text: "镜子晃了晃，散开了。"}, {key: "1", text: "她看着压在蛋糕旁边的那张卡。"}];
        const hits = await providers.knowing.scan({binding: "a", address: ADDRESS, blocks}, signal);
        expect(hits).toMatchObject({ok: true, value: [{block: "0", from: 6, to: 9, tone: "caution", note: {text: "星瑾还不知道哥哥就是星瑕"}, topics: ["nbook.plot/knowing:jin:brother"]}]});
        expect(await providers.foreshadow.scan({binding: "a", address: ADDRESS, blocks}, signal)).toMatchObject({ok: true, value: [{block: "1", from: 3, to: 13, tone: "quiet", note: {text: "埋下：那张卡", short: "埋下"}}]});
    });

    test("同样的话有几处时，只标前后的字对得上的那一处", async () => {
        const {providers, first} = setup({foreshadows: [foreshadow({anchor: {quote: "电话响了", context: {before: "她听着，", after: "又停。"}}})]});
        const {signal} = new AbortController();
        const opened = providers.foreshadow.open!({binding: "a", address: ADDRESS}, signal);
        await flush();
        first();
        await opened;
        expect(await providers.foreshadow.scan({binding: "a", address: ADDRESS, blocks: [{key: "0", text: "电话响了，没人接。"}, {key: "1", text: "她听着，电话响了又停。"}]}, signal)).toMatchObject({value: [{block: "1", from: 4}]});
    });

    test("重读回来一样就不叫重标，不一样才叫；重读失败时留着上一次的", async () => {
        const {providers, state, load, first} = setup({knowing: [knowing()]});
        const {signal} = new AbortController();
        let calls = 0;
        providers.knowing.onDidInvalidate!(() => (calls += 1));
        const opened = providers.knowing.open!({binding: "a", address: ADDRESS}, signal);
        await flush();
        first();
        await opened;
        load({version: 2, knowing: [knowing()]});
        await flush();
        expect(calls).toBe(0);
        state.value = {...state.value, error: {code: "disconnected"}};
        await flush();
        expect(calls).toBe(0);
        load({version: 3, knowing: []});
        await flush();
        expect(calls).toBe(1);
        expect(await providers.knowing.scan({binding: "a", address: ADDRESS, blocks: [{key: "0", text: "散开了"}]}, signal)).toEqual({ok: true, value: []});
    });

    test("读不到时算失败；不是章节的文件不读", async () => {
        const {providers, asked, state} = setup();
        const {signal} = new AbortController();
        expect(await providers.knowing.open!({binding: "n", address: "project://notes/a.md"}, signal)).toEqual({ok: true, value: {status: "ready"}});
        expect(asked).toEqual([]);
        const opened = providers.knowing.open!({binding: "a", address: ADDRESS}, signal);
        await flush();
        state.value = {data: undefined, error: {code: "no-project"}, loading: false, stale: true};
        expect(await opened).toEqual({ok: false, code: "no-project"});
    });

    test("最后一个分屏关掉才放开读取，再打开重新读", async () => {
        const {providers, asked, first} = setup();
        first();
        const [left, right] = [new AbortController(), new AbortController()];
        await providers.knowing.open!({binding: "a", address: ADDRESS}, left.signal);
        await providers.knowing.open!({binding: "b", address: ADDRESS}, right.signal);
        left.abort();
        const third = new AbortController();
        await providers.knowing.open!({binding: "c", address: ADDRESS}, third.signal);
        expect(asked).toHaveLength(1);
        right.abort();
        third.abort();
        await providers.knowing.open!({binding: "d", address: ADDRESS}, new AbortController().signal);
        expect(asked).toHaveLength(2);
    });
});
