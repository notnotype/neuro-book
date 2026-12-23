/**
 * “全部模块”的左右两栏（docs/specs/canon/author-ui.md 输出 9）：左栏放“是谁、长什么样、和谁有关系”这类成段的资料，右栏放技能、物品、境界
 * 与别的插件的模块。按模块类型分，不按先后轮流放：轮流放时多一个模块，后面每一节都换一边。
 */

import {BAG_COMPONENT, ITEM_COMPONENT, LOOK_COMPONENT, ORG_COMPONENT, PANEL_COMPONENT, PERSON_COMPONENT, PLACE_COMPONENT, REALM_COMPONENT, REL_COMPONENT, SKILL_COMPONENT, SPECIES_COMPONENT} from "../../../shared/components";

const LEFT: ReadonlySet<string> = new Set([PERSON_COMPONENT, LOOK_COMPONENT, REL_COMPONENT, ORG_COMPONENT, PLACE_COMPONENT, ITEM_COMPONENT, SPECIES_COMPONENT]);
/** 右栏里排在最前的几种：先是会什么、带着什么、到了哪一层，别的（知道什么、目标、别的插件的模块）接在后面。 */
const RIGHT_FIRST: readonly string[] = [SKILL_COMPONENT, BAG_COMPONENT, REALM_COMPONENT, PANEL_COMPONENT];

/** 分成两栏：左栏保持原来的次序，右栏把上面几种提前、其余保持原来的次序；只有一边有内容时对半分，只有一节时就是一栏。 */
export function overviewSides<T extends {readonly type: string}>(items: readonly T[]): readonly (readonly T[])[] {
    // 对比里“名字与简介”那一组没有类型，也是“是谁”。
    const isLeft = (item: T): boolean => item.type === "" || LEFT.has(item.type);
    const rank = (item: T): number => (RIGHT_FIRST.includes(item.type) ? RIGHT_FIRST.indexOf(item.type) : RIGHT_FIRST.length);
    const left = items.filter(isLeft);
    const right = items.filter((item) => !isLeft(item)).toSorted((a, b) => rank(a) - rank(b));
    if (left.length > 0 && right.length > 0) return [left, right];
    const half = Math.ceil(items.length / 2);
    return items.length < 2 ? [items] : [items.slice(0, half), items.slice(half)];
}
