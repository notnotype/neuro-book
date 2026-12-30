/**
 * Lab 组件索引（ui.component-lab 场景 3、4、11）：从组件文档派生条目、可挂载性与检索。真实文档的扫描在
 * `component-index.ts`，这里用合成的逻辑路径与文档。
 */

import {describe, expect, it} from "bun:test";

import {buildLabIndex, deriveDisplayMode, matchesLabQuery} from "./component-index-model";
import type {LabComponentEntry} from "./component-index-model";

const doc = (frontmatter: string, body = "") => `---\n${frontmatter}\n---\n${body}`;

/** 每篇文档旁都有同名 `.vue`，`withoutComponent` 里的除外。 */
function index(docs: Record<string, string>, withoutComponent: string[] = []) {
    const warnings: string[] = [];
    const modules = new Set(Object.keys(docs).filter((path) => !withoutComponent.includes(path)).map((path) => path.replace(/\.md$/u, ".vue")));
    const entries = buildLabIndex({docs, modules}, (message) => warnings.push(message));
    const byName = (name: string): LabComponentEntry => entries.find((entry) => entry.name === name) as LabComponentEntry;
    return {entries, warnings, byName};
}

describe("Lab 组件索引", () => {
    it("只收有同名 .vue 的文档；显示名取 frontmatter 的标题，正文 H1 不算，分组取目录（跳过 components 桶）", () => {
        const {entries, byName} = buildIndexWithReadme();
        expect(entries.map((entry) => entry.name)).toEqual(["ViewportCanvas", "JsonViewer", "MemberChip"]);
        expect(byName("JsonViewer")).toMatchObject({displayName: "JSON 查看器", group: "ui", groupPath: ["ui"]});
        expect(byName("MemberChip")).toMatchObject({displayName: "MemberChip", group: "chips", groupPath: ["ui", "chips", "components"]});
        expect(byName("ViewportCanvas").displayName).toBe("ViewportCanvas");
    });

    it("读写产品数据、直接访问浏览器存储的组件不可挂载并给出原因；共享只读状态要快照", () => {
        const {byName} = index({
            "ui/Saver.md": doc("标签: [io:project-files]"),
            "ui/Persisted.md": doc("标签: [persist:local]"),
            "ui/Reader.md": doc("标签: [state:shared-read]"),
            "ui/Plain.md": doc("标签: []"),
        });
        expect(byName("Saver")).toMatchObject({mountable: false, needsSnapshot: false});
        expect(byName("Saver").blockedReason).toContain("io:project-files");
        expect(byName("Persisted").blockedReason).toContain("persist:local");
        expect(byName("Reader")).toMatchObject({mountable: true, needsSnapshot: true});
        expect(byName("Plain")).toMatchObject({mountable: true, needsSnapshot: false, blockedReason: ""});
    });

    it("声明了验证入口的零件不可独立挂载，被指向的宿主标为集成入口；入口指向不存在的组件时提示并不给跳转", () => {
        const {byName, warnings} = index({
            "workbench/WorkbenchTab.md": doc("标签: [state:inject]\n验证入口: WorkbenchSurface"),
            "workbench/WorkbenchSurface.md": doc("标签: []"),
            "workbench/WorkbenchBadge.md": doc("标签: []\n验证入口: NoSuchHost"),
        });
        expect(byName("WorkbenchTab")).toMatchObject({mountable: false, verifyEntry: "WorkbenchSurface"});
        expect(byName("WorkbenchTab").blockedReason).toContain("WorkbenchSurface");
        expect(byName("WorkbenchSurface")).toMatchObject({mountable: true, integrationEntry: true});
        expect(byName("WorkbenchBadge")).toMatchObject({mountable: false, verifyEntry: null, integrationEntry: false});
        expect(warnings).toEqual(["WorkbenchBadge 的「验证入口」指向不存在的组件：NoSuchHost"]);
    });

    it("组件名在全部来源中唯一：重名时只收路径排在前面的一个并提示，与来源合并的顺序无关", () => {
        const docs = {"nb-ui/feedback/ContextMenu.md": doc("标签: []", "# 菜单"), "explorer/ContextMenu.md": doc("标签: []", "# 资源管理器菜单")};
        for (const ordered of [docs, Object.fromEntries(Object.entries(docs).reverse())]) {
            const {entries, warnings} = index(ordered);
            expect(entries.map((entry) => entry.groupPath.join("/"))).toEqual(["explorer"]);
            expect(warnings).toHaveLength(1);
            expect(warnings[0]).toContain("nb-ui/feedback/ContextMenu.md");
        }
    });

    it("按组件名、显示名与别名检索，不分大小写，全角空格当空格；别名写坏（不是 JSON 或混有非字符串）时提示并当作没有别名", () => {
        const {byName, warnings} = index({
            "lab/ViewportCanvas.md": doc('标签: []\n标题: 画布容器\n别名: ["画布", "Viewport"]', "# ViewportCanvas\n"),
            "lab/EventLogPanel.md": doc("标签: []\n别名: [事件日志]"),
            "lab/HighlightBox.md": doc('标签: []\n别名: ["高亮框", 1]'),
        });
        const canvas = byName("ViewportCanvas");
        for (const query of ["viewportcanvas", "画布容器", "VIEWPORT", "　画布　", ""]) expect(matchesLabQuery(canvas, query)).toBe(true);
        expect(matchesLabQuery(canvas, "日志")).toBe(false);
        expect(byName("EventLogPanel").aliases).toEqual([]);
        expect(byName("HighlightBox").aliases).toEqual([]);
        expect(warnings).toHaveLength(2);
        expect(warnings.map((warning) => warning.split(" ")[0])).toEqual(["EventLogPanel", "HighlightBox"]);
    });

    it("草稿区无同名 .md 时按 draftEntries 自动合成可挂载条目，支持二级盲评目录与显式 displayMode", () => {
        const warnings: string[] = [];
        const entries = buildLabIndex(
            {
                docs: {},
                modules: new Set<string>(),
                draftEntries: [
                    {name: "DraftModelPickerR1A", groupPath: ["drafts", "w00076-t14", "r1-a"], title: "方案 A：紧凑浮层", displayMode: "fill"},
                    {name: "DraftModelPickerR1B", groupPath: ["drafts", "w00076-t14", "r1-b"]},
                ],
            },
            (message) => warnings.push(message),
        );
        expect(warnings).toEqual([]);
        const armA = entries.find((entry) => entry.name === "DraftModelPickerR1A")!;
        const armB = entries.find((entry) => entry.name === "DraftModelPickerR1B")!;
        expect(armA).toMatchObject({
            name: "DraftModelPickerR1A",
            displayName: "方案 A：紧凑浮层",
            group: "r1-a",
            groupPath: ["drafts", "w00076-t14", "r1-a"],
            tags: ["state:local"],
            mountable: true,
            blockedReason: "",
            displayMode: "fill",
            doc: "",
        });
        expect(armB).toMatchObject({
            name: "DraftModelPickerR1B",
            displayName: "DraftModelPickerR1B",
            group: "r1-b",
            groupPath: ["drafts", "w00076-t14", "r1-b"],
            tags: ["state:local"],
            mountable: true,
            displayMode: "tight",
        });
    });

    it("草稿区同目录存在同名 .md 时优先解析 .md 且不报警；跨目录重名时告警并只收第一个", () => {
        const warnings: string[] = [];
        const entries = buildLabIndex(
            {
                docs: {
                    "ui/ModelPicker.md": doc("标签: []\n标题: 正式模型选择器", "# 正式"),
                    "drafts/w00076-t14/r1-a/DocumentedDraft.md": doc('标签: [state:local]\n标题: 文档标题\n别名: ["模型挑拣"]', "# 正文说明"),
                },
                modules: new Set([
                    "ui/ModelPicker.vue",
                    "drafts/w00076-t14/r1-a/DocumentedDraft.vue",
                ]),
                draftEntries: [
                    {name: "DocumentedDraft", groupPath: ["drafts", "w00076-t14", "r1-a"], title: "忽略的标题", displayMode: "fill"},
                    {name: "ModelPicker", groupPath: ["drafts", "w00076-t14", "r1-a"], title: "撞名正式组件"},
                    {name: "SharedArmDraft", groupPath: ["drafts", "w00076-t14", "r1-b"], title: "B 组"},
                    {name: "SharedArmDraft", groupPath: ["drafts", "w00076-t14", "r1-a"], title: "A 组"},
                ],
            },
            (message) => warnings.push(message),
        );

        const documented = entries.find((entry) => entry.name === "DocumentedDraft")!;
        expect(documented).toMatchObject({
            displayName: "文档标题",
            aliases: ["模型挑拣"],
            doc: "# 正文说明",
            displayMode: "fill",
        });

        const shared = entries.find((entry) => entry.name === "SharedArmDraft")!;
        expect(shared.groupPath).toEqual(["drafts", "w00076-t14", "r1-a"]);
        expect(shared.displayName).toBe("A 组");

        expect(warnings).toHaveLength(2);
        expect(warnings[0]).toContain("ModelPicker 重名");
        expect(warnings[1]).toContain("SharedArmDraft 重名");
        expect(warnings[1]).toContain("drafts/w00076-t14/r1-b/SharedArmDraft");
    });

    it("主画布工作流运行页 WorkflowRunPage 推导为 fill 撑满画布模式", () => {
        expect(deriveDisplayMode("WorkflowRunPage")).toBe("fill");
    });
});

function buildIndexWithReadme() {
    return index({
        "ui/JsonViewer.md": doc("标签: [state:local]\n标题: JSON 查看器", "# JsonViewer\n\n正文"),
        "ui/chips/components/MemberChip.md": doc("标签: []"),
        "ui/README.md": "# 说明",
        "lab/ViewportCanvas.md": doc("标签: []", "# 视口画布\n\n正文"),
    }, ["ui/README.md"]);
}
