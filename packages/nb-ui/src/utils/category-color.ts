/**
 * 分类色的配方：调用方给一个任意的 CSS 颜色，算出小标签（`Badge`、`Chip`、`TagInput` 的项）用的几个颜色。
 *
 * 字色是分类色 45% 加正文色 55%：状态色的配方（65%）是为六个调好的状态色定的，分类色常是浅色（黄、青柠、薄荷），
 * 在亮色主题里 65% 只有 2.9 到 3.7:1；45% 时 16 个代表色（视角色板的八个深色、黄、青柠、薄荷、粉、橙、蓝、红、青）
 * 在亮色与暗色主题里都不低于 4.5:1（`category-color.test.ts` 按 WCAG 公式算）。很浅的颜色仍由调用方自己选深一档。
 */
export interface CategoryColorTokens {
    /** 字色 */
    readonly fg: string;
    /** 柔光与镂空外观的底 */
    readonly bg: string;
    /** 悬停时的底 */
    readonly bgHover: string;
    /** 描边 */
    readonly border: string;
    /** 实心外观的底：就是这个颜色 */
    readonly solid: string;
}

export const CATEGORY_TEXT_MIX = 45;

/**
 * 浏览器认不认这个颜色。写进自定义属性的无效值不会退回 `var()` 的缺省，读它的声明整条作废（底变透明、描边变成字色），
 * 所以调用方先用它挡掉，让小标签保持缺省的灰。
 */
export function isCategoryColor(color: string | undefined): color is string {
    return color !== undefined && (typeof CSS === "undefined" || CSS.supports("color", color));
}

export function categoryColorTokens(color: string): CategoryColorTokens {
    return {
        fg: `color-mix(in srgb, ${color} ${String(CATEGORY_TEXT_MIX)}%, var(--text-main))`,
        bg: `color-mix(in srgb, ${color} 12%, transparent)`,
        bgHover: `color-mix(in srgb, ${color} 20%, transparent)`,
        border: `color-mix(in srgb, ${color} 30%, transparent)`,
        solid: color,
    };
}
