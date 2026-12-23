/**
 * 在独立子进程里跑用户写的正则，带硬超时。
 *
 * 为什么不是进程内匹配：JS 正则是回溯引擎，没有超时，`((a+))+$`、`^(a|aa)+$` 这类写法对一串重复字符就是指数级，
 * 而群消息来自不可信成员；进程内同步执行会冻住整个服务（HTTP、SSE、定时任务）。入口处的模式黑名单挡不住所有形状，
 * 只能把执行放到可以被强杀的地方。
 * 为什么不是 Worker：实测 Bun 的 `Worker.terminate()` 打断不了正在执行的正则，线程会继续空转占满一个核；
 * 子进程用 SIGKILL 才是真正的硬保证。
 *
 * 所有权：子进程在第一次匹配时才启动，超时即被 SIGKILL 并在下一次匹配时重建；`close()` 时强杀。
 * 子进程读 stdin 的换行分隔 JSON，父进程退出时 stdin 关闭，空闲的子进程随之退出。
 */

export type RegexOutcome = "hit" | "miss" | "timeout" | "unavailable";

export interface RegexRunner {
    /** 在 `text` 上用不分大小写的 unicode 模式匹配 `pattern`；超过 `timeoutMs` 强杀执行者并返回 `timeout`。 */
    test(pattern: string, text: string, timeoutMs: number): Promise<RegexOutcome>;
    /** 当前匹配子进程的 pid；还没启动或已被强杀时为 null。诊断与测试用，用来确认超时的执行者真的被杀。 */
    pid(): number | null;
    close(): void;
}

export interface RegexRunnerOptions {
    /** 子进程启动（含就绪握手）的上限；不计入匹配超时，避免冷启动被误判成规则有问题。 */
    readonly startupTimeoutMs?: number;
}

/** 子进程的程序：逐行读请求，回一行 JSON；模式非法按未命中处理（创建规则时已校验过）。 */
const CHILD_SOURCE = `
const cache = new Map();
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
    buffer += chunk;
    for (;;) {
        const newline = buffer.indexOf("\\n");
        if (newline < 0) break;
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        const request = JSON.parse(line);
        let hit = false;
        try {
            let regex = cache.get(request.pattern);
            if (regex === undefined) {
                regex = new RegExp(request.pattern, "iu");
                cache.set(request.pattern, regex);
            }
            hit = regex.test(request.text);
        } catch {
            hit = false;
        }
        process.stdout.write(JSON.stringify({id: request.id, hit}) + "\\n");
    }
});
process.stdout.write("ready\\n");
`;

interface ChildHandle {
    readonly process: ReturnType<typeof Bun.spawn>;
    /** 收到一行输出时的下一个等待者。 */
    waiter: ((line: string) => void) | null;
    readonly lines: string[];
    closed: boolean;
}

export function createRegexRunner(options: RegexRunnerOptions = {}): RegexRunner {
    const startupTimeoutMs = options.startupTimeoutMs ?? 10_000;
    let child: ChildHandle | null = null;
    let chain: Promise<unknown> = Promise.resolve();
    let nextId = 0;
    let shutdown = false;

    const kill = (handle: ChildHandle): void => {
        handle.closed = true;
        handle.process.kill("SIGKILL");
        if (child === handle) child = null;
    };

    const readLines = async (handle: ChildHandle): Promise<void> => {
        const reader = (handle.process.stdout as ReadableStream<Uint8Array>).getReader();
        const decoder = new TextDecoder();
        let pending = "";
        try {
            for (;;) {
                const chunk = await reader.read();
                if (chunk.done) break;
                pending += decoder.decode(chunk.value, {stream: true});
                for (;;) {
                    const newline = pending.indexOf("\n");
                    if (newline < 0) break;
                    const line = pending.slice(0, newline);
                    pending = pending.slice(newline + 1);
                    const waiter = handle.waiter;
                    if (waiter === null) handle.lines.push(line);
                    else {
                        handle.waiter = null;
                        waiter(line);
                    }
                }
            }
        } catch {
            // 被强杀时流会报错，下面统一按“子进程已结束”处理。
        }
        handle.closed = true;
        const waiter = handle.waiter;
        handle.waiter = null;
        waiter?.("");
    };

    /** 等下一行输出；超时、子进程结束都返回 null。 */
    const nextLine = (handle: ChildHandle, timeoutMs: number): Promise<string | null> => {
        const buffered = handle.lines.shift();
        if (buffered !== undefined) return Promise.resolve(buffered);
        if (handle.closed) return Promise.resolve(null);
        return new Promise<string | null>((resolve) => {
            const timer = setTimeout(() => {
                handle.waiter = null;
                resolve(null);
            }, timeoutMs);
            handle.waiter = (line) => {
                clearTimeout(timer);
                resolve(line === "" ? null : line);
            };
        });
    };

    const ensureChild = async (): Promise<ChildHandle | null> => {
        if (child !== null && !child.closed) return child;
        const spawned = Bun.spawn([process.execPath, "--eval", CHILD_SOURCE], {stdin: "pipe", stdout: "pipe", stderr: "ignore"});
        spawned.unref();
        const handle: ChildHandle = {process: spawned, waiter: null, lines: [], closed: false};
        child = handle;
        void readLines(handle);
        const hello = await nextLine(handle, startupTimeoutMs);
        if (hello !== "ready") {
            kill(handle);
            return null;
        }
        return handle;
    };

    const run = async (pattern: string, text: string, timeoutMs: number): Promise<RegexOutcome> => {
        if (shutdown) return "unavailable";
        const handle = await ensureChild();
        if (handle === null) return "unavailable";
        const id = nextId++;
        const answer = nextLine(handle, timeoutMs);
        const stdin = handle.process.stdin as {write(data: string): number; flush(): unknown};
        stdin.write(`${JSON.stringify({id, pattern, text})}\n`);
        void stdin.flush();
        const line = await answer;
        if (line === null) {
            // 超时与子进程意外退出都当作这条规则不可信：强杀并让下一次匹配重建。
            const exitedEarly = handle.closed;
            kill(handle);
            return exitedEarly ? "unavailable" : "timeout";
        }
        const reply = JSON.parse(line) as {id: number; hit: boolean};
        return reply.hit ? "hit" : "miss";
    };

    return {
        test(pattern, text, timeoutMs) {
            // 一个子进程一次只跑一条，排队串行；前一条超时被杀后，后一条会重建子进程。
            const result = chain.then(() => run(pattern, text, timeoutMs));
            chain = result.catch(() => undefined);
            return result;
        },
        pid: () => (child === null || child.closed ? null : child.process.pid),
        close() {
            shutdown = true;
            if (child !== null) kill(child);
        },
    };
}
