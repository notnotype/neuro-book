import {resolve} from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import {defineConfig} from "vite";

import {devApiProxy} from "./build/dev-proxy";
import {woff2Only} from "./build/woff2-only";

/**
 * 官方小说站前端：根是 src，产物进 dist（不入库）。镜像构建时由 `nb-site-server/image/build.ts`
 * 通过 `--outDir` 直接输出到 `dist/image/novels-web/`，并复制 `web/legal-manifest.json` 校验一致。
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
        // 缺省 4 KiB 以下就内联，阅读字体有几个很小的字片。别的素材仍按缺省。
        assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
        // 写作台块（TipTap、ProseMirror、Markdown 编解码器与写作台页面本身，未压缩约 960 kB）只有写作台页面用到，按需加载，登录作者打开写作台时下载一次；
        // 不拆块：拆开后总量不变，只多几次请求。访客入口的体积由 `tests/build.test.ts` 的闭包上限管，不靠这条警告。编辑器依赖变大到超过这个值时先看是不是
        // 带进了不该进的东西（例如 TypeBox）。
        chunkSizeWarningLimit: 1100,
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
