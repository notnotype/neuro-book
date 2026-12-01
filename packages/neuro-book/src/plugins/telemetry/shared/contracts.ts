/**
 * `nbook.telemetry` 的公开合同（docs/specs/telemetry/client.md）：三个设置、本插件在本机统计里记的两个指标、告知记录、关卡的判定与
 * 窗口调服务端的远程合同。前后端共用，不引 Node 与 DOM。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import type {Component} from "vue";

import type {ContributionDeclaration} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import {METRICS_POINT} from "nbook/plugins/stats/shared/contracts";
import type {MetricDeclaration} from "nbook/plugins/stats/shared/contracts";
import {UpdateOutcomeIdSchema} from "nbook/shared/desktop-bridge";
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
const NoticeManifestsSchema = Type.Object({anonymous: Type.Integer({minimum: 1}), usage: Type.Integer({minimum: 1})}, {additionalProperties: false});
const NoticeSchema = Type.Object({
    where: Type.Union([Type.Literal("wizard"), Type.Literal("workbench"), Type.Literal("settings")]),
    /** 写下的时刻（毫秒，本机时钟）。 */
    at: Type.Integer({minimum: 0}),
    manifests: NoticeManifestsSchema,
}, {additionalProperties: false});
export type NoticeValue = Static<typeof NoticeSchema>;
export const NOTICE_RECORD = defineRecord({key: "telemetry.notice", scope: "user", locality: "shared", version: 1, schema: NoticeSchema});

/**
 * 关卡给的原因（client.md 输出 1、4、5、14、15、17 与“状态与转换”）。一条路径先遇到哪个就报哪个，先后见 `backend/gate.ts`。
 * - `not-release`：不是发行构建；`env-off`：环境变量 `NBOOK_TELEMETRY=off`；`no-address`：没有生产写入口地址（`PRODUCTION_INGEST_ORIGIN` 为空）；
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
 * 窗口报来的一条升级结果：壳给的结果身份（跨运行不变）、种类与版本（`nbook/shared/host` 的 `UpdateOutcome`）。只用来去重与记数，
 * 不出现在任何上报里。
 */
const UpgradeOutcomeSchema = Type.Object({
    outcomeId: UpdateOutcomeIdSchema,
    kind: Type.Union([Type.Literal("updated"), Type.Literal("update-failed")]),
    version: Type.String({minLength: 1, maxLength: 64}),
}, {additionalProperties: false});
export type UpgradeOutcomeInput = Static<typeof UpgradeOutcomeSchema>;

const GateItemSchema = Type.Union([
    Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}),
    Type.Object({ok: Type.Literal(false), reason: Type.Enum(GATE_REASONS)}, {additionalProperties: false}),
]);
const GateDecisionSchema = Type.Object({
    daily: Type.Object({anonymous: GateItemSchema, usage: GateItemSchema}, {additionalProperties: false}),
    heartbeat: GateItemSchema,
    event: GateItemSchema,
}, {additionalProperties: false});

/**
 * 告知此刻的状态（client.md 输出 2、15）：`off` 是环境变量整体关掉了遥测，不显示告知（向导没有这一步、不发通知）；`missing` 是还没有
 * 告知记录（读不出的坏记录同样算没有）；`shown` 是记录已写下（这次运行写下的也算）。
 */
export const NOTICE_STATES = ["off", "missing", "shown"] as const;
export type NoticeStatus = (typeof NOTICE_STATES)[number];

/**
 * 设置页“最近一次发送”那一行（client.md 输出 13、15）：`date` 带最近一次成功回应里的服务端日；`never` 是开着、还没成功发过；`off`
 * 是基础统计关着；`not-release` 是这份构建不上报；`env-off` 是环境变量关掉了。先报环境变量，再报构建：设置页据此写明为什么不发，
 * 开发时用 `NBOOK_TELEMETRY=off` 关掉的人看到的是“已关闭”而不是“此构建不上报”。
 */
const LastSentSchema = Type.Union([
    Type.Object({state: Type.Literal("date"), day: Type.String({pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"})}, {additionalProperties: false}),
    Type.Object({state: Type.Union([Type.Literal("never"), Type.Literal("off"), Type.Literal("not-release"), Type.Literal("env-off")])}, {additionalProperties: false}),
]);
export type LastSent = Static<typeof LastSentSchema>;

/**
 * 要再次告知的那一种（client.md 输出 14）：告知记录里的清单版本落后于这份构建认识的最新版本，停发的档等再次告知。只报此刻开着、因清单
 * 变更停着的档（`backend/notice.ts` 的 `renotice`）。
 * - `category`：使用档新增了类别，使用统计已写回关（或开着、停发着）；两档另有别的变化时也只报这一种（只发一条通知）。
 * - `fields`：`tiers` 那几档新增了字段或改了分档表，停发着。
 */
const TIERS_SCHEMA = Type.Union([Type.Literal("anonymous"), Type.Literal("usage"), Type.Literal("both")]);
const RenoticeSchema = Type.Union([
    Type.Object({kind: Type.Literal("category")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("fields"), tiers: TIERS_SCHEMA}, {additionalProperties: false}),
]);
export type Renotice = Static<typeof RenoticeSchema>;

/**
 * `status()` 的结果与 `changed` 事件的载荷：每条路径的关卡、告知的状态、要不要再次告知与最近一次发送。`renotice` 只在 `notice` 为
 * `shown` 时可能不为 null：`missing` 时窗口发的是第一次的告知，`off` 时什么都不发。
 *
 * `recorded` 是告知记录里两档清单的版本（没有记录为 null）。记录里的版本只升不降（`finish` 不往下改），窗口拿它认出更早发出、晚到的
 * 读：版本比已经看到的低，说明那一份是别的窗口确认之前算的（`web/notice.ts` 的 `forward`）。
 */
const TelemetryStatusSchema = Type.Object({
    gate: GateDecisionSchema,
    notice: Type.Enum(NOTICE_STATES),
    renotice: Type.Union([Type.Null(), RenoticeSchema]),
    recorded: Type.Union([Type.Null(), NoticeManifestsSchema]),
    lastSent: LastSentSchema,
}, {additionalProperties: false});
export type TelemetryStatus = Static<typeof TelemetryStatusSchema>;

/**
 * “查看将要发送的内容”（client.md 输出 13）：`pending` 带存下的待发的一份核对之后的原文，与随后实际发出的请求体逐字节相同；没有原文时
 * 只给状态，几种同时成立时取最前的一种：`env-off`（环境变量关掉）、`not-release`（不是发行构建）、`off`（基础统计关着）、`sent`（今天
 * 已发送）、`next-run`（下次启动后才有：告知是这次运行写下的、还没告知、地址未定等）。
 */
const TelemetryPreviewSchema = Type.Union([
    Type.Object({state: Type.Literal("pending"), body: Type.String()}, {additionalProperties: false}),
    Type.Object({state: Type.Union([Type.Literal("env-off"), Type.Literal("not-release"), Type.Literal("off"), Type.Literal("sent"), Type.Literal("next-run")])}, {additionalProperties: false}),
]);
export type TelemetryPreview = Static<typeof TelemetryPreviewSchema>;
export type PreviewState = TelemetryPreview["state"];

/**
 * `finishNotice` 的输入（client.md 输出 2、3）：向导那一步按“下一步”时带上两个开关此刻显示的值；工作台通知被点了动作或关掉时只说在哪。
 * 远程方法的输入只能是一个对象 schema，所以两个开关在 schema 里是可选的；`where` 是 `wizard` 而缺了哪一个时以 `choices-missing` 失败。
 * 服务端内部用 `FinishNoticeInput`（按 `where` 分开的两种）。
 */
const FinishNoticeSchema = Type.Object({
    where: Type.Union([Type.Literal("wizard"), Type.Literal("workbench")]),
    basic: Type.Optional(Type.Boolean()),
    usage: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type FinishNoticeInput = {readonly where: "wizard"; readonly basic: boolean; readonly usage: boolean} | {readonly where: "workbench"};

/**
 * 窗口调服务端的远程合同：发送状态与发送都在服务端，窗口只报告事实、读状态。设置页、告知与升级结果的方法和推给窗口的事件随各自的
 * 片加进来，这份合同是它们共用的一份（加方法时版本号随之加）。
 *
 * - `presence()`：这个窗口里有过用户操作（指针按下、按键）。服务端只记最近一次的时刻，不记是哪个窗口，用来判在线心跳该不该发
 *   （client.md 输出 11）。窗口至多每分钟调一次。没有失败码：服务端不发心跳（关卡关着、记录打不开）时照样收下。
 * - `upgradeOutcome({outcomeId, kind, version})`：这个窗口收到了壳的“已更新”“更新没有完成”提示（client.md 输出 12，stats/local.md 输出 17）。
 *   同一个提示会从几个窗口报来，服务端去重（`backend/upgrade.ts`），所以窗口不必判断别的窗口报过没有。回应时已经记下。没有失败码：
 *   服务端记不下（记录打不开）时照样收下，记一条诊断。
 * - `status()`：关卡、告知、要不要再次告知与最近一次发送（`TelemetryStatus`）。没有失败码：记录打不开时照样回答（告知按没有，最近一次
 *   按没发过）。
 * - `finishNotice(input)`：告知显示过了（client.md 输出 2、3）。向导时先把两个设置写进用户层，再写告知记录；回应时都已写下。设置写
 *   不进去时以 `settings-unwritable` 失败（带哪一项与配置服务的失败码），告知记录不写；告知记录写不进去时以 `record-unwritable` 失败，
 *   这时向导的两个设置已经写下（再按一次“下一步”会重写同样的值）。工作台通知交来时，已有的记录若清单版本就是最新的就不改它（另一个
 *   窗口先写了）；版本与最新的不同（再次告知，client.md 输出 14）时改成最新版本，停发的档在这次运行里随即放行。向导交来时照样重写
 *   （命令重开的向导里用户又选了一遍）。向导交来却缺了两个开关之一时以 `choices-missing` 失败，什么都不写。
 * - `preview()`：下一份将要发送的内容（`TelemetryPreview`）。有存下的待发的一份时先按此刻的设置核对（与下一次尝试做的核对相同，排在
 *   发送器的同一条队列上，不与在途的尝试交错）；核对改了它（例如去掉使用档）就写回，该丢弃的（基础统计已关、过期）随之丢弃。核对
 *   之后的结果只由此刻的设置与记录定，重复调用得到同样的原文，所以按 `read` 声明。没有失败码：记录打不开时按没有原文回答。
 * - 事件 `changed`：告知记录写下、三个设置变了、每日上报被写入口收下时，把此刻的 `status()` 推给所有订阅的窗口。
 */
export const telemetryContract = defineRemoteService({
    id: "nbook.telemetry/telemetry",
    version: 6,
    provider: "server",
    callers: ["browser"],
    methods: {
        presence: {input: Type.Object({}, {additionalProperties: false}), output: Type.Null(), effect: "write"},
        upgradeOutcome: {input: UpgradeOutcomeSchema, output: Type.Null(), effect: "write"},
        status: {input: Type.Object({}, {additionalProperties: false}), output: TelemetryStatusSchema, effect: "read"},
        preview: {input: Type.Object({}, {additionalProperties: false}), output: TelemetryPreviewSchema, effect: "read"},
        finishNotice: {
            input: FinishNoticeSchema,
            output: Type.Null(),
            effect: "write",
            errors: {
                "settings-unwritable": Type.Object({setting: Type.Union([Type.Literal("basic"), Type.Literal("usage")]), code: Type.String()}, {additionalProperties: false}),
                "record-unwritable": Type.Object({}, {additionalProperties: false}),
                "choices-missing": Type.Object({}, {additionalProperties: false}),
            },
        },
    },
    events: {
        changed: {filter: Type.Object({}, {additionalProperties: false}), payload: TelemetryStatusSchema},
    },
});

/**
 * 首次启动向导怎样告诉遥测它有了结果（client.md 输出 2）：向导不会打开（记录已有）、关掉时没有经过“发送哪些数据”、经过了这一步。
 * 前两种之后遥测才发工作台通知。
 */
export const NOTICE_OUTCOMES = ["wizard-will-not-open", "wizard-closed-without-notice", "wizard-showed-notice"] as const;
export type NoticeOutcome = (typeof NOTICE_OUTCOMES)[number];

/**
 * 向导那一步按“下一步”的结果：失败时留在这一步，状态行按 `cause` 说原因（连不上服务端、设置文件写不进去、别的原因）。`record-failed`
 * 是两个设置已经写下、告知记录没写下：选择不用重选，状态行用 `WIZARD_STEP_RECORD_FAILED` 的说法，不说“没有保存”。
 */
export type WizardStepCommit = {readonly ok: true} | {readonly ok: false; readonly cause: "unavailable" | "write-failed" | "record-failed" | null};

/** `cause` 为 `record-failed` 时向导状态行的文字（在本插件的目录里，向导的宿主跨插件只能引这个文件）。 */
export const WIZARD_STEP_RECORD_FAILED = telemetryText("notice.wizard.recordFailed");

/**
 * 首次启动向导里“发送哪些数据”这一步（runtime/desktop-shell.md 输出 34，client.md 输出 3）：内容由遥测画，向导只给位置、管前后与
 * 写入的时机。两个开关的值在这里（不进向导的属性），向导按“下一步”时调 `commit()`。
 */
export interface TelemetryWizardStep {
    /** 这一步的内容（没有属性、没有事件），放进向导的具名插槽；按需加载。 */
    load(): Promise<Component>;
    /** 向导打开时（含命令重开）调：两个开关回到设置此刻的有效值。 */
    reset(): void;
    /** 按“下一步”：把两个开关此刻显示的值连同告知记录写下（`finishNotice`）。成功才前进。 */
    commit(): Promise<WizardStepCommit>;
}

/**
 * 遥测的窗口服务，由告知入口交出（`web/notice.ts`）。桌面插件的首次启动向导软依赖它：拿不到时向导是四步，也不报结果，桌面里就不发
 * 工作台通知（宁可不告知、不发）。
 */
export interface TelemetryWindowService {
    /** 向导要不要加这一步：环境变量关掉了遥测、或读不到遥测的状态时交回 null（向导仍是四步）。 */
    wizardStep(): Promise<TelemetryWizardStep | null>;
    /** 向导有了结果。窗口里有桌面壳时，告知入口等到这一句（且不是 `wizard-showed-notice`）才发工作台通知；一直不调就不发。 */
    noticeSettled(outcome: NoticeOutcome): void;
}

export const telemetryWindowKey: ServiceKey<TelemetryWindowService> = defineServiceKey<TelemetryWindowService>("nbook.telemetry/window");

/**
 * 给别的服务端插件的只读查询（client.md“边界与兼容”）：遥测的告知是否在这次运行开始之前就已写下。反馈插件
 * （docs/specs/feedback/surveys.md）用它决定能不能自动取问卷清单与邀请。存储按插件分开，别的插件读不到告知记录，只能问这里。
 */
export interface TelemetryNoticeQuery {
    /**
     * 告知记录在这次激活之前就已存在时为真；这次运行里才写下、没有、读不出、记录打不开时为假。“这次运行”按遥测服务端入口这次激活
     * 算，与遥测自己的关卡（`notice-this-run`）同一个判断。
     */
    noticeWrittenBeforeRun(): boolean;
}

export const telemetryNoticeKey: ServiceKey<TelemetryNoticeQuery> = defineServiceKey<TelemetryNoticeQuery>("nbook.telemetry/notice");
