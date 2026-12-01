/**
 * 星瑕样本的技能、物品栏、关系那一层（`xingxia.ts` 的 `modules`，w00039 t47）：给星瑕加上这三个模块并填好，数值里原型带的“物品”
 * 列表（空的）去掉，随身的东西记在物品栏。基础数据不动：e2e 按条目数与模块定位，要它们的另带这一层。写在一次修订里（创作修改，
 * 只改初值）。
 */

import type {WorldService} from "@notnotype/nb-canon/node";

import {BAG_COMPONENT, REL_COMPONENT, SKILL_COMPONENT} from "../../plugins/canon/shared/components";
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
    const relations = [
        {id: idOf("星瑾"), 关系: "妹妹", 备注: "相依为命；不知道哥哥就是魔法少女"},
        {id: idOf("魔法精灵（名字未定）"), 关系: "契约精灵", 备注: "嘴碎，总想让她复出"},
        {id: idOf("魔法少女部（暂名）"), 关系: "前成员", 备注: "被安了罪名后隐退"},
    ];
    const result = await service.editEntries({
        requestId: "xingxia-modules",
        by: {kind: "author"},
        what: "creative",
        baseVersion: service.status().version,
        title: "技能、物品栏与关系",
        ops: [
            {op: "component", entry: xingxia, type: SKILL_COMPONENT, action: "add", fields: {技能: SKILLS}},
            {op: "component", entry: xingxia, type: BAG_COMPONENT, action: "add", fields: {物品: BAG}},
            {op: "component", entry: xingxia, type: REL_COMPONENT, action: "add", fields: {关系: relations}},
            {op: "fieldRemove", at: {entry: xingxia, path: "panel.物品"}},
        ],
    });
    if (!result.ok) throw new Error(`技能、物品栏与关系的样本发布失败：${JSON.stringify(result.failure)}`);
}
