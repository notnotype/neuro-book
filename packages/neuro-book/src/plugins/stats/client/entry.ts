/**
 * 送数端的入口（项目子进程与窗口共用，docs/specs/stats/local.md 输入的“记数服务”）：按调用方提供 `statsKey`，每个调用方一个
 * `StatsSender`，把它的记数以它自己的身份经代理送到服务端的 `nbook.stats/record`。
 *
 * 为什么经代理（`context.remote.on(调用方)`、入口声明 `remoteDelegates`），不用入口自己的 `context.remote`：
 * - 收口时要送最后一批。入口自己的远程访问绑着本入口作用域的停止信号，入口一停（含整个运行实例停止）就以 `cancelled` 结算，
 *   释放函数里再发的请求一个也送不出去；代理门面的释放函数运行期间，经代理的调用仍可用（runtime/plugin-channel.md 输出 10）。
 * - 服务端从内核填的身份知道是哪个插件记的数（`consumer.plugin`，`via` 为 `nbook.stats`），请求体里不带插件 id。
 *
 * 错误码（输出 10）是统计插件自己的指标，没有可代理的调用方：入口另建一个 `StatsSender`，经入口自己的远程访问送。代价是上面第一条：
 * 入口收口时这条访问已经取消，最后一批（至多 5 秒内的错误码）以 `cancelled` 送不出去，只留一条 `stats.push-failed`；之后没有
 * 下一批，这几次少计报不到服务端的状态里。
 *
 * 指标的声明在这里同样查得到（顶层声明三个位置都登记，`plugin-platform/shared/definitions.ts` 的 `definitionAt`）：送数端按它在本地
 * 合并与放标签。客户端的门面没有 `status`：可用状态只在服务端的只读接口上查，送数端的本地计数随下一批报过去（stats/local.md 输出 11）。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {DiagnosticsService} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";

import {clockKey} from "nbook/shared/host";

import {ERROR_CODES_METRIC, METRICS_POINT, STATS_PLUGIN, statsKey, statsRecordContract} from "../shared/contracts";
import type {MetricDeclaration, MetricLookup, StatsService} from "../shared/contracts";
import {observeErrorCodes} from "../shared/error-codes";
import {StatsSender} from "./sender";
import type {StatsSenderOptions} from "./sender";

export function statsSenderEntry(location: "project" | "browser"): PluginEntryDefinition {
    return defineEntry({
        id: location,
        location,
        // 随启动激活：错误码要从实例一开始就观察（补交只够得着有界缓冲里还在的），不能等到有插件依赖 `statsKey` 才激活。
        activationEvents: ["onStartup"],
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

            // 统计自己的送数端：观察者只往它的本地批里加（同步、只改内存），由它的计时器送出。
            const own = new StatsSender({
                clock,
                plugin: STATS_PLUGIN,
                lookup,
                push: (batch, options) => context.remote.use(statsRecordContract).push(batch, options),
                lost: lostReporter(diagnostics, STATS_PLUGIN),
            });
            let stopObserving: (() => void) | null = null;
            context.onStop(async () => {
                stopObserving?.();
                await own.close();
            });
            stopObserving = observeErrorCodes(diagnostics, (label) => own.service.countLabeled(ERROR_CODES_METRIC, label));

            const stats = provideServicePerConsumer(
                statsKey,
                (consumer): StatsService => {
                    const sender = new StatsSender({
                        clock,
                        plugin: consumer.plugin,
                        lookup,
                        push: (batch, options) => context.remote.on(consumer).use(statsRecordContract).push(batch, options),
                        lost: lostReporter(diagnostics, consumer.plugin),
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

/** 一批没送到时留的诊断；`plugin` 是这一批记在谁的名下。 */
function lostReporter(diagnostics: DiagnosticsService, plugin: string | null): StatsSenderOptions["lost"] {
    return (calls, {code, cause, detail}) => {
        diagnostics.record({
            level: "warn",
            event: "stats.push-failed",
            // 同一个失败码在下一次送成功之前只记这一条（`StatsSender` 去重），之后没送到的批只计进少计。
            message: "a stats batch did not reach the server; its counts are lost",
            // 失败码不放进 `data.code`：那里的码按错误码计数（stats/local.md 输出 10），这条只是警告。
            data: {
                plugin,
                failure: code,
                calls,
                ...(cause === undefined ? {} : {cause}),
                ...(detail === undefined ? {} : {detail: typeof detail === "string" ? detail : JSON.stringify(detail)}),
            },
            source: {plugin: STATS_PLUGIN},
        });
    };
}
