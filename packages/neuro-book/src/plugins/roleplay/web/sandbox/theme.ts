/** 把应用此刻的颜色与字体交给卡片（docs/specs/roleplay/trial.md 输出 38）：只交算好的值，卡片够不到宿主的样式表。 */

import type {CardTheme} from "../../shared/card-client";

const COLORS = [
    "--bg-main", "--bg-panel", "--bg-sidebar", "--bg-subtle", "--bg-input", "--bg-hover", "--text-main", "--text-secondary", "--text-muted", "--text-inverse", "--border-color", "--border-strong", "--border-accent",
    "--accent-main", "--accent-bg", "--accent-text", "--status-info", "--status-success", "--status-warning", "--status-danger", "--selection-bg",
] as const;
/** 右边是应用里的名字：正文与强调用扮演自己的两种字体。 */
const FONTS = {"--font-ui": "--font-ui", "--font-mono": "--font-mono", "--font-prose": "--rp-font-prose", "--font-emphasis": "--rp-font-emphasis"} as const;

/** 变量的值会写进 `<style>`：会提前结束声明或标签的不要。 */
const safe = (value: string): boolean => value !== "" && value.length < 400 && !/[;{}<>\\]|url\(/iu.test(value);

export function readCardTheme(element: Element): CardTheme {
    const style = getComputedStyle(element);
    const pairs = [...COLORS.map((name) => [name, name] as const), ...Object.entries(FONTS)];
    return {
        appearance: document.documentElement.dataset["nbAppearance"] === "dark" ? "dark" : "light",
        tokens: Object.fromEntries(pairs.map(([name, from]) => [name, style.getPropertyValue(from).trim()] as const).filter(([, value]) => safe(value))),
    };
}

/** 换主题、换明暗、改配色时调用；都落在根元素的属性上。 */
export function watchCardTheme(changed: () => void): () => void {
    const observer = new MutationObserver(changed);
    observer.observe(document.documentElement, {attributes: true, attributeFilter: ["class", "style", "data-nb-theme", "data-nb-appearance"]});
    return () => observer.disconnect();
}
