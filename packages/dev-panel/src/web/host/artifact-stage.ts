/**
 * 产物画布舞台视口模拟的纯计算辅助（t25、t27、t30）：视口档位定义、Lab 全屏可调宽预设、等比适配缩放与目标 iframe 宽度样式。
 * 由 `parts/ArtifactFrame.vue` 与 `pages/ArtifactPage.vue` 消费，抽到 host 以便单测直接覆盖边界。
 */

export type ArtifactViewport = "auto" | "1440" | "390";

export const ARTIFACT_VIEWPORTS: ReadonlyArray<{id: ArtifactViewport; label: string; icon: string}> = [
    {id: "auto", label: "自适应", icon: "i-lucide-maximize-2"},
    {id: "1440", label: "1440px", icon: "i-lucide-monitor"},
    {id: "390", label: "390px", icon: "i-lucide-smartphone"},
];

export type LabFullscreenPreset = "auto" | "1440" | "1280" | "1024" | "700" | "390";

export const LAB_FULLSCREEN_VIEWPORTS: ReadonlyArray<{id: LabFullscreenPreset; label: string; title: string; width: number | null}> = [
    {id: "auto", label: "满宽", title: "自适应（满宽）", width: null},
    {id: "1440", label: "1440", title: "1440 宽横屏", width: 1440},
    {id: "1280", label: "1280", title: "1280 横屏桌面", width: 1280},
    {id: "1024", label: "1024", title: "1024 桌面宽", width: 1024},
    {id: "700", label: "700", title: "700 窄窗", width: 700},
    {id: "390", label: "390", title: "390 手机", width: 390},
];

export const LAB_MIN_CANVAS_WIDTH = 320;
export const LAB_MAX_CANVAS_WIDTH = 2400;
/** 全屏托盘左右内边距（16px × 2）与外壳边框（1px × 2）合计。 */
const FULLSCREEN_TRAY_INSET_X = 34;

export function matchLabFullscreenPreset(width: number | null): LabFullscreenPreset | "custom" {
    if (width === null) return "auto";
    if (width === 1440) return "1440";
    if (width === 1280) return "1280";
    if (width === 1024) return "1024";
    if (width === 700) return "700";
    if (width === 390) return "390";
    return "custom";
}

/**
 * 解析全屏 Lab URL 中的 `vp` 参数，让内嵌画布带入的宽横屏预设（如 `1440x0`、`1280x0`）与全屏顶栏档位一致；
 * 未指定或窄屏参数则默认进入满宽，不退化成窄框。
 */
export function parseLabFullscreenInitialViewport(url: string): {preset: LabFullscreenPreset | "custom"; width: number | null} {
    try {
        const vp = (new URL(url).searchParams.get("vp") ?? "").trim();
        if (!vp || vp === "free") return {preset: "auto", width: null};
        if (vp === "1440" || vp === "1280") {
            const w = Number(vp);
            return {preset: vp, width: w};
        }
        const match = /^(\d{1,5})x(\d{1,5})$/u.exec(vp);
        if (match) {
            const w = Number(match[1]);
            if (w >= 1280) {
                const clamped = clampLabCanvasWidth(w, LAB_MAX_CANVAS_WIDTH);
                return {preset: matchLabFullscreenPreset(clamped), width: clamped};
            }
        }
    } catch {
        // URL 非法时安全回落满宽
    }
    return {preset: "auto", width: null};
}

/** 当全屏目标宽超出当前浏览器舞台可用宽度时，计算平滑等比缩放因子；足够宽时返回 1（1:1 无缩放）。 */
export function computeLabFullscreenScale(targetWidth: number | null, areaWidth: number): number {
    if (targetWidth === null || !Number.isFinite(areaWidth) || areaWidth <= 0) return 1;
    const availW = Math.max(LAB_MIN_CANVAS_WIDTH, Math.floor(areaWidth - FULLSCREEN_TRAY_INSET_X));
    if (targetWidth <= availW) return 1;
    const scale = availW / targetWidth;
    return scale < 0.995 ? scale : 1;
}

export function formatLabFullscreenDims(width: number, height: number, scale: number): string {
    if (width <= 0 || height <= 0) return "";
    if (scale > 0 && scale < 0.995) {
        return `${width}×${height} (${Math.max(1, Math.round(scale * 100))}%)`;
    }
    return `${width} × ${height}`;
}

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
