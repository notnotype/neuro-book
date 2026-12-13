import {resolve} from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import {defineConfig} from "vite";

import {devApiProxy} from "./build/dev-proxy";
import {woff2Only} from "./build/woff2-only";

/**
 * 官方插件市场网页：根是 src，产物进 dist（不入库）。镜像构建时由 `nb-site-server/image/build.ts`
 * 通过 `--outDir` 输出到 `dist/image/market-web/`，并复制账号站的 `legal-manifest.json` 保持一致。
 */
export default defineConfig(({command, isPreview}) => ({
    root: resolve(import.meta.dirname, "src"),
    base: "/",
    plugins: [vue(), tailwindcss()],
    css: {postcss: {plugins: [woff2Only]}},
    server: command === "serve" && isPreview !== true ? {proxy: devApiProxy(process.env)} : {},
    build: {
        outDir: resolve(import.meta.dirname, "dist"),
        emptyOutDir: true,
        // 字体不内联：服务端的内容安全策略是 `font-src 'self'`（`nb-site-server/src/web.ts`），`data:` 地址的字片在线上会被拦下、永远用不上。
        assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
        rolldownOptions: {
            checks: {pluginTimings: false},
            treeshake: {
                moduleSideEffects: [
                    // 共用包的出口都是汇总文件：标上无副作用，没用到的组件才不会跟着进访客的入口（`tests/build.test.ts`）。
                    {test: /\/nb-ui\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                    {test: /\/nb-site-shell\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                    {test: /\/nb-layout\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                ],
            },
        },
    },
}));
