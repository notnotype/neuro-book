/**
 * 聊到一半换模型（docs/specs/agent/external-sessions.md“换模型接着聊”）。一场对话的家总是一个内置会话 S；用外部模型时，S 后面接着一段
 * 或几段外部对话（`activeChain`）。
 *
 * - 去外部：读 S 与已有各段写成前情，新建一场外部对话。它的会话头落盘那一刻就是换成了，之前失败或取消什么都没留下。
 * - 回内置：把接着的各段照原样迁进 S 的日志，一个写入批里连同新模型一起写下，那一刻就是换成了；外部的记录留在原处，标成已迁回。
 * - 刚换过去、还没说上话又换：那一段丢掉，从它的前一段接着算，所以连着试几个模型只留最后一次。
 *
 * 两边的提交点之间不会出现“一半换了”。唯一的缝是历史已经写进 S、外部那边还没标上就断电：迁入前先标 `returning`，启动时到 S 里找这一批
 * 的记号来定（`recover`）。
 */

import {createHash} from "node:crypto";
import {join} from "node:path";

import type {CoreSettings, ImportedEntry, JsonValue, LogEvent, ModelPort, SessionApi, SessionHeader, StorageResult} from "@notnotype/nb-harness/kernel/contracts";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import {applyExternalModelSettings, BOT_OWNER_PLUGIN, parseExternalModelKey} from "../../shared/external-chats";
import type {ExternalRuntime} from "../../shared/external-chats";
import {parseModelSwitchMark} from "../../shared/model-switch";
import type {ModelSwitchMark, SwitchFailure, SwitchModel, SwitchStage} from "../../shared/model-switch";
import type {ExternalChats} from "./chats";
import {saidInLog, saidInTurns, writeDigest} from "./digest";
import {imagesOf, importedTurns} from "./history";
import type {MovedImage} from "./history";
import {readChatImage} from "./media";
import type {ChatHeader} from "./store";

export interface ModelSwitcherOptions {
    readonly chats: ExternalChats;
    readonly chatsRoot: string;
    readonly sessionsRoot: string;
    readonly session: (id: string) => Pick<SessionApi, "snapshot" | "path" | "importHistory" | "changeSettings">;
    /** 不装配会话、只读它的日志：启动时插件自己的 profile 还没交出去，这时打开会话会一直等下去。读不出为 null。 */
    readonly readLog: (id: string) => Promise<readonly LogEvent[] | null>;
    readonly header: (id: string) => Promise<StorageResult<SessionHeader>>;
    /** 建一个空的内置会话，交回它的 id。 */
    readonly createSession: (project: string | null, title: string) => Promise<{readonly ok: true; readonly id: string} | {readonly ok: false; readonly code: string}>;
    readonly discardSession: (id: string) => Promise<void>;
    readonly models: ModelPort;
    /** 这个引擎在设置里开着没有。 */
    readonly isRuntimeEnabled: (runtime: ExternalRuntime) => boolean;
    readonly files: Pick<WorkspaceFiles, "stage">;
    readonly clock: RuntimeClock;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export interface SwitchRequest {
    readonly caller: string;
    readonly from: SwitchModel;
    readonly to: SwitchModel;
}
export type AdoptResult = {readonly ok: true; readonly session: string} | ({readonly ok: false} & SwitchFailure);
export type SwitchResult = {readonly ok: true; readonly chat: string | null} | ({readonly ok: false} & SwitchFailure);

/** 交接里任何一步走不下去：带着写给用户的原因跳到出口。 */
class Stopped extends Error {
    constructor(readonly failure: SwitchFailure) {
        super(failure.code);
    }
}
const stop = (failure: SwitchFailure): never => {
    throw new Stopped(failure);
};

export class ModelSwitcher {
    readonly #active = new Set<string>();
    readonly #listeners = new Map<string, Set<(stage: SwitchStage) => void>>();

    constructor(private readonly options: ModelSwitcherOptions) {}

    onStage(caller: string, listener: (stage: SwitchStage) => void): () => void {
        const listeners = this.#listeners.get(caller) ?? new Set();
        this.#listeners.set(caller, listeners.add(listener));
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0 && this.#listeners.get(caller) === listeners) this.#listeners.delete(caller);
        };
    }

    /** 中止 `signal` 就是取消：提交之前随时停得下来，提交之后照成了的算。 */
    async run(request: SwitchRequest, signal: AbortSignal): Promise<SwitchResult> {
        const {caller} = request;
        const {chats} = this.options;
        if (chats.stopping) return {ok: false, code: "agent-stopping"};
        if (this.#active.has(caller)) return {ok: false, code: "busy"};
        this.#active.add(caller);
        const chain = chats.chain(caller);
        const release = chats.hold(chain.map(({id}) => id));
        const tail = chain.at(-1);
        // 换过来之后没说过话，或那句失败了（话已经放回输入框）的那一场不算数。说了被停下的要留着：那句话只在它里面。
        const dropped = tail !== undefined && !tail.answered && (tail.outcome == null || tail.outcome === "failed") ? tail : null;
        const base = dropped === null ? chain : chain.slice(0, -1);
        try {
            if (release === null) return {ok: false, code: "running"};
            const from = dropped?.handoff?.from ?? request.from;
            const target = parseExternalModelKey(request.to.key);
            const guard = (): void => {
                if (signal.aborted) stop({code: "cancelled"});
                if (chats.stopping) stop({code: "agent-stopping"});
            };
            const chat = target === null
                ? await this.#toBuiltin(caller, from, request.to, base, guard)
                : await this.#toExternal(caller, from, request.to, target, base, signal, guard);
            release();
            if (dropped !== null) await chats.discard(dropped.id);
            return {ok: true, chat};
        } catch (error) {
            if (error instanceof Stopped) return {ok: false, ...error.failure};
            this.options.report("model-switch-failed", "a conversation could not be handed to another model", {caller, message: error instanceof Error ? error.message : String(error)});
            return {ok: false, code: signal.aborted ? "cancelled" : "import-failed", detail: error instanceof Error ? error.message : String(error)};
        } finally {
            release?.();
            this.#active.delete(caller);
        }
    }

    /** 给没有承载会话的一场建一个接住它；已经有的交回那一个。占住这一场再建：两个窗口同时来只建一个。 */
    async adopt(chat: string): Promise<AdoptResult> {
        const {chats} = this.options;
        if (chats.stopping) return {ok: false, code: "agent-stopping"};
        const header = chats.headerOf(chat);
        if (header === null) return {ok: false, code: "session-gone"};
        if (header.caller !== undefined) return {ok: true, session: header.caller};
        // 接住它的会话是没归档的：两边各说各的，名单里就成了一场归档不掉的对话。
        if (header.archived) return {ok: false, code: "archived"};
        if (this.#active.has(chat)) return {ok: false, code: "busy"};
        this.#active.add(chat);
        const release = chats.hold([chat]);
        try {
            if (release === null) return {ok: false, code: "running"};
            const created = await this.options.createSession(header.project, header.title);
            if (!created.ok) return {ok: false, code: "write-failed", detail: created.code};
            if ((await chats.carryBy(chat, created.id)).ok) return {ok: true, session: created.id};
            await this.options.discardSession(created.id);
            return {ok: false, code: "write-failed"};
        } finally {
            release?.();
            this.#active.delete(chat);
        }
    }

    #stage(caller: string, stage: SwitchStage): void {
        for (const listener of [...(this.#listeners.get(caller) ?? [])]) listener(stage);
    }

    /** S 此刻的样子；在说话、等批准或还有马上要接着说的话时不换。留着等用户放行的不拦：它不会自己开口，换来换去都还在。 */
    async #resting(caller: string): Promise<{readonly leaf: string | null; readonly settings: CoreSettings; readonly profile: string}> {
        const snapshot = await this.options.session(caller).snapshot().catch(() => stop({code: "session-gone"}));
        if (snapshot.status.state !== "idle") stop({code: "running"});
        if (snapshot.buffer.some(({state}) => state === "ready")) stop({code: "queued"});
        return {leaf: snapshot.leaf, settings: snapshot.settings, profile: snapshot.profile.id};
    }

    async #toExternal(caller: string, from: SwitchModel, to: SwitchModel, target: {readonly runtime: ExternalRuntime; readonly model: string | null}, base: readonly ChatHeader[], signal: AbortSignal, guard: () => void): Promise<string> {
        const {chats} = this.options;
        // `prepare` 会启动引擎的进程，所以先问开关。
        if (!this.options.isRuntimeEnabled(target.runtime)) return stop({code: "engine-disabled"});
        this.#stage(caller, "checking");
        const [header, resting] = await Promise.all([this.options.header(caller), this.#resting(caller)]);
        if (!header.ok) return stop({code: "session-gone"});
        const prepared = await chats.prepare(target.runtime);
        guard();
        if (!prepared.ok) return stop({code: "engine", failure: prepared.failure});
        const {models} = applyExternalModelSettings(prepared.catalog, chats.overridesOf(target.runtime));
        // 引擎没给清单时没有东西可核对；给了却全被关掉的，不指定模型也没得用。
        if (prepared.catalog.models.length > 0 && (models.length === 0 || target.model !== null && !models.some(({id}) => id === target.model))) stop({code: "engine", failure: {code: "model-unavailable"}});
        const {owner, project} = header.value;
        const botId = owner?.plugin === BOT_OWNER_PLUGIN ? owner.id : null;
        // 人设读不出时第一句话也会被拒：不先换过去再告诉用户。
        if (botId !== null && await chats.persona(caller, botId) === null) stop({code: "engine", failure: {code: "persona-unavailable"}});

        // 回到刚离开的那个引擎：它自己还记得，接着那一场说。
        const last = base.at(-1);
        if (last?.runtime === target.runtime) {
            guard();
            const configured = await chats.configure(last.id, {model: target.model, effort: null});
            if (!configured.ok) return stop({code: "write-failed"});
            return last.id;
        }

        this.#stage(caller, "digest");
        const path = await this.options.session(caller).path();
        const legs = await this.#legs(base);
        const said = [...saidInLog(path), ...legs.flatMap(({header: leg, records}) => saidInTurns(importedTurns(leg.id, leg.runtime, records, new Map())))];
        // 压缩用的角色多半没有单独绑模型：用这场对话自己的。
        const modelFor = (purpose: "compaction" | "turn") => this.options.models.resolve({settings: resting.settings, purpose, profile: resting.profile});
        const dedicated = modelFor("compaction");
        const model = dedicated.ok ? dedicated : modelFor("turn");
        const digest = await writeDigest({
            said,
            sources: [join(this.options.sessionsRoot, caller, "session.jsonl"), ...base.map(({id}) => join(this.options.chatsRoot, id, "events.jsonl"))],
            model: model.ok ? model : null,
            signal,
            schedule: (run, ms) => this.options.clock.schedule(run, ms),
            report: (message) => this.options.report("model-switch-summary-failed", "the summary for a model switch fell back to excerpts", {caller, message}),
        });
        guard();

        this.#stage(caller, "creating");
        const now = await this.#resting(caller);
        // 只比对话的末端：后台起的标题也写日志，那不是新内容。
        if (now.leaf !== resting.leaf) stop({code: "changed"});
        guard();
        const created = await chats.createChecked(project ?? null, {model: target.model, effort: null}, target.runtime, {
            caller,
            ...(botId === null ? {} : {botId}),
            handoff: {from, to, digest, ...(last === undefined ? {} : {previous: last.id})},
        });
        return created.ok ? created.chat : stop({code: "write-failed"});
    }

    async #toBuiltin(caller: string, from: SwitchModel, to: SwitchModel, base: readonly ChatHeader[], guard: () => void): Promise<null> {
        const {chats} = this.options;
        this.#stage(caller, "checking");
        const {leaf, settings, profile} = await this.#resting(caller);
        const core = {model: to.key === "" ? null : to.key, effort: null};
        const resolved = this.options.models.resolve({settings: {...settings, ...core}, purpose: "turn", profile});
        if (!resolved.ok) return stop({code: "builtin-model", detail: resolved.code});
        guard();
        const session = this.options.session(caller);
        // 换过去之后一句都没说上：S 里什么都不缺，只换模型。
        if (base.length === 0) {
            const changed = await session.changeSettings({commandId: crypto.randomUUID(), patch: {core}});
            return changed.ok ? null : stop({code: "import-failed", detail: changed.code});
        }

        this.#stage(caller, "importing");
        const legs = await this.#legs(base);
        const images = await this.#moveImages(caller, legs.flatMap(({records}) => imagesOf(records)));
        guard();
        const mark = (at: number, data: ModelSwitchMark): ImportedEntry => ({kind: "mark", at, data: data as unknown as JsonValue});
        const entries = legs.flatMap(({header, records}): ImportedEntry[] => [
            ...(header.handoff === undefined ? [] : [mark(header.createdAt, {type: "model-switch", from: header.handoff.from, to: header.handoff.to, digest: true})]),
            ...importedTurns(header.id, header.runtime, records, images),
        ]);
        const ids = base.map(({id}) => id);
        // 读记录、存图片的工夫里 S 可能又有了新内容（后台任务的回执、别的窗口）：接在它后面，先后就乱了。
        if ((await this.#resting(caller)).leaf !== leaf) stop({code: "changed"});
        entries.push(mark(this.options.clock.now(), {type: "model-switch", from, to, digest: false, chats: ids}));
        for (const id of ids) if (!await chats.markReturn(id, "returning")) await this.#keep(ids, {code: "write-failed"});
        try {
            guard();
        } catch (error) {
            await this.#keep(ids);
            throw error;
        }
        const imported = await session.importHistory({commandId: crypto.randomUUID(), entries, patch: {core}}).catch(async (error: unknown) => {
            await this.#keep(ids);
            throw error;
        });
        if (!imported.ok) await this.#keep(ids, {code: imported.code === "running" ? "running" : "import-failed", detail: imported.code});
        for (const id of ids) await chats.markReturn(id, "returned");
        return null;
    }

    async #keep(ids: readonly string[], failure?: SwitchFailure): Promise<void> {
        for (const id of ids) await this.options.chats.markReturn(id, "kept");
        if (failure !== undefined) stop(failure);
    }

    async #legs(base: readonly ChatHeader[]) {
        return Promise.all(base.map(async (header) => {
            const records = await this.options.chats.records(header.id);
            return {header, records: records ?? stop({code: "import-failed", detail: `the records of ${header.id} could not be read`})};
        }));
    }

    /** 图片按内容存进 S 的附件目录：同一张只存一份，换到一半失败留下的也不会有第二份。 */
    async #moveImages(caller: string, uris: readonly string[]): Promise<ReadonlyMap<string, MovedImage>> {
        const moved = new Map<string, MovedImage>();
        for (const uri of new Set(uris)) {
            const image = await readChatImage(this.options.chatsRoot, uri);
            if (image === null) {
                this.options.report("model-switch-image-missing", "an image of an external chat was no longer there", {caller, uri});
                continue;
            }
            const extension = image.file.slice(image.file.lastIndexOf(".") + 1);
            const address = `sessions://${caller}/home/attachments/${createHash("sha256").update(image.bytes).digest("hex")}.${extension}`;
            const saved = await this.options.files.stage(address, async (sink) => sink.write(image.bytes), {expect: "absent", createParents: true});
            if (!saved.ok && saved.code !== "conflict") stop({code: "write-failed", detail: saved.code});
            moved.set(uri, {uri: address, tool: image.tool});
        }
        return moved;
    }

    /** 启动时：标着“正要迁”的，S 里有这一批的记号就是迁成了，没有就还接着它。读不出 S 时先不定，留给下次启动。 */
    async recover(): Promise<void> {
        const {chats} = this.options;
        for (const header of chats.returning()) {
            const log = header.caller === undefined ? [] : await this.options.readLog(header.caller);
            if (log === null) {
                this.options.report("model-switch-unsettled", "it could not be told whether an external chat was already moved back", {chat: header.id});
                continue;
            }
            const landed = log.some((event) => event.type === "hostMarked" && parseModelSwitchMark((event.data as {readonly data?: unknown}).data)?.chats?.includes(header.id) === true);
            await chats.markReturn(header.id, landed ? "returned" : "kept");
        }
    }
}
