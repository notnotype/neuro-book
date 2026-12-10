/**
 * 反馈 e2e 用的探针服务端入口：与 `src/server/testing/fixture-entry.ts` 的装配相同（认领状态根、产品插件加 `test.remote-probe`），
 * 只有 `nbook.feedback` 的定义换成一份带“可推的时钟”的：时刻是系统时刻加上文件里的偏移，到点的计时把一分钟以内的等待缩成几十毫秒。
 *
 * 为什么不用 `feedbackProbePlugin`（`plugins/feedback/testing/probe.ts`）：它用系统时钟，Agent 报告发送前的随机延迟最长 60 秒、
 * 再问要隔 14 天，e2e 等不起也推不动；而 Playwright 在另一个进程里，不能像服务端插件级测试那样直接交一只手动时钟。
 * 环境变量：
 * - `NBOOK_TEST_FEEDBACK_ORIGIN`：收件地址（发行构建为真），同探针；
 * - `NBOOK_E2E_CLOCK_FILE`：偏移文件。内容是毫秒数，每次取时刻时现读；文件不在或读不出按 0。用例写文件“推时钟”。
 *
 * 计时：自动取清单的延迟（1 到 10 分钟之间的任一值）缩成 20 毫秒；不满 1 分钟的等待（Agent 报告的随机延迟）缩成 `SHORT_MS`；
 * 更长的（7 天过期、1 天的限流上限）照常，由偏移推过去：过期按时刻判，读的时候就算。
 *
 * 与产品装配的差别只在这一份定义；入口其余部分如有改动要与 `fixture-entry.ts` 一起改（那份读环境变量的开关更多：开发样例、假迁移）。
 * 只由测试启动。
 */

import "nbook/server/startup-env";
import "nbook/server/omp-process";

import {readFileSync} from "node:fs";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {descriptorsOf} from "nbook/plugin-platform/backend/installed";
import {definitionAt, pluginsAt, productPlugins, thirdPartyDefinition} from "nbook/manifest";
import {manifestFormat} from "nbook/plugin-platform-profile";
import {AUTO_DELAY_MIN_MS, AUTO_DELAY_SPAN_MS} from "nbook/plugins/feedback/backend/fetcher";
import {createFeedbackBackendPlugin} from "nbook/plugins/feedback/backend/plugin";
import {systemRandom} from "nbook/plugins/feedback/backend/sender";
import {readServerConfig} from "nbook/server/config";
import {serverPlugin} from "nbook/server/plugins";
import {startServer} from "nbook/server/start";
import {claimMigratePrepare} from "nbook/server/state-startup";
import {createTestPlugin, TEST_PLUGIN_IDS} from "nbook/server/testing/test-plugins";
import type {TestPluginId} from "nbook/server/testing/test-plugins";
import {remoteProbeDescriptor} from "nbook/shared/testing/remote-probe-contract";

const origin = process.env.NBOOK_TEST_FEEDBACK_ORIGIN ?? "";
const clockFile = process.env.NBOOK_E2E_CLOCK_FILE ?? "";

/** 自动取清单的延迟范围（`fetcher.ts`）：落在它里面的计时缩成 20 毫秒，与随机数是哪一次取的无关。 */
const AUTO_DELAY_SHORT_MS = 20;
const SHORT_MS = 100;

function offset(): number {
    if (clockFile === "") return 0;
    try {
        const value = Number(readFileSync(clockFile, "utf8").trim());
        return Number.isFinite(value) ? value : 0;
    } catch {
        return 0;
    }
}

function shortened(ms: number): number {
    if (ms >= AUTO_DELAY_MIN_MS && ms < AUTO_DELAY_MIN_MS + AUTO_DELAY_SPAN_MS) return AUTO_DELAY_SHORT_MS;
    return ms < AUTO_DELAY_MIN_MS ? Math.min(ms, SHORT_MS) : ms;
}

const clock: RuntimeClock = {
    now: () => systemClock.now() + offset(),
    schedule: (callback, ms) => systemClock.schedule(callback, shortened(ms)),
};

// 随机数一直取系统的密码学随机源：服务端插件启动时好几处都取随机数（自动取清单的延迟、Agent 报告的随机延迟），按“第几次取”固定一个值
// 会被先取的那一处拿走（探针 `feedbackProbePlugin` 就是这样让问卷的自动取清单落空的）；延迟的长短由上面的 `schedule` 按范围缩短。
const feedback = createFeedbackBackendPlugin({release: true, origin, random: systemRandom, clock});

const requested = (process.env.NBOOK_TEST_PLUGINS ?? "").split(",").filter(Boolean);
const unknown = requested.filter((id) => !(TEST_PLUGIN_IDS as ReadonlyArray<string>).includes(id));
if (unknown.length > 0) throw new Error(`未知测试插件：${unknown.join(", ")}`);

const manifest = productPlugins;
const config = readServerConfig(process.argv.slice(2), process.env, process.cwd());
const startup = await claimMigratePrepare({config, kind: "fixture", migrations: undefined});
if (!startup.ok) process.exit(startup.exitCode);
const {claim, migrated, prepared} = startup;

const server = startServer({
    config,
    claim,
    migrated,
    manifest: [...manifest, ...[remoteProbeDescriptor].filter((descriptor) => requested.includes(descriptor.id))],
    stopInput: config.stopStdin ? process.stdin : null,
    devTask: undefined,
    projectEntry: join(import.meta.dir, "..", "..", "src", "project", "testing", "fixture-entry.ts"),
    prepared,
    plugins: (context) => [
        ...pluginsAt("server", manifest).map((plugin) => definitionAt("server", plugin, plugin.locations.includes("server") ? (plugin.id === "nbook.feedback" ? feedback : null) ?? serverPlugin(plugin.id, context) : undefined)),
        ...requested.map((id) => createTestPlugin(id as TestPluginId)),
        ...pluginsAt("server", descriptorsOf(context.installed, manifestFormat)).map(thirdPartyDefinition),
    ],
    onListening: (url) => {
        console.log(`Listening on ${url}`);
    },
    onRpcListening: (url) => {
        console.log(`RPC listening on ${url}`);
    },
});
const {exitCode} = await server.stopped;
process.exit(exitCode);
