/**
 * 送数端的一个调用方（docs/specs/stats/local.md 输入的“记数服务”、输出 3、11、12）：项目子进程与窗口里，每个依赖 `statsKey` 的
 * 插件一个。记数只进本地的一批；由计时器把这一批经 `nbook.stats/record` 送给服务端，收口时送出最后一批。
 *
 * - 本地合并：同一个“种类、指标、日、标签”的记数合并成一条（计数相加，每日数值留最后一次），标签按声明放（列表模式没列出的放
 *   `other`，开放标签这一批里至多 50 个取值、之后的放 `$overflow`），所以一批的条数与内存只随不同的键增长，不随记数的次数增长。
 *   合并后仍超过合同的 `MAX_PUSH_ITEMS` 时切成几批送，几批带同一个 `startedAt`。
 * - 何时送：这一批第一笔进来后 5 秒，或攒满 200 条时（下一个计时器回调里送）；批里有每日数值（字数）时至多等半秒，写作者在状态栏
 *   等着看它，而它同一天只留最后一次，早送不会多出条目。都由计时器触发，不在记数调用的栈里同步发起远程
 *   请求：记数可能发生在诊断观察者这类同步回调里（t06 计划 3.1、设计审查第 8 条）。
 * - 送失败（任何失败码，含结果不明的 `unknown-outcome`）丢掉这一批、计入本地少计，不重试：写请求结果不明时服务端可能已经收下，
 *   重发会重复计数（输出 12）。诊断按失败码留，同一个码在下一次送成功之前只留一条。
 * - 本地丢弃（取值不合格、没声明、不是声明者的）与少计的次数随下一次送出的批带给服务端，计入它的 `status()`（输出 11）。
 * - 同一时刻可以有几批在路上；它们经同一条链路按先后到达，服务端按到达的先后收，所以“每日数值留最后一次”不会被打乱。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteFailure} from "@notnotype/nb-runtime/remote";

import {localDate} from "nbook/shared/local-date";

import {isDailyDay, isDailyValue, isIncrement, labelFor, MAX_INCREMENT, MAX_METRIC_ID_LENGTH, MAX_PUSH_ITEMS, openLabel, UNLABELED} from "../shared/contracts";
import type {LocalDay, MetricDeclaration, MetricLookup, StatsBatch, StatsItem, StatsService} from "../shared/contracts";

/** 一批最多攒多久（stats/local.md“状态与转换”：异常退出时至多丢 5 秒内的）。 */
export const SEND_DELAY_MS = 5000;
/** 批里有每日数值时最多攒多久。 */
export const DAILY_DELAY_MS = 500;
/** 攒到这么多条（合并之后）就送，不等 5 秒。 */
export const SEND_AT_ITEMS = 200;
/**
 * 一次送数最多等多久：收口时要等最后一批结算，服务端不回应时不能把项目子进程或窗口的停止拖到截止。超时的写请求结算为
 * `unknown-outcome`，按少计处理。
 */
export const PUSH_TIMEOUT_MS = 10_000;

type Failure = Pick<RemoteFailure<string>, "code" | "cause" | "detail">;

export interface StatsSenderOptions {
    readonly clock: RuntimeClock;
    /** 调用方的插件 id（内核填的身份）。本地按它与 `lookup` 核对“是不是声明者”，服务端照样再核一遍。 */
    readonly plugin: string | null;
    /**
     * 调用方自己的指标声明（生成门面时拍的快照，`declaredBy`）：本地合并要知道标签怎么放，也就顺带丢掉服务端反正不收的记数。
     * 不现查：调用方在自己的收口里记的数也要送出去，那时内核已经查不到它的声明。
     */
    readonly lookup: MetricLookup;
    /** 以这个调用方的身份把一批交给服务端；每次调用都现取经代理的访问（门面释放期间仍可用）。 */
    readonly push: (batch: StatsBatch, options: {readonly timeout: number}) => Promise<{readonly ok: true} | RemoteFailure<string>>;
    /**
     * 一批没送到，留一条诊断：同一个失败码在下一次送成功之前只调一次。`calls` 是这一批里的记数调用数；`failure` 是远程调用的
     * 失败（调用抛错时码为 `threw`，`detail` 是错误）。
     */
    readonly lost: (calls: number, failure: Failure) => void;
}

export class StatsSender {
    readonly #clock: RuntimeClock;
    readonly #plugin: string | null;
    readonly #lookup: MetricLookup;
    readonly #push: StatsSenderOptions["push"];
    readonly #lost: StatsSenderOptions["lost"];
    /** 这一批：键（种类、指标、日、标签）→ 还在往上加的那一条。 */
    #entries = new Map<string, StatsItem>();
    /** 这一批里加满增量上限、封起来的计数条目。 */
    #full: StatsItem[] = [];
    /** 开放标签：（种类、指标、日）→ 这一批里放下过的标签，按它封顶。 */
    #openLabels = new Map<string, Set<string>>();
    /** 这一批第一笔进来的时刻；只在这一批还空着时记下，之后的记数不改它（清除屏障比的是“开始攒”的时刻）。 */
    #startedAt = 0;
    #cancelSend: (() => void) | null = null;
    /** 排着的那次发送是按每日数值的短间隔排的：之后的记数不再重排。 */
    #sendDaily = false;
    /** 已经排了“下一个计时器回调就送”：攒满之后的记数不再重排计时器。 */
    #sendSoon = false;
    /** 在路上的送数；收口时等它们都结算。 */
    readonly #sending = new Set<Promise<void>>();
    /** 上一次送出以来本地丢弃与少计的记数调用，随下一批带给服务端。 */
    #dropped = 0;
    #undercounted = 0;
    /** 上一次送成功之后已经留过诊断的失败码。 */
    readonly #reported = new Set<string>();

    constructor(options: StatsSenderOptions) {
        this.#clock = options.clock;
        this.#plugin = options.plugin;
        this.#lookup = options.lookup;
        this.#push = options.push;
        this.#lost = options.lost;
    }

    /**
     * 交给调用方的门面：同步返回、从不抛错。按与服务端同一份规则核对取值与声明；计数带上此刻的本机日，服务端按它归日。
     *
     * 门面释放之后不会再有调用到这里：内核先撤销门面（之后经它的调用抛 `ServiceRevokedError`），再调释放函数（`close`）。
     */
    readonly service: StatsService = {
        count: (metric, by = 1) => {
            const label = isIncrement(by) ? this.#label("counter", metric, undefined) : null;
            if (label === null) this.#dropped += 1;
            else this.#add("counter", metric, this.#today(), label, by);
        },
        countLabeled: (metric, label, by = 1) => {
            const named = isIncrement(by) ? this.#label("labeled", metric, label) : null;
            if (named === null) this.#dropped += 1;
            else this.#add("labeled", metric, this.#today(), named, by);
        },
        daily: (metric, day, value, label) => {
            const named = isDailyDay(day, this.#today()) && isDailyValue(value) ? this.#label("daily", metric, label) : null;
            if (named === null) this.#dropped += 1;
            else this.#add("daily", metric, day, named, value);
        },
    };

    /** 调用方的门面释放：送出攒着的最后一批，等在路上的都结算。 */
    async close(): Promise<void> {
        this.#send();
        await Promise.all([...this.#sending]);
    }

    #today(): string {
        return localDate(this.#clock.now());
    }

    /** 一次记数落在哪个标签（开放标签还没按上限放）；该丢弃时为 null。 */
    #label(kind: MetricDeclaration["kind"], metric: unknown, label: unknown): {readonly label: string; readonly open: boolean} | null {
        if (typeof metric !== "string" || metric.length < 1 || metric.length > MAX_METRIC_ID_LENGTH) return null;
        const found = this.#lookup(metric);
        if (found === null || found.plugin !== this.#plugin || found.declaration.kind !== kind) return null;
        return labelFor(found.declaration, label, false);
    }

    #add(kind: MetricDeclaration["kind"], metric: string, day: LocalDay, resolved: {readonly label: string; readonly open: boolean}, value: number): void {
        if (this.#entries.size === 0 && this.#full.length === 0) this.#startedAt = this.#clock.now();
        let label = resolved.label;
        if (resolved.open) {
            const slot = JSON.stringify([kind, metric, day]);
            let seen = this.#openLabels.get(slot);
            if (seen === undefined) this.#openLabels.set(slot, (seen = new Set()));
            label = openLabel(seen, label);
            seen.add(label);
        }
        const key = JSON.stringify([kind, metric, day, label]);
        const current = this.#entries.get(key);
        if (current === undefined) {
            this.#entries.set(key, item(kind, metric, day, label, value));
        } else if (kind === "daily") {
            current.value = value;
            current.calls += 1;
        } else if (current.value + value <= MAX_INCREMENT) {
            current.value += value;
            current.calls += 1;
        } else {
            // 一条的增量不能超过合同的上限：加满的封起来，余下的另起一条（这次调用算在新的一条上）。
            const rest = current.value + value - MAX_INCREMENT;
            current.value = MAX_INCREMENT;
            this.#full.push(current);
            this.#entries.set(key, item(kind, metric, day, label, rest));
        }
        this.#schedule(kind === "daily");
    }

    #schedule(daily: boolean): void {
        if (this.#entries.size + this.#full.length >= SEND_AT_ITEMS) {
            if (this.#sendSoon) return;
            this.#sendSoon = true;
            this.#cancelSend?.();
            this.#cancelSend = this.#clock.schedule(() => this.#send(), 0);
        } else if (daily && !this.#sendDaily && !this.#sendSoon) {
            this.#sendDaily = true;
            this.#cancelSend?.();
            this.#cancelSend = this.#clock.schedule(() => this.#send(), DAILY_DELAY_MS);
        } else {
            this.#cancelSend ??= this.#clock.schedule(() => this.#send(), SEND_DELAY_MS);
        }
    }

    #send(): void {
        this.#cancelSend?.();
        this.#cancelSend = null;
        this.#sendSoon = false;
        this.#sendDaily = false;
        const items = [...this.#full, ...this.#entries.values()];
        if (items.length === 0) return;
        this.#full = [];
        this.#entries = new Map();
        this.#openLabels = new Map();
        // 本地计数只带在第一批上；没有记数要送时它们等下一批。
        let dropped = this.#dropped;
        let undercounted = this.#undercounted;
        this.#dropped = 0;
        this.#undercounted = 0;
        for (let at = 0; at < items.length; at += MAX_PUSH_ITEMS) {
            this.#pushBatch({startedAt: this.#startedAt, dropped, undercounted, items: items.slice(at, at + MAX_PUSH_ITEMS)});
            dropped = 0;
            undercounted = 0;
        }
    }

    #pushBatch(batch: StatsBatch): void {
        const settled = this.#push(batch, {timeout: PUSH_TIMEOUT_MS}).then(
            (result) => {
                if (result.ok) this.#reported.clear();
                else this.#fail(batch, result);
            },
            // 远程客户端按合同不抛错，抛了是代码错误（例如帧编不出来）：同样按少计处理并留下诊断，不让 rejection 逃出计时器回调。
            (error: unknown) => this.#fail(batch, {code: "threw", detail: String(error)}),
        );
        this.#sending.add(settled);
        void settled.then(() => this.#sending.delete(settled));
    }

    #fail(batch: StatsBatch, failure: Failure): void {
        const calls = batch.items.reduce((sum, entry) => sum + entry.calls, 0);
        this.#undercounted += calls;
        // 这一批带着的本地计数没送到，留给下一批；结果不明时服务端可能已经计下，和记数本身一样不再报（输出 12）。
        if (failure.code !== "unknown-outcome") {
            this.#dropped += batch.dropped;
            this.#undercounted += batch.undercounted;
        }
        if (this.#reported.has(failure.code)) return;
        this.#reported.add(failure.code);
        this.#lost(calls, failure);
    }
}

function item(kind: MetricDeclaration["kind"], metric: string, day: LocalDay, label: string, value: number): StatsItem {
    if (kind === "counter") return {kind, metric, day, value, calls: 1};
    if (kind === "labeled") return {kind, metric, day, label, value, calls: 1};
    return {kind, metric, day, value, calls: 1, ...(label === UNLABELED ? {} : {label})};
}
