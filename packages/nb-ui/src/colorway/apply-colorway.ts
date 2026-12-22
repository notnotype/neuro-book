import {NB_UI_COLORWAY_HOST_CLASS, type NbColorwayVars} from "./colorway-contract";

/**
 * 将配色变量应用到指定 DOM 节点。
 */
export function applyColorwayVars(target: HTMLElement, vars: NbColorwayVars): void {
    for (const [key, value] of Object.entries(vars)) {
        if (typeof value === "string") {
            target.style.setProperty(key, value);
        }
    }
}

/**
 * 应用 nb-ui 配色变量，并确保目标节点带有配色宿主 class。
 */
export function applyColorway(target: HTMLElement, vars: NbColorwayVars): void {
    target.classList.add(NB_UI_COLORWAY_HOST_CLASS);
    applyColorwayVars(target, vars);
}

/** `overrideAccent` 的输入：强调色本身，字色可以另给。 */
export interface NbAccentOverride {
    /** 强调色（`--accent-main`），任意 CSS 颜色。 */
    main: string;
    /** 强调色的字（`--accent-text`）；缺省从 `main` 往正文色混 18%，浅色里压深、深色里提亮，正文大小的字才够对比。 */
    text?: string;
}

/**
 * 在一套现成配色上换强调色，返回新配色、不改原表（下游给 nbook 换品牌色用，w00066 t17 收 StyleLab 反馈）。
 *
 * 强调色在配色合同里是五个变量：`--accent-main`、`--accent-text`、`--accent-bg`（选中项的淡底）、`--selection-bg`（选中文字）、
 * `--border-accent`（强调描边）。只换 `--accent-main` 时另外四个还是原色，界面会一半新一半旧；这里按 nbook 内置配色的比例
 * 从新色推出来，明暗按原表的 `--color-scheme` 分档（暗色的淡底与选区更浓，压在深底上才看得出）。
 * 悬停、按下不是配色变量：组件按 `--accent-main` 往正文色混出来，换了强调色自动跟着变，所以这里没有 hover。
 */
export function overrideAccent(base: NbColorwayVars, accent: NbAccentOverride): NbColorwayVars {
    const dark = base["--color-scheme"] === "dark";
    const textMain = base["--text-main"];
    const border = base["--border-color"];
    return {
        ...base,
        "--accent-main": accent.main,
        "--accent-text": accent.text ?? (textMain === undefined ? accent.main : `color-mix(in srgb, ${accent.main} 82%, ${textMain})`),
        "--accent-bg": `color-mix(in srgb, ${accent.main} ${dark ? 16 : 11}%, transparent)`,
        "--selection-bg": `color-mix(in srgb, ${accent.main} ${dark ? 30 : 22}%, transparent)`,
        "--border-accent": border === undefined ? accent.main : `color-mix(in srgb, ${accent.main} 46%, ${border})`,
    };
}
