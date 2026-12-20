import {resolve} from "node:path";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import {defineConfig} from "vite";

import {devApiProxy} from "./build/dev-proxy";
import {isReleaseBuild, legalDocuments} from "./build/legal-docs";

/**
 * 官方站前端：根是 src，产物进 dist（不入库）。t10 起由镜像的构建脚本把产物放进镜像，由进程入口发出去。
 * 条款正文在构建时转成 HTML；设了 `NB_SITE_RELEASE=1` 的发布构建不收占位正文（`build/legal-docs.ts`）。
 * 设了 `NB_SITE_DEV_API` 时开发服务把接口转给一个真实的 `nb-site serve`（`build/dev-proxy.ts`，用法见本包 `AGENTS.md`）。这一项只在
 * 开发服务里求值：构建与预览服务（浏览器场景用它）不转发，shell 里为开发设着的变量不该让它们起不来或改了它们的行为。
 * 预览服务的 `preview.proxy` 缺省沿用 `server.proxy`，所以预览时 `server` 里也不放。
 */
export default defineConfig(({command, isPreview}) => ({
    root: resolve(import.meta.dirname, "src"),
    base: "/",
    // 站点、nb-ui、外壳包与 reka-ui 的组件都是组合式写法：关掉选项式支持，Vue 运行时少约 1.5 KB（gzip），入口块才在 `tests/build.test.ts` 的上限内。
    // 引入用 `data`、`methods`、`computed` 选项写的组件时，它的这些选项会被静默忽略，要先改回来。
    plugins: [legalDocuments({root: resolve(import.meta.dirname, "src", "legal"), release: isReleaseBuild(process.env)}), vue({features: {optionsAPI: false}}), tailwindcss()],
    server: command === "serve" && isPreview !== true ? {proxy: devApiProxy(process.env)} : {},
    build: {
        outDir: resolve(import.meta.dirname, "dist"),
        emptyOutDir: true,
        // 看板的块带着按需导入的 ECharts，压缩后约 525 KB（gzip 约 175 KB），超过 Vite 缺省的 500 KB 提醒线；它只在管理员点到看板时
        // 才下载。体积由 `tests/build.test.ts` 按 gzip 设上限守着，这里把提醒线放到它上面一点，免得每次构建都报一条已知的警告、
        // 盖住真正的新警告（构建测试断言标准错误为空）。看板再大到超过这条线时先看是不是有人整包导入了 ECharts。
        chunkSizeWarningLimit: 600,
        rolldownOptions: {
            // rolldown 在插件耗时占比高时往 stderr 打 `[PLUGIN_TIMINGS]` 的性能建议。它随机器负载出现，构建本身没有问题；
            // 关掉它，`tests/build.test.ts` 的“stderr 为空”才只挡真警告。选项见 rolldown 1.1 的 `InputOptions.checks`。
            checks: {pluginTimings: false},
            // nb-ui 的 `package.json` 没写 `sideEffects`，rolldown 只能把它的每个源文件都当作有副作用：入口经
            // `@notnotype/nb-ui/components` 那个汇总出口只用了几个组件，汇总里列出的其余组件（对话框、菜单与它们拉进来的 reka-ui）
            // 也全被留下，落进入口块（B4 审查第 19 条：访客入口 gzip 从约 59 KB 涨到 120 KB）。nb-ui 的 `.ts` 与 `.vue` 模块导入时
            // 不做事，在这里声明它们没有副作用，没用到的就摇掉；`.vue?vue&type=style…` 这些样式子模块不在内，用到的组件照样带着样式。
            // nb-ui 自己声明 `sideEffects` 之后这条可以去掉（上游候选）。`tests/build.test.ts` 的入口上限与来源断言守着它。
            // 外壳包同样不写 `sideEffects`、模块导入时不做事，同样声明：汇总出口里没用到的组件不留下。
            // 两个合同包不在这里：前端只从它们不带 schema 的 `./constants` 子路径导入（`tests/boundary.test.ts`）。
            treeshake: {
                moduleSideEffects: [
                    {test: /\/nb-ui\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                    {test: /\/nb-site-shell\/src\/.*\.(?:ts|vue)$/u, sideEffects: false},
                ],
            },
        },
    },
}));
