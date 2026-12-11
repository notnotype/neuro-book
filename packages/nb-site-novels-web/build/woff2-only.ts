import type {Plugin} from "postcss";

/**
 * 去掉 `@font-face` 里多余的 woff 源，让产物只带 woff2。
 *
 * 上游 `@fontsource/*` 的每个样式表都写成 `url(…woff2) format('woff2'), url(…woff) format('woff')`，也没有只含 woff2 的版本。
 * 支持本站其余语法的浏览器都认 woff2，从不请求 woff，Vite 却照样把它们发进产物（或内联进样式表）。
 *
 * 放在站点的构建配置而不是 `nb-reader`：只有站点的产物会部署。别的宿主也要部署阅读字体时再搬进共用包。
 *
 * 必须用 `Once`：`fonts.css` 的 `@import` 由 Vite 内部的 postcss-import 在它的 `Once` 里展开，不经过 Vite 插件链；
 * 之后 Vite 改写 `url()` 的插件也在 `Once` 里发出文件。用户的 PostCSS 插件排在两者之间，换成访问器（`Declaration`）
 * 就晚于发文件了。
 */
export const woff2Only: Plugin = {
    postcssPlugin: "nb-woff2-only",
    Once(root, {list}) {
        root.walkAtRules("font-face", (face) => {
            face.walkDecls("src", (src) => {
                const sources = list.comma(src.value);
                // 没有 woff2 的字面原样保留，删了就一个源也不剩。
                if (!sources.some((source) => WOFF2.test(source))) return;
                src.value = sources.filter((source) => !WOFF.test(source)).join(", ");
            });
        });
    },
};

const WOFF2 = /format\(\s*(["']?)woff2\1\s*\)/u;
const WOFF = /format\(\s*(["']?)woff\1\s*\)/u;
