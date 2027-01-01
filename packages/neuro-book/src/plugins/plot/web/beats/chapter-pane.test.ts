import {describe, expect, test} from "bun:test";

import {BUILTIN_SCENE_CONTRIBUTIONS, WRITING_SCENE_ID} from "nbook/plugins/workbench/shared/scenes";

import {PLOT_CARDS, PLOT_CARD_VIEWS} from "../../shared/sidebar";
import {CHEAT_PANES, migrateCheatPane} from "./chapter-pane";

describe("migrateCheatPane", () => {
    test("七页按写作先后排列（含设定与稿子），细纲卡能再单独摆", () => {
        expect(CHEAT_PANES).toEqual(["draft", "beats", "outline", "people", "canon", "seeds", "prose"]);
        const writing = BUILTIN_SCENE_CONTRIBUTIONS.find((item) => item.id === WRITING_SCENE_ID)!;
        const views = (writing.declaration.detachableViews ?? []).map((item) => item.view);
        for (const card of PLOT_CARDS) expect(views).toContain(PLOT_CARD_VIEWS[card]);
        expect(PLOT_CARD_VIEWS.outline).toBe("nbook.plot.chapter-outline");
    });

    test("停在哪一版的哪一页都打得开：旧版叠放的两面、四页版、没有细纲的时候存下的", () => {
        expect(migrateCheatPane({pane: "outline"}, false)).toBe("outline");
        expect(migrateCheatPane({pane: "canon"}, false)).toBe("canon");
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
