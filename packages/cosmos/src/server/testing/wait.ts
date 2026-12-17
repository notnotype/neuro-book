/**
 * 等可观察状态成立：轮询真实状态而不是睡固定时长，超时抛出带说明的错误。
 *
 * 缺省上限 10 秒，要明显小于整机启动类用例的 30 秒用例上限：这样条件不成立时先报出带说明的等待超时，
 * 而不是 bun 不带说明的“timed out”。
 */

export async function waitUntil<T>(
    probe: () => T | Promise<T>,
    options: {readonly timeoutMs?: number; readonly description?: string} = {},
): Promise<NonNullable<T>> {
    const deadline = Date.now() + (options.timeoutMs ?? 10_000);
    for (;;) {
        const value = await probe();
        if (value !== null && value !== undefined && value !== false) return value as NonNullable<T>;
        if (Date.now() > deadline) {
            throw new Error(`waitUntil timed out: ${options.description ?? "condition not met"}`);
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 15));
    }
}
