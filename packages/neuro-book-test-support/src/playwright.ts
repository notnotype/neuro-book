/**
 * Playwright 配置共用入口：统一提供并发上限默认值与重任务锁 globalSetup。
 */

import {basename, dirname} from "node:path";
import {fileURLToPath} from "node:url";

import {acquireHeavySlot, shouldSkipPlaywrightHeavySlot} from "@notnotype/neuro-book-test-support/heavy-lock";

export {playwrightWorkers} from "@notnotype/neuro-book-test-support/runner-limits";

/** 传给 `defineConfig({ globalSetup: playwrightGlobalSetup })` 的绝对路径，不受工作目录与模块解析规则影响。 */
export const playwrightGlobalSetup = fileURLToPath(import.meta.url);

export interface PlaywrightGlobalSetupConfig {
    readonly configFile?: string;
    readonly rootDir?: string;
}

function playwrightSlotLabel(config: PlaywrightGlobalSetupConfig | undefined): string {
    const anchor = config?.configFile ? dirname(config.configFile) : (config?.rootDir ?? process.cwd());
    const name = basename(anchor) === "e2e" ? basename(dirname(anchor)) : basename(anchor);
    return `playwright:${name || "e2e"}`;
}

/**
 * Playwright globalSetup：直接运行的整包或整文件 e2e 自动占一个重任务槽，
 * 列表、UI、调试与单用例定位（`-g`/`--grep`/`file:line`）跳过；外层已由 heavy 包裹时不重复占槽。
 */
export default async function globalSetup(config?: PlaywrightGlobalSetupConfig): Promise<() => Promise<void>> {
    if (shouldSkipPlaywrightHeavySlot({argv: process.argv, env: process.env})) {
        return async () => {};
    }
    const slot = await acquireHeavySlot({label: playwrightSlotLabel(config)});
    return async () => {
        await slot?.release();
    };
}
