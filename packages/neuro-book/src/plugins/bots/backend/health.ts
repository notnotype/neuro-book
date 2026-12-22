/**
 * 人设与记忆的状态（docs/specs/bots/memory.md 输出 11）：回答“现在重新读取会发生什么”，给浏览器的宿主提醒用。
 *
 * - 人设已变：现读磁盘渲染出的人设与这个会话取快照时的人设不同。会话的“取快照时的人设”记在 `PersonaFingerprints`：`nbook.bots.memory` 在
 *   取快照时与会话装上（`mount`，重启后打开已有会话也走这里）时登记，会话摘下时清理；只存指纹，表丢了不影响日志（重启后从日志里的片重建）。
 * - 记忆有问题：读不了、frontmatter 写坏、常驻部分放不全（含扫描被截断）。不看记忆内容有没有变：bot 自己写记忆，不催用户重新载入。
 *
 * 检查传只收集的 `report`，不写诊断（取快照时已经写过一遍）。`HealthTracker` 对同一场聊天同时只查一次：检查在途时又来的触发并成一次随后的重查，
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
    /** 某场聊天的状态变了；主聊天的 `sessionId` 是 `mainSessionId(botId)`。 */
    readonly changed: (botId: string, sessionId: string) => void;
}

interface Tracked {
    readonly botId: string;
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
 * 每场聊天的状态，按会话 id 记：各自与自己取快照时的人设比。主聊天随持有开始与结束（`track`、`untrack`）；副聊天随会话装上与摘下
 * （`trackChat`），关着时没有状态。
 *
 * 触发：登记指纹（取快照、装上），bot 目录里人设与 `memory/` 的文件变动；主聊天另有 `reloaded`、`contextCleared`、`compaction` 与一轮结束的帧。
 * 副聊天不订阅帧：订阅会一直引用着会话，它就不会空闲关闭了。
 */
export class HealthTracker {
    readonly #tracked = new Map<string, Tracked>();
    /** 每个 bot 目录一个监视，几场聊天共用；最后一场不跟了才关。 */
    readonly #watchers = new Map<string, FSWatcher>();
    readonly #stopRecorded: () => void;

    constructor(private readonly options: HealthTrackerOptions) {
        this.#stopRecorded = options.fingerprints.onRecorded((sessionId) => this.#request(sessionId));
    }

    /** 一场聊天的状态，缺省是主聊天；没在跟的没有问题。 */
    item(botId: string, sessionId: string = mainSessionId(botId)): BotHealth {
        return this.#tracked.get(sessionId)?.health ?? HEALTHY;
    }

    /** 持有了主对话：开始跟。已经在跟的不重来。 */
    track(botId: string): void {
        const sessionId = mainSessionId(botId);
        if (this.#tracked.has(sessionId)) return;
        const tracked = this.#start(botId, sessionId);
        tracked.stops.push(this.options.agent.session(sessionId).subscribe((frame) => {
            if (frame.type === "log" && (frame.event.type === "reloaded" || frame.event.type === "contextCleared" || frame.event.type === "compaction")) this.#request(sessionId);
            else if (frame.type === "status" && frame.status.state === "idle") this.#request(sessionId);
        }));
    }

    /** 放掉持有：不再跟，状态回到没有问题。 */
    untrack(botId: string): void {
        this.#end(mainSessionId(botId));
    }

    /** 一个归属 bot 的会话装上了：是副聊天就跟到交回的函数被调。主聊天由 `track` 管。 */
    trackChat(botId: string, sessionId: string): () => void {
        if (sessionId === mainSessionId(botId) || this.#tracked.has(sessionId)) return () => undefined;
        const tracked = this.#start(botId, sessionId);
        return () => {
            if (this.#tracked.get(sessionId) === tracked) this.#end(sessionId);
        };
    }

    stop(): void {
        this.#stopRecorded();
        for (const sessionId of [...this.#tracked.keys()]) this.#end(sessionId);
    }

    #start(botId: string, sessionId: string): Tracked {
        const tracked: Tracked = {botId, health: HEALTHY, abort: new AbortController(), stops: [], cancelTimer: null, running: false, again: false};
        this.#tracked.set(sessionId, tracked);
        this.#watch(botId);
        this.#request(sessionId);
        return tracked;
    }

    #end(sessionId: string): void {
        const tracked = this.#tracked.get(sessionId);
        if (tracked === undefined) return;
        this.#tracked.delete(sessionId);
        tracked.abort.abort();
        tracked.cancelTimer?.();
        for (const stop of tracked.stops) stop();
        const {botId} = tracked;
        if (![...this.#tracked.values()].some((other) => other.botId === botId)) {
            this.#watchers.get(botId)?.close();
            this.#watchers.delete(botId);
        }
        if (!same(tracked.health, HEALTHY)) this.options.changed(botId, sessionId);
    }

    #watch(botId: string): void {
        if (this.#watchers.has(botId)) return;
        try {
            const watcher = watch(join(this.options.container, botId), {recursive: true, persistent: false}, (_event, name) => {
                if (!isRelevantChange(name === null ? null : String(name))) return;
                for (const [sessionId, tracked] of this.#tracked) if (tracked.botId === botId) this.#request(sessionId);
            });
            watcher.on("error", (error) => this.options.report("health-watch-failed", `监视 bot ${botId} 的目录失败：${error.message}`, {bot: botId}));
            this.#watchers.set(botId, watcher);
        } catch (error) {
            // 目录不在或平台不支持：只靠别的触发刷新。
            this.options.report("health-watch-failed", `监视 bot ${botId} 的目录失败：${error instanceof Error ? error.message : String(error)}`, {bot: botId});
        }
    }

    /** 要重查：等一小段合并窗口再读盘；窗口里又来的并进同一次。 */
    #request(sessionId: string): void {
        const tracked = this.#tracked.get(sessionId);
        if (tracked === undefined || tracked.cancelTimer !== null) return;
        tracked.cancelTimer = this.options.clock.schedule(() => {
            tracked.cancelTimer = null;
            void this.#run(sessionId, tracked);
        }, HEALTH_DEBOUNCE_MS);
    }

    async #run(sessionId: string, tracked: Tracked): Promise<void> {
        const {botId} = tracked;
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
                    next = await checkHealth(this.options.files, botId, tracked.abort.signal, this.options.fingerprints.get(sessionId));
                } catch (error) {
                    if (!tracked.abort.signal.aborted) this.options.report("health-check-failed", `检查 bot ${botId} 的人设与记忆失败：${error instanceof Error ? error.message : String(error)}`, {bot: botId});
                    return;
                }
                if (this.#tracked.get(sessionId) !== tracked) return;
                if (!same(tracked.health, next)) {
                    tracked.health = next;
                    this.options.changed(botId, sessionId);
                }
            } while (tracked.again);
        } finally {
            tracked.running = false;
        }
    }
}

const same = (a: BotHealth, b: BotHealth): boolean => a.personaChanged === b.personaChanged && a.memory.length === b.memory.length && a.memory.every((problem, index) => problem === b.memory[index]);
