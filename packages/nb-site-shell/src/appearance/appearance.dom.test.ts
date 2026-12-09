import {describe, expect, it} from "vitest";

import {appearanceMenuItem, selectedAppearance} from "./index";

const LABELS = {title: "外观", system: "跟随系统", light: "亮色", dark: "暗色"};

describe("外观菜单项", () => {
    it("父项带三个单选子项，按跟随系统、亮色、暗色排，只有当前的选择打勾", () => {
        const item = appearanceMenuItem(LABELS, "dark");
        expect(item.label).toBe("外观");
        expect(item.children?.map((child) => [child.label, child.type, child.checked])).toEqual([
            ["跟随系统", "radio", false],
            ["亮色", "radio", false],
            ["暗色", "radio", true],
        ]);
    });

    it("子项的 id 认得回对应的明暗", () => {
        const ids = appearanceMenuItem(LABELS, "system").children!.map((child) => child.id);
        expect(ids.map(selectedAppearance)).toEqual(["system", "light", "dark"]);
    });

    it("父项与菜单里别的项不算外观", () => {
        for (const id of [appearanceMenuItem(LABELS, "light").id, "sign-out", "appearance:", "appearance:sepia", "dark"]) {
            expect({id, appearance: selectedAppearance(id)}).toEqual({id, appearance: undefined});
        }
    });
});
