/**
 * “本章剧情”的定稿样本：《星瑕》第 87 章《雨夜钟楼与旧账本》，内容照写作景的设计稿写，用来与设计稿逐块对照。
 * 给的是剧情服务会给的读取结果，拍、伏笔与知情由产品自己的代码从它们算。
 */
import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {Decision, PluginRecord} from "@notnotype/nb-canon/schema";

import {xingxiaVolumes} from "nbook/plugins/canon/web/lab/xingxia-outline";
import type {PlotAuthorClient} from "nbook/plugins/plot/web/author";

import type {AuthorLedgerNode, AuthorLedgerRow} from "../../core/author/ledger";
import type {Role} from "../../core/foreshadowing";
import {emptyCanvasPlacement} from "../../shared/beats";
import {RECORD_IDS} from "../../shared/declarations";
import {sampleClient, toChange} from "./beat-sample";
import type {SampleBeat} from "./beat-sample";

export const XINGXIA_CHAPTER = "87";

const PEOPLE: Readonly<Record<string, string>> = {xia: "星瑕", jin: "星瑾", hui: "彗"};
const told = (order: number, pov: string, quote?: string): SampleBeat["told"] => [{chapter: XINGXIA_CHAPTER, order, pov, ...(quote === undefined ? {} : {quote})}];
const BEATS: readonly SampleBeat[] = [
    {id: "x-box", at: "a0", text: "星瑾暴雨夜独闯旧钟楼，在二层樟木箱翻出旧账本", scene: "x-tower", cast: ["xia", "jin"], flags: ["booked"], told: told(1, "p-xia", "箱盖掀开时，灰里躺着一本账。")},
    {id: "x-filter", at: "a1", text: "星瑕赶到阻拦，滤镜因魔力透支短暂泛起水面波纹", scene: "x-tower", causes: [["x-box"]], cast: ["xia", "jin"], flags: ["booked"], told: told(2, "p-xia", "空气像被风吹皱的水。")},
    {id: "x-bottle", at: "a2", text: "残破小瓶滑落石阶，显露出星芒刻痕与母亲松脂封蜡", scene: "x-tower", causes: [["x-filter"]], cast: ["xia", "jin"], told: told(3, "p-xia")},
    {id: "x-hui", at: "a3", text: "彗自顶梁现身解围，抛出缺失第 7 页在城南老当铺的线索", scene: "x-tower", causes: [["x-bottle"]], cast: ["hui"], told: told(4, "p-hui")},
];

const record = (kind: string, id: string, data: PluginRecord["data"]): PluginRecord => ({id, kind, version: 1, data});
const RECORDS: Readonly<Record<string, readonly PluginRecord[]>> = {
    [RECORD_IDS.beatScene]: [record(RECORD_IDS.beatScene, "x-tower", {title: "雨夜钟楼", place: {entry: "tower"}})],
    [RECORD_IDS.perspective]: [["p-xia", "星瑕", "indigo", "xia"], ["p-jin", "星瑾", "ochre", "jin"], ["p-hui", "彗", "teal", "hui"]].map(([id, name, color, entry], at) => record(RECORD_IDS.perspective, id!, {name: name!, color: color!, order: at + 1, link: {kind: "person", entry: entry!}})),
};

const node = (role: Role, chapter: string, written: boolean, note: string | null = null): AuthorLedgerNode => ({role, chapter, written, note, ownerKind: "entry", ownerId: "x", tellingId: `${role}-${chapter}`, markIndex: 0, source: "node", editableTarget: {} as AuthorLedgerNode["editableTarget"]});
const row = (id: string, name: string, nodes: readonly AuthorLedgerNode[], over: Partial<AuthorLedgerRow> = {}): AuthorLedgerRow => ({id, name, kind: null, importance: null, stage: "planted", dropped: false, answer: null, objects: [], related: [], interval: null, lastMentioned: null, silence: null, next: null, unplanned: false, nodes, ...over});
const LEDGER: readonly AuthorLedgerRow[] = [
    row("f-bottle", "残破小瓶的星芒刻痕", [node("plant", "14", true), node("payoff", XINGXIA_CHAPTER, false, "需与瓶内银霜、母亲松脂封蜡并证父母当年亲赴钟楼。")], {lastMentioned: "14"}),
    row("f-pendulum", "停摆的钟楼铜摆", [node("plant", "31", true), node("echo", XINGXIA_CHAPTER, true, "小瓶滚落磕在铜摆底座，带出十一点五十九分的停摆质感。")], {lastMentioned: "84"}),
    row("f-page", "旧账本缺失的第 7 页", [node("plant", "52", true)], {lastMentioned: "69", silence: {chapters: 18, long: true}}),
    row("f-button", "当铺取件人的旧制银扣", [node("plant", "61", true)], {lastMentioned: "61", silence: {chapters: 26, long: true}}),
];

const DECISION: Decision = {id: "d-door", text: "谁锁了失踪当晚的后门", status: "pending", due: "85", options: [], by: {kind: "author"}} as unknown as Decision;

type Degree = "knows" | "suspects" | "misbelieves" | "none";
const SECRETS: readonly {readonly id: string; readonly name: string; readonly reader: "knows" | "unaware"; readonly guarded?: true; readonly people: Readonly<Record<string, readonly [Degree, string?]>>}[] = [
    {id: "k-key", name: "旧账本封底藏着父母留下的钟楼密钥", reader: "unaware", people: {xia: ["knows"], jin: ["none"], hui: ["knows"]}},
    {id: "k-hair", name: "认知滤镜撤去后星瑕是银白长发", reader: "knows", guarded: true, people: {xia: ["knows"], jin: ["none"], hui: ["knows"]}},
    {id: "k-money", name: "三年前东区汇款的来路", reader: "knows", people: {xia: ["knows"], jin: ["misbelieves", "哥哥那几年只是在外面打工，不想回家"], hui: ["suspects"]}},
];

/** 作者客户端：读取都答，写入同 `sampleClient` 一律拒绝。 */
export function xingxiaClient(): PlotAuthorClient {
    const changes = BEATS.map(toChange);
    const client = sampleClient("sample", (_, stamp) => {
        const page = (items: readonly unknown[]) => ({...stamp, items});
        const named = (rows: Iterable<readonly [string, string]>) => Object.fromEntries([...rows].map(([id, name]) => [id, {name}]));
        return {
            lines: () => ({...stamp, lines: []}),
            chapters: () => ({
                ...page(xingxiaVolumes.flatMap((volume) => volume.chapters.map(({chapter, index, title}) => ({id: chapter, index, title: title ?? "", lines: []})))),
                groups: xingxiaVolumes.map(({title, chapters}) => ({kind: "group", title, children: chapters.map(({chapter}) => ({kind: "chapter", id: chapter}))})),
            }),
            changes: () => page(changes.map((change) => ({change, written: change.told.some((telling) => telling.source === "chapter")}))),
            tellings: () => page(changes.flatMap((change) => change.told.map((telling) => ({
                telling,
                owner: {kind: "change", id: change.id},
                path: "told",
                located: telling.source === "chapter" ? {kind: "found", occurrence: {chapter: XINGXIA_CHAPTER, paragraph: telling.order, offset: 0}, count: 1} : {kind: "elsewhere"},
                class: "main",
            })))),
            records: (input) => page((RECORDS[String(input.kind)] ?? []).map((item) => ({record: item}))),
            decisions: () => page([{decision: DECISION}]),
            entries: () => page([...Object.entries(PEOPLE).map(([id, name]) => ({id, name, kind: "人物", aliases: []})), {id: "tower", name: "旧钟楼二层", kind: "地点", aliases: []}]),
            ledger: () => ({...page(LEDGER), names: named(LEDGER.map((item) => [item.id, item.name]))}),
            secrets: (input) => ({
                ...page(SECRETS.map((item) => ({
                    point: item.id, secrecy: "secret", subject: null,
                    people: Object.fromEntries(Object.entries(item.people).map(([id, [degree, belief]]) => [id, {degree, belief: belief ?? null}])),
                    others: [], othersTotal: 0, reader: {degree: item.reader, suspects: null, knows: null}, reveals: [], decisions: [], guards: item.guarded === true ? [{id: "d-guard"}] : [], plansMore: 0,
                }))),
                counts: {all: SECRETS.length, readerOnly: 0, readerUnaware: 1, noPlan: 0},
                candidates: Object.keys(PEOPLE), main: Object.keys(PEOPLE), people: Array.isArray(input.people) ? input.people as string[] : Object.keys(PEOPLE),
                names: named([...Object.entries(PEOPLE), ...SECRETS.map((item) => [item.id, item.name] as const)]),
            }),
            getPlacement: () => ({placement: emptyCanvasPlacement()}),
        };
    });
    return {...client, beforeWriting: (chapter) => Promise.resolve({ok: true, value: {version: 1, inputDigest: "lab", chapter, lines: [{line: MAIN_LINE, overdue: chapter === XINGXIA_CHAPTER ? [DECISION.id] : [], premiseChanged: [], guards: []}]}})};
}
