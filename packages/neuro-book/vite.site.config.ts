/**
 * NeuroBook 官方宣传站（https://neurobook.net/）独立 Vite 构建配置。
 * 产物输出到 `dist/site/`，与桌面产品 `dist/web/` 物理隔离，彻底排除 Lab 与开发入口。
 */
import {fileURLToPath} from "node:url";

import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import {defineConfig} from "vite";

import {BROWSER_TARGETS} from "./vite.config";

const packageRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
    root: `${packageRoot}src/site/web`,
    publicDir: `${packageRoot}src/site/web/public`,
    base: "/",
    cacheDir: `${packageRoot}node_modules/.vite-site`,
    plugins: [
        vue({template: {compilerOptions: {isCustomElement: (tag) => tag.startsWith("neurobook-")}}}),
        tailwindcss(),
    ],
    resolve: {
        alias: [
            {find: /^nbook\//u, replacement: `${packageRoot}src/`},
        ],
    },
    build: {
        outDir: `${packageRoot}dist/site`,
        emptyOutDir: true,
        target: BROWSER_TARGETS,
        // 将 26 个单色 Lobe SVG（各约 0.5–1.8 KB）自动内联为 data URI，消去首屏外 26 次零散图标请求
        assetsInlineLimit: 4096,
        chunkSizeWarningLimit: 700,
        license: {fileName: ".vite/license.json"},
        rolldownOptions: {
            checks: {pluginTimings: false},
            treeshake: {
                moduleSideEffects: [
                    {test: /\/nb-ui\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                ],
            },
        },
    },
});
