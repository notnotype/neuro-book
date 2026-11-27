/**
 * `nbook.stats` 的服务端入口（docs/specs/stats/local.md）：按调用方提供记数服务 `statsKey`，提供只读服务 `statsReadKey`，与远程合同
 * `nbook.stats/record`（项目子进程与窗口的送数端送批）、`nbook.stats/read`、`nbook.stats/admin`。
 *
 * 指标的声明每次记数时现查（`context.declarations.get`）：声明者被停用、卸掉或声明被拒之后，它的记数立刻不再收，已落盘的数照样能读。
 * 停止的先后：依赖本入口的入口先停（它们的门面随之放掉），然后 `onStop` 撤销错误码的观察者、写最后一批，最后才轮到 Storage（它是依赖）。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {clockKey} from "nbook/shared/host";

import {descriptor} from "../plugin";
import {ERROR_CODES_METRIC, METRICS_POINT, metricsPoint, statsAdminContract, statsKey, statsReadContract, statsReadKey, statsRecordContract} from "../shared/contracts";
import type {MetricDeclaration} from "../shared/contracts";
import {observeErrorCodes} from "../shared/error-codes";
import {StatsEngine} from "./engine";

export const statsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    // 服务端的定义要自己带贡献点：`definitionAt` 只在插件没有该处入口时才用描述里的（plugin-platform/shared/definitions.ts）。
    contributionPoints: [metricsPoint],
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: clockKey}, {key: storageKey}],
        provides: [statsKey, statsReadKey],
        remoteProvides: [statsRecordContract, statsReadContract, statsAdminContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const engine = new StatsEngine({
                storage: context.services.require(storageKey),
                clock: context.services.require(clockKey),
                lookup: (metric) => {
                    const found = context.declarations.get<MetricDeclaration>(METRICS_POINT, metric);
                    return found === null ? null : {plugin: found.plugin, declaration: found.declaration};
                },
                report: (level, event, message, data) => {
                    diagnostics.record({level, event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
                },
            });
            await engine.start();
            // 错误码直接记进本进程的引擎（stats/local.md 输出 10）。先撤销观察者再写最后一批：之后的记录不再计，也不会被已停的引擎
            // 当作丢弃。
            let stopObserving: (() => void) | null = null;
            context.onStop(async () => {
                stopObserving?.();
                await engine.stop();
            });
            const own = engine.facade(descriptor.id);
            stopObserving = observeErrorCodes(diagnostics, (label) => own.countLabeled(ERROR_CODES_METRIC, label));
            const reader = engine.reader;
            return {
                services: [provideServicePerConsumer(statsKey, (consumer) => engine.facade(consumer.plugin)), provideService(statsReadKey, reader)],
                remote: [
                    // 送来的批同步进内存里的攒批就回应：回应只说明收到了，不说明写下去了（写入失败按降级计少计，与本进程里的记数一样）。
                    provideRemote(statsRecordContract, (consumer) => ({
                        methods: {
                            push: (batch, call) => {
                                engine.acceptBatch(consumer, batch);
                                return call.ok(null);
                            },
                        },
                    })),
                    provideRemote(statsReadContract, () => ({
                        methods: {
                            range: async ({from, to, metrics}, call) => {
                                const read = await reader.range(from, to, metrics);
                                if (read.ok) return call.ok(read.value);
                                if (read.code === "metric_unknown") return call.fail("metric_unknown", {metric: read.metric});
                                return read.code === "invalid_day" ? call.fail("invalid_day", {detail: read.detail}) : call.fail("stats_unavailable", {detail: read.detail});
                            },
                            day: async ({day}, call) => {
                                const read = await reader.day(day);
                                if (read.ok) return call.ok(read.value);
                                return read.code === "invalid_day" ? call.fail("invalid_day", {detail: read.detail}) : call.fail("stats_unavailable", {detail: read.detail});
                            },
                            status: (_input, call) => call.ok(reader.status()),
                        },
                    })),
                    provideRemote(statsAdminContract, () => ({
                        methods: {
                            clear: async (_input, call) => {
                                const cleared = await engine.clear();
                                return cleared.ok ? call.ok({clearedAt: cleared.clearedAt}) : call.fail("stats_unavailable", {detail: cleared.detail});
                            },
                        },
                    })),
                ],
            };
        },
    })],
};
