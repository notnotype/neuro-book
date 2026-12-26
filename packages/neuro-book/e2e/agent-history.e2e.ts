/**
 * 长会话的打开（docs/specs/agent/conversation.md 输出 5）：合成的 400 轮，经真实服务端、远程层与浏览器，看先显示最近几轮、补齐、往上翻时
 * 位置不动，并打印两个耗时（`history-browser`：最近的回复可读、整条路径补齐）。
 *
 * 与改动前对比：在另一个检出里构建好应用，用 `NB_CHAT_PERF_BASELINE_ROOT=<那个仓库根>` 再跑一遍；这时只量耗时，不验分段显示。
 */
import {spawnSync} from "node:child_process";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {chatInput, openConversationAt} from "./agent-chat";
import {PACKAGE_ROOT, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

let root = "";
let server: ProductServer | null = null;
const baselineRoot = process.env.NB_CHAT_PERF_BASELINE_ROOT;

test.beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-e2e", "agent-history");
    const state = join(root, "state");
    const seed = spawnSync("bun", ["scripts/perf/chat-history.ts", "seed", state, "400"], {cwd: PACKAGE_ROOT, encoding: "utf8"});
    if (seed.status !== 0) throw new Error(seed.stderr || seed.stdout);
    console.log(`history-sample ${seed.stdout.trim()}`);
    server = await startProductServer(state, baselineRoot === undefined ? {} : {packageRoot: join(baselineRoot, "packages/neuro-book")});
});

test.afterAll(async () => {
    if (server !== null) expect(await server.stop()).toBe(0);
    if (root !== "") await rm(root, {recursive: true, force: true});
});

test("最近的回复先可读，补齐后才能发送；往上翻补出更早的，正在读的位置不动", async ({page}, testInfo) => {
    await page.emulateMedia({reducedMotion: "no-preference"});
    await openConversationAt(page, server!.url);
    const sample = page.getByRole("button", {name: /长对话性能样本/u}).first();
    await expect(sample).toBeVisible();
    await page.evaluate(() => {
        const state = {started: performance.now(), readable: null as number | null};
        (window as typeof window & {chatHistoryMetric?: typeof state}).chatHistoryMetric = state;
        // 每帧看一次最后一条回复是不是已经画在视口里；从点下会话算起。
        const measure = () => {
            const messages = document.querySelectorAll<HTMLElement>("[data-agent-stream] [data-role='assistant']");
            const last = messages.item(messages.length - 1);
            if (last?.textContent?.includes("合成回复 399") === true) {
                const box = last.getBoundingClientRect();
                const stream = last.closest<HTMLElement>("[data-agent-stream]")!.getBoundingClientRect();
                if (box.bottom > stream.top && box.top < stream.bottom) {
                    state.readable = performance.now() - state.started;
                    return;
                }
            }
            requestAnimationFrame(measure);
        };
        requestAnimationFrame(measure);
    });
    await sample.click();
    await expect(chatInput(page)).toHaveAttribute("aria-readonly", "false");
    const loadedMs = await page.evaluate(() => performance.now() - (window as typeof window & {chatHistoryMetric: {started: number}}).chatHistoryMetric.started);
    await expect.poll(() => page.evaluate(() => (window as typeof window & {chatHistoryMetric: {readable: number | null}}).chatHistoryMetric.readable)).not.toBeNull();
    const loaded = await page.evaluate((loadedMs) => {
        const state = (window as typeof window & {chatHistoryMetric?: {started: number; readable: number | null}}).chatHistoryMetric!;
        return {readableMs: state.readable, loadedMs, messages: document.querySelectorAll("[data-agent-stream] [data-role]").length, markdown: document.querySelectorAll("[data-markdown-display]").length};
    }, loadedMs);
    await expect(page.getByText("合成回复 399", {exact: false}).first()).toBeVisible();
    console.log(`history-browser ${JSON.stringify(loaded)}`);
    expect(loaded.readableMs).not.toBeNull();
    await page.screenshot({path: testInfo.outputPath("recent-history.png")});

    if (baselineRoot !== undefined) return;
    expect(loaded.messages).toBeLessThanOrEqual(40);
    const before = await page.locator("[data-agent-stream]").evaluate((stream: HTMLElement) => {
        stream.scrollTop = 120;
        const top = stream.getBoundingClientRect().top;
        const anchor = Array.from(stream.querySelectorAll<HTMLElement>("[data-role] p")).find((item) => {
            const rect = item.getBoundingClientRect();
            return rect.bottom > top && rect.top < top + stream.clientHeight;
        })!;
        (window as typeof window & {historyAnchor?: HTMLElement}).historyAnchor = anchor;
        return {top: anchor.getBoundingClientRect().top - top, text: anchor.textContent};
    });
    await expect.poll(() => page.locator("[data-agent-stream] [data-role]").count()).toBeGreaterThan(40);
    await expect.poll(() => page.evaluate((before) => {
        const anchor = (window as typeof window & {historyAnchor?: HTMLElement}).historyAnchor!;
        const stream = document.querySelector<HTMLElement>("[data-agent-stream]")!;
        return anchor.isConnected ? Math.abs(anchor.getBoundingClientRect().top - stream.getBoundingClientRect().top - before.top) : Infinity;
    }, before)).toBeLessThanOrEqual(2);
    await page.screenshot({path: testInfo.outputPath("older-history.png")});
});
