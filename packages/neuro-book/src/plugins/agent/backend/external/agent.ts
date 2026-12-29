/**
 * 外部 Agent 看得到的东西（docs/specs/agent/external.md 输出 4、14）：工具清单、规则文件与指引；以及同进程的入口用的
 * `externalAgentKey`。远程合同的实现（`remote.ts`）取同一份清单与指引。
 */

import type {SessionOwner, ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import {EXTERNAL_PROFILE} from "../../shared/contracts";
import type {ExternalAgentService, ExternalCallResult, ExternalGuide, ExternalProject, ExternalToolItem} from "../../shared/contracts";
import {BOT_OWNER_PLUGIN} from "../../shared/external-chats";
import type {OwnerRoots} from "../../shared/owner-roots";
import {WORK, WRITING} from "../builtin/profiles/main";
import type {ProjectNames} from "../project-names";
import {sessionResources} from "../resources";
import type {AgentTools} from "../tools";
import type {ExternalChats} from "../external-chats/chats";
import type {CallOutcome, ExternalCalls} from "./call";
import type {ExternalSessions} from "./sessions";
import {headBytes} from "./text";

/** 规则文件读多少字节（与对话开场同一个上限）。 */
const RULES_LIMIT_BYTES = 32 * 1024;
const RULE_ADDRESSES = ["user://AGENTS.md", "project://AGENTS.md"] as const;

export interface ExternalAgentOptions {
    readonly sessions: ExternalSessions;
    readonly calls: ExternalCalls;
    readonly tools: Pick<AgentTools, "current" | "declarationFor" | "hasEffectFunction">;
    readonly files: WorkspaceFiles;
    readonly ownerRoots: OwnerRoots;
    readonly projectNames: ProjectNames;
    /** 外部对话：认凭据，并把它们的调用与审批结局记进各自的记录。 */
    readonly chats: Pick<ExternalChats, "credential" | "botOf" | "called" | "answered" | "approvalEnded">;
    /** Bot 的外部对话写完文件后交给归属插件：它提醒别的聊天，交回要接在结果后面的提示。 */
    readonly attach?: (owner: SessionOwner, session: string) => void;
    readonly wrote?: (owner: SessionOwner, session: string, details: unknown) => Promise<string | null>;
}

/** 连接层的失败换成一次失败的结果：同进程的入口只有“结果”一种出口。 */
const REFUSED: Readonly<Record<Extract<CallOutcome, {ok: false}>["code"], string>> = {
    "external-disabled": "The user turned off external Agent access in the NeuroBook settings. Ask the user to allow it; do not work around it.",
    "not-external-tool": "There is no such tool, or it is not open to external agents.",
    "not-external-session": "The external session is not usable.",
    "agent-stopping": "NeuroBook is stopping. The tool was not run; try again after it is running again.",
    "call-cancelled": "The call was cancelled before the tool ran.",
    "invalid-call-id": "The call id is not valid.",
};

const OPEN_FAILED = {
    "invalid-client": "The client name must be 1 to 64 characters without control characters.",
    "project-not-found": "There is no such project in NeuroBook. Call project_list to see the registered projects.",
    "session-busy": "The external session is being created elsewhere; try again later.",
    "session-incomplete": "The record of the external session is incomplete. Ask the user to check the NeuroBook diagnostics.",
    "agent-stopping": REFUSED["agent-stopping"],
    "not-external-session": REFUSED["not-external-session"],
} as const;

type CallInput = Parameters<ExternalAgentService["call"]>[0];
type CallOptions = Parameters<ExternalAgentService["call"]>[1];

export class ExternalAgent implements ExternalAgentService {
    constructor(private readonly options: ExternalAgentOptions) {}

    project(reference: string): Promise<ExternalProject | null> {
        return this.options.sessions.project(reference);
    }

    async tools(project: string | null): Promise<readonly ExternalToolItem[]> {
        const items: ExternalToolItem[] = [];
        for (const tool of this.options.calls.openTools()) {
            // 等级随不随参数变要提供方激活了才知道；激活失败不影响列出。
            await this.options.tools.current(tool.id).catch(() => null);
            const {declaration} = tool;
            const shown = this.options.tools.declarationFor(tool.id, project === null ? {} : {project});
            if (shown === undefined) continue;
            items.push({
                id: tool.id,
                name: tool.names[0]!,
                plugin: tool.plugin,
                description: shown.description,
                parameters: shown.parameters as Readonly<Record<string, unknown>>,
                ...(declaration.returns === undefined ? {} : {returns: declaration.returns}),
                effect: this.options.tools.hasEffectFunction(tool.id) ? "varies" : declaration.effect,
                ...(declaration.group === undefined ? {} : {group: declaration.group}),
                book: declaration.book === true,
            });
        }
        return items;
    }

    /** 不建会话：只读规则文件用得到的是作品，`external-guide` 只是上下文必填的会话 id。 */
    guide(project: ExternalProject | null, signal: AbortSignal): Promise<ExternalGuide> {
        return this.guideIn({sessionId: "external-guide", profile: EXTERNAL_PROFILE, ...(project === null ? {} : {project: project.id})}, project, signal);
    }

    async guideIn(context: ToolSessionContext, project: ExternalProject | null, signal: AbortSignal): Promise<ExternalGuide> {
        const resources = sessionResources(this.options.files, context, null, this.options.ownerRoots, this.options.projectNames);
        const rules = [];
        for (const address of RULE_ADDRESSES) {
            if (address.startsWith("project://") && context.project === undefined) continue;
            const located = await resources.readPath(address, {signal});
            if (!located.ok || located.value.kind !== "file") {
                rules.push({address, path: null, exists: false});
                continue;
            }
            const read = await resources.read(address, {signal});
            const text = read.ok ? new TextDecoder().decode(headBytes(read.value.bytes, RULES_LIMIT_BYTES)) : undefined;
            rules.push({address, path: located.value.path, exists: true, ...(text === undefined ? {} : {text})});
        }
        return {project, rules, guide: {work: WORK, writing: WRITING}};
    }

    chat(credential: string): ReturnType<ExternalAgentService["chat"]> {
        return this.options.chats.credential(credential);
    }

    async call(input: CallInput, options: CallOptions): Promise<ExternalCallResult> {
        const {chat} = input;
        if (chat === undefined) return this.#call(input, options);
        const {chats} = this.options;
        const resolvedItem = chats.called(chat.id, chat.item, input.tool, input.args);
        const resolvedChat = resolvedItem === chat.item ? chat : {...chat, item: resolvedItem};
        const result = await this.#call({...input, chat: resolvedChat}, {...options, onApprovalEnded: (tool, end) => chats.approvalEnded(chat.id, resolvedItem, tool, end.kind, end.kind === "denied" ? end.note : undefined)});
        await chats.answered(chat.id, resolvedItem, result);
        return result;
    }

    async #call(input: CallInput, options: Parameters<ExternalCalls["call"]>[1]): Promise<ExternalCallResult> {
        const refused = (code: string, text: string): ExternalCallResult => ({status: "error", code, text});
        const botId = input.chat === undefined ? null : this.options.chats.botOf(input.chat.id);
        const owner: SessionOwner | null = botId === null ? null : {plugin: BOT_OWNER_PLUGIN, id: botId};
        const opened = await this.options.sessions.open({client: {name: input.client}, cwd: null, project: input.project, session: null, ...(input.chat === undefined ? {} : {chat: input.chat.id}), ...(owner === null ? {} : {owner})});
        if (!opened.ok) return refused(opened.code, OPEN_FAILED[opened.code]);
        if (owner !== null) this.options.attach?.(owner, opened.session);
        const outcome = await this.options.calls.call({session: opened.session, callId: crypto.randomUUID(), tool: input.tool, args: input.args, ...(input.chat === undefined ? {} : {chat: input.chat})}, options);
        if (!outcome.ok) return refused(outcome.code, REFUSED[outcome.code]);
        const {effect: _effect, ...result} = outcome.value;
        if (owner === null || result.status !== "ok" || this.options.wrote === undefined) return result;
        const notice = await this.options.wrote(owner, opened.session, result.details);
        return notice === null ? result : {...result, text: result.text + notice};
    }
}
