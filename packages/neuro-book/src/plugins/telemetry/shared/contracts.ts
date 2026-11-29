/**
 * `nbook.telemetry` 的公开合同（docs/specs/telemetry/client.md）：三个设置、本插件在本机统计里记的两个指标。前后端共用，不引 Node 与
 * DOM。远程合同与发送状态随发送器加进来。
 */

import {Type} from "typebox";

import type {ContributionDeclaration} from "@notnotype/nb-runtime/plugins";

import {METRICS_POINT} from "nbook/plugins/stats/shared/contracts";
import type {MetricDeclaration} from "nbook/plugins/stats/shared/contracts";
import {defineSettings} from "nbook/shared/settings";

import {telemetryText} from "./text";

export const TELEMETRY_PLUGIN = "nbook.telemetry";

/** 设置窗口里本插件的“隐私”页的分区 id，与插件 id 相同（同 `nbook.stats` 的设置页）；页面由浏览器入口交付。 */
export const TELEMETRY_SECTION = TELEMETRY_PLUGIN;

/**
 * 三个设置（client.md“输入与前置条件”）。都只在用户层：发不发数据是这台机器上这个用户的决定，不随作品走。标题走约定键
 * `settings.<名>.title`；三项都指向“隐私”页，由那一页画，不进设置窗口的“其它”。
 *
 * 在线心跳与使用统计只在基础统计开着时有效（client.md 输出 5）：这条从属关系由关卡判，不改写这两项存下的值，关掉基础统计再打开时它们回到原来的样子。
 */
export const telemetrySettings = defineSettings(TELEMETRY_PLUGIN, {
    basic: {
        schema: Type.Boolean(),
        default: true,
        layers: ["user"],
        section: TELEMETRY_SECTION,
        description: telemetryText("settings.basic.description"),
    },
    heartbeat: {
        schema: Type.Boolean(),
        default: true,
        layers: ["user"],
        section: TELEMETRY_SECTION,
        description: telemetryText("settings.heartbeat.description"),
    },
    /** 缺省关：使用统计要用户主动打开（client.md 输出 3）。 */
    usage: {
        schema: Type.Boolean(),
        default: false,
        layers: ["user"],
        section: TELEMETRY_SECTION,
        description: telemetryText("settings.usage.description"),
    },
});

/**
 * 本插件在本机统计里记的两个指标（docs/specs/stats/local.md 的“输入”）：声明放在记数的一方。上报时由 `compose.ts` 读上一个完整本机日的数，
 * 换成使用档的 `crashes` 与 `upgrade`。
 *
 * 升级结果也由遥测记（它从窗口收到“更新没有完成”与“已更新”），所以 id 以 `nbook.telemetry.` 开头：stats.local 输出 1 要求指标 id 以
 * 声明者的插件 id 加点开头。
 */
export const CRASHES_METRIC = "nbook.telemetry.crashes";
export const UPGRADE_METRIC = "nbook.telemetry.upgrade";
/** 升级结果的两个标签；当天两种都有时上报记 `failed`（`compose.ts`）。 */
export const UPGRADE_LABELS = ["succeeded", "failed"] as const;
export type UpgradeLabel = (typeof UPGRADE_LABELS)[number];

export const telemetryMetrics: ReadonlyArray<ContributionDeclaration<MetricDeclaration>> = [
    {
        capability: METRICS_POINT,
        id: CRASHES_METRIC,
        declaration: {kind: "counter", title: {kind: "text", key: "metrics.crashes.title"}, description: {kind: "text", key: "metrics.crashes.description"}, unit: "count"},
    },
    {
        capability: METRICS_POINT,
        id: UPGRADE_METRIC,
        declaration: {kind: "labeled", title: {kind: "text", key: "metrics.upgrade.title"}, description: {kind: "text", key: "metrics.upgrade.description"}, labels: [...UPGRADE_LABELS], unit: "count"},
    },
];
