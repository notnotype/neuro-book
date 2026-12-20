import type {ThemeDeclaration} from "./themes";

type Look = ThemeDeclaration["light"];

/**
 * 主工作台的两套配色（docs/specs/theme/skins.md 输出 20）：米黄是缺省主题，缃黄是另一套，各有亮暗。三档底色是窗体底（`--bg-main`）、岛（`--bg-sidebar`）、
 * 正文那张纸（`--bg-panel`），`--bg-subtle` 是没选中的标签；次要文字按它们落的底算到不低于 4.5。外壳与标签的别的颜色由主题包从这些推出来（`themes/nbook/vars.css` 的 `--shell-*`、`--editor-tab-*`）。
 *
 * 写在这里而不是主题包的配色里：小说站、插件市场等也用 `nbook` 主题包，它们的外观不跟着变。
 */
const DIVIDER = {light: "color-mix(in srgb, var(--text-main) 8%, transparent)", dark: "color-mix(in srgb, var(--text-main) 7%, transparent)"} as const;

const LIGHT_STATUS = {
    "--status-info": "#1d637d", "--status-success": "#27693c", "--status-warning": "#85500f", "--status-danger": "#a8352b",
    "--shadow-color": "#4a3a1c", "--overlay-bg": "rgba(74, 58, 28, 0.20)",
} as const;
const DARK_STATUS = {
    "--status-info": "#6bc4d8", "--status-success": "#74c48e", "--status-warning": "#dfa552", "--status-danger": "#ee8f84",
    "--shadow-color": "#000000", "--overlay-bg": "rgba(0, 0, 0, 0.38)",
} as const;

/** 米黄：暖白的纸，靛蓝强调。 */
export const BEIGE_LOOKS: {readonly light: Look; readonly dark: Look} = {
    light: {
        colors: {
            "--color-scheme": "light",
            "--bg-main": "#e6e1d5", "--bg-panel": "#fffdf7", "--bg-sidebar": "#f5f2ea", "--bg-subtle": "#ece7dc", "--bg-input": "#fffdf7", "--bg-hover": "#e8e5dd",
            "--text-main": "#1f1c17", "--text-secondary": "#423f39", "--text-muted": "#595650", "--text-inverse": "#ffffff",
            "--border-color": "#dbd6cb", "--border-strong": "#bcb4a5", "--border-accent": "#32577d",
            "--accent-main": "#32577d", "--accent-bg": "rgba(50, 87, 125, 0.11)", "--accent-text": "#32577d",
            "--selection-bg": "rgba(50, 87, 125, 0.24)",
            ...LIGHT_STATUS,
        },
        vars: {"--divider": DIVIDER.light},
    },
    dark: {
        colors: {
            "--color-scheme": "dark",
            "--bg-main": "#0e0e0c", "--bg-panel": "#23221d", "--bg-sidebar": "#191815", "--bg-subtle": "#1e1d19", "--bg-input": "#23221d", "--bg-hover": "#312f2a",
            "--text-main": "#e6e2d8", "--text-secondary": "#cdc9c0", "--text-muted": "#aba79f", "--text-inverse": "#13120f",
            "--border-color": "#2e2c25", "--border-strong": "#524e41", "--border-accent": "#93b5da",
            "--accent-main": "#93b5da", "--accent-bg": "rgba(147, 181, 218, 0.16)", "--accent-text": "#93b5da",
            "--selection-bg": "rgba(147, 181, 218, 0.28)",
            ...DARK_STATUS,
        },
        vars: {"--divider": DIVIDER.dark},
    },
};

/** 缃黄：浅黄的旧绢，纸比岛深一点，橄榄色强调。 */
export const XIANG_LOOKS: {readonly light: Look; readonly dark: Look} = {
    light: {
        colors: {
            "--color-scheme": "light",
            "--bg-main": "#dfd7c4", "--bg-panel": "#ede6d5", "--bg-sidebar": "#f7f3e8", "--bg-subtle": "#f2ecde", "--bg-input": "#ede6d5", "--bg-hover": "#e1dac9",
            "--text-main": "#2a2212", "--text-secondary": "#463e2f", "--text-muted": "#5e5748", "--text-inverse": "#ffffff",
            "--border-color": "#ddd7ca", "--border-strong": "#bdb5a4", "--border-accent": "#5a5716",
            "--accent-main": "#5a5716", "--accent-bg": "rgba(90, 87, 22, 0.11)", "--accent-text": "#5a5716",
            "--selection-bg": "rgba(90, 87, 22, 0.24)",
            ...LIGHT_STATUS,
        },
        vars: {"--divider": DIVIDER.light},
    },
    dark: {
        colors: {
            "--color-scheme": "dark",
            "--bg-main": "#11100b", "--bg-panel": "#28241b", "--bg-sidebar": "#1c1a13", "--bg-subtle": "#221f17", "--bg-input": "#28241b", "--bg-hover": "#353128",
            "--text-main": "#e9e2d0", "--text-secondary": "#d3cdbc", "--text-muted": "#afaa9b", "--text-inverse": "#13120f",
            "--border-color": "#312d23", "--border-strong": "#544f40", "--border-accent": "#c6c27a",
            "--accent-main": "#c6c27a", "--accent-bg": "rgba(198, 194, 122, 0.16)", "--accent-text": "#c6c27a",
            "--selection-bg": "rgba(198, 194, 122, 0.28)",
            ...DARK_STATUS,
        },
        vars: {"--divider": DIVIDER.dark},
    },
};
