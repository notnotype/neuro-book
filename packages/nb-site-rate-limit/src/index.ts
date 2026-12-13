/**
 * 官方站模块共用的按来源限流（docs/specs/site/telemetry-ingest.md 输出 8、9；docs/specs/site/feedback.md 输出 12 照它）。统计与反馈两个模块
 * 各建自己的实例，额度与窗口长度各算各的。放在独立的小包里而不是进程入口：模块包不能依赖入口（ADR 0059 决策 2），包内测试与应用的
 * 测试收件端要能用真的限流器（w00053 t04 计划第 2 节）。
 *
 * 状态只在本进程的内存里：两张 `Map`，一个窗口一份，进程重启就清零。来源地址只作为这两张表的键存在，不写日志、不进库，
 * 窗口一过整张表清掉（`take` 发现换了窗口时，或没有新请求时由 `sweep`）。
 *
 * 时间取自调用方给的 `now`（模块的 `clock.now()`）：合同测试拨时间就能跨窗口。窗口按 `now` 对齐（10 分钟的窗口在每小时的 0、10、20 分起，
 * 1 小时的窗口在整点起），不是滑动的。
 *
 * 来源地址由入口写成了唯一的一种写法（`site.operations` 的输入一节“来源地址”：IPv4 点分，IPv6 小写压缩），
 * 这里不再规范化写法，只按解析出的地址值取 IPv6 的前缀：压缩写法里 `::` 的位置会变，按字符串截前几组会截错。
 */

/** 缺省的对齐时间窗：每小时的 0、10、20 分起（`site.telemetry-ingest` 输出 9）。 */
export const RATE_LIMIT_WINDOW_MS = 600_000;

/** 一个窗口里至多这么多个来源（IPv4 地址与 IPv6 的 /64）；满了之后新来源一律拒绝。10 万个约 12 MB（w00037 t06 计划探针 8）。 */
export const RATE_LIMIT_MAX_SOURCES = 100_000;

/** IPv6 的 /48 合计的额度是单个来源的这么多倍（输出 9）。 */
export const PREFIX48_LIMIT_FACTOR = 16;

export type RateLimitDecision = {readonly ok: true} | {readonly ok: false; readonly retryAfterSeconds: number};

/**
 * 只判不计的结果：过了的带着 `commit`，调用方确定要计入时再调（反馈模块的“每小时新答卷”只在答卷真的记入时才扣，
 * `site.feedback` 输出 12、protocol 输出 12）。`check` 与它给的 `commit` 之间不能有别的 `take`、`check`、`commit`、`sweep`：
 * 中间换了窗口或别的请求先计了数，这一次的判断就作废了。调用方在同一段同步代码里用完（中间没有 `await`）就满足这一条。
 */
export type RateLimitCheck = {readonly ok: true; commit(): void} | {readonly ok: false; readonly retryAfterSeconds: number};

export interface RateLimiter {
    /**
     * 计入一个请求并判它能不能过。过了才计数；被拒的不计。`source` 必须是规范写法的 IP 字面量（`ModuleContext.clientAddress`
     * 的返回值），不是时抛 `TypeError`：那是入口的程序错误，不能悄悄把它当成一个来源。
     */
    take(source: string): RateLimitDecision;
    /** 同 `take` 的判断，但只判不计（见 `RateLimitCheck`）。 */
    check(source: string): RateLimitCheck;
    /** 换了窗口就清空：没有新请求时，上一个窗口的地址也按时离开内存（输出 8）。由定时任务调用。 */
    sweep(): void;
    /** 内存里记着的来源数（上一次 `take` 或 `sweep` 时的窗口）；定时任务可以拿它看离上限还有多远。 */
    sources(): number;
}

export interface RateLimiterOptions {
    /** 每个来源每个窗口的请求数（例如 `NB_SITE_TELEMETRY_RATE_LIMIT`）。 */
    readonly limit: number;
    /** 窗口长度，缺省 `RATE_LIMIT_WINDOW_MS`；要整除一天，窗口才对齐到整点。 */
    readonly windowMs?: number;
    readonly now: () => number;
    /** 缺省 `RATE_LIMIT_MAX_SOURCES`；包内测试给小一点的值。 */
    readonly maxSources?: number;
    /**
     * 窗口里记着的来源数到了 `maxSources`、来的又是新来源时怎么办。缺省 `"reject"`：拒绝，保护写接口与账号。
     * `"pass"`：放行但不记（`commit` 什么都不做）：匿名只读接口记满时拒绝所有新访客是反的；已记着的来源照常计数，/48 的合计也照常先判。
     */
    readonly whenFull?: "reject" | "pass";
}

/**
 * IPv6 字面量展开成 8 个 16 位的组；不是 IPv6 的十六进制写法时为 null。末尾写成点分 IPv4 的写法不收：入口的规范写法
 * 是 WHATWG `URL` 的序列化，不会出现它（映射地址已当作 IPv4）。
 */
function ipv6Groups(address: string): number[] | null {
    const halves = address.split("::");
    if (halves.length > 2) return null;
    const parse = (part: string): number[] | null => {
        if (part === "") return [];
        const groups = part.split(":");
        if (!groups.every((group) => /^[0-9a-fA-F]{1,4}$/u.test(group))) return null;
        return groups.map((group) => Number.parseInt(group, 16));
    };
    const head = parse(halves[0]!);
    const tail = halves.length === 2 ? parse(halves[1]!) : [];
    if (head === null || tail === null) return null;
    if (halves.length === 1) return head.length === 8 ? head : null;
    // `::` 至少代表一组零。
    const zeros = 8 - head.length - tail.length;
    return zeros >= 1 ? [...head, ...new Array<number>(zeros).fill(0), ...tail] : null;
}

const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/u;

/** 限流的键：IPv4 是地址本身；IPv6 是 /64，另给 /48 的合计键。 */
function keysOf(source: string): {readonly source: string; readonly prefix48: string | null} {
    if (IPV4.test(source)) return {source, prefix48: null};
    const groups = ipv6Groups(source);
    if (groups === null) throw new TypeError("rate limiter source is not an IP literal");
    const hex = (count: number): string => groups.slice(0, count).map((group) => group.toString(16)).join(":");
    return {source: `${hex(4)}::/64`, prefix48: `${hex(3)}::/48`};
}

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
    const maxSources = options.maxSources ?? RATE_LIMIT_MAX_SOURCES;
    const windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
    const whenFull = options.whenFull ?? "reject";
    const prefix48Limit = options.limit * PREFIX48_LIMIT_FACTOR;
    /** 来源（IPv4 地址或 IPv6 的 /64）在本窗口里计入的请求数；它的大小就是来源数。 */
    const counts = new Map<string, number>();
    /**
     * IPv6 的 /48 在本窗口里计入的请求数。条目只在它下面的 /64 计入时建，所以条数不超过 `counts`：
     * 一个人换着 /48 刷，也让内存跟着来源数的上限封顶。
     */
    const prefix48Counts = new Map<string, number>();
    let window = Number.NaN;

    const roll = (now: number): void => {
        const current = Math.floor(now / windowMs);
        if (current === window) return;
        window = current;
        counts.clear();
        prefix48Counts.clear();
    };

    const check = (source: string): RateLimitCheck => {
        const keys = keysOf(source);
        const now = options.now();
        roll(now);
        const rejected = (): RateLimitCheck => ({ok: false, retryAfterSeconds: Math.max(1, Math.ceil(((window + 1) * windowMs - now) / 1000))});
        // 先判 /48 的合计，再看 /64 的条目：被 /48 挡下的不为它下面的新 /64 建条目。
        const prefix48Count = keys.prefix48 === null ? 0 : (prefix48Counts.get(keys.prefix48) ?? 0);
        if (prefix48Count >= prefix48Limit) return rejected();
        const count = counts.get(keys.source);
        if (count === undefined && counts.size >= maxSources) return whenFull === "pass" ? {ok: true, commit: () => {}} : rejected();
        if ((count ?? 0) >= options.limit) return rejected();
        return {
            ok: true,
            commit: () => {
                counts.set(keys.source, (count ?? 0) + 1);
                if (keys.prefix48 !== null) prefix48Counts.set(keys.prefix48, prefix48Count + 1);
            },
        };
    };

    return {
        take: (source) => {
            const decision = check(source);
            if (!decision.ok) return decision;
            decision.commit();
            return {ok: true};
        },
        check,
        sweep: () => roll(options.now()),
        sources: () => counts.size,
    };
}

// 下面是来源地址与账号两个维度一起限：地址侧用上面的限流器，账号侧按对齐的固定窗口计数。

interface UserBucket {
    windowStart: number;
    count: number;
}

class UserRateLimiter {
    private readonly buckets = new Map<number, UserBucket>();
    private readonly limit: number;
    private readonly windowMs: number;
    private readonly now: () => number;

    constructor(options: {readonly limit: number; readonly windowMs?: number; readonly now: () => number}) {
        this.limit = options.limit;
        this.windowMs = options.windowMs ?? RATE_LIMIT_WINDOW_MS;
        this.now = options.now;
    }

    peek(userId: number): RateLimitDecision {
        const now = this.now();
        const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
        const bucket = this.buckets.get(userId);
        if (bucket === undefined || bucket.windowStart !== windowStart) return {ok: true};
        if (bucket.count >= this.limit) {
            return {ok: false, retryAfterSeconds: Math.max(1, Math.ceil((windowStart + this.windowMs - now) / 1000))};
        }
        return {ok: true};
    }

    consume(userId: number): RateLimitDecision {
        const now = this.now();
        const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
        const bucket = this.buckets.get(userId);
        if (bucket === undefined || bucket.windowStart !== windowStart) {
            if (this.buckets.size >= RATE_LIMIT_MAX_SOURCES) this.purge(now);
            if (this.buckets.size >= RATE_LIMIT_MAX_SOURCES) {
                const oldest = this.buckets.keys().next().value;
                if (oldest !== undefined) this.buckets.delete(oldest);
            }
            this.buckets.set(userId, {windowStart, count: 1});
            return {ok: true};
        }
        if (bucket.count >= this.limit) {
            return {ok: false, retryAfterSeconds: Math.max(1, Math.ceil((windowStart + this.windowMs - now) / 1000))};
        }
        bucket.count += 1;
        return {ok: true};
    }

    purge(now = this.now()): void {
        const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
        for (const [key, bucket] of this.buckets) {
            if (bucket.windowStart !== windowStart) this.buckets.delete(key);
        }
    }
}

export interface DualRateLimiter {
    /** 只按来源地址计（匿名入口，例如登录）；地址取不到时放行。 */
    checkIp(ip: string | null): void;
    /** 账号与来源地址两侧都没超限才一起计费，一侧超限不白耗另一侧的额度。 */
    checkBoth(ip: string | null, userId: number): void;
    purge(): void;
}

export function createDualRateLimiter(options: {
    readonly ipLimit: number;
    readonly userLimit: number;
    readonly windowMs?: number;
    readonly now: () => number;
    /** 超限时抛出它造的错误：各模块用自己的失败类型。 */
    readonly limited: (retryAfterSeconds: number) => Error;
}): DualRateLimiter {
    const ipLimiter: RateLimiter = createRateLimiter({limit: options.ipLimit, windowMs: options.windowMs, now: options.now});
    const userLimiter = new UserRateLimiter({limit: options.userLimit, windowMs: options.windowMs, now: options.now});

    const throwLimited = (retryAfterSeconds: number): never => {
        throw options.limited(retryAfterSeconds);
    };

    return {
        checkIp(ip: string | null): void {
            if (ip === null) return;
            const d = ipLimiter.take(ip);
            if (!d.ok) throwLimited(d.retryAfterSeconds);
        },
        checkBoth(ip: string | null, userId: number): void {
            // 先双检（check）再统一计费（commit + consume），避免一侧超限白耗另一侧配额
            const peekUser = userLimiter.peek(userId);
            if (!peekUser.ok) return throwLimited(peekUser.retryAfterSeconds);
            const ipCheck = ip !== null ? ipLimiter.check(ip) : null;
            if (ipCheck !== null) {
                if (!ipCheck.ok) return throwLimited(ipCheck.retryAfterSeconds);
                ipCheck.commit();
            }
            const userDec = userLimiter.consume(userId);
            if (!userDec.ok) return throwLimited(userDec.retryAfterSeconds);
        },
        purge(): void {
            ipLimiter.sweep();
            userLimiter.purge();
        },
    };
}
