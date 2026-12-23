/** “全部模块”与双章对比的左右两栏（docs/specs/canon/author-ui.md 输出 9、65）。 */

import {describe, expect, it} from "bun:test";

import {LOOK_COMPONENT, PERSON_COMPONENT, REALM_COMPONENT, REL_COMPONENT, SKILL_COMPONENT} from "../../../shared/components";
import {overviewSides} from "./overview-columns";

const sides = (...types: string[]) => overviewSides(types.map((type) => ({type}))).map((side) => side.map((item) => item.type));

describe("overviewSides", () => {
    it("左栏是“是谁”，右栏先是技能、物品、境界，别的模块接在后面；其余保持原来的次序", () => {
        expect(sides(PERSON_COMPONENT, SKILL_COMPONENT, LOOK_COMPONENT, "a.test.badge", REL_COMPONENT, REALM_COMPONENT)).toEqual([[PERSON_COMPONENT, LOOK_COMPONENT, REL_COMPONENT], [SKILL_COMPONENT, REALM_COMPONENT, "a.test.badge"]]);
        expect(sides("", SKILL_COMPONENT)).toEqual([[""], [SKILL_COMPONENT]]);
    });
    it("只有一边有内容时对半分，只有一节时一栏", () => {
        expect(sides(PERSON_COMPONENT, LOOK_COMPONENT, REL_COMPONENT)).toEqual([[PERSON_COMPONENT, LOOK_COMPONENT], [REL_COMPONENT]]);
        expect(sides(PERSON_COMPONENT)).toEqual([[PERSON_COMPONENT]]);
    });
});
