/**
 * 产物画布舞台工具条的纯计算辅助（t25）：视口模拟尺寸、点击坐标百分比换算与图钉浮层避让定位。
 * 由 `parts/ArtifactFrame.vue` 消费，抽到 host 以便单测直接覆盖边界。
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

/** 把画布内的点击偏移换算成保留一位小数的百分比（0..100）。 */
export function stageClickPercent(point: {clientX: number; clientY: number}, rect: {left: number; top: number; width: number; height: number}): {xPct: number; yPct: number} | null {
    if (rect.width <= 0 || rect.height <= 0) return null;
    const clamp = (value: number) => Math.min(100, Math.max(0, Math.round(value * 10) / 10));
    return {
        xPct: clamp(((point.clientX - rect.left) / rect.width) * 100),
        yPct: clamp(((point.clientY - rect.top) / rect.height) * 100),
    };
}

/** 图钉输入或详情浮层的贴边避让位置：靠右时改按 right 锚定，靠底时改按 bottom 锚定。 */
export function pinPopoverPosition(xPct: number, yPct: number): Record<string, string> {
    const left = xPct > 68 ? "auto" : `${Math.min(92, Math.max(4, xPct))}%`;
    const right = xPct > 68 ? `${Math.min(92, Math.max(4, 100 - xPct))}%` : "auto";
    const top = yPct > 70 ? "auto" : `${Math.min(90, Math.max(6, yPct + 2))}%`;
    const bottom = yPct > 70 ? `${Math.min(90, Math.max(6, 100 - yPct + 2))}%` : "auto";
    return {left, right, top, bottom};
}
