import type {ThemeDeclaration} from "./themes";

type Look = ThemeDeclaration["light"];

/**
 * 内置纸墨与护眼声明式主题配色（docs/specs/theme/skins.md 输出 12）：只换颜色，不带场景。
 * 统一满足案台（--bg-main）→ 侧栏（--bg-sidebar）→ 稿纸（--bg-panel）三阶明度差与 4.5:1 对比度。
 */
export const EYE_GREEN_LOOKS: {readonly light: Look; readonly dark: Look} = {
    light: {
        colors: {
            "--color-scheme": "light",
            "--bg-main": "#d2e6d3", "--bg-panel": "#e2f2e2", "--bg-sidebar": "#d9ecd9", "--bg-subtle": "#d5e9d6", "--bg-input": "#e8f5e8", "--bg-hover": "#c6dfc7",
            "--text-main": "#1b281e", "--text-secondary": "#38493c", "--text-muted": "#435547", "--text-inverse": "#f4faf4",
            "--border-color": "#bdd5bf", "--border-strong": "#9fbda3", "--border-accent": "#22653f",
            "--accent-main": "#22653f", "--accent-bg": "rgba(34, 101, 63, 0.12)", "--accent-text": "#1d5b38",
            "--status-info": "#1c5f8f", "--status-success": "#1a5f34", "--status-warning": "#7a5200", "--status-danger": "#a42a22",
            "--selection-bg": "rgba(34, 101, 63, 0.22)",
        },
    },
    dark: {
        colors: {
            "--color-scheme": "dark",
            "--bg-main": "#19231d", "--bg-panel": "#212d26", "--bg-sidebar": "#1d2822", "--bg-subtle": "#24312a", "--bg-input": "#28362e", "--bg-hover": "#2f3f36",
            "--text-main": "#dfe9e1", "--text-secondary": "#c2d0c6", "--text-muted": "#adbdb2", "--text-inverse": "#14201a",
            "--border-color": "#33443a", "--border-strong": "#4b5f53", "--border-accent": "#7fc79a",
            "--accent-main": "#7fc79a", "--accent-bg": "rgba(127, 199, 154, 0.16)", "--accent-text": "#8ad0a5",
            "--status-info": "#7dbbe8", "--status-success": "#7fcf9b", "--status-warning": "#e0b35a", "--status-danger": "#f0918a",
            "--selection-bg": "rgba(127, 199, 154, 0.28)",
        },
    },
};

/** 素笺暖（原 eye-sepia 升级）：温润笺纸层次，沉木赭棕主强调色。 */
export const EYE_SEPIA_LOOKS: {readonly light: Look; readonly dark: Look} = {
    light: {
        colors: {
            "--color-scheme": "light",
            "--bg-main": "#eae0c9", "--bg-panel": "#faf4e6", "--bg-sidebar": "#f1e8d4", "--bg-subtle": "#ece2cc", "--bg-input": "#fbf7ec", "--bg-hover": "#e2d6bc",
            "--text-main": "#2a2319", "--text-secondary": "#4e4434", "--text-muted": "#5c513e", "--text-inverse": "#fbf7ec",
            "--border-color": "#d9ccb0", "--border-strong": "#bfaf8c", "--border-accent": "#7b4e1e",
            "--accent-main": "#7b4e1e", "--accent-bg": "rgba(123, 78, 30, 0.12)", "--accent-text": "#6c4317",
            "--status-info": "#1e5c78", "--status-success": "#2c6435", "--status-warning": "#854f0b", "--status-danger": "#a63126",
            "--selection-bg": "rgba(123, 78, 30, 0.22)",
            "--shadow-color": "#3c3120",
            "--overlay-bg": "rgba(60, 49, 32, 0.20)",
        },
    },
    dark: {
        colors: {
            "--color-scheme": "dark",
            "--bg-main": "#1f1b16", "--bg-panel": "#2d2721", "--bg-sidebar": "#26211b", "--bg-subtle": "#2a241e", "--bg-input": "#373028", "--bg-hover": "#3e362d",
            "--text-main": "#eadfca", "--text-secondary": "#cdc2ad", "--text-muted": "#b4a892", "--text-inverse": "#1f1b16",
            "--border-color": "#3f382f", "--border-strong": "#5a5044", "--border-accent": "#d8b26a",
            "--accent-main": "#d8b26a", "--accent-bg": "rgba(216, 178, 106, 0.16)", "--accent-text": "#e0bb76",
            "--status-info": "#83b9e0", "--status-success": "#94c98e", "--status-warning": "#e3b65e", "--status-danger": "#ee9388",
            "--selection-bg": "rgba(216, 178, 106, 0.28)",
            "--shadow-color": "#000000",
            "--overlay-bg": "rgba(0, 0, 0, 0.38)",
        },
    },
};

/** 月影灰：清润冷灰纸墨，月石靛蓝主强调色。 */
export const MOON_GRAY_LOOKS: {readonly light: Look; readonly dark: Look} = {
    light: {
        colors: {
            "--color-scheme": "light",
            "--bg-main": "#e6e8ec", "--bg-panel": "#f9fafb", "--bg-sidebar": "#eff1f4", "--bg-subtle": "#eaedf1", "--bg-input": "#ffffff", "--bg-hover": "#dde1e7",
            "--text-main": "#1b1f24", "--text-secondary": "#4a525d", "--text-muted": "#5b636e", "--text-inverse": "#f9fafb",
            "--border-color": "#d5dae1", "--border-strong": "#b8c0cb", "--border-accent": "#34597c",
            "--accent-main": "#34597c", "--accent-bg": "rgba(52, 89, 124, 0.11)", "--accent-text": "#2b4d6d",
            "--status-info": "#1d5d8c", "--status-success": "#1f6c3d", "--status-warning": "#8a5210", "--status-danger": "#b4312d",
            "--selection-bg": "rgba(52, 89, 124, 0.22)",
            "--shadow-color": "#18202c",
            "--overlay-bg": "rgba(24, 32, 44, 0.20)",
        },
    },
    dark: {
        colors: {
            "--color-scheme": "dark",
            "--bg-main": "#16181c", "--bg-panel": "#23272e", "--bg-sidebar": "#1d2026", "--bg-subtle": "#20242b", "--bg-input": "#2c313a", "--bg-hover": "#313742",
            "--text-main": "#e6eaf0", "--text-secondary": "#b9c2cf", "--text-muted": "#9ca6b5", "--text-inverse": "#16181c",
            "--border-color": "#343b46", "--border-strong": "#485160", "--border-accent": "#76a5cb",
            "--accent-main": "#76a5cb", "--accent-bg": "rgba(118, 165, 203, 0.16)", "--accent-text": "#8ab6db",
            "--status-info": "#74c0e0", "--status-success": "#5bc282", "--status-warning": "#e3a64f", "--status-danger": "#f08880",
            "--selection-bg": "rgba(118, 165, 203, 0.28)",
            "--shadow-color": "#000000",
            "--overlay-bg": "rgba(0, 0, 0, 0.38)",
        },
    },
};
