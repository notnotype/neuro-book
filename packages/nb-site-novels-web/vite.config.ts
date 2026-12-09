import {resolve} from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import {defineConfig} from "vite";

import {devApiProxy} from "./build/dev-proxy";

/**
 * 官方小说站前端：根是 src，产物进 dist（不入库）。镜像构建时由 `nb-site-server/image/build.ts`
 * 通过 `--outDir` 直接输出到 `dist/image/novels-web/`，并复制 `web/legal-manifest.json` 校验一致。
 */
export default defineConfig(({command, isPreview}) => ({
    root: resolve(import.meta.dirname, "src"),
    base: "/",
    plugins: [vue(), tailwindcss()],
    server: command === "serve" && isPreview !== true ? {proxy: devApiProxy(process.env)} : {},
    build: {
        outDir: resolve(import.meta.dirname, "dist"),
        emptyOutDir: true,
        chunkSizeWarningLimit: 600,
        rolldownOptions: {
            checks: {pluginTimings: false},
            treeshake: {
                moduleSideEffects: [
                    // 两个工作区包的出口都是汇总文件：标上无副作用，没用到的组件才不会跟着进访客的入口（`tests/build.test.ts`）。
                    {test: /\/nb-ui\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                    {test: /\/nb-site-shell\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                ],
            },
        },
    },
}));
