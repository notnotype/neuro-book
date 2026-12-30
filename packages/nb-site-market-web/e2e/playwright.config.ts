/**
 * 市场网页的浏览器场景（`bun run test:e2e`，先构建）：对着构建产物（Vite 的预览服务）跑，接口由 `fake-api.ts` 按合同的形状回答。
 * 写法照小说站前端的 `nb-site-novels-web/e2e/playwright.config.ts`：本机 Chrome，减弱动效（几何断言量的是过渡结束后的位置）。
 */

import {defineConfig} from "@playwright/test";

import {resolveAgentPlaywrightRoot} from "@notnotype/neuro-book-test-support/paths";
import {playwrightGlobalSetup, playwrightWorkers} from "@notnotype/neuro-book-test-support/playwright";

/** 预览服务的端口。几个 worktree 同时跑时用环境变量错开；`strictPort` 让端口被占时直接失败，不悄悄换一个。 */
const port = Number(process.env.NB_SITE_MARKET_WEB_E2E_PORT ?? 4380);

export default defineConfig({
    testDir: ".",
    testMatch: "**/*.e2e.ts",
    workers: playwrightWorkers(),
    globalSetup: playwrightGlobalSetup,
    retries: 0,
    timeout: 60_000,
    expect: {timeout: 10_000},
    reporter: [["list"]],
    outputDir: resolveAgentPlaywrightRoot("nb-site-market-web", import.meta.dirname),
    use: {
        baseURL: `http://127.0.0.1:${port}`,
        channel: "chrome",
        headless: true,
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
        contextOptions: {reducedMotion: "reduce"},
    },
    webServer: {
        command: `bun run preview --port ${port} --strictPort --host 127.0.0.1`,
        cwd: `${import.meta.dirname}/..`,
        url: `http://127.0.0.1:${port}/`,
        reuseExistingServer: false,
        timeout: 60_000,
    },
});
