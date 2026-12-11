/**
 * 宿主合同测试与 e2e 的子进程入口：与 `main.ts` 相同的认领、启动与退出流程，另按 `NBOOK_TEST_PLUGINS`
 * （逗号分隔的测试插件 id）在产品插件之外加入测试插件。有浏览器入口的测试插件（`test.remote-probe`、只有浏览器
 * 入口的 `test.sample-views`）同时加进本进程清单，引导接口才会把它列给测试外壳。项目子进程用项目宿主的测试入口，同样按环境变量加入测试插件。
 * `NBOOK_EXCLUDE_PLUGINS`（逗号分隔的产品插件 id）从本进程清单去掉产品插件，服务端入口也不启动：验证视图机制的用例只要
 * 测试插件的视图，产品视图（资源管理器、Agent 对话）会占住它们假定的位置。别的插件必需的不能去掉，它们会受阻。
 * `NBDEV_SAMPLE=1` 时与开发入口一样放样例作品，样例的包目录由 `NBOOK_TEST_SAMPLE_ROOT` 给出（不写进真实的包目录），
 * 截止可用 `NBOOK_TEST_SAMPLE_TIMEOUT_MS`、`NBOOK_TEST_SAMPLE_STOP_MS` 缩短。
 * `NBOOK_TEST_MIGRATIONS`（一个模块的绝对路径，导出 `migrations`）换掉产品的状态迁移清单，子进程测试用它放会卡住、会失败的
 * 假迁移（`state-migrations/testing/`）；产品入口不读它。
 * 只由测试启动。
 */

// 第一条导入：启动环境要在任何导入 OMP 的模块之前拍下（server/startup-env.ts）。
import "nbook/server/startup-env";
// 第二条：接管 OMP 装的进程级处理（omp-process.ts）。
import "nbook/server/omp-process";

import {join} from "node:path";

import {descriptorsOf} from "nbook/plugin-platform/backend/installed";
import {definitionAt, pluginsAt, productPlugins, thirdPartyDefinition} from "nbook/manifest";
import {readServerConfig} from "nbook/server/config";
import {devSampleEnabled, startDevSample} from "nbook/server/dev/sample";
import {feedbackProbePlugin} from "nbook/plugins/feedback/testing/probe";
import {serverPlugin} from "nbook/server/plugins";
import {startServer} from "nbook/server/start";
import type {StateMigration} from "nbook/server/state-migrations/runner";
import {claimMigratePrepare} from "nbook/server/state-startup";
import {manifestFormat} from "@notnotype/nb-plugin-format/neurobook";
import type {DevTask, StartServerOptions} from "nbook/server/start";
import {remoteProbeDescriptor} from "nbook/shared/testing/remote-probe-contract";
import {testMenusDescriptor} from "nbook/shared/testing/menus-contract";
import {projectViewDescriptor} from "nbook/shared/testing/project-view-contract";
import {sampleViewsDescriptor} from "nbook/shared/testing/sample-views-contract";

import {createTestPlugin, TEST_PLUGIN_IDS} from "./test-plugins";
import type {TestPluginId} from "./test-plugins";

/** 有浏览器入口的测试插件：描述要进本进程清单。只有浏览器入口的（没有服务端定义）不进服务端的插件列表。 */
const BROWSER_TEST_PLUGINS = [remoteProbeDescriptor, sampleViewsDescriptor, testMenusDescriptor, projectViewDescriptor];
const BROWSER_ONLY_IDS: ReadonlyArray<string> = [sampleViewsDescriptor.id, testMenusDescriptor.id, projectViewDescriptor.id];

const requested = (process.env.NBOOK_TEST_PLUGINS ?? "").split(",").filter(Boolean);
const unknown = requested.filter((id) => !(TEST_PLUGIN_IDS as ReadonlyArray<string>).includes(id) && !BROWSER_ONLY_IDS.includes(id));
if (unknown.length > 0) throw new Error(`未知测试插件：${unknown.join(", ")}`);

const excluded = (process.env.NBOOK_EXCLUDE_PLUGINS ?? "").split(",").filter(Boolean);
const notProduct = excluded.filter((id) => !productPlugins.some((plugin) => plugin.id === id));
if (notProduct.length > 0) throw new Error(`只能去掉产品插件：${notProduct.join(", ")}`);
const manifest = productPlugins.filter((plugin) => !excluded.includes(plugin.id));

// 问卷的 e2e 要发行构建加测试收件端的地址，产品装配里这两样是常量：环境变量给了地址时换掉问卷的定义（plugins/feedback/testing/probe.ts）。
const feedbackProbe = feedbackProbePlugin(process.env);

const config = readServerConfig(process.argv.slice(2), process.env, process.cwd());
function sampleTask(): StartServerOptions["devTask"] {
    if (!devSampleEnabled(process.env)) return undefined;
    const packageRoot = process.env.NBOOK_TEST_SAMPLE_ROOT;
    if (!packageRoot) throw new Error("NBDEV_SAMPLE=1 时要给 NBOOK_TEST_SAMPLE_ROOT");
    const milliseconds = (name: string): number | undefined => (process.env[name] ? Number(process.env[name]) : undefined);
    return ({registry, stateRoot}): DevTask => startDevSample({
        registry,
        stateRoot,
        packageRoot,
        report: (line) => console.log(line),
        timeoutMs: milliseconds("NBOOK_TEST_SAMPLE_TIMEOUT_MS"),
        stopMs: milliseconds("NBOOK_TEST_SAMPLE_STOP_MS"),
    });
}

async function testMigrations(): Promise<ReadonlyArray<StateMigration> | undefined> {
    const path = process.env.NBOOK_TEST_MIGRATIONS;
    if (!path) return undefined;
    const loaded = (await import(path)) as {migrations?: unknown};
    if (!Array.isArray(loaded.migrations)) throw new Error(`NBOOK_TEST_MIGRATIONS 的模块 ${path} 没有导出数组 migrations`);
    return loaded.migrations as ReadonlyArray<StateMigration>;
}

// 参数错误（样例缺目录、假迁移模块不对）在认领之前就报出来。
const devTask = sampleTask();
const migrations = await testMigrations();
// 与产品入口一样认领状态根、跑状态迁移、准备第三方插件（安装过的照常登记，插件管理的 e2e 用它）：e2e 与宿主合同测试起的
// 服务端同样受“一个状态根一个实例”约束，也经过迁移。
const startup = await claimMigratePrepare({config, kind: "fixture", migrations});
if (!startup.ok) process.exit(startup.exitCode);
const {claim, migrated, prepared} = startup;

const server = startServer({
    config,
    claim,
    migrated,
    manifest: [...manifest, ...BROWSER_TEST_PLUGINS.filter((descriptor) => requested.includes(descriptor.id))],
    stopInput: config.stopStdin ? process.stdin : null,
    devTask,
    projectEntry: join(import.meta.dir, "..", "..", "project", "testing", "fixture-entry.ts"),
    prepared,
    // 产品插件按产品清单取定义（测试插件不在产品的表里），宿主适配器拿到的上下文仍是含测试插件的清单。
    plugins: (context) => [
        ...pluginsAt("server", manifest).map((plugin) => definitionAt("server", plugin, plugin.locations.includes("server") ? (plugin.id === "nbook.feedback" ? feedbackProbe : null) ?? serverPlugin(plugin.id, context) : undefined)),
        ...requested.filter((id) => !BROWSER_ONLY_IDS.includes(id)).map((id) => createTestPlugin(id as TestPluginId)),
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
