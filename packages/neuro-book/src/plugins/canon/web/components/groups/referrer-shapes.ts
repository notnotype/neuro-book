/**
 * 反查块查哪个字段（`ReferrersView` 的 `shape`，docs/specs/canon/author-ui.md 输出 60）：查的字段写死在这里、不做成标签属性，作者改版式时
 * 写不错。字段地址照 `shared/components.ts` 里各类型的命名空间与字段 id。
 */

export const REFERRER_SHAPES = {
    /** 组织的地盘：地点的“归属”是它。 */
    territory: {tag: "Territory", via: "place.归属"},
    /** 地点上的人：人物的“现在在哪”是这里，名字后面写身份。 */
    peopleHere: {tag: "PeopleHere", via: "character.现在在哪", detail: "character.身份"},
    /** 地点上放着的东西：物品的“存放地”是这里。 */
    itemsHere: {tag: "ItemsHere", via: "item.存放地"},
    /** 持有的物品：物品的“持有者”是这个条目（人物或组织）。 */
    heldItems: {tag: "HeldItems", via: "item.持有者"},
} as const satisfies Readonly<Record<string, {readonly tag: string; readonly via: string; readonly detail?: string}>>;

export type ReferrerShape = keyof typeof REFERRER_SHAPES;
