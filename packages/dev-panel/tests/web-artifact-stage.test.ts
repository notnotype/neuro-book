import {describe, expect, test} from "bun:test";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {ARTIFACT_VIEWPORTS, pinPopoverPosition, stageClickPercent, stageFrameStyle} from "../src/web/host/artifact-stage.js";
import {readAnswerPanelCollapsed, writeAnswerPanelCollapsed} from "../src/web/host/prefs.js";
import {useWebEnv} from "./web-env.js";

useWebEnv();

describe("ArtifactFrame 舞台工具条辅助与组件契约（t25）", () => {
    test("视口模拟档位覆盖自适应、1440px 与 390px，样式只设目标宽度且保留亮色兜底", () => {
        expect(ARTIFACT_VIEWPORTS.map((entry) => entry.id)).toEqual(["auto", "1440", "390"]);
        expect(stageFrameStyle("auto")).toEqual({"color-scheme": "light", background: "#fff", width: "100%"});
        expect(stageFrameStyle("1440")).toEqual({"color-scheme": "light", background: "#fff", width: "1440px", minWidth: "1440px"});
        expect(stageFrameStyle("390")).toEqual({"color-scheme": "light", background: "#fff", width: "390px", minWidth: "390px"});
    });

    test("画布点击换算百分比：保留一位小数、越界夹在 0..100、零尺寸返回 null", () => {
        expect(stageClickPercent({clientX: 150, clientY: 100}, {left: 50, top: 50, width: 200, height: 100})).toEqual({xPct: 50, yPct: 50});
        expect(stageClickPercent({clientX: 0, clientY: 500}, {left: 50, top: 50, width: 200, height: 100})).toEqual({xPct: 0, yPct: 100});
        expect(stageClickPercent({clientX: 50, clientY: 50}, {left: 0, top: 0, width: 0, height: 100})).toBeNull();
    });

    test("图钉浮层贴边避让：靠右切 right、靠底切 bottom", () => {
        expect(pinPopoverPosition(20, 30)).toEqual({left: "20%", right: "auto", top: "32%", bottom: "auto"});
        expect(pinPopoverPosition(85, 80)).toEqual({left: "auto", right: "15%", top: "auto", bottom: "22%"});
    });

    test("ArtifactFrame.vue 保持沙箱安全边界不放开 allow-same-origin，且与同名 .md 能力标签一致", () => {
        const vue = readFileSync(join(import.meta.dir, "../src/web/parts/ArtifactFrame.vue"), "utf8");
        const doc = readFileSync(join(import.meta.dir, "../src/web/parts/ArtifactFrame.md"), "utf8");
        expect(vue).not.toContain("allow-same-origin");
        expect(vue).toContain('sandbox="allow-scripts allow-forms allow-popups"');
        expect(vue).toContain('data-stage-action="fullscreen"');
        expect(vue).toContain('data-stage-action="pin"');
        expect(vue).toContain("data-stage-subpage-modal");
        expect(doc).toContain('标签: ["state:local", "env:global"]');
    });

    test("全屏就地渲染成 fixed：外壳的正文与产物页的页面两格都不隔离层级，它才盖得住左栏、答题栏与分隔线", () => {
        // nb-layout 的 Splitter 缺省让每块面板自成层叠上下文，只有 overflow: "visible" 的不隔离（Splitter.md“布局”）。层叠在测试环境里量不到，按源码钉住。
        const panelsOf = (file: string, id: string) => readFileSync(join(import.meta.dir, "../src/web", file), "utf8").split("\n").filter((line) => line.includes(`{id: ${id},`));
        for (const [file, id, count] of [["App.vue", "CONTENT", 1], ["pages/ArtifactPage.vue", "PAGE_PANEL", 2]] as const) {
            const lines = panelsOf(file, id);
            expect(lines).toHaveLength(count);
            for (const line of lines) expect(line).toContain('overflow: "visible"');
        }
    });

    test("单条顶栏与答题栏缺省收起偏好（t27 阶段 1）：未手动开合时返回 null，显式开合按产物记住；路由开启 canvasHeader", () => {
        const targetA = "w00022-dev-panel/t27-review-canvas-annotate/gap-board";
        const targetB = "w00022-dev-panel/t27-review-canvas-annotate/review";
        expect(readAnswerPanelCollapsed(targetA)).toBeNull();
        writeAnswerPanelCollapsed(false, targetA);
        expect([readAnswerPanelCollapsed(targetA), readAnswerPanelCollapsed(targetB)]).toEqual([false, null]);
        writeAnswerPanelCollapsed(true, targetA);
        expect(readAnswerPanelCollapsed(targetA)).toBe(true);

        const router = readFileSync(join(import.meta.dir, "../src/web/router.ts"), "utf8");
        const page = readFileSync(join(import.meta.dir, "../src/web/pages/ArtifactPage.vue"), "utf8");
        expect(router).toContain("canvasHeader: true");
        expect(page).toContain('data-canvas-topbar="true"');
        expect(page).toContain(':toolbar="false"');
        expect(page).toContain(':framed="false"');
    });
});
