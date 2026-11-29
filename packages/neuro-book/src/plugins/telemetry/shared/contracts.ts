/**
 * `nbook.telemetry` 的公开合同（docs/specs/telemetry/client.md）：三个设置、本插件在本机统计里记的两个指标、告知记录、关卡的判定与
 * 窗口调服务端的远程合同。前后端共用，不引 Node 与 DOM。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionDeclaration} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import {METRICS_POINT} from "nbook/plugins/stats/shared/contracts";
import type {MetricDeclaration} from "nbook/plugins/stats/shared/contracts";
import {defineSettings} from "nbook/shared/settings";
import {defineRecord} from "nbook/shared/storage";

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

/**
 * 告知记录（client.md 的“术语与参与者”“副作用与数据”）：告知显示过没有、在哪里显示的、显示的是哪一版清单。用户层一条，由服务端写
 * （向导与通知经远程合同交给服务端）；窗口订阅它，几个窗口的告知随它撤掉。记录不存在就是没告知过。
 *
 * `manifests` 是告知时两档清单的版本：清单变更（client.md 输出 14）按它与最新版本之间的变更种类决定停不停发。
 */
const NoticeSchema = Type.Object({
    where: Type.Union([Type.Literal("wizard"), Type.Literal("workbench"), Type.Literal("settings")]),
    /** 写下的时刻（毫秒，本机时钟）。 */
    at: Type.Integer({minimum: 0}),
    manifests: Type.Object({anonymous: Type.Integer({minimum: 1}), usage: Type.Integer({minimum: 1})}, {additionalProperties: false}),
}, {additionalProperties: false});
export type NoticeValue = Static<typeof NoticeSchema>;
export const NOTICE_RECORD = defineRecord({key: "telemetry.notice", scope: "user", locality: "shared", version: 1, schema: NoticeSchema});

/**
 * 关卡给的原因（client.md 输出 1、4、5、14、15、17 与“状态与转换”）。一条路径先遇到哪个就报哪个，先后见 `backend/gate.ts`。
 * - `not-release`：不是发行构建；`env-off`：环境变量 `NBOOK_TELEMETRY=off`；`no-address`：生产写入口地址还没定；
 * - `no-notice`：没有告知记录；`notice-this-run`：告知是这次运行写下的（输出 4，隔一次启动）；
 * - `basic-off`：基础统计关着；`setting-off`：这条路径自己的开关（在线心跳、使用统计）关着；
 * - `manifest-paused`：清单变更后这一档停发，等再次告知（输出 14）；`stats-unavailable`：本机统计不可用，每日上报只带匿名档。
 */
export const GATE_REASONS = ["not-release", "env-off", "no-address", "no-notice", "notice-this-run", "basic-off", "setting-off", "manifest-paused", "stats-unavailable"] as const;
export type GateReason = (typeof GATE_REASONS)[number];
export type GateItem = {readonly ok: true} | {readonly ok: false; readonly reason: GateReason};

/** 每条发送路径此刻放不放行。每日上报的两档分开判：匿名档不放行时整份不发，使用档不放行时只发匿名档。 */
export interface GateDecision {
    readonly daily: {readonly anonymous: GateItem; readonly usage: GateItem};
    readonly heartbeat: GateItem;
    readonly event: GateItem;
}

/**
 * 窗口报来的一条升级结果：壳给的提示编号（壳这一次运行里的计数）、种类与版本（`nbook/shared/host` 的 `UpdateOutcome`）。只用来去重
 * 与记数，不出现在任何上报里。
 */
const UpgradeOutcomeSchema = Type.Object({
    id: Type.Integer({minimum: 0}),
    kind: Type.Union([Type.Literal("updated"), Type.Literal("update-failed")]),
    version: Type.String({minLength: 1, maxLength: 64}),
}, {additionalProperties: false});
export type UpgradeOutcomeInput = Static<typeof UpgradeOutcomeSchema>;

/**
 * 窗口调服务端的远程合同：发送状态与发送都在服务端，窗口只报告事实、读状态。设置页、告知与升级结果的方法和推给窗口的事件随各自的
 * 片加进来，这份合同是它们共用的一份（加方法时版本号随之加）。
 *
 * - `presence()`：这个窗口里有过用户操作（指针按下、按键）。服务端只记最近一次的时刻，不记是哪个窗口，用来判在线心跳该不该发
 *   （client.md 输出 11）。窗口至多每分钟调一次。没有失败码：服务端不发心跳（关卡关着、记录打不开）时照样收下。
 * - `upgradeOutcome({id, kind, version})`：这个窗口收到了壳的“已更新”“更新没有完成”提示（client.md 输出 12，stats/local.md 输出 17）。
 *   同一个提示会从几个窗口报来，服务端去重（`backend/upgrade.ts`），所以窗口不必判断别的窗口报过没有。回应时已经记下。没有失败码：
 *   服务端记不下（记录打不开）时照样收下，记一条诊断。
 */
export const telemetryContract = defineRemoteService({
    id: "nbook.telemetry/telemetry",
    version: 2,
    provider: "server",
    callers: ["browser"],
    methods: {
        presence: {input: Type.Object({}, {additionalProperties: false}), output: Type.Null(), effect: "write"},
        upgradeOutcome: {input: UpgradeOutcomeSchema, output: Type.Null(), effect: "write"},
    },
});
