/**
 * 首次引导第一步的主题缩略图（docs/specs/onboarding/first-run.md）：每个内置主题（工作台的六个与内置插件 theme-study
 * 的书房）亮、暗各一张写作景的截图，由 `scripts/onboarding-thumbnails.ts` 生成。文件与内置主题的对应由 `theme-thumbnails.test.ts` 核对；插件给的主题没有缩略图。
 * 地址写成 `new URL(…, import.meta.url)`，由 Vite 把文件打进构建。
 *
 * 键的先后就是第一步里卡片的先后：前 `FEATURED_THEME_COUNT` 个是主推，直接画出来，其余收在“更多主题”里。
 */

export interface ThemeThumbnails {
    readonly light: string;
    readonly dark: string;
}

/** 第一步直接画出来的主题张数；正文宽时正好一行，窄屏两行两列。 */
export const FEATURED_THEME_COUNT = 4;

export const THEME_THUMBNAILS: Readonly<Record<string, ThemeThumbnails>> = {
    "nbook": {light: new URL("./assets/thumbnails/nbook-light.webp", import.meta.url).href, dark: new URL("./assets/thumbnails/nbook-dark.webp", import.meta.url).href},
    "xiang": {light: new URL("./assets/thumbnails/xiang-light.webp", import.meta.url).href, dark: new URL("./assets/thumbnails/xiang-dark.webp", import.meta.url).href},
    "nbook.theme-study.study": {light: new URL("./assets/thumbnails/nbook.theme-study.study-light.webp", import.meta.url).href, dark: new URL("./assets/thumbnails/nbook.theme-study.study-dark.webp", import.meta.url).href},
    "macos": {light: new URL("./assets/thumbnails/macos-light.webp", import.meta.url).href, dark: new URL("./assets/thumbnails/macos-dark.webp", import.meta.url).href},
    "eye-green": {light: new URL("./assets/thumbnails/eye-green-light.webp", import.meta.url).href, dark: new URL("./assets/thumbnails/eye-green-dark.webp", import.meta.url).href},
    "eye-sepia": {light: new URL("./assets/thumbnails/eye-sepia-light.webp", import.meta.url).href, dark: new URL("./assets/thumbnails/eye-sepia-dark.webp", import.meta.url).href},
    "moon-gray": {light: new URL("./assets/thumbnails/moon-gray-light.webp", import.meta.url).href, dark: new URL("./assets/thumbnails/moon-gray-dark.webp", import.meta.url).href},
};
