/**
 * 外部会话：外部 Agent 经 `nbook.agent/external` 调用工具时用的会话。设计见 w00035 t01 的 plan/external.md“外部会话”。
 *
 * - 会话归 `nbook.agent` 自己：id 与 `owner.id` 都是 `external-<键的哈希>`，每个（客户端、作品或工作目录）一个，不做代次与换代。
 * - Profile `nbook.agent.external` 没有工具，会话上没有模型运行，所以外部调用是这个会话上唯一会执行工具的东西，会话锁（`lock.ts`）
 *   因此是完整的。
 * - 客户端传来的 `session` 只是句柄：每次调用都从会话头核对归属（`externalHeader`），`project` 与 `owner` 只取自会话头。
 * - 并发 `open`：内核判不出胜负（输家可能得 `session-busy` 而不是 `session-exists`），所以进程内按会话 id 单飞，单飞管不到的路径
 *   得 `session-busy` 时按退避重读会话头。
 */

import {createHash} from "node:crypto";
import {realpath} from "node:fs/promises";
import {resolve as resolvePath} from "node:path";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {SessionHeader, SessionOwner, ToolImplementation, ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";

import {findProject} from "nbook/server/projects/find";
import type {ProjectsService} from "nbook/shared/projects";

import {descriptor} from "../../plugin";
import {EXTERNAL_PROFILE} from "../../shared/contracts";
import type {AgentRuntimeService} from "../../shared/contracts";
import {CLIENT_NAME_PATTERN, EXTERNAL_SESSION_PREFIX, SESSION_ID_PATTERN} from "../../shared/external";
import type {AgentTools} from "../tools";

/** `session-busy` 时重读会话头的退避（毫秒）；5 次后仍忙就原样交回。 */
export const OPEN_BACKOFF_MS: readonly number[] = [50, 100, 200, 400, 800];

export interface ProjectInfo {
    readonly id: string;
    readonly name: string;
    readonly path: string;
}

export type HeaderResult = {readonly ok: true; readonly header: SessionHeader} | {readonly ok: false; readonly code: "not-external-session"};

export type OpenResult =
    | {readonly ok: true; readonly session: string; readonly project: ProjectInfo | null; readonly created: boolean}
    | {readonly ok: false; readonly code: "not-external-session" | "invalid-client" | "project-not-found" | "session-busy" | "session-incomplete" | "agent-stopping"; readonly detail?: unknown};

export interface OpenInput {
    readonly client: {readonly name: string; readonly version?: string};
    readonly cwd: string | null;
    readonly project: string | null;
    readonly session: string | null;
    /** 外部对话 id：每场有自己的外部会话，记住的批准因此只对这一场有效。 */
    readonly chat?: string;
    /** 工具按谁的归属改写单数地址（Bot 的外部对话能用 `bot://`）。会话头的归属仍是 `nbook.agent`，核对句柄靠它。 */
    readonly owner?: SessionOwner;
}

/** 一次调用持有的会话：会话头（只读缓存）、会话上下文与按工具缓存的包装。 */
export interface SessionLease {
    readonly session: string;
    readonly header: SessionHeader;
    /** 交给工具的会话上下文：`project`、`owner` 取自会话头。 */
    readonly context: ToolSessionContext;
    /** 这个会话里这个工具的包装；同一会话的并发调用共用。 */
    wrapper(toolId: string): ToolImplementation;
    release(): void;
}

interface Entry {
    holds: number;
    readonly header: Promise<HeaderResult>;
    readonly wrappers: Map<string, ToolImplementation>;
}

export interface ExternalSessionsOptions {
    readonly service: Pick<AgentRuntimeService, "create" | "header">;
    readonly tools: AgentTools;
    readonly clock: RuntimeClock;
    readonly projects: ProjectsService | null;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 会话 id 的形状：合规字符集且以 `external-` 开头。只看字符串，不读会话头。 */
export function isExternalSessionId(session: string): boolean {
    return SESSION_ID_PATTERN.test(session) && session.startsWith(EXTERNAL_SESSION_PREFIX);
}

const stopping = (error: unknown): boolean => typeof error === "object" && error !== null && (error as {code?: unknown}).code === "unavailable";

/** 键 → 会话 id：JSON 数组编码，`a|b`+`c` 与 `a`+`b|c` 不会撞。 */
export function externalSessionId(client: string, kind: "project" | "cwd" | "unbound" | "chat", key: string): string {
    const digest = createHash("sha256").update(JSON.stringify([client, kind, key])).digest("hex").slice(0, 16);
    return `${EXTERNAL_SESSION_PREFIX}${digest}`;
}

/** 工作目录取真实路径；Windows 上不分大小写，转小写（推断，Windows 验收核对）。目录不存在时退回绝对路径。 */
async function normalizedCwd(cwd: string): Promise<string> {
    let path: string;
    try {
        path = await realpath(cwd);
    } catch {
        path = resolvePath(cwd);
    }
    return process.platform === "win32" ? path.toLowerCase() : path;
}

export class ExternalSessions {
    readonly #entries = new Map<string, Entry>();
    /** 进行中的 `open`，按会话 id 单飞。 */
    readonly #opening = new Map<string, Promise<OpenResult>>();
    /** 会话 id 是哈希，查不回客户端名：审批卡要显示它，所以记下每个会话是谁开的。 */
    readonly #clients = new Map<string, string>();
    /** `OpenInput.owner`，按会话 id。每次调用都先 `open`，所以重启后不用从盘上找回。 */
    readonly #owners = new Map<string, SessionOwner>();

    constructor(private readonly options: ExternalSessionsOptions) {}

    /** 不打开、不取锁地读会话头并核对归属：id 合规、以 `external-` 开头、会话存在、`owner` 是 `{nbook.agent, 同一个 id}`。 */
    async externalHeader(session: string): Promise<HeaderResult> {
        if (!isExternalSessionId(session)) return {ok: false, code: "not-external-session"};
        const read = await this.options.service.header(session);
        if (!read.ok) return {ok: false, code: "not-external-session"};
        const owner = read.value.owner;
        if (owner?.plugin !== descriptor.id || owner.id !== session) return {ok: false, code: "not-external-session"};
        return {ok: true, header: read.value};
    }

    /**
     * 持有一个外部会话：第一个持有者读会话头并建缓存项，持有计数归零时丢掉会话头并立即释放这个会话的全部包装（提供方撤回时
     * 包装自己走撤回与 5 秒宽限）。服务停止时读会话头抛错，与 `open` 一样映射成 `agent-stopping`，别的错原样抛出。
     */
    async lease(session: string): Promise<{readonly ok: true; readonly lease: SessionLease} | {readonly ok: false; readonly code: "not-external-session" | "agent-stopping"}> {
        if (!isExternalSessionId(session)) return {ok: false, code: "not-external-session"};
        let entry = this.#entries.get(session);
        if (entry === undefined) {
            entry = {holds: 0, header: this.externalHeader(session), wrappers: new Map()};
            this.#entries.set(session, entry);
        }
        const held = entry;
        held.holds += 1;
        let released = false;
        const release = (): void => {
            if (released) return;
            released = true;
            held.holds -= 1;
            if (held.holds > 0) return;
            if (this.#entries.get(session) === held) this.#entries.delete(session);
            for (const wrapper of held.wrappers.values()) {
                void Promise.resolve(wrapper.dispose?.()).catch((error: unknown) => {
                    this.options.report("external-dispose-failed", `disposing an external tool wrapper threw: ${error instanceof Error ? error.message : String(error)}`, {session});
                });
            }
            held.wrappers.clear();
        };
        let header: HeaderResult;
        try {
            header = await held.header;
        } catch (error) {
            release();
            if (stopping(error)) return {ok: false, code: "agent-stopping"};
            throw error;
        }
        if (!header.ok) {
            release();
            return header;
        }
        const {project} = header.header;
        const owner = this.#owners.get(session) ?? header.header.owner;
        const context: ToolSessionContext = {sessionId: session, profile: EXTERNAL_PROFILE, ...(project === undefined ? {} : {project}), ...(owner === undefined ? {} : {owner})};
        const wrapper = (toolId: string): ToolImplementation => {
            let found = held.wrappers.get(toolId);
            if (found === undefined) {
                found = this.options.tools.create(toolId, context);
                held.wrappers.set(toolId, found);
            }
            return found;
        };
        return {ok: true, lease: {session, header: header.header, context, wrapper, release}};
    }

    /**
     * 作品的 id、短名或目录路径（含作品里的子目录）→ 登记的作品；没有项目服务、登记表读不出或查不到为 null。找法是 `findProject`，
     * 与作品管理工具的 `project` 参数同一个（runtime.projects 输出 25）。
     */
    async project(reference: string): Promise<ProjectInfo | null> {
        const projects = this.options.projects;
        if (projects === null) return null;
        const listed = await projects.list();
        if (!listed.ok) return null;
        const found = await findProject(listed.value, reference);
        return found === null ? null : {id: found.id, name: found.name, path: found.path};
    }

    /** 这个会话是哪个客户端的；本次运行里没有 `open` 过（拿着旧句柄直接调用）时为 null。 */
    clientOf(session: string): string | null {
        return this.#clients.get(session) ?? null;
    }

    /** 这个会话里的工具按谁的归属改写地址；没有另给归属时为 null。 */
    ownerOf(session: string): SessionOwner | null {
        return this.#owners.get(session) ?? null;
    }

    async open(input: OpenInput): Promise<OpenResult> {
        if (!CLIENT_NAME_PATTERN.test(input.client.name)) return {ok: false, code: "invalid-client"};
        const opened = await this.#open(input);
        // 拿着句柄来的只补空缺：会话是按别的名字建的时候，不让后来的改掉它。
        if (opened.ok && (input.session === null || !this.#clients.has(opened.session))) this.#clients.set(opened.session, input.client.name);
        if (opened.ok && input.owner !== undefined) this.#owners.set(opened.session, input.owner);
        return opened;
    }

    async #open(input: OpenInput): Promise<OpenResult> {
        if (input.session !== null) {
            const header = await this.#guard(() => this.externalHeader(input.session!));
            if (!header.ok) return header;
            const project = header.header.project === undefined ? null : await this.project(header.header.project);
            return {ok: true, session: input.session, project, created: false};
        }
        let project: ProjectInfo | null = null;
        let id: string;
        if (input.project !== null) {
            project = await this.project(input.project);
            if (project === null) return {ok: false, code: "project-not-found"};
            id = externalSessionId(input.client.name, "project", project.id);
        } else if (input.cwd !== null) {
            id = externalSessionId(input.client.name, "cwd", await normalizedCwd(input.cwd));
        } else {
            id = externalSessionId(input.client.name, "unbound", "");
        }
        if (input.chat !== undefined) id = externalSessionId(input.client.name, "chat", input.chat);
        const running = this.#opening.get(id);
        // 合进别人正在开的会话：会话是那一次建的，这一次只算复用。
        if (running !== undefined) return running.then((result) => result.ok ? {...result, created: false} : result);
        const started = this.#ensure(id, project, input.client.name).finally(() => {
            if (this.#opening.get(id) === started) this.#opening.delete(id);
        });
        this.#opening.set(id, started);
        return started;
    }

    async #guard<T>(run: () => Promise<T>): Promise<T | {readonly ok: false; readonly code: "agent-stopping"}> {
        try {
            return await run();
        } catch (error) {
            if (stopping(error)) return {ok: false, code: "agent-stopping"};
            throw error;
        }
    }

    async #ensure(id: string, project: ProjectInfo | null, client: string): Promise<OpenResult> {
        for (let attempt = 0; ; attempt += 1) {
            const created = await this.#guard(() => this.options.service.create({profile: EXTERNAL_PROFILE, id, initial: {client}, owner: {plugin: descriptor.id, id}, ...(project === null ? {} : {project: project.id})}));
            if (created.ok) return {ok: true, session: id, project, created: true};
            if (created.code === "agent-stopping") return {ok: false, code: "agent-stopping"};
            if (created.code === "session-exists") return this.#reuse(id, project);
            if (created.code === "session-busy" && attempt < OPEN_BACKOFF_MS.length) {
                // 别人正在建同一个目录：等它写下日志再读会话头，读到完整的就复用。
                await this.#sleep(OPEN_BACKOFF_MS[attempt]!);
                const header = await this.#guard(() => this.externalHeader(id));
                if (header.ok) return {ok: true, session: id, project, created: false};
                if (header.code === "agent-stopping") return header;
                continue;
            }
            if (created.code === "session-busy" || created.code === "session-incomplete") return {ok: false, code: created.code, ...(created.detail === undefined ? {} : {detail: created.detail})};
            // 其余的码（Profile 不可用、会话头不合规等）不是调用方能处理的：交给远程层成 provider-error。
            throw new Error(`creating external session ${id} failed: ${created.code}`);
        }
    }

    async #reuse(id: string, project: ProjectInfo | null): Promise<OpenResult> {
        const header = await this.#guard(() => this.externalHeader(id));
        if (!header.ok) return header;
        // 会话头里的作品才算数：同 id 的会话不会是另一个作品（键里有作品 id），不一致说明有人手造了目录。
        if (header.header.project !== project?.id) return {ok: false, code: "not-external-session"};
        return {ok: true, session: id, project, created: false};
    }

    #sleep(ms: number): Promise<void> {
        return new Promise((resolve) => void this.options.clock.schedule(resolve, ms));
    }
}
