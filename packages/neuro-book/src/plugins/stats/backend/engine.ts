/**
 * 服务端的统计：攒批、写者队列、读与清除（docs/specs/stats/local.md）。服务端入口（`plugin.ts`）建一个，激活期间一直在。
 *
 * - 记数调用只改内存：按“本机日、声明者、指标、标签”累加，第一笔进来后 5 秒写一次（有每日数值时至多等半秒，写作者等着看字数），入口停止时写最后一次。项目子进程与窗口的送数端
 *   送来的批（`acceptBatch`）同样进这份累加，按每条带来的日期归日。
 * - 一个写者队列：写一批、读、清除都排在它上面，一个接一个执行。读因此看到的是排在它前面的写入完成之后的样子；清除与写不交错，
 *   清除时还在内存里攒着的那一批直接丢掉（它开始攒的时刻早于清除，按“清除屏障”拒收）。
 * - 写一批的先后：先 `stats.meta`（需要时），再按日期逐条写各声明者的日记录（`records.ts`）。一条日记录 `too-large` 只丢它自己；
 *   别的写入失败让统计进入降级、丢掉这一批剩下的部分，下一批写成功回到可用（stats/local.md“状态与转换”）。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {localDate} from "nbook/shared/local-date";
import type {RecordHandle, StorageFailure, StorageService} from "nbook/shared/storage";

import {dayNumber, dayOfNumber, DAILY_DAYS_AFTER, isDailyDay, isDailyValue, isIncrement, labelFor, openLabel, STATS_PLUGIN} from "../shared/contracts";
import type {LocalDay, MetricDeclaration, MetricLookup, StatsBatch, StatsDay, StatsReadResult, StatsReadService, StatsService, StatsStatus} from "../shared/contracts";
import {clearingOf, DAY_RECORD, dayResource, EMPTY_META, META_RECORD, mergeDay, PluginHashCollision} from "./records";
import type {Clearing, DayValue, MetaValue, PluginDayBatch} from "./records";

/** 两次写入之间最多攒多久（stats/local.md“状态与转换”：异常退出时至多丢 5 秒内的）。 */
export const FLUSH_DELAY_MS = 5000;
/** 攒着的有每日数值时最多攒多久。 */
export const DAILY_FLUSH_DELAY_MS = 500;

export interface StatsEngineOptions {
    /** 服务端入口自己的 Storage 门面：两种记录的 owner 都是 `nbook.stats`。 */
    readonly storage: StorageService;
    readonly clock: RuntimeClock;
    /** 现查的指标声明：送来的批与读接口按它核对。本进程里的门面另带快照（`facade`）。 */
    readonly lookup: MetricLookup;
    /** 记一条诊断；`event` 带 `stats.` 前缀。 */
    readonly report: (level: "info" | "warn" | "error", event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 送来一批的调用方：内核填的身份里本模块用到的两项。 */
export interface BatchSender {
    readonly plugin: string | null;
    readonly via: {readonly plugin: string} | null;
}

/** 送数端送来的一条在 `#accept` 里多出的两项：合并了几次记数调用，计数发生在哪个本机日（每日数值的日期在条目自己的 `day` 上）。 */
interface Remote {
    readonly calls: number;
    readonly occurredOn: unknown;
}

export type ClearResult = {readonly ok: true; readonly clearedAt: number} | {readonly ok: false; readonly code: "stats_unavailable"; readonly detail: string};

type Failed = {readonly ok: false; readonly code: StorageFailure | "corrupt" | "unsupported-version"; readonly detail: string};
type Loaded<T> = {readonly ok: true; readonly value: T} | Failed;

const noop = (): void => undefined;

export class StatsEngine {
    readonly #storage: StorageService;
    readonly #clock: RuntimeClock;
    readonly #lookup: MetricLookup;
    readonly #report: StatsEngineOptions["report"];

    /** 本机日 → 声明者 → 攒着的数。 */
    #batch = new Map<LocalDay, Map<string, PluginDayBatch>>();
    #cancelFlush: (() => void) | null = null;
    /** 排着的那次写入是按每日数值的短间隔排的：之后的记数不再重排。 */
    #flushDaily = false;
    readonly #dailyListeners = new Set<() => void>();
    #queue: Promise<void> = Promise.resolve();
    #metaHandle: RecordHandle<MetaValue> | null = null;
    /** 最近一次读到或写下的 `stats.meta`；写入结果不明时清掉，下次重读。只有队列上的任务读写它。 */
    #meta: MetaValue | null = null;
    /**
     * 清除屏障：本进程里最近一次清除的时刻。开始攒的时刻早于它的批整批拒收（stats/local.md“状态与转换”的清除）。清除一开始（还没
     * 写下 `stats.meta`）就设上，期间送到的旧批也拒收。
     *
     * 只在内存里，不从 `stats.meta.clearedAt` 载入：服务端重启后，清除前攒着的批送不到新的进程（项目子进程随服务端停止，窗口连到新
     * 进程时旧调用一律 `unavailable`），载入只会在时钟回拨（清除那刻的时钟偏快）之后把新攒的批也拒掉。两边的时刻按同一台机器的
     * 系统时钟比较。
     */
    #barrier: number | null = null;
    /** 已经为它留过诊断的拒收原因（诊断事件名）；下一次收下一批时清空，所以同一种原因在下一次成功之前只留一条。 */
    readonly #refusals = new Set<string>();
    #state: StatsStatus["state"] = "available";
    #dropped = 0;
    #undercounted = 0;
    #closed = false;

    constructor(options: StatsEngineOptions) {
        this.#storage = options.storage;
        this.#clock = options.clock;
        this.#lookup = options.lookup;
        this.#report = options.report;
    }

    /**
     * 激活时读一次 `stats.meta`（`status()` 的 `clearedAt` 是同步给的）；读不到就以降级开始，激活照常成功。上一次运行的清除没删完
     * （`clearing` 不为 null）时，在受理任何写入之前先把它删完；删不完也以降级开始，下一次写一批或清除时再试。
     */
    async start(): Promise<void> {
        await this.#enqueue(async () => {
            const meta = await this.#loadMeta();
            if (!meta.ok) return this.#degrade("stats.unavailable", "stats storage is unavailable at activation", meta, 0);
            if (meta.value.clearing === null) return;
            const finished = await this.#finishClearing(meta.value.clearing);
            if (!finished.ok) this.#degrade("stats.clear-incomplete", "an unfinished clear could not be completed at activation", finished, 0);
        });
    }

    /**
     * 一个调用方的记数门面；`plugin` 是内核填的调用方插件 id，`declared` 是生成门面时拍下的它自己的指标声明（`declaredBy`）：
     * 调用方在自己的收口里记的数也要收，那时内核已经查不到它的声明。
     */
    facade(plugin: string | null, declared: MetricLookup): StatsService {
        return {
            count: (metric, by = 1) => this.#accept(declared, plugin, "counter", metric, by, null, undefined, null),
            countLabeled: (metric, label, by = 1) => this.#accept(declared, plugin, "labeled", metric, by, null, label, null),
            daily: (metric, day, value, label) => this.#accept(declared, plugin, "daily", metric, value, day, label, null),
        };
    }

    readonly reader: StatsReadService = {
        range: (from, to, metrics) => this.#enqueue(() => this.#range(from, to, metrics)),
        day: (day) => this.#enqueue(async () => {
            const at = dayNumber(day);
            if (at === null) return invalidDay(`${day} is not a calendar day`);
            const meta = await this.#loadMeta();
            if (!meta.ok) return unavailable(meta);
            const read = await this.#readDay(day, meta.value.plugins, null);
            return read.ok ? {ok: true, value: {day: dayOfNumber(at), metrics: read.value}} : unavailable(read);
        }),
        status: () => ({state: this.#state, dropped: this.#dropped, undercounted: this.#undercounted, clearedAt: this.#meta?.clearedAt ?? null}),
    };

    /**
     * 送数端经 `nbook.stats/record` 送来的一批（stats/local.md 输出 3）。只收经统计插件代理的：`sender` 是内核填的身份，
     * `plugin` 是记数的插件，`via` 必须是 `nbook.stats`；不是的整批丢弃，记一条诊断（它是误用，不是送数端会出的情况）。唯一的例外是
     * 统计插件自己不经代理送的批（项目与窗口里的错误码），它只能含统计自己声明的指标。
     * 开始攒的时刻早于清除屏障的整批丢弃，留一条诊断。其余逐条按记数门面的规则收，计数落在它带来的日期上，不按送达的时间。
     * 每种拒收的诊断各自在下一次收下一批之前只留一条。
     */
    acceptBatch(sender: BatchSender, batch: StatsBatch): void {
        const calls = batch.items.reduce((sum, item) => sum + item.calls, 0);
        // 统计插件自己的批：项目与窗口入口的错误码（输出 10）没有可代理的调用方，入口以自己的身份送，`via` 为 null。
        const own = sender.plugin === STATS_PLUGIN && sender.via === null;
        if (!own && (sender.plugin === null || sender.via?.plugin !== STATS_PLUGIN)) {
            // 不是送数端送来的：它带的本地计数也不可信，不计入。
            this.#dropped += calls;
            this.#refuse("warn", "stats.push-refused", "a stats batch did not come through the stats sender; it is dropped", {plugin: sender.plugin, via: sender.via?.plugin ?? null, calls});
            return;
        }
        // 以统计插件自己的身份送来的批只能含它自己声明的指标：别的插件的指标出现在里面，说明有代码绕过代理、借统计的身份送数，
        // 整批拒收（逐条丢弃会让同一批里统计自己的数照收）。
        const foreign = own ? batch.items.find((item) => this.#lookup(item.metric)?.plugin !== STATS_PLUGIN) : undefined;
        if (foreign !== undefined) {
            this.#dropped += calls;
            this.#refuse("warn", "stats.push-foreign-metric", "a batch sent as nbook.stats carries a metric nbook.stats does not declare; it is dropped", {metric: foreign.metric, calls});
            return;
        }
        // 送数端在本地丢弃与少计的记数（stats/local.md 输出 11）：被屏障拒收的批也照计，它们是送数端真实丢掉的数。
        this.#dropped += batch.dropped;
        this.#undercounted += batch.undercounted;
        if (this.#barrier !== null && batch.startedAt < this.#barrier) {
            this.#dropped += calls;
            this.#refuse("info", "stats.push-before-clear", "a stats batch started before the last clear; it is dropped", {plugin: sender.plugin, calls});
            return;
        }
        this.#refusals.clear();
        for (const item of batch.items) {
            const remote: Remote = {calls: item.calls, occurredOn: item.kind === "daily" ? undefined : item.day};
            // 送来的批按现查的声明核对：声明者在服务端的登记不随项目或窗口里那一代入口的收口而停，收口时送的批到这里时声明还在
            // （服务端整体退出时项目子进程先于服务端收口）。
            if (item.kind === "daily") this.#accept(this.#lookup, sender.plugin, "daily", item.metric, item.value, item.day, item.label, remote);
            else this.#accept(this.#lookup, sender.plugin, item.kind, item.metric, item.value, null, item.kind === "labeled" ? item.label : undefined, remote);
        }
    }

    #refuse(level: "info" | "warn", event: string, message: string, data: Readonly<Record<string, unknown>>): void {
        if (this.#refusals.has(event)) return;
        this.#refusals.add(event);
        this.#report(level, event, message, data);
    }

    /** 清除全部统计数据（stats/local.md 输出 14）：排在写者队列上；中途失败可以重跑。 */
    clear(): Promise<ClearResult> {
        return this.#enqueue(() => this.#clear());
    }

    /** 入口停止：不再收记数，写最后一批，等队列上的任务都做完。 */
    async stop(): Promise<void> {
        this.#closed = true;
        this.#cancelFlush?.();
        this.#cancelFlush = null;
        await this.#enqueue(() => this.#flush());
    }

    // ---------- 记数 ----------

    /**
     * `lookup` 是这次按哪份声明核对（门面的快照或现查的）；`remote` 是送数端送来的一条多出的两项，本进程里的记数为 null，算一次
     * 调用、落在此刻的本机日。
     */
    #accept(lookup: MetricLookup, plugin: string | null, kind: MetricDeclaration["kind"], metric: string, value: unknown, day: unknown, label: unknown, remote: Remote | null): void {
        const calls = remote?.calls ?? 1;
        const resolved = this.#closed || plugin === null ? null : this.#resolve(lookup, plugin, kind, metric, value, day, label, remote);
        if (resolved === null) {
            this.#dropped += calls;
            return;
        }
        let plugins = this.#batch.get(resolved.day);
        if (plugins === undefined) this.#batch.set(resolved.day, (plugins = new Map()));
        let entry = plugins.get(plugin!);
        if (entry === undefined) plugins.set(plugin!, (entry = {counters: new Map(), daily: new Map(), open: new Set(), calls: 0}));
        const table = kind === "daily" ? entry.daily : entry.counters;
        let labels = table.get(metric);
        if (labels === undefined) table.set(metric, (labels = new Map()));
        let at = resolved.label;
        if (resolved.open) {
            entry.open.add(metric);
            // 内存里也按上限收：两次写之间不会因为取值太多而无限长。超出的在合并时同样会落到 `$overflow`。
            at = openLabel(labels, at);
        }
        const by = resolved.value;
        labels.set(at, kind === "daily" ? by : Math.min((labels.get(at) ?? 0) + by, Number.MAX_SAFE_INTEGER));
        entry.calls += calls;
        if (kind === "daily" && !this.#flushDaily) {
            this.#flushDaily = true;
            this.#cancelFlush?.();
            this.#cancelFlush = this.#scheduleFlush(DAILY_FLUSH_DELAY_MS);
        } else {
            this.#cancelFlush ??= this.#scheduleFlush(FLUSH_DELAY_MS);
        }
    }

    #scheduleFlush(delay: number): () => void {
        return this.#clock.schedule(() => {
            this.#cancelFlush = null;
            this.#flushDaily = false;
            void this.#enqueue(() => this.#flush());
        }, delay);
    }

    /** 每日数值写下了一批、或统计被清除之后回调；返回退订函数。回调时读已经读得到新的数。 */
    onDailyChanged(listener: () => void): () => void {
        this.#dailyListeners.add(listener);
        return () => void this.#dailyListeners.delete(listener);
    }

    #notifyDaily(): void {
        for (const listener of this.#dailyListeners) listener();
    }

    /** 一次记数落在哪一天、哪个标签、加多少；该丢弃时为 null（stats/local.md 输入的取值、输出 2）。 */
    #resolve(lookup: MetricLookup, plugin: string, kind: MetricDeclaration["kind"], metric: string, value: unknown, day: unknown, label: unknown, remote: Remote | null): {readonly day: LocalDay; readonly label: string; readonly value: number; readonly open: boolean} | null {
        const occurredOn = remote?.occurredOn;
        const found = lookup(metric);
        if (found === null || found.plugin !== plugin || found.declaration.kind !== kind) return null;
        if (kind === "daily" ? !isDailyValue(value) : !isIncrement(value)) return null;
        const today = localDate(this.#clock.now());
        if (kind === "daily" && !isDailyDay(day, today)) return null;
        // 送来的计数带着发生的那一天：与每日数值的日期同一个范围（送达晚于午夜时它是昨天）。
        if (kind !== "daily" && occurredOn !== undefined && !isDailyDay(occurredOn, today)) return null;
        const at: LocalDay = kind === "daily" ? (day as LocalDay) : occurredOn === undefined ? today : (occurredOn as LocalDay);
        const named = labelFor(found.declaration, label, remote !== null);
        return named === null ? null : {day: at, label: named.label, value: value as number, open: named.open};
    }

    // ---------- 写者队列 ----------

    /**
     * 排一个任务。队列只管先后：任务失败时由等它的一方处理（读与清除交给调用方，写一批由 `#flush` 的调用处记诊断），不挡后面的任务。
     */
    #enqueue<T>(task: () => Promise<T>): Promise<T> {
        const run = this.#queue.then(task);
        this.#queue = run.then(noop, noop);
        return run;
    }

    /** 写当前攒着的一批；任务本身出错（不是存储报的失败，是代码错误）时记一条诊断，这一批算少计。 */
    async #flush(): Promise<void> {
        const batch = this.#batch;
        this.#batch = new Map();
        const calls = countCalls(batch);
        if (calls === 0) return;
        try {
            await this.#write(batch, calls);
        } catch (error) {
            this.#undercounted += calls;
            this.#state = "degraded";
            this.#report("error", "stats.write-threw", "writing a stats batch threw", {error: String(error)});
        }
    }

    async #write(batch: Map<LocalDay, Map<string, PluginDayBatch>>, calls: number): Promise<void> {
        let remaining = calls;
        const days = [...batch.keys()].sort();
        const plugins = new Set([...batch.values()].flatMap((entries) => [...entries.keys()]));
        // 还有没删完的清除时先删完：不然这一批会合并进清除前留下的日记录，旧数随之复活。
        const loaded = await this.#loadMeta();
        if (!loaded.ok) return this.#degrade("stats.write-failed", "reading stats.meta failed; the batch is dropped", loaded, remaining);
        if (loaded.value.clearing !== null) {
            const finished = await this.#finishClearing(loaded.value.clearing);
            if (!finished.ok) return this.#degrade("stats.write-failed", "an unfinished clear could not be completed; the batch is dropped", finished, remaining);
        }
        const meta = await this.#ensureMeta(days[0]!, plugins);
        if (!meta.ok) return this.#degrade("stats.write-failed", "writing stats.meta failed; the batch is dropped", meta, remaining);
        for (const day of days) {
            for (const [plugin, entry] of batch.get(day)!) {
                const handle = await this.#storage.open(DAY_RECORD, dayResource(day, plugin));
                if (!handle.ok) return this.#degrade("stats.write-failed", "opening a stats day record failed; the rest of the batch is dropped", handle, remaining);
                let written: Awaited<ReturnType<RecordHandle<DayValue>["update"]>>;
                try {
                    written = await handle.handle.update((current) => mergeDay(current, plugin, entry));
                } catch (error) {
                    if (!(error instanceof PluginHashCollision)) throw error;
                    this.#dropped += entry.calls;
                    remaining -= entry.calls;
                    this.#report("warn", "stats.hash-collision", "two plugins share a stats day record id; the newer counts are dropped", {plugin, holder: error.holder, day});
                    continue;
                }
                if (!written.ok && written.code === "too-large") {
                    // 一个声明者一天的数超过上限：只丢它这一份，不算降级（t06 计划 3.2“存储”）。
                    this.#dropped += entry.calls;
                    remaining -= entry.calls;
                    this.#report("warn", "stats.too-large", "a plugin's stats for one day exceed the record size limit; its counts are dropped", {plugin, day, detail: written.detail});
                    continue;
                }
                if (!written.ok) return this.#degrade("stats.write-failed", "writing a stats day record failed; the rest of the batch is dropped", written, remaining);
                remaining -= entry.calls;
            }
        }
        if (this.#state === "degraded") {
            this.#state = "available";
            this.#report("info", "stats.recovered", "stats storage is writable again");
        }
        if ([...batch.values()].some((entries) => [...entries.values()].some((entry) => entry.daily.size > 0))) this.#notifyDaily();
    }

    #degrade(event: string, message: string, failure: Failed, lost: number): void {
        this.#undercounted += lost;
        this.#state = "degraded";
        this.#report("warn", event, message, {code: failure.code, detail: failure.detail});
    }

    // ---------- stats.meta ----------

    async #metaRecord(): Promise<Loaded<RecordHandle<MetaValue>>> {
        if (this.#metaHandle !== null) return {ok: true, value: this.#metaHandle};
        const opened = await this.#storage.open(META_RECORD);
        if (!opened.ok) return opened;
        this.#metaHandle = opened.handle;
        return {ok: true, value: opened.handle};
    }

    async #loadMeta(): Promise<Loaded<MetaValue>> {
        if (this.#meta !== null) return {ok: true, value: this.#meta};
        const handle = await this.#metaRecord();
        if (!handle.ok) return handle;
        const snapshot = await handle.value.read();
        if (snapshot.status === "error") return {ok: false, code: snapshot.code, detail: snapshot.detail};
        if (snapshot.status === "corrupt" || snapshot.status === "unsupported-version") return {ok: false, code: snapshot.status, detail: snapshot.detail};
        this.#meta = snapshot.status === "ok" ? snapshot.value : EMPTY_META;
        return {ok: true, value: this.#meta};
    }

    /** 写日记录之前让 `stats.meta` 盖住这一批：最早的日期不晚于 `earliest`，声明者名单含 `plugins`。已经盖住时不写。 */
    async #ensureMeta(earliest: LocalDay, plugins: ReadonlySet<string>): Promise<Loaded<MetaValue>> {
        const loaded = await this.#loadMeta();
        if (!loaded.ok) return loaded;
        const covers = (meta: MetaValue): boolean => meta.earliest !== null && meta.earliest <= earliest && [...plugins].every((plugin) => meta.plugins.includes(plugin));
        if (covers(loaded.value)) return loaded;
        return this.#saveMeta((current) => covers(current) ? current : {
            ...current,
            earliest: current.earliest === null || earliest < current.earliest ? earliest : current.earliest,
            plugins: [...new Set([...current.plugins, ...plugins])].sort(),
        });
    }

    async #saveMeta(change: (current: MetaValue) => MetaValue): Promise<Loaded<MetaValue>> {
        const handle = await this.#metaRecord();
        if (!handle.ok) return handle;
        const updated = await handle.value.update((current) => change(current ?? EMPTY_META));
        if (!updated.ok) {
            // 结果不明（`unknown-outcome`）时可能已经写进去：下次重读，不信内存里的。
            this.#meta = null;
            return updated;
        }
        this.#meta = updated.value;
        return {ok: true, value: updated.value};
    }

    // ---------- 读 ----------

    async #range(from: LocalDay, to: LocalDay, metrics: ReadonlyArray<string> | undefined): Promise<StatsReadResult<StatsDay[]>> {
        const first = dayNumber(from);
        const last = dayNumber(to);
        if (first === null || last === null) return invalidDay(`${first === null ? from : to} is not a calendar day`);
        if (first > last) return invalidDay(`from ${from} is after to ${to}`);
        const filter = metrics === undefined ? null : new Set(metrics);
        for (const metric of filter ?? []) {
            if (this.#lookup(metric) === null) return {ok: false, code: "metric_unknown", metric};
        }
        const meta = await this.#loadMeta();
        if (!meta.ok) return unavailable(meta);
        if (meta.value.earliest === null) return {ok: true, value: []};
        const start = Math.max(first, dayNumber(meta.value.earliest)!);
        const end = Math.min(last, dayNumber(localDate(this.#clock.now()))! + DAILY_DAYS_AFTER);
        const days: StatsDay[] = [];
        for (let at = start; at <= end; at += 1) {
            const day = dayOfNumber(at);
            const read = await this.#readDay(day, meta.value.plugins, filter);
            if (!read.ok) return unavailable(read);
            if (Object.keys(read.value).length > 0) days.push({day, metrics: read.value});
        }
        return {ok: true, value: days};
    }

    /** 一天里各声明者的日记录并在一起；坏记录跳过并记诊断（一条坏记录不挡别的）。 */
    async #readDay(day: LocalDay, plugins: ReadonlyArray<string>, filter: ReadonlySet<string> | null): Promise<Loaded<StatsDay["metrics"]>> {
        const metrics: Record<string, Record<string, number>> = {};
        for (const plugin of plugins) {
            const handle = await this.#storage.open(DAY_RECORD, dayResource(day, plugin));
            if (!handle.ok) return handle;
            const snapshot = await handle.handle.read();
            if (snapshot.status === "error") return {ok: false, code: snapshot.code, detail: snapshot.detail};
            if (snapshot.status !== "ok") {
                if (snapshot.status !== "missing") this.#report("warn", "stats.day-unreadable", "a stats day record cannot be read; it is skipped", {plugin, day, status: snapshot.status});
                continue;
            }
            for (const values of [snapshot.value.counters, snapshot.value.daily]) {
                for (const [metric, labels] of Object.entries(values)) {
                    if (filter === null || filter.has(metric)) metrics[metric] = {...labels};
                }
            }
        }
        return {ok: true, value: metrics};
    }

    // ---------- 清除 ----------

    async #clear(): Promise<ClearResult> {
        const clearedAt = this.#clock.now();
        this.#barrier = clearedAt;
        this.#dropped += countCalls(this.#batch);
        this.#batch = new Map();
        // 不用缓存：要删的范围以库里的为准。
        this.#meta = null;
        const meta = await this.#loadMeta();
        if (!meta.ok) return unavailable(meta);
        // 写空的同时记下要删的范围（并上一次没删完的）：之后删到一半失败、甚至进程退出，激活或下一批写入之前都会先删完。
        const end = dayOfNumber(dayNumber(localDate(clearedAt))! + DAILY_DAYS_AFTER);
        const saved = await this.#saveMeta((current) => ({v: 1, earliest: null, plugins: [], clearedAt, clearing: clearingOf(current, end)}));
        if (!saved.ok) return unavailable(saved);
        if (saved.value.clearing !== null) {
            const finished = await this.#finishClearing(saved.value.clearing);
            if (!finished.ok) return unavailable(finished);
        }
        this.#notifyDaily();
        return {ok: true, clearedAt};
    }

    /**
     * 删完 `clearing` 记着的范围，再把它写回 null；中途失败时 `clearing` 留在库里，下次从头再删（删过的是 `missing`，直接跳过）。
     * 范围是开始清除时定下的，不看此刻的时钟（见 `records.ts` 的 `ClearingSchema`）。
     */
    async #finishClearing(clearing: Clearing): Promise<Loaded<null>> {
        const end = dayNumber(clearing.end)!;
        for (let at = dayNumber(clearing.earliest)!; at <= end; at += 1) {
            for (const plugin of clearing.plugins) {
                const removed = await this.#removeDay(dayOfNumber(at), plugin);
                if (!removed.ok) return removed;
            }
        }
        const saved = await this.#saveMeta((current) => ({...current, clearing: null}));
        return saved.ok ? {ok: true, value: null} : saved;
    }

    /** 删一条日记录；坏记录（不能直接删）先重置成空的再删。 */
    async #removeDay(day: LocalDay, plugin: string): Promise<Loaded<null>> {
        const opened = await this.#storage.open(DAY_RECORD, dayResource(day, plugin));
        if (!opened.ok) return opened;
        const snapshot = await opened.handle.read();
        if (snapshot.status === "error") return {ok: false, code: snapshot.code, detail: snapshot.detail};
        if (snapshot.status === "missing") return {ok: true, value: null};
        let revision = snapshot.revision;
        if (snapshot.status !== "ok") {
            const reset = await opened.handle.reset({v: 1, plugin, counters: {}, daily: {}}, {expect: revision});
            if (!reset.ok) return reset;
            revision = reset.revision;
        }
        const removed = await opened.handle.remove({expect: revision});
        return removed.ok ? {ok: true, value: null} : removed;
    }
}

/**
 * 只读接口的日期写错了：不是真实存在的 `YYYY-MM-DD`，或 `from` 晚于 `to`。远程合同的 schema 只挡得住格式（`2026-02-30` 合格式），
 * 所以这里给业务失败码，不抛错：抛错在远程读上会变成提供方错误，调用方分不出是自己写错了。
 */
function invalidDay(detail: string): {readonly ok: false; readonly code: "invalid_day"; readonly detail: string} {
    return {ok: false, code: "invalid_day", detail};
}

function unavailable(failure: Failed): {readonly ok: false; readonly code: "stats_unavailable"; readonly detail: string} {
    return {ok: false, code: "stats_unavailable", detail: `${failure.code}: ${failure.detail}`};
}

function countCalls(batch: ReadonlyMap<LocalDay, ReadonlyMap<string, PluginDayBatch>>): number {
    let calls = 0;
    for (const entries of batch.values()) for (const entry of entries.values()) calls += entry.calls;
    return calls;
}
