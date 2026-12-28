/**
 * 产物画布舞台视口模拟的纯计算辅助（t25、t27、t30）：视口档位定义、Lab 全屏可调宽预设与目标 iframe 宽度样式。
 * 由 `parts/ArtifactFrame.vue` 与 `pages/ArtifactPage.vue` 消费，抽到 host 以便单测直接覆盖边界。
 */

export type ArtifactViewport = "auto" | "1440" | "390";

export const ARTIFACT_VIEWPORTS: ReadonlyArray<{id: ArtifactViewport; label: string; icon: string}> = [
    {id: "auto", label: "自适应", icon: "i-lucide-maximize-2"},
    {id: "1440", label: "1440px", icon: "i-lucide-monitor"},
    {id: "390", label: "390px", icon: "i-lucide-smartphone"},
];

export type LabFullscreenPreset = "auto" | "1024" | "700" | "390";

export const LAB_FULLSCREEN_VIEWPORTS: ReadonlyArray<{id: LabFullscreenPreset; label: string; title: string; width: number | null}> = [
    {id: "auto", label: "满宽", title: "自适应（满宽）", width: null},
    {id: "1024", label: "1024", title: "1024 桌面宽", width: 1024},
    {id: "700", label: "700", title: "700 窄窗", width: 700},
    {id: "390", label: "390", title: "390 手机", width: 390},
];

export const LAB_MIN_CANVAS_WIDTH = 320;

export function clampLabCanvasWidth(width: number, maxWidth: number): number {
    const upper = Math.max(LAB_MIN_CANVAS_WIDTH, Math.round(maxWidth));
    return Math.min(upper, Math.max(LAB_MIN_CANVAS_WIDTH, Math.round(width)));
}

export function stageFrameStyle(mode: ArtifactViewport): Record<string, string> {
    const base: Record<string, string> = {"color-scheme": "light", background: "#fff"};
    if (mode === "1440") return {...base, width: "1440px", minWidth: "1440px"};
    if (mode === "390") return {...base, width: "390px", minWidth: "390px"};
    return {...base, width: "100%"};
}
