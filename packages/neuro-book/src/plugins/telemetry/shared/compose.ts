/**
 * 组装每日上报（docs/specs/telemetry/client.md 输出 9、10）与发送前的重新核对（输出 8）。纯函数：事实、发送状态与本机统计里上一个
 * 完整本机日的数由调用方读好交进来，这里不读设置、存储与时钟，测试因此能逐条走“打开当天、次日、关了再开”这类时序。
 *
 * 清单（匿名档、使用档的版本）也由调用方交进来：`shared/` 会被前端引到，前端只许从合同包的 `./constants` 子路径取东西，这里因此
 * 只从那里取类型（`src/architecture.test.ts` 的 `PACKAGE_SIDES`）。后端交合同包的 `LATEST_ANONYMOUS_MANIFEST`、
 * `LATEST_USAGE_MANIFEST`；组出的上报合不合格由测试拿合同包的 `dailyReportSchema` 核对。
 */

import type {AnonymousManifest, DependentField, UsageManifest, ValueField, ValueTable} from "@notnotype/nb-site-telemetry-contract/constants";

import {dayNumber, ERROR_CODES_METRIC, OVERFLOW_LABEL, UNLABELED} from "nbook/plugins/stats/shared/contracts";
import type {LocalDay, StatsDay} from "nbook/plugins/stats/shared/contracts";

import {CRASHES_METRIC, UPGRADE_METRIC} from "./contracts";
import {countBucket, isoWeek} from "./facts";
import type {OsVersion, Region, ReportLocale} from "./facts";

/** 协议里表外取值的写法：不在清单里的拥有者、码，以及截断后并起来的那一项。 */
const OTHER = "other";

/**
 * 本机统计里没有来源插件的错误码记在 `runtime` 名下（docs/specs/stats/local.md 输出 10）；上报的拥有者名单里对应的是内核的诊断
 * 宿主适配器 `runtime.diagnostics`（使用档清单的 `owner` 取值）。`runtime` 写成字面量：统计插件的这个常量不在它的 `shared/contracts.ts`
 * 里，跨插件的运行时导入只能指向那里。
 */
const RUNTIME_LABEL_OWNER = "runtime";
const RUNTIME_OWNER = "runtime.diagnostics";

/** 每日上报里随运行时与告知记录来的事实；取值已经换算成清单里的写法（`facts.ts`）。 */
export interface DailyFacts {
    /** 这一份的上报编号，22 到 64 个字符（协议的 `reportId`）；由调用方随机生成，重发时沿用存下的那一份。 */
    readonly reportId: string;
    readonly appVersion: string;
    readonly channel: "canary" | "preview" | "stable";
    readonly form: "desktop" | "cli";
    readonly osVersion: OsVersion;
    readonly arch: "x64" | "arm64" | "other";
    readonly locale: ReportLocale;
    readonly region: Region;
    /** 告知记录里写的显示位置。 */
    readonly noticeSeen: "wizard" | "workbench" | "settings";
    /** “使用统计”的设置此刻的有效值（基础统计关着时调用方根本不组装）；照实写进上报，带不带使用档另看发送状态。 */
    readonly usageEnabled: boolean;
    /** 此刻的 UTC 日（`facts.ts` 的 `utcDay`）：这一份属于的服务端日。 */
    readonly utcDay: string;
    /** 此刻的本机日（`nbook/shared/local-date`）；它的前一天是“上一个完整本机日”。 */
    readonly localDay: LocalDay;
}

/** 组装要读的发送状态（存在遥测的用户层记录里，见 client.md 的“副作用与数据”）。 */
export interface DailyState {
    /** 上一次成功回应里的服务端日；从没成功过为 null（这一份发 `daysSinceLast: "first"`）。 */
    readonly lastServerDay: string | null;
    /** 上一次带了使用档的本机日；从没带过为 null。一个本机日至多报一次（client.md 输出 10）。 */
    readonly lastReportedLocalDay: LocalDay | null;
    /**
     * 使用统计这一回是在哪个本机日打开的；关着时为 null。关掉再打开时改成新打开的那天，启动时才发现已开也记成当天（client.md 输出 9）：
     * 写这个值是调用方的事，这里只按它判断。
     */
    readonly usageSince: LocalDay | null;
    /** 安装的本机日；第一次激活时状态根已有更早的痕迹，记 `"older"`（这时上报发 `older`）。 */
    readonly installDay: LocalDay | "older";
}

export interface DailyManifests {
    readonly anonymous: AnonymousManifest;
    readonly usage: UsageManifest;
}

export interface DailyErrorEntry {
    readonly owner: string;
    readonly code: string;
    readonly count: string;
}

export interface DailyUsage {
    readonly errors: readonly DailyErrorEntry[];
    readonly crashes: string;
    readonly upgrade: "none" | "succeeded" | "failed";
}

/**
 * 一份每日上报（协议 `POST /v1/daily` 的字段表）。合同包只给 schema、不给这份的静态类型，这里照字段表写出；与 schema 相符由测试核对。
 * 字段按协议字段表的顺序写：存下的原文就是发出的请求体（client.md 输出 13），顺序固定，人读起来也与说明对得上。
 */
export interface DailyReport {
    readonly manifest: {readonly anonymous: number; readonly usage?: number};
    readonly reportId: string;
    readonly appVersion: string;
    readonly channel: DailyFacts["channel"];
    readonly form: DailyFacts["form"];
    readonly osVersion: OsVersion;
    readonly arch: DailyFacts["arch"];
    readonly locale: ReportLocale;
    readonly region: Region;
    readonly daysSinceLast: "first" | number | "more";
    readonly installWeek: string;
    readonly usageEnabled: boolean;
    readonly noticeSeen: DailyFacts["noticeSeen"];
    readonly usage?: DailyUsage;
}

export interface ComposedDaily {
    readonly report: DailyReport;
    /** 带了使用档时是它报的本机日，调用方在发送成功时写进 `lastReportedLocalDay`；没带时为 null。 */
    readonly usageDay: LocalDay | null;
}

/** `daysSinceLast` 发确切天数的上限（协议字段表）。 */
const MAX_EXACT_DAYS = 28;
/** 安装满 12 周后不再发具体的周（协议字段表的 `installWeek`）。 */
const INSTALL_WEEK_DAYS = 12 * 7;

/**
 * 组装一份每日上报。`usageDay` 是本机统计里上一个完整本机日（`facts.localDay` 的前一天）的数，统计不可用时为 null。
 *
 * 只在“新的服务端日”调用：`facts.utcDay` 不晚于 `state.lastServerDay` 时抛 `RangeError`（client.md 输出 6 的前提由调用方守，这里
 * 不悄悄发 0 天）。`usageDay` 不是前一天的数时同样抛：读错了日子会把别的日子的数报成昨天的。
 */
export function composeDaily(facts: DailyFacts, usageDay: StatsDay | null, state: DailyState, manifests: DailyManifests): ComposedDaily {
    const today = requireDay(facts.localDay);
    const previous = today - 1;
    if (usageDay !== null && dayNumber(usageDay.day) !== previous) throw new RangeError(`usage day ${usageDay.day} is not the day before ${facts.localDay}`);
    const usage = usageDay !== null && carriesUsage(facts, previous, state) ? usageOf(usageDay, manifests.usage) : null;
    const manifest = usage === null ? {anonymous: manifests.anonymous.version} : {anonymous: manifests.anonymous.version, usage: manifests.usage.version};
    const report: DailyReport = {
        manifest,
        reportId: facts.reportId,
        appVersion: facts.appVersion,
        channel: facts.channel,
        form: facts.form,
        osVersion: facts.osVersion,
        arch: facts.arch,
        locale: facts.locale,
        region: facts.region,
        daysSinceLast: daysSinceLast(facts.utcDay, state.lastServerDay),
        installWeek: installWeek(state.installDay, today),
        usageEnabled: facts.usageEnabled,
        noticeSeen: facts.noticeSeen,
        ...(usage === null ? {} : {usage}),
    };
    return {report, usageDay: usage === null ? null : usageDay!.day};
}

/**
 * 上一个完整本机日能不能报（client.md 输出 9、10）：设置开着，它晚于打开使用统计的那天（打开当天的计数里混着同意之前的），也晚于上一次
 * 报过的那天（一个本机日至多报一次）。
 */
function carriesUsage(facts: DailyFacts, previous: number, state: DailyState): boolean {
    if (!facts.usageEnabled || state.usageSince === null) return false;
    if (previous <= requireDay(state.usageSince)) return false;
    return state.lastReportedLocalDay === null || previous > requireDay(state.lastReportedLocalDay);
}

function daysSinceLast(utcDay: string, lastServerDay: string | null): DailyReport["daysSinceLast"] {
    if (lastServerDay === null) return "first";
    const days = requireDay(utcDay) - requireDay(lastServerDay);
    if (days < 1) throw new RangeError(`server day ${utcDay} is not after the last one ${lastServerDay}`);
    return days <= MAX_EXACT_DAYS ? days : "more";
}

function installWeek(installDay: DailyState["installDay"], today: number): string {
    if (installDay === "older") return "older";
    return today - requireDay(installDay) >= INSTALL_WEEK_DAYS ? "older" : isoWeek(installDay);
}

function requireDay(day: string): number {
    const number = dayNumber(day);
    if (number === null) throw new RangeError(`not a calendar day: ${day}`);
    return number;
}

/** 使用档清单里错误码列表的三张表：拥有者名单、每个拥有者名下的码、列表的项数上限。 */
interface ErrorTables {
    readonly owners: ValueTable;
    readonly codesBy: Readonly<Record<string, ValueTable>>;
    readonly maxItems: number;
}

/**
 * 从使用档清单里取错误码的表。清单的形状是合同包的合同（`usage.errors` 是 `list`，项里 `owner` 是枚举、`code` 随 `owner` 而变）；
 * 对不上说明合同包改了形状而这里没跟上，抛错，不猜。
 */
function errorTables(manifest: UsageManifest): ErrorTables {
    const errors = manifest.usage.fields.errors;
    if (errors?.kind !== "list") throw new Error(`usage manifest ${manifest.version}: usage.errors is not a list field`);
    const owner: ValueField | DependentField | undefined = errors.item.fields.owner;
    const code: ValueField | DependentField | undefined = errors.item.fields.code;
    if (owner?.kind !== "value" || owner.values === undefined) throw new Error(`usage manifest ${manifest.version}: errors.owner is not an enumerated field`);
    if (code?.kind !== "dependent" || code.dependsOn !== "owner") throw new Error(`usage manifest ${manifest.version}: errors.code does not depend on owner`);
    return {owners: owner.values, codesBy: code.valuesBy, maxItems: errors.maxItems};
}

/** 本机统计的“拥有者:错误码”标签按清单归成上报里的一对（client.md 输出 10）。 */
function normalizePair(label: string, tables: ErrorTables): {owner: string; code: string} {
    if (label === OVERFLOW_LABEL) return {owner: OTHER, code: OTHER};
    // 按第一个冒号拆：拥有者是插件 id，插件 id 由小写字母、数字、`-` 与点组成（nb-runtime 的插件清单 schema），不含冒号；
    // 码里可以有冒号。拆不开（没有冒号、拥有者或码为空）的记 `{other, other}`。
    const colon = label.indexOf(":");
    if (colon <= 0 || colon === label.length - 1) return {owner: OTHER, code: OTHER};
    const rawOwner = label.slice(0, colon);
    const owner = rawOwner === RUNTIME_LABEL_OWNER ? RUNTIME_OWNER : rawOwner;
    // `other` 名下只有 `other`（协议的规则）；不是自带插件的拥有者连同它的码一起记 `other`。
    if (owner === OTHER || !Object.hasOwn(tables.owners, owner)) return {owner: OTHER, code: OTHER};
    const code = label.slice(colon + 1);
    return {owner, code: Object.hasOwn(tables.codesBy[owner] ?? {}, code) ? code : OTHER};
}

/** `usage` 段：错误码、崩溃、升级。 */
function usageOf(day: StatsDay, manifest: UsageManifest): DailyUsage {
    const tables = errorTables(manifest);
    // 先按归一之后的一对相加，再分档：两个不在清单里的码各 3 次，合起来是 6 次，分档是 5-9，不是两个 2-4。
    const sums = new Map<string, {owner: string; code: string; count: number}>();
    for (const [label, value] of Object.entries(day.metrics[ERROR_CODES_METRIC] ?? {})) {
        const pair = normalizePair(label, tables);
        const key = `${pair.owner}\u0000${pair.code}`;
        const entry = sums.get(key);
        if (entry === undefined) sums.set(key, {...pair, count: value});
        else entry.count += value;
    }
    const errors = truncate([...sums.values()], tables.maxItems).map(({owner, code, count}) => ({owner, code, count: countBucket(count, manifest.countBuckets)}));
    return {errors, crashes: countBucket(day.metrics[CRASHES_METRIC]?.[UNLABELED] ?? 0, manifest.countBuckets), upgrade: upgradeOf(day)};
}

/**
 * 至多 `maxItems` 项：按次数从多到少留前面的，其余连同已有的 `{other, other}` 并成一项（client.md 输出 10）。次数相同时按拥有者、码的
 * 字典序，同样的数总组出同样的一份。
 */
function truncate(entries: Array<{owner: string; code: string; count: number}>, maxItems: number): Array<{owner: string; code: string; count: number}> {
    const order = (a: {owner: string; code: string; count: number}, b: {owner: string; code: string; count: number}): number =>
        b.count - a.count || compareText(a.owner, b.owner) || compareText(a.code, b.code);
    if (entries.length <= maxItems) return entries.sort(order);
    const other = {owner: OTHER, code: OTHER, count: 0};
    const named: Array<{owner: string; code: string; count: number}> = [];
    for (const entry of entries) {
        if (entry.owner === OTHER && entry.code === OTHER) other.count += entry.count;
        else named.push(entry);
    }
    named.sort(order);
    for (const entry of named.slice(maxItems - 1)) other.count += entry.count;
    return [...named.slice(0, maxItems - 1), other].sort(order);
}

function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** 一天里既有装上的、也有没装上的升级时记 `failed`：没装上的那次才是要发现的问题。 */
function upgradeOf(day: StatsDay): DailyUsage["upgrade"] {
    const counts = day.metrics[UPGRADE_METRIC] ?? {};
    if ((counts.failed ?? 0) > 0) return "failed";
    if ((counts.succeeded ?? 0) > 0) return "succeeded";
    return "none";
}

/** 发送前按当时的设置与清单核对（client.md 输出 8）的依据。 */
export interface RecheckVerdict {
    /** 基础统计此刻开着、每日上报的匿名档可以发。 */
    readonly anonymous: boolean;
    /** 使用档此刻可以发：使用统计开着，使用档也没有因清单变更停发（输出 14）。 */
    readonly usage: boolean;
    /** “使用统计”设置此刻的有效值，照实写进 `usageEnabled`。 */
    readonly usageEnabled: boolean;
    /** 发送状态里此刻的“使用统计打开的本机日”（`DailyState.usageSince`）。 */
    readonly usageSince: LocalDay | null;
    /** 此刻所用的清单版本。 */
    readonly manifests: {readonly anonymous: number; readonly usage: number};
}

export type RecheckResult =
    /** `usageDay`：核对之后还带着使用档时是它报的本机日，去掉了为 null。 */
    | ({readonly kind: "send"} & ComposedDaily)
    | {readonly kind: "discard"; readonly reason: "anonymous-off" | "manifest-changed"};

/**
 * 待发的一份在每次尝试前的核对（client.md 输出 8）：基础统计已关则丢弃；清单版本对不上则丢弃；使用档不能发了就去掉 `usage` 段与
 * `manifest.usage`。`usageEnabled` 按此刻的设置改写：用户关了使用统计之后，发出去的那一份不该还说开着。其余字段与顺序不动，
 * 预览展示的就是这次核对之后的样子。
 *
 * `stored` 是组装时交回的那一对（存下的一份与它的使用档报的本机日）。使用档报的本机日不晚于此刻的“使用统计打开的本机日”时也去掉
 * 使用档：存下之后、发出之前用户把使用统计关了又开，重新打开之前那天的计数不该发（client.md 输出 9）。报的本机日不明（为 null）
 * 却带着使用档的，同样去掉：对不上就不发。
 */
export function recheck(stored: ComposedDaily, verdict: RecheckVerdict): RecheckResult {
    const {report, usageDay} = stored;
    if (!verdict.anonymous) return {kind: "discard", reason: "anonymous-off"};
    if (report.manifest.anonymous !== verdict.manifests.anonymous) return {kind: "discard", reason: "manifest-changed"};
    if (report.manifest.usage !== undefined && report.manifest.usage !== verdict.manifests.usage) return {kind: "discard", reason: "manifest-changed"};
    const consented = usageDay !== null && verdict.usageSince !== null && requireDay(usageDay) > requireDay(verdict.usageSince);
    const keepUsage = report.usage !== undefined && verdict.usage && verdict.usageEnabled && consented;
    const {usage, ...rest} = report;
    const next: DailyReport = {
        ...rest,
        manifest: keepUsage ? report.manifest : {anonymous: report.manifest.anonymous},
        usageEnabled: verdict.usageEnabled,
        ...(keepUsage ? {usage} : {}),
    };
    return {kind: "send", report: next, usageDay: keepUsage ? usageDay : null};
}
