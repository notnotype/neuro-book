/** w00039 t47 静态稿的样本：星瑕的技能、物品栏、关系与数值，按星瑕样本的设定手写。 */

export interface SkillRow {
    readonly id: string;
    readonly name: string;
    readonly note: string | null;
    readonly level: string | null;
    readonly cost: string | null;
    readonly mark?: string;
}

export interface BagRow {
    readonly id: string;
    readonly name: string;
    readonly note: string | null;
    readonly count: number | null;
    readonly mark?: string;
}

export interface RelationRow {
    readonly id: string;
    readonly target: string;
    readonly kind: "人物" | "组织";
    readonly relation: string | null;
    readonly note: string | null;
    readonly mark?: string;
}

export interface NumberCard {
    readonly id: string;
    readonly label: string;
    readonly value: number | null;
    readonly unit?: string;
    readonly max?: number;
    /** 上限是哪一项（成对的数值）。 */
    readonly maxOf?: string;
    readonly mark?: string;
}

export const SKILLS: readonly SkillRow[] = [
    {id: "s1", name: "回溯", note: "把自己身上的时间倒回去，最多几秒；伤口与疲劳一起退回", level: "蓝星第一", cost: "魔力 1000"},
    {id: "s2", name: "时停", note: "让周围的时间停住一瞬，只有自己能动", level: "生疏", cost: "魔力 3000"},
    {id: "s3", name: "认知滤镜", note: "别人看她时看到的是“哥哥”的样子", level: null, cost: "常驻，不耗魔力"},
    {id: "s4", name: "做饭", note: "只会煮面，煮得还行", level: "入门", cost: null},
];

export const BAG: readonly BagRow[] = [
    {id: "b1", name: "魔杖", note: "折叠起来像一支笔，平时别在衣服内袋", count: 1},
    {id: "b2", name: "魔力结晶", note: "打工换来的，捏碎能回一点魔力", count: 3},
    {id: "b3", name: "旧课本", note: "第三魔法学院一年级的教材，写满了妹妹的批注", count: 2},
    {id: "b4", name: "半块面包", note: null, count: null},
];

export const RELATIONS: readonly RelationRow[] = [
    {id: "jin", target: "星瑾", kind: "人物", relation: "妹妹", note: "相依为命；不知道哥哥就是魔法少女"},
    {id: "spirit", target: "魔法精灵", kind: "人物", relation: "契约精灵", note: "嘴碎，总想让她复出"},
    {id: "relative", target: "刻薄的亲戚", kind: "人物", relation: "远房姑妈", note: null},
    {id: "division", target: "魔法少女部", kind: "组织", relation: "前成员", note: "被安了罪名后隐退"},
];

export const NUMBERS: readonly NumberCard[] = [
    {id: "魔力", label: "魔力", value: 3110, max: 12000, maxOf: "魔力上限", mark: "第 3 章改过"},
    {id: "魔力上限", label: "魔力上限", value: 12000},
    {id: "存款", label: "存款", value: 2400, unit: "联邦币"},
    {id: "回溯", label: "回溯", value: 2},
];

/** 数值“添加一项”里的预设（清单第三节第 3 组）；成对的一项加两个字段。 */
export const NUMBER_PRESETS = [
    {id: "体力", label: "体力", pair: "体力上限"},
    {id: "魔力", label: "魔力", pair: "魔力上限"},
    {id: "等级", label: "等级"},
    {id: "经验", label: "经验"},
    {id: "金钱", label: "金钱", unit: "元"},
    {id: "声望", label: "声望"},
] as const;
