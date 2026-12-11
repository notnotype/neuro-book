/**
 * 起一个检查子进程并看着它：限时、限内存、限结果大小。子进程只拿到这里给的几个环境变量，读不到服务的配置与密钥。
 */

import {readFileSync} from "node:fs";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {RESULT_MAX_BYTES, type CheckRequest, type CheckResult} from "./protocol";

export interface WorkerLimits {
    readonly timeoutMs: number;
    readonly rssBytes: number;
}

/**
 * 内存上限夹在两个数之间：打包产物里实测，规则允许的包最多让子进程占到约 355 MiB（近 1 万个长路径文件）；
 * 容器上限 768 MiB 留四分之一余量，扣掉主进程（约 100 MiB）与补副本时缓着的一个包。改包的上限时两边都要重量。
 */
export const WORKER_LIMITS: WorkerLimits = {timeoutMs: 12 * 60_000, rssBytes: 400 * 1024 * 1024};

export type WorkerRun =
    | CheckResult
    /** 子进程没交出结果。`stopped` 是服务要停：不计次、不写库。 */
    | {readonly kind: "crashed"; readonly code: "worker-crashed" | "resources-exceeded"}
    | {readonly kind: "stopped"};

const RSS_POLL_MS = 500;

function residentBytes(pid: number): number {
    try {
        const match = /^VmRSS:\s+(\d+) kB$/mu.exec(readFileSync(`/proc/${String(pid)}/status`, "utf8"));
        return match === null ? 0 : Number(match[1]) * 1024;
    } catch {
        return 0;
    }
}

export async function runCheckProcess(
    command: readonly string[],
    request: CheckRequest,
    signal: AbortSignal,
    limits: WorkerLimits = WORKER_LIMITS,
): Promise<WorkerRun> {
    if (signal.aborted) return {kind: "stopped"};
    const cwd = join(request.workDir, "cwd");
    await mkdir(cwd, {recursive: true});
    const child = Bun.spawn([...command], {
        cwd,
        env: {HOME: cwd, TMPDIR: cwd, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0"},
        stdin: "pipe",
        stdout: "pipe",
        stderr: "ignore",
    });
    let exceeded = false;
    const kill = (): void => child.kill("SIGKILL");
    const overLimit = (): void => {
        exceeded = true;
        kill();
    };
    const deadline = setTimeout(overLimit, limits.timeoutMs);
    const memory = setInterval(() => {
        if (residentBytes(child.pid) > limits.rssBytes) overLimit();
    }, RSS_POLL_MS);
    signal.addEventListener("abort", kill, {once: true});
    try {
        child.stdin.write(`${JSON.stringify(request)}\n`);
        await child.stdin.flush();
        const output = await readBounded(child.stdout, RESULT_MAX_BYTES * 2, kill);
        const code = await child.exited;
        if (signal.aborted) return {kind: "stopped"};
        if (exceeded) return {kind: "crashed", code: "resources-exceeded"};
        const line = output?.trimEnd().split("\n").at(-1);
        if (code !== 0 || line === undefined || line === "" || Buffer.byteLength(line) > RESULT_MAX_BYTES) return {kind: "crashed", code: "worker-crashed"};
        return JSON.parse(line) as CheckResult;
    } catch {
        return signal.aborted ? {kind: "stopped"} : {kind: "crashed", code: "worker-crashed"};
    } finally {
        clearTimeout(deadline);
        clearInterval(memory);
        signal.removeEventListener("abort", kill);
        kill();
        await child.exited;
        await rm(request.workDir, {recursive: true, force: true});
    }
}

/** 超过 `limit` 字节时结束子进程并交回 null。 */
async function readBounded(stream: ReadableStream<Uint8Array>, limit: number, kill: () => void): Promise<string | null> {
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of stream) {
        total += chunk.length;
        if (total > limit) {
            kill();
            return null;
        }
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
}
