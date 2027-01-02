/**
 * `rightmostTopEditorPanel`（多栏分屏只在最右最上一栏显示场景动作）纯函数测试。
 */

import {describe, expect, it} from "bun:test";
import type {GridSnapshotNode} from "@notnotype/nb-layout";

import {rightmostTopEditorPanel} from "./stage-actions";

const leaf = (id: string): GridSnapshotNode => ({kind: "leaf", id, ref: `panel:${id}`, size: {width: 400, height: 400}});
const branch = (id: string, orientation: "horizontal" | "vertical", children: GridSnapshotNode[]): GridSnapshotNode => ({
    kind: "branch",
    id,
    orientation,
    size: {width: 1200, height: 800},
    children,
});

describe("rightmostTopEditorPanel", () => {
    it("单栏、两栏、三栏横向分屏均命中最后一栏", () => {
        const editors = new Set(["e1", "e2", "e3"]);
        const isEditor = (id: string) => editors.has(id);
        expect(rightmostTopEditorPanel(leaf("e1"), isEditor)).toBe("e1");
        expect(rightmostTopEditorPanel(branch("h", "horizontal", [leaf("e1"), leaf("e2")]), isEditor)).toBe("e2");
        expect(rightmostTopEditorPanel(branch("h", "horizontal", [leaf("e1"), leaf("e2"), leaf("e3")]), isEditor)).toBe("e3");
    });

    it("纵向分屏命中上方一栏；2×2 网格与带侧栏/右栏/底栏的整树均命中右上编辑组", () => {
        const editors = new Set(["tl", "tr", "bl", "br"]);
        const isEditor = (id: string) => editors.has(id);
        expect(rightmostTopEditorPanel(branch("v", "vertical", [leaf("tl"), leaf("bl")]), isEditor)).toBe("tl");
        const gridByCols = branch("h", "horizontal", [
            branch("left", "vertical", [leaf("tl"), leaf("bl")]),
            branch("right", "vertical", [leaf("tr"), leaf("br")]),
        ]);
        expect(rightmostTopEditorPanel(gridByCols, isEditor)).toBe("tr");
        const gridByRows = branch("v", "vertical", [
            branch("top", "horizontal", [leaf("tl"), leaf("tr")]),
            branch("bottom", "horizontal", [leaf("bl"), leaf("br")]),
        ]);
        expect(rightmostTopEditorPanel(gridByRows, isEditor)).toBe("tr");

        const shell = branch("root", "vertical", [
            branch("body", "horizontal", [
                leaf("sidebar"),
                branch("center", "vertical", [gridByCols, leaf("panel")]),
                leaf("auxiliarybar"),
            ]),
            leaf("statusbar"),
        ]);
        expect(rightmostTopEditorPanel(shell, isEditor)).toBe("tr");
    });

    it("忽略被场景隐藏或非编辑器的面板；无可见编辑器时返回 null", () => {
        const visible = new Set(["e1"]);
        const tree = branch("h", "horizontal", [leaf("sidebar"), leaf("e1"), leaf("e2"), leaf("aux")]);
        expect(rightmostTopEditorPanel(tree, (id) => visible.has(id))).toBe("e1");
        expect(rightmostTopEditorPanel(tree, () => false)).toBeNull();
    });
});
