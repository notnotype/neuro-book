/**
 * 星瑕样本的模块那一层（`xingxia.ts` 的 `modules`）：t47 给星瑕加上技能、物品栏、关系；t49 给已有的组织、地点、物品加上同名的模块，
 * 写星瑕、星瑾的“现在在哪”（基础数据里是空的，地点页“在这里的人”要有内容），另加一个物种与星瑕的境界。不写星瑕的“所属”：她已经隐退，
 * 前成员的身份记在魔法少女部的成员里。《如何做个好哥哥》不写持有者：它已经在数值的“物品”里（见下），不在第二处再记一遍。数值里原型带的“物品”
 * 列表留着：基础样本里第 3 章的剧情变更往它里面加了《如何做个好哥哥》，去掉它这条剧情在读数上就没了效果（t47 后端审查）。基础数据
 * 不动：e2e 按条目数与模块定位，要它们的另带这一层。写在一次修订里（创作修改，只改初值）。
 */

import type {EntryOp} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";

import {BAG_COMPONENT, ITEM_COMPONENT, ORG_COMPONENT, PLACE_COMPONENT, REALM_COMPONENT, REL_COMPONENT, SKILL_COMPONENT, SPECIES_COMPONENT} from "../../plugins/canon/shared/components";
import type {NameIndex} from "./xingxia-plot";

const SKILLS = [
    {id: "s1", label: "回溯", 说明: "把自己身上的时间倒回去，最多几秒；伤口与疲劳一起退回", 等级: "蓝星第一", 消耗: "魔力 1000"},
    {id: "s2", label: "时停", 说明: "让周围的时间停住一瞬，只有自己能动", 等级: "生疏", 消耗: "魔力 3000"},
    {id: "s3", label: "认知滤镜", 说明: "别人看她时看到的是“哥哥”的样子", 消耗: "常驻，不耗魔力"},
];

const BAG = [
    {id: "b1", label: "魔杖", 说明: "折叠起来像一支笔，平时别在衣服内袋", 数量: 1},
    {id: "b2", label: "魔力结晶", 说明: "打工换来的，捏碎能回一点魔力", 数量: 3},
    {id: "b3", label: "旧课本", 说明: "第三魔法学院一年级的教材，写满了妹妹的批注", 数量: 2},
];

export async function writeModuleSample(service: WorldService, idOf: NameIndex): Promise<void> {
    const xingxia = idOf("星瑕");
    const home = idOf("星家");
    const relations = [
        {id: idOf("星瑾"), 关系: "妹妹", 备注: "相依为命；不知道哥哥就是魔法少女"},
        {id: idOf("魔法精灵（名字未定）"), 关系: "契约精灵", 备注: "嘴碎，总想让她复出"},
        {id: idOf("魔法少女部（暂名）"), 关系: "前成员", 备注: "被安了罪名后隐退"},
    ];
    // 若剧情层先写入了 `rel`（含态度/起因/称呼），按目标 id 合并保留已有子字段而不重复加模块。
    const storedXia = service.world.object({kind: "entry", id: xingxia}) as {readonly init?: {readonly data?: Readonly<Record<string, {readonly fields?: {readonly 关系?: readonly Record<string, unknown>[]}}>>}} | undefined;
    const existingRel = storedXia?.init?.data?.rel?.fields?.关系;
    const existingIds = new Set((existingRel ?? []).map((row) => String(row.id)));
    const relOps: EntryOp[] = existingRel === undefined
        ? [{op: "component", entry: xingxia, type: REL_COMPONENT, action: "add", fields: {关系: relations}}]
        : relations.flatMap((row): EntryOp[] => (existingIds.has(row.id)
            ? [
                {op: "set", at: {entry: xingxia, path: `rel.关系[${row.id}].关系`}, value: row.关系},
                {op: "set", at: {entry: xingxia, path: `rel.关系[${row.id}].备注`}, value: row.备注},
            ]
            : [{op: "listAdd", at: {entry: xingxia, path: "rel.关系"}, element: row}]));
    const result = await service.editEntries({
        requestId: "xingxia-modules",
        by: {kind: "author"},
        what: "creative",
        baseVersion: service.status().version,
        title: "技能、物品栏、关系与组织、地点、物品",
        ops: [
            {op: "component", entry: xingxia, type: SKILL_COMPONENT, action: "add", fields: {技能: SKILLS}},
            {op: "component", entry: xingxia, type: BAG_COMPONENT, action: "add", fields: {物品: BAG}},
            ...relOps,
            {op: "component", entry: xingxia, type: REALM_COMPONENT, action: "add", fields: {体系: "魔法少女", 境界: "退役的蓝星第一", 天赋: "时间系", 瓶颈: "认知滤镜一直开着，魔力回不满"}},
            {op: "component", entry: idOf("魔法少女部（暂名）"), type: ORG_COMPONENT, action: "add", fields: {
                性质: "秘密结社",
                简介: "对策委员会下的外包部门，替官方处理超凡事件",
                存续: "活跃",
                成员: [{id: xingxia, 职位: "前成员（已隐退）"}],
            }},
            {op: "component", entry: idOf("对策委员会"), type: ORG_COMPONENT, action: "add", fields: {性质: "政府部门", 简介: "联邦管超凡事务的官方部门"}},
            {op: "component", entry: idOf("联邦"), type: ORG_COMPONENT, action: "add", fields: {性质: "国家", 简介: "蓝星的统一政府，社会的表层"}},
            {op: "component", entry: idOf("蓝星"), type: PLACE_COMPONENT, action: "add", fields: {性质: "星球或设施", 归属: {ref: idOf("联邦")}}},
            {op: "component", entry: home, type: PLACE_COMPONENT, action: "add", fields: {性质: "建筑", 风貌: "老小区里的两室一厅，阳台堆着妹妹的盆栽", 归属: {ref: xingxia}}},
            // 魔偶不写存放地：初值时它留在软禁处（剧情一层的秘密“软禁处留着的是魔偶”），不在星家。
            {op: "component", entry: idOf("魔偶"), type: ITEM_COMPONENT, action: "add", fields: {性质: "法宝", 作用: "替身：做成某人的样子留在原地"}},
            {op: "component", entry: idOf("《如何做个好哥哥》"), type: ITEM_COMPONENT, action: "add", fields: {性质: "文书", 作用: "星瑕拿来学怎么当哥哥"}},
            {op: "set", at: {entry: xingxia, path: "character.现在在哪"}, value: {ref: home}},
            {op: "set", at: {entry: idOf("星瑾"), path: "character.现在在哪"}, value: {ref: home}},
            {op: "create", id: "tmp:spirit-species", entry: {name: "精灵（物种）", kind: "物种", folder: "物种", components: [{type: SPECIES_COMPONENT, fields: {类别: "智慧种族", 习性与能力: "和魔法少女订契约，借给她们魔力"}}]}},
        ],
    });
    if (!result.ok) throw new Error(`模块那一层的样本发布失败：${JSON.stringify(result.failure)}`);
}
