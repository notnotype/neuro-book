/**
 * 布局用的文字宽度估算。布局在没有 DOM 的地方也要算出同样的坐标（测试、首帧之前），所以不量真实字体；按界面字体偏宽取值，
 * 估宽一点只是卡片多留些白，估窄了才会裁字。
 */

const WIDE = /[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;

/** 单个字相对字号的宽度：全角按 1，大写与数字略宽于小写。 */
function advance(symbol: string): number {
    if (WIDE.test(symbol)) return 1;
    if (/[A-Z0-9%&@MWmw]/u.test(symbol)) return 0.66;
    if (/[\s.,:;'|!ilj()[\]]/u.test(symbol)) return 0.34;
    return 0.56;
}

export function textWidth(text: string, fontSize: number): number {
    let units = 0;
    for (const symbol of text) units += advance(symbol);
    return units * fontSize;
}

/** 放不下时从末尾截断并补省略号；按码点截，不劈开代理对。 */
export function fitText(text: string, maxWidth: number, fontSize: number): string {
    if (textWidth(text, fontSize) <= maxWidth) return text;
    const room = maxWidth - fontSize;
    let used = 0;
    let kept = "";
    for (const symbol of text) {
        const next = advance(symbol) * fontSize;
        if (used + next > room) break;
        used += next;
        kept += symbol;
    }
    return `${kept.trimEnd()}…`;
}
