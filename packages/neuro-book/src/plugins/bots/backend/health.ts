/**
 * 人设与记忆的状态（docs/specs/bots/memory.md 输出 11）：回答“现在重新读取会发生什么”，给浏览器的宿主提醒用。
 *
 * - 人设已变：现读磁盘渲染出的人设与这个会话取快照时的人设不同。会话的“取快照时的人设”记在 `PersonaFingerprints`：`nbook.bots.memory` 在
 *   取快照时与会话装上（`mount`，重启后打开已有会话也走这里）时登记，会话摘下时清理；只存指纹，表丢了不影响日志（重启后从日志里的片重建）。
 * - 记忆有问题：读不了、frontmatter 写坏、常驻部分放不全（含扫描被截断）。不看记忆内容有没有变：bot 自己写记忆，不催用户重新载入。
 *
 * 检查传只收集的 `report`，不写诊断（取快照时已经写过一遍）。`HealthTracker` 对同一个 bot 单飞：检查在途时又来的触发并成一次随后的重查，
 * 触发之间还隔着一小段合并窗口，所以一次 `/reload`、一阵文件写入只读几次盘。
 */

import {createHash} from "node:crypto";
import {watch} from "node:fs";
import type {FSWatcher} from "node:fs";
import {join} from "node:path";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import {mainSessionId} from "../shared/contracts";
import type {BotHealth, MemoryProblem} from "../shared/contracts";
import {collect, isIncomplete, MemoryUnavailable, render} from "./memory";
import type {MemoryReport} from "./memory";

/** 什么问题都没有。 */
export const HEALTHY: BotHealth = {personaChanged: false, memory: []};

/** 触发之后等多久再读盘：一次 `/reload`、一阵文件写入合成一次检查。 */
export const HEALTH_DEBOUNCE_MS = 200;

/**
 * 会话取快照时的人设指纹（`null` 与空串也各有一个）：哈希的是 `render` 渲染出的整段人设槽文字（含 `<persona source="…">` 标签），
 * 所以重启后用日志里存的槽文字重建的指纹，要与新版本里 `render` 现渲染的文字一致才对得上。改人设槽的渲染格式（标签属性、转义、前后空行）
 * 会让已有会话的指纹全部对不上，升级后每个已有 bot 的主对话都报“人设改过了”：要同时处理（例如指纹只取人设正文、或格式带版本号）；
 * `memory.test.ts` 用现行格式的固定字符串守着这一点，格式一改它先失败。
 */
export const fingerprintOf = (persona: string | null): string => (persona === null ? "none" : `p:${createHash("sha256").update(persona).digest("hex")}`);

/** 每个会话取快照时的人设指纹。内存里的一张表，不进日志：重启后由 `mount` 按日志里的片重建。 */
export class PersonaFingerprints {
    readonly #byId = new Map<string, string>();
    readonly #listeners = new Set<(sessionId: string) => void>();

    /** 取快照之后登记（覆盖旧的）；通知订阅者重查。 */
    record(sessionId: string, persona: string | null): void {
        this.#byId.set(sessionId, fingerprintOf(persona));
        for (const listener of this.#listeners) listener(sessionId);
    }

    /** 会话装上时登记：已经有了（刚取过快照）的不动，免得盖掉更新的那份。 */
    adopt(sessionId: string, persona: string | null): void {
        if (!this.#byId.has(sessionId)) this.record(sessionId, persona);
    }

    get(sessionId: string): string | undefined {
        return this.#byId.get(sessionId);
    }

    /** 会话摘下。 */
    forget(sessionId: string): void {
        this.#byId.delete(sessionId);
    }

    onRecorded(listener: (sessionId: string) => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }
}

const ORDER: readonly MemoryProblem[] = ["unreadable", "frontmatter", "incomplete"];

/**
 * 现读磁盘算一次状态。`expected` 是会话取快照时的人设指纹，没有（会话没开过）时不报人设已变。人设读不了（抛出）时不知道人设变没变，
 * 只报“读不了”。别的错误（取消、意外）原样抛出，调用方保留上一次的结果。
 */
export async function checkHealth(files: WorkspaceFiles, botId: string, signal: AbortSignal, expected: string | undefined): Promise<BotHealth> {
    const found = new Set<MemoryProblem>();
    const personaAddress = `bots://${botId}/persona.md`;
    let personaUnreadable = false;
    const report: MemoryReport = (code, _message, data) => {
        if (code === "memory-unreadable") {
            found.add("unreadable");
            if (data?.address === personaAddress) personaUnreadable = true;
        } else if (code === "memory-frontmatter-invalid") found.add("frontmatter");
        else if (code === "memory-scan-truncated") found.add("incomplete");
    };
    let personaChanged = false;
    try {
        const collected = await collect(files, `bots://${botId}`, signal, report, "snapshot");
        if (isIncomplete(collected)) found.add("incomplete");
        // 人设正文读不了（不是合法 UTF-8）时取快照会跳过它、槽里没有人设，渲染出的指纹必然与取快照时不同：那不是“人设改过了”，
        // 点“应用”只会丢掉人设，所以按“读不了”报（与人设成了目录时一致）。人设为空或缺不是问题，回落岗位默认，照常比指纹。
        personaChanged = !personaUnreadable && expected !== undefined && fingerprintOf(render(collected).persona) !== expected;
    } catch (error) {
        if (!(error instanceof MemoryUnavailable)) throw error;
        found.add("unreadable");
    }
    return {personaChanged, memory: ORDER.filter((problem) => found.has(problem))};
}

export interface HealthTrackerOptions {
    readonly agent: AgentService;
    readonly files: WorkspaceFiles;
    readonly clock: RuntimeClock;
    /** bot 目录的容器（里面是 `<bot id>/`）：只用来监视文件变动。 */
    readonly container: string;
    readonly fingerprints: PersonaFingerprints;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 某个 bot 的状态变了。 */
    readonly changed: () => void;
}

interface Tracked {
    health: BotHealth;
    readonly abort: AbortController;
    readonly stops: Array<() => void>;
    cancelTimer: (() => void) | null;
    running: boolean;
    /** 检查在途时又来了触发：这次结束后再查一次。 */
    again: boolean;
}

/** 目录里哪些变动算：人设与 `memory/` 下的（不看头像等）；平台没给文件名时都算。 */
export const isRelevantChange = (name: string | null): boolean => {
    if (name === null) return true;
    const head = name.replaceAll("\\", "/").split("/")[0]!.toLowerCase();
    return head === "persona.md" || head === "memory";
};

/**
 * 持有着主对话的 bot 的状态。随主对话的持有开始与结束（`track`、`untrack`）；触发：登记指纹（取快照、装上）、`reloaded`、`contextCleared`、
 * `compaction`、一轮结束（日志帧与状态帧）、bot 目录里人设与 `memory/` 的文件变动。
 */
export class HealthTracker {
    readonly #tracked = new Map<string, Tracked>();
    readonly #stopRecorded: () => void;

    constructor(private readonly options: HealthTrackerOptions) {
        this.#stopRecorded = options.fingerprints.onRecorded((sessionId) => {
            for (const botId of this.#tracked.keys()) if (mainSessionId(botId) === sessionId) this.request(botId);
        });
    }

    item(botId: string): BotHealth {
        return this.#tracked.get(botId)?.health ?? HEALTHY;
    }

    /** 持有了主对话：开始跟。已经在跟的不重来。 */
    track(botId: string): void {
        if (this.#tracked.has(botId)) return;
        const tracked: Tracked = {health: HEALTHY, abort: new AbortController(), stops: [], cancelTimer: null, running: false, again: false};
        this.#tracked.set(botId, tracked);
        tracked.stops.push(this.options.agent.session(mainSessionId(botId)).subscribe((frame) => {
            if (frame.type === "log" && (frame.event.type === "reloaded" || frame.event.type === "contextCleared" || frame.event.type === "compaction")) this.request(botId);
            else if (frame.type === "status" && frame.status.state === "idle") this.request(botId);
        }));
        try {
            const watcher: FSWatcher = watch(join(this.options.container, botId), {recursive: true, persistent: false}, (_event, name) => {
                if (isRelevantChange(name === null ? null : String(name))) this.request(botId);
            });
            watcher.on("error", (error) => this.options.report("health-watch-failed", `监视 bot ${botId} 的目录失败：${error.message}`, {bot: botId}));
            tracked.stops.push(() => watcher.close());
        } catch (error) {
            // 目录不在或平台不支持：只靠别的触发刷新。
            this.options.report("health-watch-failed", `监视 bot ${botId} 的目录失败：${error instanceof Error ? error.message : String(error)}`, {bot: botId});
        }
        this.request(botId);
    }

    /** 放掉持有：不再跟，状态回到没有问题。 */
    untrack(botId: string): void {
        const tracked = this.#tracked.get(botId);
        if (tracked === undefined) return;
        this.#tracked.delete(botId);
        tracked.abort.abort();
        tracked.cancelTimer?.();
        for (const stop of tracked.stops) stop();
        if (tracked.health !== HEALTHY && !same(tracked.health, HEALTHY)) this.options.changed();
    }

    stop(): void {
        this.#stopRecorded();
        for (const botId of [...this.#tracked.keys()]) this.untrack(botId);
    }

    /** 要重查：等一小段合并窗口再读盘；窗口里又来的并进同一次。 */
    request(botId: string): void {
        const tracked = this.#tracked.get(botId);
        if (tracked === undefined || tracked.cancelTimer !== null) return;
        tracked.cancelTimer = this.options.clock.schedule(() => {
            tracked.cancelTimer = null;
            void this.#run(botId, tracked);
        }, HEALTH_DEBOUNCE_MS);
    }

    async #run(botId: string, tracked: Tracked): Promise<void> {
        if (tracked.running) {
            tracked.again = true;
            return;
        }
        tracked.running = true;
        try {
            do {
                tracked.again = false;
                let next: BotHealth;
                try {
                    next = await checkHealth(this.options.files, botId, tracked.abort.signal, this.options.fingerprints.get(mainSessionId(botId)));
                } catch (error) {
                    if (!tracked.abort.signal.aborted) this.options.report("health-check-failed", `检查 bot ${botId} 的人设与记忆失败：${error instanceof Error ? error.message : String(error)}`, {bot: botId});
                    return;
                }
                if (this.#tracked.get(botId) !== tracked) return;
                if (!same(tracked.health, next)) {
                    tracked.health = next;
                    this.options.changed();
                }
            } while (tracked.again);
        } finally {
            tracked.running = false;
        }
    }
}

const same = (a: BotHealth, b: BotHealth): boolean => a.personaChanged === b.personaChanged && a.memory.length === b.memory.length && a.memory.every((problem, index) => problem === b.memory[index]);
