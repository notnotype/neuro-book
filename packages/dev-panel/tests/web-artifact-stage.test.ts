import {describe, expect, test} from "bun:test";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {
    ARTIFACT_VIEWPORTS,
    LAB_FULLSCREEN_VIEWPORTS,
    clampLabCanvasWidth,
    computeLabFullscreenScale,
    formatLabFullscreenDims,
    parseLabFullscreenInitialViewport,
    stageFrameStyle,
} from "../src/web/host/artifact-stage.js";

describe("ArtifactFrame 舞台工具条辅助与组件契约（t25、t27、t30）", () => {
    test("视口模拟档位覆盖自适应、1440px 与 390px，样式只设目标宽度且保留亮色兜底", () => {
        expect(ARTIFACT_VIEWPORTS.map((entry) => entry.id)).toEqual(["auto", "1440", "390"]);
        expect(stageFrameStyle("auto")).toEqual({"color-scheme": "light", background: "#fff", width: "100%"});
        expect(stageFrameStyle("1440")).toEqual({"color-scheme": "light", background: "#fff", width: "1440px", minWidth: "1440px"});
        expect(stageFrameStyle("390")).toEqual({"color-scheme": "light", background: "#fff", width: "390px", minWidth: "390px"});
    });

    test("Phase 3 全屏 Lab 宽度预设覆盖满宽/1440/1280/1024/700/390、窄窗等比适配与拖拽宽度夹取，组件与 ShellStatus 契约一致", () => {
        expect(LAB_FULLSCREEN_VIEWPORTS.map((entry) => [entry.id, entry.width])).toEqual([
            ["auto", null],
            ["1440", 1440],
            ["1280", 1280],
            ["1024", 1024],
            ["700", 700],
            ["390", 390],
        ]);
        expect(parseLabFullscreenInitialViewport("http://127.0.0.1:4217/lab?embed=1&c=App&vp=1440x0")).toEqual({preset: "1440", width: 1440});
        expect(parseLabFullscreenInitialViewport("http://127.0.0.1:4217/lab?embed=1&c=App&vp=1280x0")).toEqual({preset: "1280", width: 1280});
        // 窄屏 vp 或缺失参数打开全屏时一律回到满宽，不退化成窄框
        expect(parseLabFullscreenInitialViewport("http://127.0.0.1:4217/lab?embed=1&c=App&vp=700x0")).toEqual({preset: "auto", width: null});
        expect(parseLabFullscreenInitialViewport("http://127.0.0.1:4217/lab?embed=1&c=App")).toEqual({preset: "auto", width: null});

        expect(computeLabFullscreenScale(1440, 1600)).toBe(1);
        expect(computeLabFullscreenScale(null, 1200)).toBe(1);
        const narrowScale = computeLabFullscreenScale(1440, 1280);
        expect(narrowScale).toBeCloseTo(1246 / 1440, 4);
        expect(formatLabFullscreenDims(1440, 900, narrowScale)).toBe("1440×900 (87%)");
        expect(formatLabFullscreenDims(1440, 900, 1)).toBe("1440 × 900");

        expect(clampLabCanvasWidth(120, 1200)).toBe(320);
        expect(clampLabCanvasWidth(700, 1200)).toBe(700);
        expect(clampLabCanvasWidth(1800, 1200)).toBe(1200);

        const frameVue = readFileSync(join(import.meta.dir, "../src/web/parts/ArtifactFrame.vue"), "utf8");
        expect(frameVue).toContain("data-stage-lab-preset");
        expect(frameVue).toContain("data-stage-lab-scaled");
        expect(frameVue).toContain('data-stage-lab-resize="e"');
        expect(frameVue).toContain('data-stage-lab-size-bubble="true"');
        expect(frameVue).toContain("pointer-events-none");

        const statusVue = readFileSync(join(import.meta.dir, "../src/web/parts/ShellStatus.vue"), "utf8");
        const statusDoc = readFileSync(join(import.meta.dir, "../src/web/parts/ShellStatus.md"), "utf8");
        expect(statusVue).toContain('data-shell-lab-pool="true"');
        expect(statusVue).toContain('data-shell-action="lab-sleep"');
        expect(statusDoc).toContain("sleep-lab");
    });

    test("ArtifactFrame.vue 按 t30 升级沙箱配合严格回环 CSP，移除旧图钉遮罩，保留全屏子页与 Lab 舞台入口且与同名 .md 一致", () => {
        const vue = readFileSync(join(import.meta.dir, "../src/web/parts/ArtifactFrame.vue"), "utf8");
        const doc = readFileSync(join(import.meta.dir, "../src/web/parts/ArtifactFrame.md"), "utf8");
        expect(vue).toContain('sandbox="allow-scripts allow-same-origin allow-forms allow-popups"');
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

    test("单条顶栏与贴边画布（t27、t29）：路由开启 canvasHeader，画布无边框工具条", () => {
        const router = readFileSync(join(import.meta.dir, "../src/web/router.ts"), "utf8");
        const page = readFileSync(join(import.meta.dir, "../src/web/pages/ArtifactPage.vue"), "utf8");
        expect(router).toContain("canvasHeader: true");
        expect(page).toContain('data-canvas-topbar="true"');
        expect(page).toContain(':toolbar="false"');
        expect(page).toContain(':framed="false"');
    });

    test("P1-1 与 P2-2 契约回归：全屏 Lab 不接入 subpageFrame、跟随宿主切明暗且切版本释放租约", () => {
        const page = readFileSync(join(import.meta.dir, "../src/web/pages/ArtifactPage.vue"), "utf8");
        expect(page).toContain('sub.kind !== "lab"');
        expect(page).toContain("syncLabFullscreenTheme(");
        expect(page).toMatch(/watch\(version,\s*\(\)\s*=>\s*\{[\s\S]*?releaseLabLeases\(false\)/u);
    });
});
