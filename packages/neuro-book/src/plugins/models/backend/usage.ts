/**
 * 模型用量的计数（docs/specs/stats/local.md 输出 9）：把交出去的模型端口包一层，每次 `call` 结束时按回复记进统计。所有经 `modelsKey`
 * 取端口的插件（Agent、plot、以后的）都经过这里，不必各自去记。
 *
 * 包的位置紧贴核心给的 `call`：Agent 的请求记录（`traceModelPort`）包在更外层，所以记录关着时照样计数，记录器自己出错（请求没发出）
 * 也不会被算成一次失败的请求。内核的重试每次都重新调 `call`，所以各算一次，与服务商的账单一致。
 *
 * 计数不改变 `call` 的结果：回复、异常与流式回调都原样交回。计数本身出错（统计的门面已经撤回）只留一条诊断。
 */

import type {ModelPort, ModelRequest, ModelResponse} from "@notnotype/nb-harness/kernel/contracts";

import type {StatsService} from "nbook/plugins/stats/shared/contracts";

import type {ModelsService} from "../shared/contracts";
import {USAGE_METRICS} from "../shared/usage";

/** 拿不到模型名时的标签。 */
const UNKNOWN_MODEL = "unknown";

export type UsageReport = (event: string, message: string, data: Readonly<Record<string, unknown>>) => void;

/** 交回一个 `port()` 给的端口都带计数的模型服务；其余方法原样转给 `service`。 */
export function countingModelsService(service: ModelsService, stats: StatsService, report: UsageReport): ModelsService {
    return {
        port: (profileDefaults) => countingPort(service.port(profileDefaults), stats, report),
        snapshot: () => service.snapshot(),
        onChange: (listener) => service.onChange(listener),
    };
}

function countingPort(port: ModelPort, stats: StatsService, report: UsageReport): ModelPort {
    return {
        resolve(query) {
            const resolution = port.resolve(query);
            if (!resolution.ok) return resolution;
            return {
                ...resolution,
                call: async (request, signal, onDelta, meta) => {
                    let response: ModelResponse;
                    try {
                        response = await resolution.call(request, signal, onDelta, meta);
                    } catch (error) {
                        guarded(report, () => countThrown(stats, request));
                        throw error;
                    }
                    guarded(report, () => countResponse(stats, request, response));
                    return response;
                },
            };
        },
    };
}

function guarded(report: UsageReport, count: () => void): void {
    try {
        count();
    } catch (error) {
        report("models.usage-count-failed", "counting model usage failed; this call is not counted", {error: error instanceof Error ? error.name : typeof error});
    }
}

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value !== "";

/**
 * `call` 抛错（适配器把服务商的失败都交成 `stopReason: "error"` 的回复，抛出来的是调用方或适配器的毛病）：没有回复，标签用请求里的
 * 模型全名，请求里也没有时记 `unknown`。没有用量可加，也不知道服务商收没收，所以不记用量不全。
 */
function countThrown(stats: StatsService, request: ModelRequest): void {
    const label = nonEmpty(request.model) ? request.model : UNKNOWN_MODEL;
    stats.countLabeled(USAGE_METRICS.requests, label);
    stats.countLabeled(USAGE_METRICS.failures, label);
}

/** 标签是实际作答的模型（回复的 `model`），回复里没有时退到请求的。 */
function countResponse(stats: StatsService, request: ModelRequest, response: ModelResponse): void {
    const label = nonEmpty(response.model) ? response.model : nonEmpty(request.model) ? request.model : UNKNOWN_MODEL;
    stats.countLabeled(USAGE_METRICS.requests, label);
    if (response.stopReason === "error" || response.stopReason === "aborted") stats.countLabeled(USAGE_METRICS.failures, label);
    const usage = response.usage;
    // 记数的增量至少是 1：为零的不记。
    const add = (metric: string, value: number): void => {
        if (value > 0) stats.countLabeled(metric, label, value);
    };
    add(USAGE_METRICS.input, usage.input);
    add(USAGE_METRICS.output, usage.output);
    add(USAGE_METRICS.cacheRead, usage.cacheRead);
    add(USAGE_METRICS.cacheWrite, usage.cacheWrite);
    if (!usage.complete) stats.countLabeled(USAGE_METRICS.incomplete, label);
    if (usage.cost === null) stats.countLabeled(USAGE_METRICS.unpriced, label);
    // 统计只收整数：费用（美元）换成百万分之一美元，四舍五入；不到半个单位的记不上。
    else add(USAGE_METRICS.cost, Math.round(usage.cost * 1_000_000));
}
