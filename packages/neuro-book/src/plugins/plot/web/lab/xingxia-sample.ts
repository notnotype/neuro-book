/**
 * “本章剧情”的定稿样本：《星瑕》第 87 章《雨夜钟楼与旧账本》，内容照写作景的设计稿写，用来与设计稿逐块对照。
 * 给的是剧情服务会给的读取结果，拍、伏笔与知情由产品自己的代码从它们算。
 */
import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {Decision, PluginRecord} from "@notnotype/nb-canon/schema";

import {xingxiaVolumes} from "nbook/plugins/canon/web/lab/xingxia-outline";
import type {PlotAuthorClient} from "nbook/plugins/plot/web/author";

import type {ChapterChange, ChapterPatch} from "../../core/author/chapter-changes";
import type {AuthorAttitude, AuthorGoal} from "../../core/author/goals";
import type {AuthorKnowing} from "../../core/author/knowing";
import type {AuthorLedgerNode, AuthorLedgerRow} from "../../core/author/ledger";
import type {Role} from "../../core/foreshadowing";
import {emptyCanvasPlacement} from "../../shared/beats";
import {EMPTY_CHAPTER_DRAFT} from "../../shared/chapter-draft";
import type {ChapterDraft, ChapterDraftInput, ChapterDraftMethod} from "../../shared/chapter-draft";
import {RECORD_IDS} from "../../shared/declarations";
import type {ChapterOutline, OutlineBeat, OutlineGroup} from "../../core/outline";
import type {InstructionSnapshot} from "../../shared/instructions";
import {sampleClient, toChange} from "./beat-sample";
import type {SampleBeat} from "./beat-sample";

export const XINGXIA_CHAPTER = "87";

export const PEOPLE: Readonly<Record<string, string>> = {xia: "星瑕", jin: "星瑾", hui: "彗"};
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
export const LEDGER: readonly AuthorLedgerRow[] = [
    row("f-bottle", "残破小瓶的星芒刻痕", [node("plant", "14", true), node("payoff", XINGXIA_CHAPTER, false, "需与瓶内银霜、母亲松脂封蜡并证父母当年亲赴钟楼。")], {lastMentioned: "14"}),
    row("f-pendulum", "停摆的钟楼铜摆", [node("plant", "31", true), node("echo", XINGXIA_CHAPTER, true, "小瓶滚落磕在铜摆底座，带出十一点五十九分的停摆质感。")], {lastMentioned: "84"}),
    row("f-page", "旧账本缺失的第 7 页", [node("plant", "52", true)], {lastMentioned: "69", silence: {chapters: 18, long: true}}),
    row("f-button", "当铺取件人的旧制银扣", [node("plant", "61", true)], {lastMentioned: "61", silence: {chapters: 26, long: true}}),
];

const DECISION: Decision = {id: "d-door", text: "谁锁了失踪当晚的后门", status: "pending", due: "85", options: [], by: {kind: "author"}} as unknown as Decision;

type Degree = "knows" | "suspects" | "misbelieves" | "none";
export const SECRETS: readonly {readonly id: string; readonly name: string; readonly reader: "knows" | "unaware"; readonly guarded?: true; readonly people: Readonly<Record<string, readonly [Degree, string?]>>}[] = [
    {id: "k-key", name: "旧账本封底藏着父母留下的钟楼密钥", reader: "unaware", people: {xia: ["knows"], jin: ["none"], hui: ["knows"]}},
    {id: "k-hair", name: "认知滤镜撤去后星瑕是银白长发", reader: "knows", guarded: true, people: {xia: ["knows"], jin: ["none"], hui: ["knows"]}},
    {id: "k-money", name: "三年前东区汇款的来路", reader: "knows", people: {xia: ["knows"], jin: ["misbelieves", "哥哥那几年只是在外面打工，不想回家"], hui: ["suspects"]}},
];

/** 三个人此刻的目标与态度；星瑕与星瑾的目标相撞。 */
const goal = (holder: string, name: string, 状态: "active" | "blocked", against: string | null = null): AuthorGoal => ({
    id: `g-${holder}`, holder, name, 状态, 轻重: "major", 层次: "want", 为什么: null, 基于: [], 冲突: [], 后继: null, 隐秘: null,
    conflicts: against === null ? [] : [{id: `g-${against}`, writtenOn: "both", holder: against}], last: {chapter: "84"}, quiet: 3, stalled: false,
});
const attitude = (object: string, 称呼: string, 态度: string, 关系: string | null = null): AuthorAttitude => ({object, 态度, notReduced: false, 起因: null, 称呼, 关系, 备注: null});
export const ABOUT: Readonly<Record<string, {readonly goals: readonly AuthorGoal[]; readonly attitudes: readonly AuthorAttitude[]}>> = {
    xia: {goals: [goal("xia", "拦住星瑾，别让她翻到最后一页", "active", "jin")], attitudes: [attitude("jin", "小瑾", "想护着她", "兄妹"), attitude("hui", "彗", "信得过")]},
    jin: {goals: [goal("jin", "弄清爸妈为什么来钟楼", "blocked", "xia")], attitudes: [attitude("xia", "哥", "起了疑心", "兄妹"), attitude("hui", "你", "戒备")]},
    hui: {goals: [goal("hui", "把两个人都带出钟楼", "active")], attitudes: [attitude("xia", "星瑕", "替她兜底"), attitude("jin", "妹妹", "好奇")]},
};
export const knowingOf = (person: string): readonly AuthorKnowing[] => SECRETS.map(({id, people}) => ({point: id, degree: people[person]?.[0] ?? "none", belief: people[person]?.[1] ?? null, how: null, from: null, origin: null}));

/** 每一拍改了设定里的什么。 */
const patch = (over: Partial<ChapterPatch>): ChapterPatch => ({entry: "xia", path: "panel.魔力", namespace: "panel", field: "魔力", label: "魔力", op: "set", element: null, elementName: null, before: null, after: null, degree: null, belief: null, ...over});
export const CHANGES: readonly ChapterChange[] = [
    {change: "x-filter", patches: [patch({before: 40, after: 12})]},
    {change: "x-bottle", patches: [patch({entry: "jin", path: "know.知情", namespace: "know", field: "知情", label: "知情", op: "listAdd", element: "k-key", degree: "suspects"})]},
];
/** 这一章的细纲：一场戏三拍，最后一拍没归场。 */
const member = (who: string) => ({who, label: null, as: null});
const TOWER = [{entry: "tower", text: null}] as unknown as OutlineGroup["places"];
const outlineBeat = (at: number, over: Partial<OutlineBeat> = {}): OutlineBeat => {
    const beat = BEATS[at]!;
    return {
        beat: beat.id, telling: `${beat.id}-t1`, text: beat.text, description: null, state: at < 2 ? "written" : "planned", idea: false, held: false, time: null, aside: false, told: 1, place: null,
        present: (beat.cast ?? []).map(member), mentioned: [], conditions: [], learns: [], reveals: [], seeds: [], patches: CHANGES.find((change) => change.change === beat.id)?.patches.filter((item) => item.namespace !== "know") ?? [], causes: [], notes: [], ...over,
    };
};
const outlineGroup = (over: Partial<OutlineGroup> & Pick<OutlineGroup, "key" | "beats">): OutlineGroup => ({
    kind: "loose", scene: null, title: null, continued: false, places: [], time: null, perspective: null, present: [], mentioned: [], knowing: [], notes: [], ...over,
});
export const OUTLINE: ChapterOutline = {
    chapter: XINGXIA_CHAPTER,
    join: {chapter: "86", last: {kind: "loose", title: null, places: [], present: [member("jin")], beat: "x-letter", text: "星瑾收到没有署名的信"}},
    groups: [
        outlineGroup({
            key: "scene:x-tower", kind: "scene", scene: "x-tower", title: "雨夜钟楼", places: TOWER, present: [member("xia"), member("jin")],
            knowing: [
                {point: "k-key", touched: true, secret: true, reader: "unaware", people: [{person: "xia", degree: "knows", belief: null}, {person: "jin", degree: "none", belief: null}]},
                {point: "k-hair", touched: false, secret: true, reader: "knows", people: [{person: "jin", degree: "none", belief: null}]},
            ],
            beats: [
                outlineBeat(0, {causes: [{beat: "x-letter", text: "星瑾收到没有署名的信", why: null, chapter: "86", told: "before"} as unknown as OutlineBeat["causes"][number]]}),
                outlineBeat(1),
                outlineBeat(2, {reveals: [{point: "k-key", mode: "hint"}], seeds: [{foreshadow: "f-bottle", role: "payoff", note: null}]}),
            ],
        }),
        outlineGroup({key: "beat:x-hui", present: [member("hui")], beats: [outlineBeat(3)]}),
    ],
    notes: [],
    unplaced: [],
};
/** 这一章的草稿：条目就是照它记下的。 */
export const DRAFT: ChapterDraft = {
    text: "雨夜，星瑾自己上了旧钟楼，翻出那本旧账本。星瑕赶过去拦，滤镜快撑不住了。\n小瓶滚下去，露出刻痕。\n彗出来解围，说缺的那一页在城南老当铺。",
    roles: ["advance", "climax"], target: 3000, sources: [],
};

/** 作者客户端：读取都答，写世界同 `sampleClient` 一律拒绝；草稿与写作指示留在内存里，能写能读回。 */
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
            chapterChanges: (input) => page(input.chapter === XINGXIA_CHAPTER ? CHANGES : []),
            chapterOutline: (input) => ({...stamp, withheld: [], withheldBeats: [], ...(input.chapter === XINGXIA_CHAPTER ? OUTLINE : {chapter: String(input.chapter), join: null, groups: [], notes: [], unplaced: []}), names: named([...Object.entries(PEOPLE), ["tower", "旧钟楼二层"], ...[...SECRETS, ...LEDGER].map((item) => [item.id, item.name] as const)])}),
            person: (input) => ({...stamp, person: input.person, secrets: knowingOf(String(input.person)), others: [], ...(ABOUT[String(input.person)] ?? {goals: [], attitudes: []})}),
            goals: () => ({...page(Object.entries(ABOUT).map(([holder, about]) => ({holder, ...about}))), names: named(Object.entries(PEOPLE))}),
        };
    });
    const drafts = new Map<string, ChapterDraft>([[XINGXIA_CHAPTER, DRAFT]]);
    const instructions = new Map<string, InstructionSnapshot>([[XINGXIA_CHAPTER, {chapter: XINGXIA_CHAPTER, version: "lab", readerChange: "账本缺的那一页写着谁的名字", avoid: ["父母的事先别说破"]}]]);
    const draft = (method: ChapterDraftMethod, input: ChapterDraftInput<ChapterDraftMethod>) => {
        const known = drafts.get(input.chapter);
        if (method === "read" || !("patch" in input)) return Promise.resolve({ok: true, value: {version: known === undefined ? null : "lab", draft: known ?? EMPTY_CHAPTER_DRAFT}});
        drafts.set(input.chapter, {...(known ?? EMPTY_CHAPTER_DRAFT), ...input.patch});
        return Promise.resolve({ok: true, value: {version: "lab"}});
    };
    return {...client, draft: draft as unknown as NonNullable<PlotAuthorClient["draft"]>, instructions: {
        get: (chapter) => Promise.resolve({ok: true, value: {snapshot: instructions.get(chapter) ?? null, dataVersion: "lab"}}),
        put: (chapter, snapshot) => {
            if (snapshot === null) instructions.delete(chapter);
            else instructions.set(chapter, snapshot);
            return Promise.resolve({ok: true, value: {dataVersion: "lab"}});
        },
    }, beforeWriting: (chapter) => Promise.resolve({ok: true, value: {version: 1, inputDigest: "lab", chapter, lines: [{line: MAIN_LINE, overdue: chapter === XINGXIA_CHAPTER ? [DECISION.id] : [], premiseChanged: [], guards: []}]}})};
}
