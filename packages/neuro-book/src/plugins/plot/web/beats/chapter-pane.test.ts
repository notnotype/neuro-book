import {describe, expect, test} from "bun:test";

import {BUILTIN_SCENE_CONTRIBUTIONS, WRITING_SCENE_ID} from "nbook/plugins/workbench/shared/scenes";

import {PLOT_CARDS, PLOT_CARD_VIEWS} from "../../shared/sidebar";
import {CHEAT_PANES, migrateCheatPane} from "./chapter-pane";

describe("migrateCheatPane", () => {
    test("四页按写作先后排列，细纲卡不再单独登记", () => {
        expect(CHEAT_PANES).toEqual(["draft", "beats", "people", "seeds"]);
        expect(PLOT_CARDS).not.toContain("outline");
        expect("outline" in PLOT_CARD_VIEWS).toBe(false);
        const writing = BUILTIN_SCENE_CONTRIBUTIONS.find((item) => item.id === WRITING_SCENE_ID)!;
        const views = (writing.declaration.detachableViews ?? []).map((item) => item.view);
        expect(views).not.toContain("nbook.plot.chapter-outline");
        expect(views).toContain("nbook.plot.chapter-draft");
        expect(views).toContain("nbook.plot.chapter-beats");
    });

    test("旧四页叠放与已并入的细纲页稳当地换成新四页", () => {
        expect(migrateCheatPane({pane: "outline"}, false)).toBe("beats");
        expect(migrateCheatPane({pane: "outline"}, true)).toBe("beats");
        expect(migrateCheatPane({pane: "write", leaf: "draft"}, true)).toBe("draft");
        expect(migrateCheatPane({pane: "write", leaf: "items"}, false)).toBe("beats");
        expect(migrateCheatPane({pane: "write", leaf: "beats"}, false)).toBe("beats");
        expect(migrateCheatPane({pane: "write"}, true)).toBe("beats");
        expect(migrateCheatPane({pane: "write"}, false)).toBe("draft");
        expect(migrateCheatPane({pane: "items"}, false)).toBe("beats");
    });

    test("合法新页保持不变，坏值或空值回落到节拍或粗纲且不抛错", () => {
        for (const pane of CHEAT_PANES) expect(migrateCheatPane({pane}, false)).toBe(pane);
        expect(migrateCheatPane(null, true)).toBe("beats");
        expect(migrateCheatPane(undefined, false)).toBe("draft");
        expect(migrateCheatPane({pane: "unknown-legacy", leaf: 123}, true)).toBe("beats");
        expect(migrateCheatPane({pane: 42}, false)).toBe("draft");
    });
});
