/**
 * 星瑕样本的剧情数据（`xingxia.ts` 的 `plot`，w00039 t31 第二批，docs/specs/plot/author-ui.md 的验收用）：在设定样本的十一次写入
 * 之后，用产品的剧情声明再发布几次作者写入。揭示与伏笔节点挂在现有正文的真实段落上，所以读者的程度与“从哪一段起”是正文算出来的：
 *
 * - 五个秘密：“哥哥就是星瑕”（第 1 章第 8 段明说）、“星瑕做过魔法少女”（第 1 章第 13 段明说）、“那几年哥哥是被软禁”（第 2 章
 *   第 10 段暗示，挂着一条第 3 章到期的决策）、“软禁处留着的是魔偶”（读者不知道、没打算怎么揭）四个保密，“父母没有死”绝密、第 3 章
 *   有揭示计划；
 * - 知情行：初值里知道、忘了（星瑾六岁时见过变身）、怀疑；第 2 章星瑾信错了；彗在前史的逃脱里在场推出；
 * - 伏笔六个：很久没提（参考间隔 1 章）、呼应中、已回收、未埋带计划、已放弃、刚埋下；
 * - 三个人的目标与态度：含隐秘、冲突、达成，第 2 章星瑾的目标受挫（动过）；
 * - 两条待定决策，一条第 3 章到期；
 * - 一条已写的回溯分叉：星瑕把第 2 章那个晚上倒回去（切口是变回哥哥的样子，触发处是星瑾那句话），子线的第 3 章她先说了那几年的事，
 *   所以子线上星瑾知道“那几年哥哥是被软禁”，主线上她信错了。
 *
 * 样本自带的剧情线条目（“做个好哥哥”等四条）原样留着。已有的几条剧情变更补记谁在场（经历要它），工资那条不补，留一条没记谁在场的。
 */

import type {Mark, StoryChangeDraft, TellingDraft, WriteRequest} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";

import {REL_COMPONENT} from "../../plugins/canon/shared/components";
import {COMPONENT_IDS, MARK_IDS, RECORD_IDS} from "../../plugins/plot/shared/declarations";
import {uniqueOrders} from "./sample-orders";

type Puts = WriteRequest["puts"];

/** 样本里按名字找条目 id（设定样本的名字在全书里唯一）。 */
export type NameIndex = (name: string) => string;

const reveal = (point: string, mode: "hint" | "explicit"): Mark => ({kind: MARK_IDS.reveal, version: 1, point, mode});
const node = (foreshadow: string, role: string): Mark => ({kind: MARK_IDS.node, version: 1, foreshadow, role});
const learns = (point: string): Mark => ({kind: MARK_IDS.presentLearns, version: 1, point});
const present = (who: string) => ({who, role: "present" as const});
const inChapter = (chapter: string, quote: string, marks: readonly Mark[]): TellingDraft => ({source: "chapter", chapter, quote, marks: [...marks]});

/**
 * 一条作者写的剧情变更：定了、已记账。先后不写 `at`：讲进正文的第一次讲到时由内核排（revisions.md 输出 27），样本里的先后就是
 * 各条的讲述所在的章与写入的先后；没有讲述的才在 `extra` 里给相对位置。
 */
function change(id: string, text: string, extra: Partial<StoryChangeDraft> = {}): Puts[number] {
    return draftOf(id, text, true, extra);
}

/** 一条作者写的、还没写进正文的剧情变更：定了、没记账（讲述是细纲）。 */
function planned(id: string, text: string, extra: Partial<StoryChangeDraft> = {}): Puts[number] {
    return draftOf(id, text, false, extra);
}

function draftOf(id: string, text: string, booked: boolean, extra: Partial<StoryChangeDraft>): Puts[number] {
    const draft: StoryChangeDraft = {id, ...(booked ? {booked: true as const} : {}), text, told: [], involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra};
    return {ref: {kind: "change", id}, after: draft};
}

function point(id: string, name: string, subject: string, fields: Record<string, unknown>): Puts[number] {
    return {ref: {kind: "entry", id}, after: {id, type: "知识点", parent: subject, folder: "秘密", order: 0, init: {name, aliases: [], summary: "", text: [], data: {
        point: {type: COMPONENT_IDS.point, version: 1, enabled: true, fields: {保密: "secret", 规则: null, 表现: null, 揭穿: null, 读者问题: null, ...fields}},
    }}}};
}

function foreshadow(id: string, name: string, fields: Record<string, unknown>): Puts[number] {
    return {ref: {kind: "entry", id}, after: {id, type: "伏笔", parent: null, folder: "伏笔", order: 0, init: {name, aliases: [], summary: "", text: [], data: {
        fs: {type: COMPONENT_IDS.foreshadow, version: 1, enabled: true, fields: {种类: "setupPayoff", 重要程度: "side", 意图: "active", 答案: null, 物件: [], 相关: [], 参考间隔: null, ...fields}},
    }}}};
}

function goal(id: string, name: string, holder: string, fields: Record<string, unknown>): Puts[number] {
    return {ref: {kind: "entry", id}, after: {id, type: "目标", parent: holder, folder: "目标", order: 0, init: {name, aliases: [], summary: "", text: [], data: {
        goal: {type: COMPONENT_IDS.goal, version: 1, enabled: true, fields: {状态: "active", 轻重: "major", 层次: "want", 为什么: null, 基于: [], 冲突: [], 后继: null, 隐秘: null, ...fields}},
    }}}};
}

/** 发布一次作者写入，返回临时 id 到正式 id 的对照。 */
async function publish(service: WorldService, title: string, puts: Puts): Promise<Readonly<Record<string, string>>> {
    // 下面几种条目的顺序都先写 0，发布前改成同层不重号（见 `sample-orders.ts`）。
    const result = await service.publish({requestId: `xingxia-plot-${title}`, by: {kind: "author"}, what: "edit", title, baseVersion: service.status().version, puts: uniqueOrders(service, puts)});
    if (!result.ok) throw new Error(`剧情样本“${title}”发布失败：${JSON.stringify(result.failure)}`);
    return result.ids;
}

/** 已存的对象原样取出来（改它再写回）。 */
function stored<T>(service: WorldService, ref: {readonly kind: "entry" | "change"; readonly id: string}): T {
    return service.object(ref).object as T;
}

/** 写剧情数据；`changeOf` 按设定样本里剧情变更的文字找它的 id。 */
export async function writePlotSample(service: WorldService, idOf: NameIndex, changeOf: (text: string) => string): Promise<void> {
    const xia = idOf("星瑕");
    const jin = idOf("星瑾");
    const parents = idOf("父母");
    const hui = idOf("彗");
    const sprite = idOf("魔法精灵（名字未定）");
    const relatives = idOf("刻薄的亲戚");

    const points = await publish(service, "秘密", [
        point("tmp:k1", "哥哥就是星瑕", xia, {表现: "在星瑾面前一直是哥哥的样子", 读者问题: "哥哥到底是谁"}),
        point("tmp:k2", "星瑕做过魔法少女", xia, {规则: "官方明面上还维持着她的魔法少女身份"}),
        point("tmp:k3", "那几年哥哥是被软禁", xia, {读者问题: "哥哥走的那几年去了哪"}),
        point("tmp:k4", "父母没有死", parents, {保密: "topSecret"}),
        point("tmp:k5", "软禁处留着的是魔偶", xia, {规则: "官方以为她还被关着"}),
    ]);
    const [k1, k2, k3, k4, k5] = ["tmp:k1", "tmp:k2", "tmp:k3", "tmp:k4", "tmp:k5"].map((id) => points[id]!) as [string, string, string, string, string];

    // 第 2 章里去的那家店：正文里写到的地点，设定样本里没有。
    await publish(service, "地点", [
        {ref: {kind: "entry", id: "tmp:shop"}, after: {id: "tmp:shop", type: "地点", parent: null, folder: "地点", order: 0, init: {name: "蛋糕店", aliases: [], summary: "街角那家，星瑾小时候最喜欢", text: [], data: {}}}},
    ]);

    // 人物启用知情与合并后的关系（含态度/起因/称呼）：初值里谁知道什么、对谁什么关系与态度。
    type StoredEntry = {init: {data: Record<string, unknown>}} & Record<string, unknown>;
    const withPlot = (id: string, known: readonly Record<string, unknown>[], relations: readonly Record<string, unknown>[]): Puts[number] => {
        const entry = stored<StoredEntry>(service, {kind: "entry", id});
        const existingRel = (entry.init.data.rel as {fields?: {关系?: readonly Record<string, unknown>[]}} | undefined)?.fields?.关系 ?? [];
        const merged = new Map<string, Record<string, unknown>>();
        for (const row of existingRel) merged.set(String(row.id), {...row});
        for (const row of relations) merged.set(String(row.id), {...(merged.get(String(row.id)) ?? {}), ...row});
        return {ref: {kind: "entry", id}, after: {...entry, init: {...entry.init, data: {
            ...entry.init.data,
            know: {type: COMPONENT_IDS.knowing, version: 1, enabled: true, fields: {知情: known, 听过的说法: null}},
            ...(merged.size > 0 || entry.init.data.rel !== undefined ? {rel: {type: REL_COMPONENT, version: 1, enabled: true, fields: {关系: [...merged.values()]}}} : {}),
        }}}} as Puts[number];
    };
    await publish(service, "知情与关系态度", [
        withPlot(xia, [{id: k1, 程度: "knows"}, {id: k2, 程度: "knows"}, {id: k3, 程度: "knows"}, {id: k5, 程度: "knows"}], [{id: jin, 关系: "妹妹", 态度: "想补偿她，又不知道怎么开口", 起因: null, 称呼: "星瑾"}]),
        withPlot(jin, [{id: k2, 程度: "forgot", 备注: "六岁那年见过哥哥变身，后来忘了"}], [{id: xia, 关系: "哥哥", 态度: "还在生气，不肯领情", 起因: {ref: k3}, 称呼: "哥哥"}]),
        withPlot(hui, [{id: k1, 程度: "knows", 怎么知道: "witnessed"}, {id: k2, 程度: "knows"}, {id: k5, 程度: "knows"}], [{id: xia, 关系: "挚友", 态度: "嘴上看热闹，真有事第一个到", 起因: null, 称呼: "瑕"}]),
        withPlot(parents, [{id: k4, 程度: "knows"}], []),
        withPlot(sprite, [{id: k2, 程度: "knows"}, {id: k4, 程度: "suspects"}], []),
        withPlot(relatives, [], []),
    ]);

    // 已有的剧情变更补记谁在场；前史的逃脱另带“揭示给在场的人”，彗因此知道那几年是被软禁（在场推出）。
    type StoredChange = StoryChangeDraft & Record<string, unknown>;
    const cast = (text: string, members: StoryChangeDraft["cast"], marks?: readonly Mark[]): Puts[number] => {
        const id = changeOf(text);
        const before = stored<StoredChange>(service, {kind: "change", id});
        return {ref: {kind: "change", id}, after: {...before, cast: members, ...(marks === undefined ? {} : {marks: [...marks]})}};
    };
    await publish(service, "谁在场", [
        cast("被软禁，靠彗做的魔偶逃脱", [present(xia), present(hui)], [learns(k3)]),
        cast("以哥哥的样子回到家，把星瑾接回来同住；钱大多花在研究上，剩下的够用", [present(xia), present(jin)]),
        cast("早餐，星瑾还在生气，不吃煎蛋，出门上学", [present(xia), present(jin)]),
        cast("回房松开认知滤镜，变回原身", [present(xia)]),
        cast("在阳台读《如何做个好哥哥》", [present(xia)]),
        cast("问彗怎么做一个好姐姐，得到五条建议，划掉了第五条", [present(xia), {who: hui, role: "mentioned"}]),
        cast("办了一张卡，存进两万给星瑾当零花钱", [present(xia)]),
        cast("订了星瑾小时候最喜欢的那家店的草莓蛋糕，写了“给星瑾”", [present(xia)]),
        cast("回家前变回哥哥的样子", [present(xia)]),
        cast("星瑾没碰那张卡，说“你走的那几年，一个电话都没有”，回了房间", [present(jin), present(xia)]),
    ]);

    // 读者读到的揭示，与第 2 章星瑾信错了的那一行。
    const reveals = await publish(service, "揭示", [
        change("tmp:r1", "滤镜散开，镜子里是银白长发的女孩", {told: [inChapter("1", "镜子里那个瘦高的少年像水面一样晃了晃，散开了", [reveal(k1, "explicit")])], cast: [present(xia)]}),
        change("tmp:r2", "银行的月度提醒里提到做魔法少女那几年", {told: [inChapter("1", "做魔法少女那几年赚的钱", [reveal(k2, "explicit")])], cast: [present(xia)]}),
        // 不写位置会排到第 3 章的计划之后，第 3 章开头就读不到她信错了。
        change("tmp:r3", "星瑾以为哥哥那几年是不想回家", {
            at: {after: changeOf("星瑾没碰那张卡，说“你走的那几年，一个电话都没有”，回了房间")},
            told: [inChapter("2", "你走的那几年，一个电话都没有", [reveal(k3, "hint")])],
            cast: [present(jin), present(xia)],
            patches: [{op: "listAdd", at: {entry: jin, path: "know.知情"}, value: {id: k3, 程度: "misbelieves", 他以为的: "哥哥那几年不想回家，也不想管她"}}],
        }),
        planned("tmp:r4", "揭开父母的下落", {told: [{source: "outline", chapter: "3", anchor: "父母的下落", marks: [reveal(k4, "explicit")]}], cast: [present(xia)]}),
    ]);

    const threads = await publish(service, "伏笔", [
        foreshadow("tmp:f1", "星瑾不吃煎蛋", {重要程度: "minor", 参考间隔: 1}),
        foreshadow("tmp:f2", "那张卡", {重要程度: "main"}),
        foreshadow("tmp:f3", "彗的五条建议", {}),
        foreshadow("tmp:f4", "彗做的魔偶", {重要程度: "main", 答案: {ref: k5}, 物件: [{id: idOf("魔偶")}], 相关: [{id: hui, 说明: "制作者"}]}),
        foreshadow("tmp:f5", "被划掉的第五条", {意图: "dropped"}),
        foreshadow("tmp:f6", "淡金色的头发", {种类: "mystery"}),
    ]);
    const [f1, f2, f3, f4, f5, f6] = ["tmp:f1", "tmp:f2", "tmp:f3", "tmp:f4", "tmp:f5", "tmp:f6"].map((id) => threads[id]!) as [string, string, string, string, string, string];
    const cardPlan = changeOf("星瑾把卡推回来");
    const plan = stored<StoredChange>(service, {kind: "change", id: cardPlan});
    const nodes = await publish(service, "伏笔节点", [
        // 第 1 章里它讲在“早餐”那一拍之后（先后只看第一次讲到，这一拍有三处讲述都在第 1 章，不写位置会排到章首，前因“早餐”反倒在它后面）。
        change("tmp:n1", "星瑾说过不吃煎蛋", {at: {after: changeOf("早餐，星瑾还在生气，不吃煎蛋，出门上学")}, told: [
            inChapter("1", "我说过不吃煎蛋", [node(f1, "plant")]),
            inChapter("1", "用钱说话，用行动办事", [node(f3, "plant")]),
            inChapter("1", "星瑕盯着第五条看了很久，把它划掉了", [node(f5, "plant")]),
        ]}),
        change("tmp:n2", "那张卡与淡金色的头发", {told: [
            inChapter("2", "压在蛋糕旁边的那张卡", [node(f2, "plant")]),
            inChapter("2", "星瑾没去碰那张卡", [node(f2, "echo")]),
            inChapter("2", "淡金色的长发拢进帽子", [node(f6, "plant")]),
            inChapter("2", "第二条，好像也不太对", [node(f3, "payoff")]),
        ]}),
        // 设定样本里第 3 章“星瑾把卡推回来”的计划：讲在第 3 章细纲里，带上那张卡的回收节点。
        {ref: {kind: "change", id: cardPlan}, after: {...plan, told: plan.told.map((telling, index) => (index === 0 ? {...telling, chapter: "3", marks: [node(f2, "payoff")]} : telling))}},
        planned("tmp:n3", "星瑾在自己房间发现那只魔偶", {told: [{source: "outline", chapter: "3", anchor: "魔偶", marks: [node(f4, "plant")]}], cast: [present(jin)]}),
    ]);

    const goals = await publish(service, "目标", [
        goal("tmp:g1", "做个好哥哥", xia, {隐秘: {ref: k1}, 为什么: "欠她的那几年"}),
        goal("tmp:g2", "不让星瑾知道那几年的事", xia, {隐秘: {ref: k3}, 基于: [{id: k3}]}),
        goal("tmp:g3", "把星瑾接回家", xia, {状态: "achieved"}),
        goal("tmp:g5", "帮星瑕当好姐姐", hui, {轻重: "minor"}),
    ]);
    const finding = await publish(service, "星瑾的目标", [goal("tmp:g4", "弄清哥哥那几年去了哪", jin, {冲突: [{id: goals["tmp:g2"]!}]})]);
    // 第 2 章星瑾问不出来：她的目标受挫（目标表写“第 2 章动过”）。
    await publish(service, "目标受挫", [change("tmp:m1", "星瑾问不出来，回了房间", {
        at: {after: changeOf("星瑾没碰那张卡，说“你走的那几年，一个电话都没有”，回了房间")},
        told: [inChapter("2", "她回了房间，门又关上了", [])],
        cast: [present(jin)],
        patches: [{op: "set", at: {entry: finding["tmp:g4"]!, path: "goal.状态"}, value: "blocked"}],
    })]);

    await publish(service, "决策", [
        {ref: {kind: "decision", id: "tmp:d1"}, after: {id: "tmp:d1", text: "什么时候让星瑾知道那几年的事", status: "pending", about: [{kind: "entry", id: k3}], due: "3", hints: []}},
        {ref: {kind: "decision", id: "tmp:d2"}, after: {id: "tmp:d2", text: "父母以什么身份回来", status: "pending", about: [{kind: "entry", id: k4}], candidates: ["双王", "失忆的普通人"], hints: []}},
    ]);

    // 回溯：切口是变回哥哥的样子（第 2 章），触发处是星瑾那句话；子线第 3 章星瑕先说了那几年的事。
    const fork = await publish(service, "回溯", [
        change("tmp:fork", "星瑕把那个晚上倒回去重来", {
            at: {after: changeOf("星瑾没碰那张卡，说“你走的那几年，一个电话都没有”，回了房间")},
            cast: [present(xia)],
            nature: "fork",
            fork: {line: "tmp:line", name: "重来的那个晚上", parent: "main", cut: changeOf("回家前变回哥哥的样子"), trigger: changeOf("星瑾没碰那张卡，说“你走的那几年，一个电话都没有”，回了房间"), type: "rollback", who: xia},
        } as Partial<StoryChangeDraft>),
    ]);
    await publish(service, "回溯线上", [change("tmp:told", "这一次星瑕没拿出卡，先说了那几年的事", {
        line: fork["tmp:line"]!,
        at: {edge: "end"},
        told: [{source: "outline", chapter: "3", anchor: "先说了那几年的事"}],
        cast: [present(xia), present(jin)],
        patches: [{op: "listAdd", at: {entry: jin, path: "know.知情"}, value: {id: k3, 程度: "knows", 怎么知道: "told", 谁告诉的: {ref: xia}}}],
    })]);

    // 拍的组织（w00039 t58 / w00076 Item 267）：视角、标签、第 1 章两场完整戏，以及清除原型期重复占位的未写旧草稿讲述。
    const home = idOf("星家");
    const org = await publish(service, "视角标签与一场戏", [
        {ref: {kind: "record", id: "tmp:p-xia"}, after: {id: "tmp:p-xia", kind: RECORD_IDS.perspective, version: 1, data: {name: "星瑕", color: "blue", order: 0, link: {kind: "person", entry: xia}, start: "1"}}},
        {ref: {kind: "record", id: "tmp:p-jin"}, after: {id: "tmp:p-jin", kind: RECORD_IDS.perspective, version: 1, data: {name: "星瑾", color: "rose", order: 1, link: {kind: "person", entry: jin}, start: "1"}}},
        {ref: {kind: "record", id: "tmp:l-daily"}, after: {id: "tmp:l-daily", kind: RECORD_IDS.label, version: 1, data: {name: "日常", color: "teal", hidden: false}}},
        {ref: {kind: "record", id: "tmp:l-secret"}, after: {id: "tmp:l-secret", kind: RECORD_IDS.label, version: 1, data: {name: "秘密", color: "violet", hidden: false}}},
        {ref: {kind: "record", id: "tmp:s-morning"}, after: {id: "tmp:s-morning", kind: RECORD_IDS.beatScene, version: 1, data: {title: "早餐与出门", place: {entry: home}}}},
        {ref: {kind: "record", id: "tmp:s-room"}, after: {id: "tmp:s-room", kind: RECORD_IDS.beatScene, version: 1, data: {title: "卸下滤镜与向彗讨教", place: {entry: home}}}},
    ]);
    const pXia = org["tmp:p-xia"]!;
    const lDaily = org["tmp:l-daily"]!;
    const lSecret = org["tmp:l-secret"]!;
    const sMorning = org["tmp:s-morning"]!;
    const sRoom = org["tmp:s-room"]!;
    const breakfastId = changeOf("早餐，星瑾还在生气，不吃煎蛋，出门上学");
    const eggId = nodes["tmp:n1"]!;
    const filterOffId = changeOf("回房松开认知滤镜，变回原身");
    const mirrorId = reveals["tmp:r1"]!;
    const readingId = changeOf("在阳台读《如何做个好哥哥》");
    const bankId = reveals["tmp:r2"]!;
    const askHuiId = changeOf("问彗怎么做一个好姐姐，得到五条建议，划掉了第五条");
    const escapedId = changeOf("被软禁，靠彗做的魔偶逃脱");
    const staleOutlineIds = [
        changeOf("早餐，星瑾还在生气，出门上学"),
        changeOf("回房关掉滤镜，在阳台读《如何做个好哥哥》"),
        changeOf("联系彗，问怎么做一个好姐姐"),
    ];
    const withPerspective = (told: readonly TellingDraft[], keyFirst = false): TellingDraft[] =>
        told.map((telling, index) => ({
            ...telling,
            marks: [
                ...(telling.marks ?? []),
                {kind: MARK_IDS.tellingPerspective, version: 1, perspective: pXia},
                ...(keyFirst && index === 0 ? [{kind: MARK_IDS.key, version: 1}] : []),
            ],
        }));
    const breakfast = stored<StoredChange>(service, {kind: "change", id: breakfastId});
    const egg = stored<StoredChange>(service, {kind: "change", id: eggId});
    const filterOff = stored<StoredChange>(service, {kind: "change", id: filterOffId});
    const mirror = stored<StoredChange>(service, {kind: "change", id: mirrorId});
    const reading = stored<StoredChange>(service, {kind: "change", id: readingId});
    const bank = stored<StoredChange>(service, {kind: "change", id: bankId});
    const askHui = stored<StoredChange>(service, {kind: "change", id: askHuiId});
    const escaped = stored<StoredChange>(service, {kind: "change", id: escapedId});
    await publish(service, "归场与标签", [
        // 前史逃脱仍保留在时间线上（供因果链与彗的知情推出），只清掉它误挂在第 1 章细纲里的旧占位讲述。
        {ref: {kind: "change", id: escapedId}, after: {...escaped, told: []}},
        // 原型阶段第 1 章已落成正文的三条重复未写计划拍标为 undone，不再夹在早餐与回房之间把第 1 章切碎。
        ...staleOutlineIds.map((id): Puts[number] => {
            const stale = stored<StoredChange>(service, {kind: "change", id});
            return {ref: {kind: "change", id}, after: {...stale, told: [], status: "undone"}};
        }),
        {ref: {kind: "change", id: breakfastId}, after: {
            ...breakfast,
            marks: [...(breakfast.marks ?? []), {kind: MARK_IDS.inScene, version: 1, scene: sMorning}, {kind: MARK_IDS.labels, version: 1, labels: [lDaily]}],
            told: withPerspective(breakfast.told.map((telling, index) => (index === 0 ? {...telling, quote: "锅里的蛋煎得有点焦", order: 1} : telling)), true),
        }},
        {ref: {kind: "change", id: eggId}, after: {
            ...egg,
            marks: [...(egg.marks ?? []), {kind: MARK_IDS.inScene, version: 1, scene: sMorning}, {kind: MARK_IDS.labels, version: 1, labels: [lDaily]}],
            told: withPerspective(egg.told.map((telling, index) => (index === 0 ? {...telling, order: 2} : telling))),
        }},
        {ref: {kind: "change", id: filterOffId}, after: {
            ...filterOff,
            marks: [...(filterOff.marks ?? []), {kind: MARK_IDS.inScene, version: 1, scene: sRoom}, {kind: MARK_IDS.labels, version: 1, labels: [lSecret]}],
            told: withPerspective(filterOff.told, true),
        }},
        {ref: {kind: "change", id: mirrorId}, after: {
            ...mirror,
            marks: [...(mirror.marks ?? []), {kind: MARK_IDS.inScene, version: 1, scene: sRoom}, {kind: MARK_IDS.labels, version: 1, labels: [lSecret]}],
            told: withPerspective(mirror.told),
        }},
        {ref: {kind: "change", id: readingId}, after: {
            ...reading,
            marks: [...(reading.marks ?? []), {kind: MARK_IDS.inScene, version: 1, scene: sRoom}, {kind: MARK_IDS.labels, version: 1, labels: [lDaily]}],
            told: withPerspective(reading.told),
        }},
        {ref: {kind: "change", id: bankId}, after: {
            ...bank,
            marks: [...(bank.marks ?? []), {kind: MARK_IDS.inScene, version: 1, scene: sRoom}, {kind: MARK_IDS.labels, version: 1, labels: [lSecret]}],
            told: withPerspective(bank.told),
        }},
        {ref: {kind: "change", id: askHuiId}, after: {
            ...askHui,
            marks: [...(askHui.marks ?? []), {kind: MARK_IDS.inScene, version: 1, scene: sRoom}, {kind: MARK_IDS.labels, version: 1, labels: [lDaily]}],
            told: withPerspective(askHui.told, true),
        }},
        {ref: {kind: "record", id: "tmp:note-ch1-filter"}, after: {
            id: "tmp:note-ch1-filter",
            kind: RECORD_IDS.outlineNote,
            version: 1,
            data: {text: "变回原身这一段克制写，用镜面水纹和袖口长度带出反差，别写太多心理独白。", chapter: "1", beat: filterOffId},
        }},
    ]);
}
