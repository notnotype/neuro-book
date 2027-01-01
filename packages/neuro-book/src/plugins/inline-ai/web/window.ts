/**
 * 这个标签页的号（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”第 5、8 条）：稿只画在说话的那个窗口，刷新以后认号接回来。
 * 号与没收下的稿都记在 `sessionStorage` 里，浏览器“复制标签页”会把它们原样带到新的一页，两页就画着同一份稿、各自收下写两遍。所以打开时按号拿一把
 * Web Locks 锁，一直拿到这一页关掉：拿不到说明原来那一页还开着、这一页是复制出来的，换一个新号，带过来的稿丢掉。刷新时旧的一页先放锁，号照旧。
 */

/** 记号用的那一格；没收下的稿各记一格，前缀是 `INLINE_KEPT_PREFIX`（`shared/contracts.ts`）。 */
const WINDOW_KEY = "nbook.inline-ai/window";
const LOCK_PREFIX = "nbook.inline-ai/window:";

/** 用到的 `sessionStorage` 那几样。 */
export interface WindowStorage {
    readonly length: number;
    key(index: number): string | null;
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}
/** 用到的 `navigator.locks` 那一样：`ifAvailable` 时拿不到，回调收到 null。 */
export interface WindowLocks {
    request(name: string, options: {readonly ifAvailable: true}, callback: (lock: unknown) => Promise<void> | void): Promise<unknown>;
}

/**
 * 认下这个标签页的号，交回它。`keptPrefix` 开头的几格是带过来的稿，复制出来的一页清掉它们。存不了（隐私模式）时每次取新的；浏览器没有
 * Web Locks 时照旧认号，复制标签页仍会画两份（规范“边界与兼容”）。锁一直拿到 `signal` 中止或这一页关掉。
 */
export async function claimWindow(options: {readonly storage: WindowStorage | undefined; readonly locks: WindowLocks | undefined; readonly keptPrefix: string; readonly signal: AbortSignal}): Promise<string> {
    const {storage, locks, keptPrefix, signal} = options;
    let known: string | null = null;
    try {
        known = storage?.getItem(WINDOW_KEY) ?? null;
    } catch {
        return crypto.randomUUID();
    }
    if (known !== null && (await hold(locks, known, signal))) return known;
    if (known !== null) forget(storage!, keptPrefix);
    const made = crypto.randomUUID();
    try {
        storage?.setItem(WINDOW_KEY, made);
    } catch {
        // 记不下只是刷新后认不回来，不打断写作。
    }
    await hold(locks, made, signal);
    return made;
}

/** 拿这个号的锁，拿到交回 true 并一直拿着；别的页拿着时交回 false。没有 Web Locks、请求本身出错时当作拿到了。 */
function hold(locks: WindowLocks | undefined, id: string, signal: AbortSignal): Promise<boolean> {
    if (locks === undefined) return Promise.resolve(true);
    return new Promise((resolve) => {
        locks.request(`${LOCK_PREFIX}${id}`, {ifAvailable: true}, (lock) => {
            resolve(lock !== null);
            if (lock === null || signal.aborted) return undefined;
            return new Promise<void>((release) => signal.addEventListener("abort", () => release(), {once: true}));
        }).catch(() => resolve(true));
    });
}

function forget(storage: WindowStorage, prefix: string): void {
    try {
        const keys = Array.from({length: storage.length}, (_, index) => storage.key(index)).filter((key): key is string => key?.startsWith(prefix) === true);
        for (const key of keys) storage.removeItem(key);
    } catch {
        // 见上。
    }
}
