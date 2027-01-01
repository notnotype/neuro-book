/**
 * 每部作品一场对话：会话建在哪、怎么说、停、接着跑、换个话题（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”）。
 * 会话归 `nbook.inline-ai`，作品此刻用的是哪一个记在 `inline-ai-talks` 里；说过什么只从会话日志算（`talk-log.ts`），这里不另存。
 */

import {randomUUID} from "node:crypto";

import {Type} from "typebox";

import type {CoreSettings, LogEvent, ModelPort, SessionApi} from "@notnotype/nb-harness/kernel/contracts";

import type {AgentService} from "nbook/plugins/agent/shared/contracts";
import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

import {INLINE_PLACES_MAX, INLINE_PROFILE} from "../shared/contracts";
import type {InlineFailure, InlineDelivery, InlinePayload, InlineRequest, InlineSayResult, InlineTalkState} from "../shared/contracts";
import {TalkLog} from "./talk-log";

const TALKS_RECORD = defineRecord({key: "inline-ai-talks", scope: "user", locality: "shared", version: 1, maxBytes: 256 * 1024, schema: Type.Object({talks: Type.Record(Type.String(), Type.String())})});
type Stored = {talks: Record<string, string>};
/** 没有绑定作品的窗口共用的一场。作品 id 里没有下划线开头的。 */
const UNBOUND = "_none";
const PAGE = 1000;

const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
/** 改写等得起的时间短，用快的；写新稿文笔要紧，用主力。 */
const ROLES = {rewrite: "fast", continue: "main", beat: "main"} as const;

/** 会话不收空话，作者可以只圈字、不写要求：空着时放一句占位的，给人看、给模型看的都从 `payload` 读。 */
const inputOf = (payload: InlinePayload) => ({text: payload.request.instruction.trim() === "" ? "（没有另写要求）" : payload.request.instruction, payload});

export interface TalksOptions {
    /** 没装、关掉了 Agent 插件时为 null：对话建不起来，说话交回 `no-agent`。 */
    readonly agent: () => AgentService | null;
    readonly models: () => ModelPort | null;
    readonly storage: StorageService;
    readonly report: (code: string, message: string) => void;
    readonly changed: (project: string | null, talk: InlineTalkState) => void;
    readonly delta: (project: string | null, piece: {readonly id: string; readonly key: string; readonly at: number; readonly text: string}) => void;
}

export class Talks {
    readonly #talks = new Map<string, Talk>();
    #record: Promise<RecordHandle<Stored> | null> | null = null;

    constructor(private readonly options: TalksOptions) {}

    of(project: string | null): Talk {
        const key = project ?? UNBOUND;
        let talk = this.#talks.get(key);
        if (talk === undefined) {
            talk = new Talk(project, this.options, {
                read: async () => {
                    const snapshot = await (await this.#open())?.read();
                    return snapshot?.status === "ok" ? snapshot.value.talks[key] ?? null : null;
                },
                write: async (sessionId) => {
                    const saved = await (await this.#open())?.update((current) => ({talks: {...current?.talks, [key]: sessionId}}));
                    if (saved?.ok !== true) this.options.report("talk-unsaved", `记不下作品 ${key} 正在用的对话，重启后会从头开始`);
                },
            });
            this.#talks.set(key, talk);
        }
        return talk;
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

interface Opened {
    readonly id: string;
    readonly session: SessionApi;
    readonly log: TalkLog;
    /** 会话此刻用的角色；刚打开时不知道。 */
    model: string | null;
    close(): void;
}

export class Talk {
    #opened: Opened | null = null;
    /** 打开、说话、换话题排成一条：两个窗口同时说头一句时只建一个会话。 */
    #queue: Promise<unknown> = Promise.resolve();
    #revision = 0;

    constructor(private readonly project: string | null, private readonly options: TalksOptions, private readonly stored: {read(): Promise<string | null>; write(sessionId: string): Promise<void>}) {}

    state(): Promise<InlineTalkState> {
        return this.#in(async () => {
            await this.#resume();
            return this.#now();
        });
    }

    say(payload: InlinePayload, delivery: InlineDelivery): Promise<InlineSayResult> {
        return this.#in(async () => {
            // 窗口那边挡着，到这里的是漏掉的路径：照实说是处数超了，不进会话。
            if (payload.request.places.length > INLINE_PLACES_MAX) return {ok: false, reason: "too-many"};
            if (this.options.agent() === null) return {ok: false, reason: "no-agent"};
            const model = this.#model(payload.request.task);
            if (typeof model !== "string") return {ok: false, reason: model.failure};
            const opened = (await this.#resume()) ?? (await this.#create());
            if (opened === null) return {ok: false, reason: "provider"};
            const {session, log} = opened;
            const input = inputOf(payload);
            // 正在跑的那一轮用着它的模型；排着的快轮到时再换（`#prepare`）。停下后留着几句时，发这一句会先把它们放行，头一次请求
            // 答的是留着的第一句（内核按缓冲区的先后取），照它的任务选；它的模型用不了时只好用这一句的。
            if (log.clear) {
                const lead = log.held === null ? model : this.#model(log.held);
                await this.#use(opened, typeof lead === "string" ? lead : model);
            }
            const sent = log.running && delivery !== "prompt" ? await session.enqueue({commandId: randomUUID(), input, mode: delivery}) : await session.send({commandId: randomUUID(), input});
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
            const opened = await this.#resume();
            if (opened === null || opened.log.running) return false;
            const first = opened.log.said().find((item) => item.state === "held");
            const model = first === undefined ? null : this.#model(first.task);
            if (typeof model === "string") await this.#use(opened, model);
            return (await opened.session.resume({commandId: randomUUID()})).ok;
        });
    }
    renew(): Promise<boolean> {
        return this.#in(async () => {
            const opened = await this.#resume();
            if (opened === null) return true;
            if (opened.log.running || opened.log.waiting) return false;
            const created = await this.#create();
            if (created === null) return false;
            opened.close();
            const retired = await this.options.agent()?.retire(opened.id) ?? {ok: true as const};
            if (!retired.ok) this.options.report("retire-failed", `换话题后旧会话没能退役：${retired.code}`);
            this.#tell();
            return true;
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
    #now(): InlineTalkState {
        return {revision: this.#revision, running: this.#opened?.log.running ?? false, said: this.#opened?.log.said() ?? []};
    }
    #tell(): void {
        this.#revision += 1;
        this.options.changed(this.project, this.#now());
    }
    /** 这件事用哪个角色的模型。快的没单独选时跟主力；选了却用不了的照实说，不悄悄换成别的。 */
    #model(task: InlineRequest["task"]): string | {readonly failure: InlineFailure} {
        const port = this.options.models();
        if (port === null) return {failure: "unconfigured"};
        for (const role of new Set([ROLES[task], "main"])) {
            const found = port.resolve({settings: SETTINGS, purpose: "turn", profile: INLINE_PROFILE, role});
            if (found.ok) return `role:${role}`;
            if (found.code !== "role-unbound") return {failure: found.code === "no-credentials" ? "auth" : "unusable"};
        }
        return {failure: "unconfigured"};
    }

    /** 接上记着的那个会话；没有、打不开（文件没了、坏了）时为 null，下一句话另建。 */
    async #resume(): Promise<Opened | null> {
        if (this.#opened !== null) return this.#opened;
        if (this.options.agent() === null) return null;
        const id = await this.stored.read();
        if (id === null) return null;
        return this.#attach(id);
    }
    async #create(): Promise<Opened | null> {
        const agent = this.options.agent();
        if (agent === null) return null;
        const created = await agent.create({profile: INLINE_PROFILE, background: true, owner: {id: this.project ?? UNBOUND}, ...(this.project === null ? {} : {project: this.project})}, {asUser: true});
        if (!created.ok) {
            this.options.report("create-failed", `建不出稿纸上的对话：${created.code}`);
            return null;
        }
        const opened = await this.#attach(created.value.id);
        if (opened !== null) await this.stored.write(created.value.id);
        return opened;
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
            if (ready && shown) this.#tell();
        };
        const stop = session.subscribe((frame) => {
            if (frame.type === "log") {
                if (ready) take(frame.event);
                else early.push(frame.event);
            } else if (frame.type === "delta" && ready && frame.purpose === "turn" && frame.part === "text") {
                for (const piece of log.delta(frame.request, frame.text)) this.options.delta(this.project, piece);
            }
        });
        const opened: Opened = {id, session, log, model: null, close: () => {
            stop();
            held.value.release();
        }};
        for (let more = true; more;) {
            const page = await session.log({afterSeq: through, limit: PAGE});
            for (const event of page.events) take(event);
            through = Math.max(through, page.through);
            more = page.more;
        }
        for (const event of early) take(event);
        ready = true;
        this.#opened = opened;
        return opened;
    }
    /**
     * 排着的一句要的模型可能与手头这轮不同（改字与接着写）。取走它与发出请求之间没有空档，所以在手头的请求发出去之后就换好：内核每次请求前
     * 现读设置，已经发出去的不受影响。
     */
    #prepare(opened: Opened): void {
        const {next} = opened.log;
        const model = next === null ? null : this.#model(next);
        if (typeof model === "string") void this.#use(opened, model);
    }
    async #use(opened: Opened, model: string): Promise<void> {
        if (opened.model === model) return;
        opened.model = model;
        await opened.session.changeSettings({commandId: randomUUID(), patch: {core: {model}}});
    }
}
