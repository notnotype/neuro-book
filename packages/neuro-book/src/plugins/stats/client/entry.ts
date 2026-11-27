/**
 * 送数端的入口（项目子进程与窗口共用，docs/specs/stats/local.md 输入的“记数服务”）：按调用方提供 `statsKey`，每个调用方一个
 * `StatsSender`，把它的记数以它自己的身份经代理送到服务端的 `nbook.stats/record`。
 *
 * 为什么经代理（`context.remote.on(调用方)`、入口声明 `remoteDelegates`），不用入口自己的 `context.remote`：
 * - 收口时要送最后一批。入口自己的远程访问绑着本入口作用域的停止信号，入口一停（含整个运行实例停止）就以 `cancelled` 结算，
 *   释放函数里再发的请求一个也送不出去；代理门面的释放函数运行期间，经代理的调用仍可用（runtime/plugin-channel.md 输出 10）。
 * - 服务端从内核填的身份知道是哪个插件记的数（`consumer.plugin`，`via` 为 `nbook.stats`），请求体里不带插件 id。
 *
 * 指标的声明在这里同样查得到（顶层声明三个位置都登记，`plugin-platform/shared/definitions.ts` 的 `definitionAt`）：送数端按它在本地
 * 合并与放标签。客户端的门面没有 `status`：可用状态只在服务端的只读接口上查，送数端的本地计数随下一批报过去（stats/local.md 输出 11）。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";

import {clockKey} from "nbook/shared/host";

import {METRICS_POINT, STATS_PLUGIN, statsKey, statsRecordContract} from "../shared/contracts";
import type {MetricDeclaration, MetricLookup, StatsService} from "../shared/contracts";
import {StatsSender} from "./sender";

export function statsSenderEntry(location: "project" | "browser"): PluginEntryDefinition {
    return defineEntry({
        id: location,
        location,
        dependencies: [{key: diagnosticsKey}, {key: clockKey}],
        provides: [statsKey],
        remoteDelegates: [statsRecordContract],
        activate: (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const clock = context.services.require(clockKey);
            const senders = new WeakMap<StatsService, StatsSender>();
            const lookup: MetricLookup = (metric) => {
                const found = context.declarations.get<MetricDeclaration>(METRICS_POINT, metric);
                return found === null ? null : {plugin: found.plugin, declaration: found.declaration};
            };
            const stats = provideServicePerConsumer(
                statsKey,
                (consumer): StatsService => {
                    const sender = new StatsSender({
                        clock,
                        plugin: consumer.plugin,
                        lookup,
                        push: (batch, options) => context.remote.on(consumer).use(statsRecordContract).push(batch, options),
                        lost: (calls, {code, cause, detail}) => {
                            diagnostics.record({
                                level: "warn",
                                event: "stats.push-failed",
                                // 同一个失败码在下一次送成功之前只记这一条（`StatsSender` 去重），之后没送到的批只计进少计。
                                message: "a stats batch did not reach the server; its counts are lost",
                                // 失败码不放进 `data.code`：那里的码按错误码计数（stats/local.md 输出 10），这条只是警告。
                                data: {
                                    plugin: consumer.plugin,
                                    failure: code,
                                    calls,
                                    ...(cause === undefined ? {} : {cause}),
                                    ...(detail === undefined ? {} : {detail: typeof detail === "string" ? detail : JSON.stringify(detail)}),
                                },
                                source: {plugin: STATS_PLUGIN},
                            });
                        },
                    });
                    senders.set(sender.service, sender);
                    return sender.service;
                },
                // 内核在调用方入口停止（或整个运行实例停止）时调它，并等它完成：最后一批在这里送出并结算。
                {release: (service) => senders.get(service)?.close()},
            );
            return {services: [stats]};
        },
    });
}
