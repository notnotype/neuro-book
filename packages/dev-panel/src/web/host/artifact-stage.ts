/**
 * 产物画布舞台视口模拟的纯计算辅助（t25、t27）：视口档位定义与目标 iframe 宽度样式。
 * 由 `parts/ArtifactFrame.vue` 与 `pages/ArtifactPage.vue` 消费，抽到 host 以便单测直接覆盖边界。
 */

export type ArtifactViewport = "auto" | "1440" | "390";

export const ARTIFACT_VIEWPORTS: ReadonlyArray<{id: ArtifactViewport; label: string; icon: string}> = [
    {id: "auto", label: "自适应", icon: "i-lucide-maximize-2"},
    {id: "1440", label: "1440px", icon: "i-lucide-monitor"},
    {id: "390", label: "390px", icon: "i-lucide-smartphone"},
];

export function stageFrameStyle(mode: ArtifactViewport): Record<string, string> {
    const base: Record<string, string> = {"color-scheme": "light", background: "#fff"};
    if (mode === "1440") return {...base, width: "1440px", minWidth: "1440px"};
    if (mode === "390") return {...base, width: "390px", minWidth: "390px"};
    return {...base, width: "100%"};
}
