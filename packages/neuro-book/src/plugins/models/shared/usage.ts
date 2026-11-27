/**
 * 模型用量的指标（docs/specs/stats/local.md 输出 9）：由模型服务声明，在服务端交出的模型端口上记（`backend/usage.ts`）。声明写在插件
 * 描述的顶层 `contributions` 上，统计插件的服务端只认顶层声明（`plugins/stats/README.md`）。
 *
 * 全是开放标签、`local: true`：标签是回复里的模型全名（“服务商实例/模型”），服务商实例的 id 由用户起的名字生成，属于本机标识。
 */

import type {ContributionDeclaration} from "@notnotype/nb-runtime/plugins";
import type {TextRef} from "@notnotype/nb-ui/text";

import {METRICS_POINT} from "nbook/plugins/stats/shared/contracts";
import type {MetricDeclaration} from "nbook/plugins/stats/shared/contracts";

import {modelsText} from "./text";

/** 指标 id 以插件 id 开头（统计的贡献点要求）；写字面量是因为取 `descriptor` 会成环。 */
export const USAGE_METRICS = {
    requests: "nbook.models.model-requests",
    failures: "nbook.models.model-failures",
    input: "nbook.models.input-tokens",
    output: "nbook.models.output-tokens",
    cacheRead: "nbook.models.cache-read-tokens",
    cacheWrite: "nbook.models.cache-write-tokens",
    cost: "nbook.models.cost-micro-usd",
    unpriced: "nbook.models.unpriced-requests",
    incomplete: "nbook.models.incomplete-usage-requests",
} as const;

const metric = (id: string, unit: NonNullable<MetricDeclaration["unit"]>, title: TextRef, description: TextRef): ContributionDeclaration<MetricDeclaration> => ({
    capability: METRICS_POINT,
    id,
    declaration: {kind: "labeled", title, description, labels: "open", local: true, unit},
});

export const usageMetricContributions: ReadonlyArray<ContributionDeclaration<MetricDeclaration>> = [
    metric(USAGE_METRICS.requests, "count", modelsText("metrics.model-requests.title"), modelsText("metrics.model-requests.description")),
    metric(USAGE_METRICS.failures, "count", modelsText("metrics.model-failures.title"), modelsText("metrics.model-failures.description")),
    metric(USAGE_METRICS.input, "tokens", modelsText("metrics.input-tokens.title"), modelsText("metrics.input-tokens.description")),
    metric(USAGE_METRICS.output, "tokens", modelsText("metrics.output-tokens.title"), modelsText("metrics.output-tokens.description")),
    metric(USAGE_METRICS.cacheRead, "tokens", modelsText("metrics.cache-read-tokens.title"), modelsText("metrics.cache-read-tokens.description")),
    metric(USAGE_METRICS.cacheWrite, "tokens", modelsText("metrics.cache-write-tokens.title"), modelsText("metrics.cache-write-tokens.description")),
    metric(USAGE_METRICS.cost, "micro-usd", modelsText("metrics.cost-micro-usd.title"), modelsText("metrics.cost-micro-usd.description")),
    metric(USAGE_METRICS.unpriced, "count", modelsText("metrics.unpriced-requests.title"), modelsText("metrics.unpriced-requests.description")),
    metric(USAGE_METRICS.incomplete, "count", modelsText("metrics.incomplete-usage-requests.title"), modelsText("metrics.incomplete-usage-requests.description")),
];
