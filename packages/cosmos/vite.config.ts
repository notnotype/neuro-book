/**
 * Cosmos 前端构建与开发配置：Tailwind v4 + Vue 3，关闭依赖发现避免关闭时挂起。
 */

import {fileURLToPath} from "node:url";

import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import {defineConfig} from "vite";

export const BROWSER_TARGETS = ["chrome119", "edge119", "firefox124", "safari17.4"];

const packageRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
    root: `${packageRoot}src/web`,
    cacheDir: `${packageRoot}node_modules/.vite`,
    plugins: [vue(), tailwindcss()],
    resolve: {
        alias: [
            {find: /^cosmos\//u, replacement: `${packageRoot}src/`},
        ],
    },
    optimizeDeps: {
        noDiscovery: true,
        include: [
            "vue",
            "@vue/reactivity",
            "vue-router",
            "reka-ui",
            "@vueuse/core",
            "clsx",
            "tailwind-merge",
            "typebox",
            "typebox/value",
            "typebox/compile",
            "marked",
            "dompurify",
        ],
    },
    build: {
        outDir: `${packageRoot}dist/web`,
        emptyOutDir: true,
        target: BROWSER_TARGETS,
    },
});
