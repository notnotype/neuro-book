/**
 * 每部作品的多会话行内对话管理（docs/specs/workbench/inline-ai.md）：
 * - 每部作品维护当前激活会话（`active`）与最近 20 条保留的行内会话（`sessions[]`）及模型/思考档覆写（`override`），记在 `TALKS_RECORD`（v2，启动时自动兼容迁移旧 v1）；
 * - 说过什么只从会话日志算（`talk-log.ts`），支持思考流、纯对话回复流与改写分流；
 * - 支持切换历史会话、新建并保留旧会话、覆写/恢复模型与思考档，以及升格到右栏标准 `MAIN_PROFILE` 会话（绝不暴露隐藏的 `nbook.inline-ai.writer`）。
 */

import {randomUUID} from "node:crypto";

import {Type} from "typebox";
import type {Static} from "typebox";

import {requestEffort} from "@notnotype/nb-harness/kernel/contracts";
import type {CoreSettings, ImportedEntry, LogEvent, ModelPort, ModelReasoning, SessionApi} from "@notnotype/nb-harness/kernel/contracts";

import {MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

import {INLINE_PLACES_MAX, INLINE_PROFILE} from "../shared/contracts";
import type {
    InlineDelivery,
    InlineFailure,
    InlineModelOverride,
    InlinePayload,
    InlinePromoteResult,
    InlineRequest,
    InlineResolvedModel,
    InlineSayResult,
    InlineSessionSummary,
    InlineTalkState,
} from "../shared/contracts";
import {TalkLog} from "./talk-log";
import type {PromotableTurn, TalkDeltaPiece} from "./talk-log";

/** 每部作品最多保留这么多条行内会话，超出上限时退役最早的会话。 */
const MAX_SESSIONS = 20;

const LegacyStoredSchema = Type.Object({talks: Type.Record(Type.String(), Type.String())});
type LegacyStored = Static<typeof LegacyStoredSchema>;

/** 旧版 v1 记录：仅在 v2 记录尚不存在时只读迁移一次。 */
export const LEGACY_TALKS_RECORD = defineRecord({
    key: "inline-ai-talks",
    scope: "user",
    locality: "shared",
    version: 1,
    maxBytes: 256 * 1024,
    schema: LegacyStoredSchema,
});

const SessionMetaSchema = Type.Object({
    id: Type.String(),
    title: Type.String(),
    updatedAt: Type.Integer({minimum: 0}),
    turns: Type.Integer({minimum: 0}),
    preview: Type.String(),
}, {additionalProperties: false});
type SessionMeta = Static<typeof SessionMetaSchema>;

const StoredOverrideSchema = Type.Object({
    model: Type.Union([Type.String(), Type.Null()]),
    effort: Type.Union([Type.String(), Type.Null()]),
}, {additionalProperties: false});

const ProjectStoredSchema = Type.Object({
    active: Type.Union([Type.String(), Type.Null()]),
    sessions: Type.Array(SessionMetaSchema, {maxItems: MAX_SESSIONS}),
    override: Type.Optional(StoredOverrideSchema),
}, {additionalProperties: false});
type ProjectStored = Static<typeof ProjectStoredSchema>;

const StoredSchema = Type.Object({projects: Type.Record(Type.String(), ProjectStoredSchema)}, {additionalProperties: false});
type Stored = Static<typeof StoredSchema>;

export const TALKS_RECORD = defineRecord({
    key: "inline-ai-talks-v2",
    scope: "user",
    locality: "shared",
    version: 2,
    maxBytes: 256 * 1024,
    schema: StoredSchema,
});

/** 没有绑定作品的窗口共用的一场。作品 id 里没有下划线开头的。 */
const UNBOUND = "_none";
const PAGE = 1000;

const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
/** 改写类等得起的时间短，用快的；续写、按拍、承接与纯对话质量要紧，用主力。 */
const ROLES: Readonly<Record<InlineRequest["task"], "fast" | "main">> = {
    rewrite: "fast",
    polish: "fast",
    expand: "fast",
    shorten: "fast",
    continue: "main",
    beat: "main",
    bridge: "main",
    chat: "main",
};
const TASK_LABELS: Readonly<Record<InlineRequest["task"], string>> = {
    chat: "对话",
    rewrite: "改写",
    polish: "润色",
    expand: "扩写",
    shorten: "缩写",
    continue: "续写",
    bridge: "承接",
    beat: "按拍起稿",
};

const DEFAULT_OVERRIDE: InlineModelOverride = {model: null, effort: null};
const EMPTY_PROJECT: ProjectStored = {active: null, sessions: [], override: DEFAULT_OVERRIDE};

/** 会话不收空话，作者可以只圈字、不写要求：空着时放一句占位的，给人看、给模型看的都从 `payload` 读。 */
const inputOf = (payload: InlinePayload) => ({text: payload.request.instruction.trim() === "" ? "（没有另写要求）" : payload.request.instruction, payload});

const normalizeKey = (value: string | null | undefined): string | null => (value === undefined || value === null || value.trim() === "" ? null : value.trim());

export interface TalksOptions {
    /** 没装、关掉了 Agent 插件时为 null：对话建不起来，说话交回 `no-agent`。 */
    readonly agent: () => AgentService | null;
    readonly models: () => ModelPort | null;
    readonly storage: StorageService;
    readonly report: (code: string, message: string) => void;
    readonly changed: (project: string | null, talk: InlineTalkState) => void;
    readonly delta: (project: string | null, piece: TalkDeltaPiece) => void;
}

interface ProjectStore {
    read(): Promise<ProjectStored>;
    update(change: (current: ProjectStored) => ProjectStored): Promise<void>;
}

export class Talks {
    readonly #talks = new Map<string, Talk>();
    #record: Promise<RecordHandle<Stored> | null> | null = null;
    #migrated: Promise<void> | null = null;

    constructor(private readonly options: TalksOptions) {}

    of(project: string | null): Talk {
        const key = project ?? UNBOUND;
        let talk = this.#talks.get(key);
        if (talk === undefined) {
            talk = new Talk(project, this.options, {
                read: async () => {
                    const handle = await this.#ready();
                    const snapshot = await handle?.read();
                    return snapshot?.status === "ok" ? (snapshot.value.projects[key] ?? EMPTY_PROJECT) : EMPTY_PROJECT;
                },
                update: async (change) => {
                    const handle = await this.#ready();
                    const saved = await handle?.update((current) => {
                        const base = current?.projects[key] ?? EMPTY_PROJECT;
                        return {projects: {...current?.projects, [key]: change(base)}};
                    });
                    if (saved?.ok !== true) this.options.report("talk-unsaved", `记不下作品 ${key} 的行内对话状态，重启后可能丢失最近记录`);
                },
            });
            this.#talks.set(key, talk);
        }
        return talk;
    }

    async #ready(): Promise<RecordHandle<Stored> | null> {
        const handle = await this.#open();
        if (handle === null) return null;
        this.#migrated ??= this.#migrateLegacy(handle);
        await this.#migrated;
        return handle;
    }

    async #migrateLegacy(handle: RecordHandle<Stored>): Promise<void> {
        const current = await handle.read();
        if (current.status !== "missing") return;
        const legacyOpen = await this.options.storage.open(LEGACY_TALKS_RECORD);
        if (!legacyOpen.ok) return;
        const legacy = await legacyOpen.handle.read();
        if (legacy.status !== "ok") return;
        const migrated = migrateLegacyTalks(legacy.value, Date.now());
        if (Object.keys(migrated.projects).length === 0) return;
        const saved = await handle.save(migrated, {expect: current.revision});
        if (!saved.ok && saved.code !== "conflict") {
            this.options.report("talk-migrate-failed", `迁移旧版行内对话记录失败：${saved.code}`);
        }
    }

    #open(): Promise<RecordHandle<Stored> | null> {
        this.#record ??= this.options.storage.open(TALKS_RECORD).then((opened) => (opened.ok ? opened.handle : null));
        return this.#record;
    }

    close(): void {
        for (const talk of this.#talks.values()) talk.close();
        this.#talks.clear();
    }
}

function migrateLegacyTalks(legacy: LegacyStored, now: number): Stored {
    const projects: Record<string, ProjectStored> = {};
    for (const [key, sessionId] of Object.entries(legacy.talks)) {
        if (typeof sessionId !== "string" || sessionId === "") continue;
        projects[key] = {
            active: sessionId,
            sessions: [{id: sessionId, title: "", updatedAt: now, turns: 0, preview: ""}],
            override: DEFAULT_OVERRIDE,
        };
    }
    return {projects};
}

interface Opened {
    readonly id: string;
    readonly session: SessionApi;
    readonly log: TalkLog;
    /** 会话此刻写进 core 设置的模型与思考档；刚打开时不知道。 */
    model: string | null | undefined;
    effort: string | null | undefined;
    close(): void;
}

export class Talk {
    #opened: Opened | null = null;
    /** 打开、说话、切换、换话题排成一条：两个窗口同时操作时顺序一致。 */
    #queue: Promise<unknown> = Promise.resolve();
    #revision = 0;
    #override: InlineModelOverride = DEFAULT_OVERRIDE;
    #loadedOverride = false;
    #lastTask: InlineRequest["task"] = "rewrite";

    constructor(private readonly project: string | null, private readonly options: TalksOptions, private readonly stored: ProjectStore) {}

    state(): Promise<InlineTalkState> {
        return this.#in(async () => {
            await this.#loadOverride();
            await this.#resume();
            return this.#now();
        });
    }

    say(payload: InlinePayload, delivery: InlineDelivery): Promise<InlineSayResult> {
        return this.#in(async () => {
            // 窗口那边挡着，到这里的是漏掉的路径：照实说是处数超了，不进会话。
            if (payload.request.places.length > INLINE_PLACES_MAX) return {ok: false, reason: "too-many"};
            if (this.options.agent() === null) return {ok: false, reason: "no-agent"};
            await this.#loadOverride();
            const model = this.#model(payload.request.task);
            if (typeof model !== "string") return {ok: false, reason: model.failure};
            const opened = (await this.#resume()) ?? (await this.#create());
            if (opened === null) return {ok: false, reason: "provider"};
            this.#lastTask = payload.request.task;
            const {session, log} = opened;
            const input = inputOf(payload);
            // 正在跑的那一轮用着它的模型；排着的快轮到时再换（`#prepare`）。停下后留着几句时，发这一句会先把它们放行，头一次请求
            // 答的是留着的第一句（内核按缓冲区的先后取），照它的任务选；它的模型用不了时只好用这一句的。
            if (log.clear) {
                const lead = log.held === null ? model : this.#model(log.held);
                await this.#use(opened, typeof lead === "string" ? lead : model, this.#override.effort);
            }
            const sent = log.running && delivery !== "prompt"
                ? await session.enqueue({commandId: randomUUID(), input, mode: delivery})
                : await session.send({commandId: randomUUID(), input});
            if (sent.ok) return {ok: true};
            this.options.report("say-rejected", `稿纸上的一句话没送进会话：${sent.code}`);
            return {ok: false, reason: "provider"};
        });
    }

    async take(id: string): Promise<boolean> {
        const input = this.#opened?.log.inputOf(id) ?? null;
        return input !== null && (await this.#opened!.session.remove({commandId: randomUUID(), inputId: input})).ok;
    }

    async revise(payload: InlinePayload): Promise<boolean> {
        const input = this.#opened?.log.inputOf(payload.id) ?? null;
        return input !== null && (await this.#opened!.session.edit({commandId: randomUUID(), inputId: input, input: inputOf(payload)})).ok;
    }

    async stop(): Promise<boolean> {
        const opened = this.#opened;
        if (opened === null) return false;
        const stopped = await opened.session.abort({commandId: randomUUID(), keepQueue: true});
        return stopped.ok && stopped.value.aborted;
    }

    resume(): Promise<boolean> {
        return this.#in(async () => {
            await this.#loadOverride();
            const opened = await this.#resume();
            if (opened === null || opened.log.running) return false;
            const first = opened.log.said().find((item) => item.state === "held");
            const model = first === undefined ? null : this.#model(first.task);
            if (typeof model === "string") await this.#use(opened, model, this.#override.effort);
            return (await opened.session.resume({commandId: randomUUID()})).ok;
        });
    }

    /** 新建并切入新会话；旧会话如有内容则保留在历史列表中可切回，若当前已是空会话则直接复用避免淘汰真实历史会话。 */
    renew(): Promise<boolean> {
        return this.#in(async () => {
            await this.#loadOverride();
            const opened = await this.#resume();
            if (opened === null) return true;
            if (opened.log.running || opened.log.waiting) return false;
            const oldSummary = opened.log.summary(Date.now());
            if (oldSummary.turns === 0) return true;
            await this.#saveSessionMeta(opened.id, oldSummary, false);
            const created = await this.#create();
            if (created === null) return false;
            opened.close();
            this.#tell();
            return true;
        });
    }

    /** 覆写或恢复默认模型与思考档。 */
    configure(patch: {readonly model?: string | null; readonly effort?: string | null}): Promise<InlineTalkState> {
        return this.#in(async () => {
            await this.#loadOverride();
            const next: InlineModelOverride = {
                model: "model" in patch ? normalizeKey(patch.model) : this.#override.model,
                effort: "effort" in patch ? normalizeKey(patch.effort) : this.#override.effort,
            };
            this.#override = next;
            await this.stored.update((current) => ({...current, override: next}));
            const opened = await this.#resume();
            if (opened !== null) {
                const targetModel = next.model ?? this.#resolvedModelKey(opened.log.next ?? this.#lastTask);
                await this.#use(opened, targetModel, next.effort);
            }
            this.#tell();
            return this.#now();
        });
    }

    /** 列出本书保留的行内会话列表（最新在前）。 */
    sessions(): Promise<InlineSessionSummary[]> {
        return this.#in(async () => {
            await this.#loadOverride();
            const opened = await this.#resume();
            const stored = await this.stored.read();
            const items = new Map<string, InlineSessionSummary>(stored.sessions.map((item) => [item.id, item]));
            if (opened !== null) {
                const live = opened.log.summary(Date.now());
                const existing = items.get(opened.id);
                items.set(opened.id, {
                    id: opened.id,
                    title: live.title || existing?.title || "",
                    updatedAt: live.turns > 0 ? live.updatedAt : (existing?.updatedAt ?? live.updatedAt),
                    turns: live.turns,
                    preview: live.preview || existing?.preview || "",
                });
            }
            return [...items.values()].sort((a, b) => b.updatedAt - a.updatedAt);
        });
    }

    /** 切回指定保留的行内会话；若切走前的当前会话为空会话则同步移除并退役，避免空会话累积。 */
    switch(sessionId: string): Promise<boolean> {
        return this.#in(async () => {
            if (this.options.agent() === null) return false;
            await this.#loadOverride();
            const current = await this.#resume();
            if (current !== null && (current.log.running || current.log.waiting)) return false;
            if (current?.id === sessionId) return true;
            const stored = await this.stored.read();
            if (!stored.sessions.some((item) => item.id === sessionId)) return false;
            const currentSummary = current === null ? null : current.log.summary(Date.now());
            const currentEmpty = currentSummary !== null && currentSummary.turns === 0;
            if (current !== null && currentSummary !== null && !currentEmpty) {
                await this.#saveSessionMeta(current.id, currentSummary, false);
            }
            const next = await this.#attach(sessionId);
            if (next === null) return false;
            current?.close();
            this.#opened = next;
            const last = next.log.said().at(-1);
            if (last !== undefined) this.#lastTask = last.task;
            if (current !== null && currentEmpty) {
                await this.#removeSessionMeta(current.id);
                const retired = await this.options.agent()?.retire(current.id) ?? {ok: true as const};
                if (!retired.ok) this.options.report("retire-failed", `切走后空会话没能退役：${retired.code}`);
            }
            await this.#saveSessionMeta(next.id, next.log.summary(Date.now()), true);
            this.#tell();
            return true;
        });
    }

    /** 用 `MAIN_PROFILE` 创建标准前台会话并迁入当前行内对话历史，绝不暴露隐藏的 `nbook.inline-ai.writer` 会话。 */
    promote(sessionId?: string): Promise<InlinePromoteResult> {
        return this.#in(async () => {
            const agent = this.options.agent();
            if (agent === null) return {ok: false, reason: "no-agent"};
            await this.#loadOverride();
            const source = await this.#readPromotable(sessionId);
            if (source === null) return {ok: false, reason: "provider"};
            // 不设 background、不设 owner、不用 asUser：建标准前台主创会话，由宿主身份迁入历史。
            const created = await agent.create({
                profile: MAIN_PROFILE,
                ...(this.project === null ? {} : {project: this.project}),
            });
            if (!created.ok) {
                this.options.report("promote-create-failed", `升格到右侧对话时创建标准会话失败：${created.code}`);
                return {ok: false, reason: "provider"};
            }
            const target = created.value;
            const entries = toImportedEntries(source.turns);
            const corePatch: Record<string, string | null> = {};
            if (this.#override.model !== null) corePatch.model = this.#override.model;
            if (this.#override.effort !== null) corePatch.effort = this.#override.effort;
            const hasPatch = Object.keys(corePatch).length > 0;
            if (entries.length > 0) {
                const imported = await target.importHistory({
                    commandId: randomUUID(),
                    entries,
                    ...(hasPatch ? {patch: {core: corePatch}} : {}),
                });
                if (!imported.ok) {
                    this.options.report("promote-import-failed", `升格到右侧对话时迁入历史失败：${imported.code}`);
                    return {ok: false, reason: "provider"};
                }
            } else if (hasPatch) {
                await target.changeSettings({commandId: randomUUID(), patch: {core: corePatch}});
            }
            if (source.title.trim() !== "") {
                await target.setTitle({commandId: randomUUID(), title: source.title.trim()});
            }
            return {ok: true, sessionId: target.id};
        });
    }

    close(): void {
        this.#opened?.close();
        this.#opened = null;
    }

    #in<T>(run: () => Promise<T>): Promise<T> {
        const next = this.#queue.then(run);
        this.#queue = next.catch(() => undefined);
        return next;
    }

    async #loadOverride(): Promise<void> {
        if (this.#loadedOverride) return;
        this.#loadedOverride = true;
        const stored = await this.stored.read();
        if (stored.override !== undefined) {
            this.#override = {
                model: normalizeKey(stored.override.model),
                effort: normalizeKey(stored.override.effort),
            };
        }
    }

    #now(): InlineTalkState {
        const summary = this.#opened?.log.summary(Date.now());
        return {
            revision: this.#revision,
            running: this.#opened?.log.running ?? false,
            said: this.#opened?.log.said() ?? [],
            sessionId: this.#opened?.id ?? null,
            title: summary?.title ?? "",
            override: {...this.#override},
            resolved: this.#resolved(this.#lastTask),
        };
    }

    #tell(): void {
        this.#revision += 1;
        this.options.changed(this.project, this.#now());
    }

    #resolvedModelKey(task: InlineRequest["task"]): string | null {
        const picked = this.#model(task);
        return typeof picked === "string" ? picked : null;
    }

    /** 解析当前生效模型与思考能力，供浏览器端 `AgentRoleModelPicker` 展示。 */
    #resolved(task: InlineRequest["task"]): InlineResolvedModel | null {
        const port = this.options.models();
        if (port === null) return null;
        const effort = this.#override.effort;
        if (this.#override.model !== null) {
            const found = port.resolve({settings: {...SETTINGS, model: this.#override.model, effort}, purpose: "turn", profile: INLINE_PROFILE});
            if (!found.ok) return null;
            const computed = requestEffort(effort, found);
            return {
                model: found.info.id,
                role: found.role ?? null,
                effort: computed.effective,
                effortSource: computed.source,
                defaultEffort: found.defaultEffort ?? null,
                reasoning: cloneReasoning(found.info.reasoning),
            };
        }
        for (const role of new Set([ROLES[task], "main"])) {
            const found = port.resolve({settings: {...SETTINGS, effort}, purpose: "turn", profile: INLINE_PROFILE, role});
            if (found.ok) {
                const computed = requestEffort(effort, found);
                return {
                    model: found.info.id,
                    role: found.role ?? role,
                    effort: computed.effective,
                    effortSource: computed.source,
                    defaultEffort: found.defaultEffort ?? null,
                    reasoning: cloneReasoning(found.info.reasoning),
                };
            }
            if (found.code !== "role-unbound") return null;
        }
        return null;
    }

    /** 这件事用哪个模型：存在显式覆写时优先走覆写；否则按任务默认角色（改写用快，续写/对话用主力），快的未绑定时跟主力。 */
    #model(task: InlineRequest["task"]): string | {readonly failure: InlineFailure} {
        const port = this.options.models();
        if (port === null) return {failure: "unconfigured"};
        if (this.#override.model !== null) {
            const found = port.resolve({settings: {...SETTINGS, model: this.#override.model, effort: this.#override.effort}, purpose: "turn", profile: INLINE_PROFILE});
            if (found.ok) return this.#override.model;
            if (found.code === "role-unbound") return {failure: "unconfigured"};
            return {failure: found.code === "no-credentials" ? "auth" : "unusable"};
        }
        for (const role of new Set([ROLES[task], "main"])) {
            const found = port.resolve({settings: {...SETTINGS, effort: this.#override.effort}, purpose: "turn", profile: INLINE_PROFILE, role});
            if (found.ok) return `role:${role}`;
            if (found.code !== "role-unbound") return {failure: found.code === "no-credentials" ? "auth" : "unusable"};
        }
        return {failure: "unconfigured"};
    }

    /** 接上记着的那个会话；没有、打不开（文件没了、坏了）时为 null，下一句话另建。 */
    async #resume(): Promise<Opened | null> {
        if (this.#opened !== null) return this.#opened;
        if (this.options.agent() === null) return null;
        const stored = await this.stored.read();
        if (stored.active === null) return null;
        const attached = await this.#attach(stored.active);
        if (attached !== null) {
            this.#opened = attached;
            const last = attached.log.said().at(-1);
            if (last !== undefined) this.#lastTask = last.task;
        }
        return attached;
    }

    async #create(): Promise<Opened | null> {
        const agent = this.options.agent();
        if (agent === null) return null;
        const created = await agent.create({profile: INLINE_PROFILE, background: true, owner: {id: this.project ?? UNBOUND}, ...(this.project === null ? {} : {project: this.project})}, {asUser: true});
        if (!created.ok) {
            this.options.report("create-failed", `建不出稿纸上的对话：${created.code}`);
            return null;
        }
        const attached = await this.#attach(created.value.id);
        if (attached === null) return null;
        this.#opened = attached;
        await this.#saveSessionMeta(created.value.id, {title: "", updatedAt: Date.now(), turns: 0, preview: ""}, true);
        return attached;
    }

    async #attach(id: string): Promise<Opened | null> {
        const agent = this.options.agent();
        if (agent === null) return null;
        const held = await agent.hold(id);
        if (!held.ok) {
            this.options.report("open-failed", `打不开稿纸上的对话 ${id}：${held.code}`);
            return null;
        }
        const session = agent.session(id, {asUser: true});
        const log = new TalkLog();
        // 先订阅、再从头补：补的时候来的先攒着，按 seq 接上，不漏也不重。
        let through = 0;
        let ready = false;
        const early: LogEvent[] = [];
        const take = (event: LogEvent): void => {
            if (event.seq <= through) return;
            through = event.seq;
            const shown = log.apply(event);
            if (ready) this.#prepare(opened);
            if (ready && shown) {
                this.#tell();
                if (event.type === "runEnded") {
                    void this.#in(async () => {
                        if (this.#opened !== opened) return;
                        await this.#saveSessionMeta(opened.id, log.summary(Date.now()), false);
                    }).catch((error: unknown) => this.options.report("talk-meta-failed", `写入行内会话摘要失败：${String(error)}`));
                }
            }
        };
        const stop = session.subscribe((frame) => {
            if (frame.type === "log") {
                if (ready) take(frame.event);
                else early.push(frame.event);
            } else if (frame.type === "delta" && ready && frame.purpose === "turn") {
                if (frame.part === "thinking") {
                    for (const piece of log.deltaThinking(frame.request, frame.text)) this.options.delta(this.project, piece);
                } else if (frame.part === "text") {
                    for (const piece of log.delta(frame.request, frame.text)) this.options.delta(this.project, piece);
                }
            }
        });
        const opened: Opened = {
            id,
            session,
            log,
            model: undefined,
            effort: undefined,
            close: () => {
                stop();
                held.value.release();
            },
        };
        for (let more = true; more;) {
            const page = await session.log({afterSeq: through, limit: PAGE});
            for (const event of page.events) take(event);
            through = Math.max(through, page.through);
            more = page.more;
        }
        for (const event of early) take(event);
        ready = true;
        return opened;
    }

    async #saveSessionMeta(id: string, summary: {readonly title: string; readonly updatedAt: number; readonly turns: number; readonly preview: string}, setActive: boolean): Promise<void> {
        let evicted: string[] = [];
        await this.stored.update((current) => {
            const existing = current.sessions.find((item) => item.id === id);
            const updated: SessionMeta = {
                id,
                title: summary.title || existing?.title || "",
                updatedAt: summary.updatedAt,
                turns: summary.turns,
                preview: summary.preview || existing?.preview || "",
            };
            const merged = [updated, ...current.sessions.filter((item) => item.id !== id)]
                .sort((a, b) => b.updatedAt - a.updatedAt);
            const kept = merged.slice(0, MAX_SESSIONS);
            evicted = merged.slice(MAX_SESSIONS).map((item) => item.id);
            return {
                active: setActive ? id : (current.active ?? id),
                sessions: kept,
                override: current.override ?? this.#override,
            };
        });
        for (const stale of evicted) {
            if (stale === this.#opened?.id) continue;
            const retired = await this.options.agent()?.retire(stale) ?? {ok: true as const};
            if (!retired.ok) this.options.report("retire-failed", `超出保留上限的旧会话 ${stale} 没能退役：${retired.code}`);
        }
    }

    async #removeSessionMeta(id: string): Promise<void> {
        await this.stored.update((current) => ({
            ...current,
            sessions: current.sessions.filter((item) => item.id !== id),
        }));
    }

    async #readPromotable(sessionId?: string): Promise<{readonly title: string; readonly turns: readonly PromotableTurn[]} | null> {
        if (sessionId === undefined || sessionId === this.#opened?.id) {
            const current = await this.#resume();
            if (current === null) return {title: "", turns: []};
            return {title: current.log.summary(Date.now()).title, turns: current.log.promotableTurns()};
        }
        const stored = await this.stored.read();
        if (!stored.sessions.some((item) => item.id === sessionId)) return null;
        const agent = this.options.agent();
        if (agent === null) return null;
        const held = await agent.hold(sessionId);
        if (!held.ok) return null;
        try {
            const session = agent.session(sessionId, {asUser: true});
            const log = new TalkLog();
            let through = 0;
            for (let more = true; more;) {
                const page = await session.log({afterSeq: through, limit: PAGE});
                for (const event of page.events) {
                    if (event.seq <= through) continue;
                    through = event.seq;
                    log.apply(event);
                }
                through = Math.max(through, page.through);
                more = page.more;
            }
            return {title: log.summary(Date.now()).title, turns: log.promotableTurns()};
        } finally {
            held.value.release();
        }
    }

    /**
     * 排着的一句要的模型可能与手头这轮不同（改字与接着写）。取走它与发出请求之间没有空档，所以在手头的请求发出去之后就换好：内核每次请求前
     * 现读设置，已经发出去的不受影响。
     */
    #prepare(opened: Opened): void {
        const {next} = opened.log;
        const model = next === null ? null : this.#model(next);
        if (typeof model === "string") void this.#use(opened, model, this.#override.effort);
    }

    async #use(opened: Opened, model: string | null, effort: string | null): Promise<void> {
        if (opened.model === model && opened.effort === effort) return;
        const changed = await opened.session.changeSettings({commandId: randomUUID(), patch: {core: {model, effort}}});
        if (changed.ok) {
            opened.model = model;
            opened.effort = effort;
        } else {
            this.options.report("settings-failed", `写入行内会话模型设置失败：${changed.code}`);
        }
    }
}

function cloneReasoning(reasoning: ModelReasoning | undefined): InlineResolvedModel["reasoning"] {
    if (reasoning === undefined) return null;
    if (reasoning.kind !== "levels") return reasoning;
    return {...reasoning, levels: [...reasoning.levels]};
}

function toImportedEntries(turns: readonly PromotableTurn[]): ImportedEntry[] {
    return turns.map(({said, model, endedAt}) => {
        const label = TASK_LABELS[said.task];
        const quotes = said.places.map((place) => place.quote.trim()).filter((quote) => quote !== "");
        const inputParts: string[] = [];
        if (said.task === "chat") {
            inputParts.push(said.text.trim() || "（行内对话）");
        } else {
            inputParts.push(`[${label}] ${said.text.trim() || "按当前片段生成"}`);
            if (quotes.length > 0) inputParts.push(`原文片段：${quotes.map((quote) => `“${quote}”`).join("、")}`);
        }
        const replyParts: string[] = [];
        if (said.reply !== null && said.reply.trim() !== "") replyParts.push(said.reply.trim());
        const placeTexts = said.places.map((place) => place.text?.trim() ?? "").filter((text) => text !== "");
        if (placeTexts.length > 0) replyParts.push(placeTexts.join("\n\n"));
        const at = said.createdAt > 0 ? said.createdAt : Date.now();
        const doneAt = Math.max(at, endedAt > 0 ? endedAt : at);
        return {
            kind: "turn",
            at,
            endedAt: doneAt,
            input: {text: inputParts.join("\n")},
            steps: [{
                at: doneAt,
                model,
                text: replyParts.join("\n\n"),
                ...(said.thinking !== null && said.thinking.trim() !== "" ? {thinking: said.thinking} : {}),
            }],
        };
    });
}
