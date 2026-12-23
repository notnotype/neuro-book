/** 编排景右岛的调度（docs/specs/plot/chapter-arrange.md 输出 29）：什么时候算开着、经命令开合不重复按。 */

import {describe, expect, it} from "bun:test";
import {shallowRef} from "vue";

import {createArrangeIsland} from "./arrange-island";

function setup(hosted = true, visible = false) {
    const scene = shallowRef(hosted);
    const open = shallowRef(visible);
    const island = createArrangeIsland({hosted: () => scene.value, visible: () => open.value, toggle: () => (open.value = !open.value)});
    return {scene, open, island};
}

describe("编排景的右岛", () => {
    it("收着时换到一页会打开它；已经开着时只换页、不把它按收", () => {
        const {open, island} = setup();
        island.show("ideas");
        expect([island.tab.value, open.value]).toEqual(["ideas", true]);
        island.show("pool");
        expect([island.tab.value, open.value]).toEqual(["pool", true]);
        island.close();
        island.close();
        expect(open.value).toBe(false);
    });

    it("不在编排景里：同一个视图开着也不算右岛开着，换页不去开合它", () => {
        const {scene, open, island} = setup(false, true);
        expect(island.visible.value).toBe(false);
        island.close();
        expect(open.value).toBe(true);
        open.value = false;
        island.show("pool");
        expect(open.value).toBe(false);
        scene.value = true;
        island.show("pool");
        expect(island.visible.value).toBe(true);
    });
});
