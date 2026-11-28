/**
 * 字数的指标（docs/specs/stats/local.md 输出 8）：由项目插件声明，在项目入口交出（`project/plugin.ts`）。声明写在插件描述的顶层
 * `contributions` 上，统计插件的服务端只认顶层声明（`plugins/stats/README.md`）。
 *
 * 两个都是每日数值、开放标签、`local: true`：标签是项目的内部 id（登记时随机生成，不由项目名派生），属于本机标识。
 */

import type {ContributionDeclaration} from "@notnotype/nb-runtime/plugins";

import {METRICS_POINT} from "nbook/plugins/stats/shared/contracts";
import type {MetricDeclaration} from "nbook/plugins/stats/shared/contracts";

import {projectsText} from "./text";

/** 指标 id 以插件 id 开头（统计的贡献点要求）；写字面量是因为取 `descriptor` 会成环。 */
export const WORD_METRICS = {
    added: "nbook.projects.words-added",
    total: "nbook.projects.words-total",
} as const;

export const wordMetricContributions: ReadonlyArray<ContributionDeclaration<MetricDeclaration>> = [
    {
        capability: METRICS_POINT,
        id: WORD_METRICS.added,
        declaration: {kind: "daily", title: projectsText("metrics.words-added.title"), description: projectsText("metrics.words-added.description"), labels: "open", local: true, unit: "words"},
    },
    {
        capability: METRICS_POINT,
        id: WORD_METRICS.total,
        declaration: {kind: "daily", title: projectsText("metrics.words-total.title"), description: projectsText("metrics.words-total.description"), labels: "open", local: true, unit: "words"},
    },
];
