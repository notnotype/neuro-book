/**
 * 斜杠命令的命令表与执行（docs/specs/harness/extensions.md 输出 35–39、docs/specs/harness/runtime.md 输出 135–140）。
 *
 * 命令表不在装配时定死：每次执行与读快照时按此刻生效的扩展现算，撤回从撤回那一刻起就没有它的命令。登记的诊断由会话在
 * 全部 `mount` 完成之后与每次重新装配之后各写一次（`slashTable(..., {report: true})`）。
 *
 * 执行的先后：处理函数在单写者队列之外跑，它调的会话指令各自排队受理（所以能等它们完成，不会卡住）；`emit`、`set` 先收集，
 * 处理函数交回之后才排一项写下（空闲时）或进收件箱（这时会话在运行，到边界或收口写出，那时再判叶子与所属扩展）。
 * 收口是“交回或抛错、时限、会话关闭、句柄坏、所属扩展失效”里先到的那一件：收口之后上下文封住，会话指令得
 * `slash-command-closed`，`emit`、`set` 只写诊断；处理函数自己不理信号、还在跑时，同名命令可以再执行一份（已知限制）。
 */

import {jsonProblem, type HostSlashCommand, type HostSlashCommands, type HostSlashCtx, type Issuer, type JsonValue, type ModelInfo, type SessionApi, type SlashClosed, type SlashCommand, type SlashCommandErrorCode, type SlashCommandInfo, type SlashCommandResult, type SlashCtx, type SlashSessions} from "../api/index.js";
import type {Assembled} from "../extension/assemble.js";
import {Outputs, settingsOf, stateOf, viewCtx, writers} from "../extension/ctx.js";
import {canonicalJson, sha256} from "../log/json.js";
import type {RunControl} from "../run/control.js";
import {STATE_SET} from "../state/snapshot.js";
import {LogBrokenError, SessionClosedError, type EventDraft, type SessionCore} from "../dispatch/core.js";
import {writeAndReact, type ReactHost} from "../dispatch/reactions.js";

export const SLASH_NAME = /^[a-z][a-z0-9-]{0,31}$/u;
export const SLASH_TIMEOUT_MS = 30_000;
export const SLASH_TIMEOUT_MAX_MS = 60_000;
/** `argsText` 与交回的 `value` 的上限（UTF-8 字节）。 */
export const SLASH_ARGS_LIMIT = 32 * 1024;
export const SLASH_VALUE_LIMIT = 16 * 1024;
/** 会话打开期间至少记最近这么多条确定结果（runtime.md 输出 138）。 */
export const SLASH_REMEMBERED = 128;

const utf8Bytes = (text: string): number => new TextEncoder().encode(text).length;

type Entry = {readonly kind: "host"; readonly command: HostSlashCommand} | {readonly kind: "extension"; readonly command: SlashCommand; readonly item: Assembled};

/**
 * 此刻的命令表，按快照的顺序：宿主命令照宿主给的顺序在前，扩展命令按名字在后（runtime.md 输出 135、140）。
 * `report` 为真时写登记的诊断（extensions.md 输出 36、37）；执行与快照只算、不写。
 */
export function slashTable(core: SessionCore, host: HostSlashCommands | undefined, options: {readonly report?: boolean} = {}): Map<string, Entry> {
    const report = (code: "slash-command-source" | "bad-slash-command-name" | "slash-command-reserved" | "slash-command-conflict", extension: string, name: string, message: string, params: Record<string, string> = {}) => {
        if (options.report === true) core.diagnostics.add({code, extension, entry: "slash", subject: name, params: {name, ...params}, message}, core.head);
    };
    const owned = core.header.owner !== undefined;
    const fits = (sessions: SlashSessions = "unowned") => sessions === "all" || sessions === (owned ? "owned" : "unowned");
    const active = (id: string) => core.assembly.order.some((item) => item.definition.id === id) && !core.inactive(id);
    const table = new Map<string, Entry>();
    for (const command of host?.host ?? []) {
        if (!fits(command.sessions) || (command.requires !== undefined && !active(command.requires)) || table.has(command.name)) continue;
        table.set(command.name, {kind: "host", command});
    }
    // 宿主命令的名字同样保留：宿主给的命令此刻不在表里（`requires` 的扩展没装）时，扩展也不能占用它的名字。
    const reserved = new Set([...(host?.reservedNames ?? []), ...(host?.host ?? []).map((command) => command.name)]);
    const candidates = new Map<string, {command: SlashCommand; item: Assembled}[]>();
    for (const item of core.assembly.order) {
        // 类型挡得住写错的声明，这里给 JavaScript 作者再查一次：一个插件写坏了不能让装配或快照抛错（extensions.md 输出 37“不拒绝装配”）。
        const raw: unknown = item.definition.slashCommands;
        if (raw === undefined) continue;
        const declared: readonly unknown[] = Array.isArray(raw) ? raw : [raw];
        if (declared.length === 0) continue;
        const id = item.definition.id;
        if (item.role !== "plugin" || item.plugin === null) {
            report("slash-command-source", id, "*", `${id} declares slash commands, but only extensions contributed by plugins can have them; they are ignored`);
            continue;
        }
        if (core.inactive(id)) continue;
        for (const declaration of declared) {
            const command = (typeof declaration === "object" && declaration !== null ? declaration : {}) as SlashCommand;
            const name = typeof command.name === "string" ? command.name : String(command.name);
            if (!Array.isArray(raw) || !SLASH_NAME.test(name) || typeof command.run !== "function") {
                report("bad-slash-command-name", id, name, `slash command ${name} of ${id} must be named like ^[a-z][a-z0-9-]{0,31}$ and have a run function; it is ignored`);
                continue;
            }
            if (!fits(command.sessions)) continue;
            if (reserved.has(name)) {
                report("slash-command-reserved", id, name, `slash command /${name} of ${id} uses a name the host reserves; it is ignored`);
                continue;
            }
            candidates.set(name, [...(candidates.get(name) ?? []), {command, item}]);
        }
    }
    for (const name of [...candidates.keys()].sort()) {
        const list = candidates.get(name)!;
        if (list.length === 1) {
            table.set(name, {kind: "extension", ...list[0]!});
            continue;
        }
        // 撞名的都丢掉，与装配序无关（extensions.md 输出 37）。
        const sources = list.map((entry) => entry.item.definition.id);
        for (const id of new Set(sources)) report("slash-command-conflict", id, name, `slash command /${name} is declared more than once (${sources.join(", ")}); none of them is available`, {with: sources.join(", ")});
    }
    return table;
}

/** 快照里的命令（runtime.md 输出 140）。 */
export function slashInfos(table: ReadonlyMap<string, Entry>): SlashCommandInfo[] {
    return [...table.values()].map((entry) => entry.kind === "host"
        ? {name: entry.command.name, extension: null, plugin: null}
        : {name: entry.command.name, extension: entry.item.definition.id, plugin: entry.item.plugin, description: entry.command.description, ...(entry.command.argsHint === undefined ? {} : {argsHint: entry.command.argsHint})});
}

export interface SlashHost {
    readonly core: SessionCore;
    readonly control: RunControl;
    readonly react: ReactHost;
    readonly commands: () => HostSlashCommands | undefined;
    /**
     * 命令里的会话指令以用户身份经它发出：宿主给的这个会话的视图（`SessionEnv.sessions.get`），宿主包在视图上的收尾（例如 fork 之后登记
     * 父子关系）同样生效；用会话内部的视图会绕过它们。
     */
    readonly api: () => Promise<SessionApi>;
    readonly readOnly: () => string | null;
    readonly closed: () => boolean;
    /** 进行中的重新装配或装上；没有时为 null。 */
    readonly assemblyBusy: () => Promise<void> | null;
    /** 会话此刻解析到的模型；解析不到时为 null。 */
    readonly model: () => ModelInfo | null;
}

/** 收口的原因里由外部触发的那几种：时限、会话关闭、句柄坏、所属扩展失效。 */
type StopCode = "slash-command-timeout" | "session-closed" | "log-broken" | "extension-revoked";

interface Execution {
    /** 扩展命令所属扩展的 id 与定义对象；宿主命令都是 null，不受扩展失效影响。 */
    readonly extension: string | null;
    readonly definition: object | null;
    readonly stop: (code: StopCode) => void;
}

const CLOSED: SlashClosed = {ok: false, code: "slash-command-closed"};
const fail = (code: SlashCommandErrorCode, detail?: JsonValue): SlashCommandResult => ({ok: false, code, ...(detail === undefined ? {} : {detail})}) as SlashCommandResult;
/** 有确定结果、重发交回同一个的码（runtime.md 输出 138）。 */
const REMEMBERED_CODES = new Set<string>(["slash-command-rejected", "slash-command-threw", "slash-command-invalid-output", "unknown-slash-command"]);

/** 一个会话的斜杠命令执行：在途与记下的结果、在执行的同名命令、可被收口的执行。 */
export class SlashCommands {
    readonly #inFlight = new Map<string, {readonly key: string; readonly result: Promise<SlashCommandResult>}>();
    readonly #results = new Map<string, {readonly key: string; readonly result: SlashCommandResult}>();
    readonly #busy = new Set<string>();
    readonly #executions = new Set<Execution>();

    constructor(private readonly host: SlashHost) {}

    run(issuer: Issuer, args: {readonly commandId: string; readonly name: string; readonly argsText: string}): Promise<SlashCommandResult> {
        if (issuer.kind !== "user") return Promise.resolve(fail("not-allowed"));
        // 会话关闭后不再交回记下的结果（runtime.md 输出 138），与其它指令一样得 session-closed。
        if (this.host.closed()) return Promise.resolve(fail("session-closed"));
        if (utf8Bytes(args.argsText) > SLASH_ARGS_LIMIT) return Promise.resolve(fail("args-too-large"));
        const key = `${args.name}\u0000${args.argsText}`;
        const running = this.#inFlight.get(args.commandId);
        if (running !== undefined) return running.key === key ? running.result : Promise.resolve(fail("command-id-conflict"));
        const known = this.#results.get(args.commandId);
        if (known !== undefined) return Promise.resolve(known.key === key ? {...known.result, replayed: true} as SlashCommandResult : fail("command-id-conflict"));
        const result = this.#execute(args).then((outcome) => {
            if (outcome.ok || REMEMBERED_CODES.has(outcome.code)) this.#remember(args.commandId, key, outcome);
            return outcome;
        }).finally(() => this.#inFlight.delete(args.commandId));
        this.#inFlight.set(args.commandId, {key, result});
        return result;
    }

    /** 会话关闭或句柄坏：在执行的全部收口。 */
    stopAll(code: "session-closed" | "log-broken"): void {
        for (const execution of [...this.#executions]) execution.stop(code);
    }

    /**
     * 所属扩展失效（撤回、换 Profile 或重新装配把它摘下或换成另一份定义）：`keeps(id, definition)` 为假的扩展命令收口。
     * 运行中撤回在撤回那一刻调；空闲时的撤回、换 Profile、重新装配在摘下旧扩展之前调。
     */
    stopExtensions(keeps: (id: string, definition: object) => boolean): void {
        for (const execution of [...this.#executions]) {
            if (execution.extension !== null && !keeps(execution.extension, execution.definition!)) execution.stop("extension-revoked");
        }
    }

    #remember(commandId: string, key: string, result: SlashCommandResult): void {
        this.#results.delete(commandId);
        this.#results.set(commandId, {key, result});
        while (this.#results.size > SLASH_REMEMBERED) this.#results.delete(this.#results.keys().next().value!);
    }

    async #execute(args: {readonly commandId: string; readonly name: string; readonly argsText: string}): Promise<SlashCommandResult> {
        const {host} = this;
        const {core, control} = host;
        // 装上与重新装配期间到达的等它们做完（extensions.md 输出 19），在队列之外等，不占队列项。
        for (let busy = host.assemblyBusy(); busy !== null && !host.closed(); busy = host.assemblyBusy()) await busy;
        if (host.closed()) return fail("session-closed");
        if (core.broken) return fail("log-broken");
        if (core.session.kernel.retired) return fail("session-retired");
        if (host.readOnly() !== null) return fail("read-only");
        const entry = slashTable(core, host.commands()).get(args.name);
        if (entry === undefined) return fail("unknown-slash-command");
        if (this.#busy.has(args.name)) return fail("slash-command-busy");
        if (entry.kind === "extension") {
            // 扩展命令只在空闲时执行，叶子上有暂停的运行也不行（同 reload、clear 的前提，runtime.md 输出 133、136）。
            const runId = control.active?.runId ?? control.paused;
            if (runId !== null) return fail("running", {runId});
        }
        this.#busy.add(args.name);
        try {
            return await this.#invoke(args, entry);
        } finally {
            this.#busy.delete(args.name);
        }
    }

    async #invoke(args: {readonly commandId: string; readonly name: string; readonly argsText: string}, entry: Entry): Promise<SlashCommandResult> {
        const {host} = this;
        const {core} = host;
        const extension = entry.kind === "extension" ? entry.item.definition.id : null;
        const definition = entry.kind === "extension" ? entry.item.definition : null;
        const leaf = core.leaf;
        const controller = new AbortController();
        const stopped = Promise.withResolvers<StopCode>();
        let closed = false;
        const outputs = new Outputs();
        // 收口在触发信号之前封住上下文：处理函数在信号的监听里再 emit、set，也按收口之后处理、留诊断。
        const seal = () => {
            closed = true;
            outputs.settled = true;
        };
        const execution: Execution = {
            extension,
            definition,
            stop: (code) => {
                if (closed) return;
                seal();
                controller.abort(code);
                stopped.resolve(code);
            },
        };
        this.#executions.add(execution);
        const declared = entry.command.timeoutMs;
        const timeout = typeof declared === "number" && declared > 0 ? Math.min(declared, SLASH_TIMEOUT_MAX_MS) : SLASH_TIMEOUT_MS;
        const timer = new AbortController();
        // 计时器只在收口时被 `timer.abort()` 取消而 reject，那时不用再做什么。
        void core.clock.wait(timeout, timer.signal).then(() => execution.stop("slash-command-timeout"), () => undefined);
        const ctx = this.#ctx(args, entry, controller.signal, () => closed, outputs);
        const command = entry.command as {run(args: string, ctx: unknown): unknown};
        const work = (async () => {
            try {
                return {threw: false as const, value: await command.run(args.argsText.trim(), ctx)};
            } catch (error) {
                return {threw: true as const, error};
            }
        })();
        const settled = await Promise.race([work, stopped.promise]);
        // 收口：之后上下文封住（`stop` 也不再生效），时限不再计，同名命令可以再执行（`#busy` 由调用方释放）。
        seal();
        timer.abort();
        this.#executions.delete(execution);
        if (typeof settled === "string") return fail(settled);
        if (settled.threw) {
            const error = settled.error;
            core.diagnostics.add({code: "slash-command-threw", extension, entry: "slash", subject: args.name, params: {name: args.name}, message: `slash command /${args.name}${extension === null ? "" : ` of ${extension}`} threw: ${error instanceof Error ? error.message : String(error)}`, cause: error}, core.head);
            return fail("slash-command-threw");
        }
        const returned = returnedValue(settled.value, entry.kind);
        const invalid = returned.invalid ?? outputs.invalid;
        if (invalid !== null) {
            core.diagnostics.add({code: "handler-invalid-output", extension, entry: "slash", subject: args.name, message: invalid}, core.head);
            return fail("slash-command-invalid-output");
        }
        if (returned.reject !== undefined) return fail("slash-command-rejected", returned.reject);
        const written = entry.kind === "extension" ? await this.#write(args.commandId, entry.item, definition!, leaf, outputs) : "none";
        if (typeof written === "object") return fail(written.fail);
        return {ok: true, value: {value: returned.value, written}, seq: core.head, replayed: false};
    }

    /**
     * 写下收集到的 `emit`、`set`（runtime.md 输出 137）：一个写入批，空闲时排一项写下再交回，会话在运行时进收件箱、带上命令开始时的
     * 叶子。写出那一刻判所属扩展（失效或换了定义）与叶子（开始时的叶子已不在当前路径上）。
     */
    async #write(commandId: string, item: Assembled, definition: object, leaf: string | null, outputs: Outputs): Promise<"now" | "later" | "none" | {fail: "session-retired" | "extension-revoked" | "leaf-changed" | "log-broken" | "session-closed"}> {
        const {core, control, react} = this.host;
        if (outputs.emits.length === 0 && outputs.sets.size === 0) return "none";
        const id = item.definition.id;
        try {
            return await core.queue.run(async () => {
                if (core.broken) return {fail: "log-broken" as const};
                // 命令执行的途中会话退役了（输出 145）：之后不再写扩展的事实。
                if (core.session.kernel.retired) return {fail: "session-retired" as const};
                if (core.inactive(id) || core.assembly.order.find((each) => each.definition.id === id)?.definition !== definition) return {fail: "extension-revoked" as const};
                if (!core.onPath(leaf)) return {fail: "leaf-changed" as const};
                const drafts = draftsOf(core, item, commandId, outputs);
                if (drafts.length === 0) return "none" as const;
                if (!control.idle) {
                    core.inbox.push({drafts, source: id, leaf});
                    return "later" as const;
                }
                const written = await writeAndReact(core, drafts, react);
                return written.events.length === 0 ? "none" as const : "now" as const;
            });
        } catch (error) {
            if (error instanceof LogBrokenError) return {fail: "log-broken"};
            if (error instanceof SessionClosedError) return {fail: "session-closed"};
            throw error;
        }
    }

    /** 两种命令的上下文（extensions.md 输出 38、runtime.md 输出 135）。 */
    #ctx(args: {readonly commandId: string; readonly name: string}, entry: Entry, signal: AbortSignal, closed: () => boolean, outputs: Outputs): SlashCtx<any, any, any, any> | HostSlashCtx {
        const {core, react} = this.host;
        // 派生的指令 id：同一次命令里同一个方法、同样参数的第几次调用，与调用的先后无关；重发时同一个调用得同一个 id。
        const counts = new Map<string, number>();
        const call = async <T>(method: string, params: unknown, invoke: (view: SessionApi, commandId: string) => Promise<T>): Promise<T | SlashClosed> => {
            if (closed()) return CLOSED;
            const base = `${method}:${sha256(canonicalJson(params ?? null)).slice(0, 16)}`;
            const n = (counts.get(base) ?? 0) + 1;
            counts.set(base, n);
            return invoke(await this.host.api(), `${args.commandId}:${base}:${n}`);
        };
        const base = {
            name: args.name,
            commandId: args.commandId,
            signal,
            settingsOf(group: string) {
                if (group === "core") return core.session.kernel.core as unknown as Record<string, JsonValue>;
                const target = core.assembly.order.find((item) => item.definition.id === group);
                return target === undefined ? undefined : settingsOf(core.stateAt(), target.definition) as Record<string, JsonValue>;
            },
            compact: (params: {requirement?: string} = {}) => call("compact", params, (view, commandId) => view.compact({...params, commandId})),
            reload: () => call("reload", {}, (view, commandId) => view.reload({commandId})),
            clear: () => call("clear", {}, (view, commandId) => view.clear({commandId})),
            fork: (params: {leaf?: string | null} = {}) => call("fork", params, (view, commandId) => view.fork({...params, commandId})),
            setTitle: (title: string) => call("setTitle", {title}, (view, commandId) => view.setTitle({title, commandId})),
        };
        // `session` 每次读都是此刻的（换过 Profile 后是新的）：getter 不能放进 `base` 再展开，展开会只求一次值。
        const live = <T extends object>(ctx: T): T => Object.defineProperty(ctx, "session", {get: () => react.session(), enumerable: true});
        if (entry.kind === "host") {
            return live({
                ...base,
                changeSettings: (patch: Readonly<Record<string, Readonly<Record<string, JsonValue>>>>) => call("changeSettings", patch, (view, commandId) => view.changeSettings({patch, commandId})),
            }) as unknown as HostSlashCtx;
        }
        const id = entry.item.definition.id;
        // 读的都是此刻：当前叶子上的状态、当前装配里的这个扩展（另一个扩展重新装配时它留着同一份定义，命令不收口）。
        const current = () => core.assembly.order.find((item) => item.definition.id === id) ?? entry.item;
        const view = () => viewCtx(core.assembly, current(), core.stateAt(), react.environment());
        const late = (call: "emit" | "set") => core.diagnostics.add({code: "late-result-dropped", extension: id, entry: "slash", subject: args.name, message: `slash command /${args.name} of ${id} called ${call} after it settled; the write is dropped`}, core.head);
        const write = writers(
            entry.item,
            (name, data, key) => (outputs.settled ? late("emit") : void outputs.emits.push({name, data, ...(key === undefined ? {} : {key})})),
            (slice, value) => (outputs.settled ? late("set") : void outputs.sets.set(slice, value)),
            (problem) => {
                if (!outputs.settled) outputs.invalid ??= problem;
            },
        );
        const host = this.host;
        return live({
            ...base,
            get state() {
                return view().state;
            },
            get settings() {
                return view().settings;
            },
            read: (dependency: unknown) => view().read(dependency as never),
            get model() {
                return host.model();
            },
            get tools() {
                return react.environment().tools;
            },
            resources: react.resources,
            get spend() {
                return core.spend;
            },
            emit: write.emit,
            set: write.set,
            changeSettings: (values: Readonly<Record<string, JsonValue>>) => call("changeSettings", values, (view, commandId) => view.changeSettings({patch: {[id]: values}, commandId})),
        }) as unknown as SlashCtx<any, any, any, any>;
    }
}

/**
 * 处理函数交回的值：`undefined`、`{value?}` 或 `{reject}`。不合这三种、值不是 JSON、`value` 超过 16 KiB 都算 `invalid`
 * （runtime.md 输出 137）。
 */
function returnedValue(returned: unknown, kind: Entry["kind"]): {value: JsonValue | null; reject?: JsonValue; invalid: string | null} {
    if (returned === undefined) return {value: null, invalid: null};
    if (typeof returned !== "object" || returned === null || Array.isArray(returned)) return {value: null, invalid: "a slash command must return undefined, {value} or {reject}"};
    if ("reject" in returned) {
        const reject = (returned as {reject: unknown}).reject;
        if (typeof reject !== "object" || reject === null || typeof (reject as {code?: unknown}).code !== "string") return {value: null, invalid: "reject must be {code, text?}"};
        const {code, text, detail} = reject as {code: string; text?: unknown; detail?: unknown};
        // 扩展命令给 `text`、宿主命令给内核的 `detail`（runtime.md 输出 135、136），别的字段不带出去。
        const kept = kind === "extension" ? {code, ...(text === undefined ? {} : {text})} : {code, ...(detail === undefined ? {} : {detail})};
        const problem = jsonProblem(kept);
        return problem === null ? {value: null, reject: kept as JsonValue, invalid: null} : {value: null, invalid: `reject is not JSON: ${problem}`};
    }
    const value = (returned as {value?: unknown}).value;
    if (value === undefined) return {value: null, invalid: null};
    const problem = jsonProblem(value);
    if (problem !== null) return {value: null, invalid: `value is not JSON: ${problem}`};
    if (utf8Bytes(JSON.stringify(value)) > SLASH_VALUE_LIMIT) return {value: null, invalid: `value is larger than ${SLASH_VALUE_LIMIT} bytes`};
    return {value: value as JsonValue, invalid: null};
}

/**
 * 收集到的写入变成一个写入批。没写幂等键的 `emit` 依次带 `${commandId}:e${序号}`：重发时同一序号的不再写（runtime.md 输出 138）。
 * `set` 与此刻的值相同的不写。
 */
function draftsOf(core: SessionCore, item: Assembled, commandId: string, outputs: Outputs): EventDraft[] {
    const id = item.definition.id;
    const drafts: EventDraft[] = [];
    outputs.emits.forEach((emit, index) => {
        const spec = (item.definition.events as Record<string, {scope: "path" | "session"; kind: "conv" | "ext"; version: number}>)[emit.name]!;
        drafts.push({type: `${id}/${emit.name}`, kind: spec.kind, scope: spec.scope, version: spec.version, data: emit.data, source: id, key: emit.key ?? `${commandId}:e${index + 1}`});
    });
    const current = stateOf(core.stateAt(), id);
    for (const [slice, value] of outputs.sets) {
        if (JSON.stringify(current[slice]) === JSON.stringify(value)) continue;
        const scope = (item.definition.state as Record<string, {scope: "path" | "session"}>)[slice]!.scope;
        drafts.push({type: `${id}/${STATE_SET}`, kind: "ext", scope, data: {slice, value: value as JsonValue}, source: id});
    }
    return drafts;
}
