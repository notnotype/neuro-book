/// <reference types="node" />
/**
 * 应用前端源码（`.vue` 与 `.ts`，含插件自持的 `web/lab/` 夹具）只消费已声明的 CSS 变量。
 *
 * 未声明的 `var(--*)` 在浏览器计算值阶段静默退回初始值，构建与类型检查都拦不住（w00039 t48）。
 * 跳过一次性评审草稿（`plugins/lab/web/drafts/`）、nb-ui 展台夹具（`plugins/lab/web/fixtures/`）与独立站点场景（`site/web/`）。
 */

import {readdirSync, readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {dirname, join, relative} from "node:path";

import {describe, expect, it} from "vitest";

import {nbColorwayVarKeys} from "@notnotype/nb-ui/colorway";
import {nbDesignTokens, nbThemeTokens} from "@notnotype/nb-ui/theme";
import {findUndeclaredVars, stripStyleComments, type StyleSource} from "@notnotype/neuro-book-test-support/style-tokens";

import {SKIN_VARS} from "./skin-vars";

const SRC_ROOT = join(import.meta.dirname, "../..");

const isExcludedDir = (rel: string, name: string): boolean =>
    name === "node_modules"
    || name === "dist"
    || name === "testing"
    || rel === "plugins/lab/web/drafts"
    || rel === "plugins/lab/web/fixtures"
    || rel === "site/web";

function collectSources(dir: string, pattern: RegExp): StyleSource[] {
    const out: StyleSource[] = [];
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const full = join(dir, entry.name);
        const rel = relative(SRC_ROOT, full).replaceAll("\\", "/");
        if (entry.isDirectory()) {
            if (!isExcludedDir(rel, entry.name)) out.push(...collectSources(full, pattern));
            continue;
        }
        if (pattern.test(entry.name) && !entry.name.endsWith(".test.ts")) {
            out.push({rel, text: stripStyleComments(readFileSync(full, "utf8"))});
        }
    }
    return out;
}

describe("应用前端的 CSS 变量声明", () => {
    it("用到的 CSS 变量都有声明", () => {
        const require = createRequire(import.meta.url);
        const nbUiSource = dirname(require.resolve("@notnotype/nb-ui/colorway").replace(/colorway[/\\]index\.ts$/u, "index.ts"));
        const nbUiThemesDir = join(dirname(nbUiSource), "themes");
        const declaringTexts = [
            ...["theme.css", "tokens.css", "styles.css"].map((name) => stripStyleComments(readFileSync(join(nbUiSource, name), "utf8"))),
            ...collectSources(nbUiThemesDir, /\.css$/u).map((source) => source.text),
            ...collectSources(SRC_ROOT, /\.css$/u).map((source) => source.text),
        ];
        const sources = collectSources(SRC_ROOT, /\.(vue|ts)$/u);
        expect(findUndeclaredVars({
            sources,
            declaringTexts,
            declared: [...nbColorwayVarKeys, ...nbThemeTokens, ...nbDesignTokens, ...Object.values(SKIN_VARS)],
            // 由外部组件、运行时脚本或索引赋值写入、静态正则识别不到的变量（每项均在消费处带缺省值或由对应组件注入）：
            hostVars: new Set([
                "--nb-dialog-close-room", // nb-ui DialogSurface.vue 写入（DialogSurface.md）
                "--tree-guide-opacity", // nb-tree VirtualTree.vue 写入（VirtualTree.md）
                "--shell-sash-shadow-start", // WorkbenchSurface.vue 以 style["--shell-sash-*"] 赋值
                "--shell-sash-shadow-end",
                "--shell-sash-cap",
                "--shell-sash-fill",
                "--bot-float-head-inset-start", // BotFloatShell.vue 以 vars["--bot-float-*"] 赋值
            ]),
            runtimePrefixes: [
                "--tw-", // Tailwind v4 内部变量
                "--reka-", // reka-ui 运行时尺寸变量
                "--nb-layout-", // nb-layout 布局容器运行时变量
                "--host-loading-", // index.html 启动脚本按 hint 写入
                "--nb-mark-", // AnnotationCard.vue 用模板串 var(--nb-mark-${tone}) 引用 nb-ui 主题已声明的各档颜色
                "--cp-tint-", // “本章剧情”用模板串 var(--cp-tint-${i}) 引用 chapter-plot.css 已声明的 0..6
                "--stats-series-", // StatsPage.vue 用模板串 var(--stats-series-${i}) 引用已声明的 1..4
            ],
        })).toEqual([]);
    });
});
