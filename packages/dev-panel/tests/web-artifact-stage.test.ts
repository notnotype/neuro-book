import {describe, expect, test} from "bun:test";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {ARTIFACT_VIEWPORTS, stageFrameStyle} from "../src/web/host/artifact-stage.js";
import {readAnswerPanelCollapsed, writeAnswerPanelCollapsed} from "../src/web/host/prefs.js";
import {useWebEnv} from "./web-env.js";

useWebEnv();

describe("ArtifactFrame 舞台工具条辅助与组件契约（t25、t27）", () => {
    test("视口模拟档位覆盖自适应、1440px 与 390px，样式只设目标宽度且保留亮色兜底", () => {
        expect(ARTIFACT_VIEWPORTS.map((entry) => entry.id)).toEqual(["auto", "1440", "390"]);
        expect(stageFrameStyle("auto")).toEqual({"color-scheme": "light", background: "#fff", width: "100%"});
        expect(stageFrameStyle("1440")).toEqual({"color-scheme": "light", background: "#fff", width: "1440px", minWidth: "1440px"});
        expect(stageFrameStyle("390")).toEqual({"color-scheme": "light", background: "#fff", width: "390px", minWidth: "390px"});
    });

    test("ArtifactFrame.vue 保持沙箱安全边界不放开 allow-same-origin，移除旧图钉遮罩，保留全屏子页标注入口与同名 .md 一致", () => {
        const vue = readFileSync(join(import.meta.dir, "../src/web/parts/ArtifactFrame.vue"), "utf8");
        const doc = readFileSync(join(import.meta.dir, "../src/web/parts/ArtifactFrame.md"), "utf8");
        expect(vue).not.toContain("allow-same-origin");
        expect(vue).toContain('sandbox="allow-scripts allow-forms allow-popups"');
        expect(vue).toContain('data-stage-action="fullscreen"');
        expect(vue).toContain('data-stage-action="subpage-annotate"');
        expect(vue).not.toContain("data-stage-pin-layer");
        expect(vue).toContain("data-stage-subpage-modal");
        expect(doc).toContain('标签: ["state:local", "env:global"]');
    });

    test("全屏就地渲染成 fixed：外壳的正文格不隔离层级，产物页不再用 Splitter 推挤画布，顶栏不保留重复标注钮（t29 第 1 批）", () => {
        // nb-layout 的 Splitter 缺省让每块面板自成层叠上下文，只有 overflow: "visible" 的不隔离（Splitter.md“布局”）。层叠在测试环境里量不到，按源码钉住。
        const appLines = readFileSync(join(import.meta.dir, "../src/web/App.vue"), "utf8").split("\n").filter((line) => line.includes("{id: CONTENT,"));
        expect(appLines).toHaveLength(1);
        expect(appLines[0]).toContain('overflow: "visible"');

        const page = readFileSync(join(import.meta.dir, "../src/web/pages/ArtifactPage.vue"), "utf8");
        expect(page).not.toContain("<Splitter");
        expect(page).not.toContain('data-canvas-action="annotate"');
        expect(page).toContain("<ReviewDock");
        expect(page).toContain("<ReviewSheet");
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
