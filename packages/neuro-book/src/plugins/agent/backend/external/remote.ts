/**
 * `nbook.agent/external` 的服务端实现：把合同的五个方法接到外部会话（`sessions.ts`）与外部调用（`call.ts`）上。
 * 方法体只做翻译：会话归属、开关、调用号与工具名的判断都在下层，这里不重复。
 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import type {OwnerRoots} from "../../shared/owner-roots";
import {agentExternalContract} from "../../shared/external";
import type {ProjectNames} from "../project-names";
import {sessionResources} from "../resources";
import {WORK, WRITING} from "../builtin/profiles/main";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import type {ExternalCalls} from "./call";
import type {ExternalSessions, ProjectInfo, SessionLease} from "./sessions";
import {headBytes} from "./text";

export interface ExternalRemoteOptions {
    readonly sessions: ExternalSessions;
    readonly calls: ExternalCalls;
    readonly files: WorkspaceFiles;
    readonly ownerRoots: OwnerRoots;
    readonly projectNames: ProjectNames;
    /** 提供方此刻已激活、实现给了按参数求等级的函数（目录里的 `varies`）。 */
    readonly hasEffectFunction: (toolId: string) => boolean;
    /** 激活提供方：目录要知道哪些工具的等级随参数变。失败不影响列出。 */
    readonly activate: (toolId: string) => Promise<unknown>;
}

/** 规则文件读多少字节（与对话开场同一个上限）。 */
const RULES_LIMIT_BYTES = 32 * 1024;
const RULE_ADDRESSES = ["user://AGENTS.md", "project://AGENTS.md"] as const;

/** 持有会话、跑完 `run`、释放；不属于外部会话或服务正在停止时交给 `deny`（带码）。 */
async function withSession<T, F>(sessions: ExternalSessions, session: string, run: (lease: SessionLease) => Promise<T>, deny: (code: "not-external-session" | "agent-stopping") => F): Promise<T | F> {
    const held = await sessions.lease(session);
    if (!held.ok) return deny(held.code);
    try {
        return await run(held.lease);
    } finally {
        held.lease.release();
    }
}

async function projectOf(sessions: ExternalSessions, lease: SessionLease): Promise<ProjectInfo | null> {
    return lease.header.project === undefined ? null : sessions.project(lease.header.project);
}

export function externalRemote(options: ExternalRemoteOptions): RemoteImplementation<typeof agentExternalContract> {
    const {sessions, calls} = options;
    return {
        methods: {
            open: async (input, context) => {
                const opened = await sessions.open(input);
                if (!opened.ok) return context.fail(opened.code);
                return context.ok({session: opened.session, project: opened.project, created: opened.created});
            },
            tools: (input, context) => withSession(sessions, input.session, async () => {
                const items = [];
                for (const tool of calls.openTools()) {
                    await options.activate(tool.id).catch(() => undefined);
                    const {declaration} = tool;
                    items.push({
                        id: tool.id,
                        name: tool.names[0]!,
                        plugin: tool.plugin,
                        description: declaration.description,
                        parameters: declaration.parameters,
                        ...(declaration.returns === undefined ? {} : {returns: declaration.returns}),
                        effect: options.hasEffectFunction(tool.id) ? "varies" as const : declaration.effect,
                        ...(declaration.group === undefined ? {} : {group: declaration.group}),
                        book: declaration.book === true,
                    });
                }
                return context.ok({items});
            }, (code) => context.fail(code)),
            call: async (input, context) => {
                const outcome = await calls.call(input, context.signal);
                if (!outcome.ok) return context.fail(outcome.code);
                return context.ok(outcome.value);
            },
            context: (input, context) => withSession(sessions, input.session, async (lease) => {
                const resources = sessionResources(options.files, lease.context, null, options.ownerRoots, options.projectNames);
                const rules = [];
                for (const address of RULE_ADDRESSES) {
                    if (address.startsWith("project://") && lease.context.project === undefined) continue;
                    const located = await resources.readPath(address, {signal: context.signal});
                    if (!located.ok || located.value.kind !== "file") {
                        rules.push({address, path: null, exists: false});
                        continue;
                    }
                    const read = await resources.read(address, {signal: context.signal});
                    const text = read.ok ? new TextDecoder().decode(headBytes(read.value.bytes, RULES_LIMIT_BYTES)) : undefined;
                    rules.push({address, path: located.value.path, exists: true, ...(text === undefined ? {} : {text})});
                }
                return context.ok({project: await projectOf(sessions, lease), rules, guide: {work: WORK, writing: WRITING}});
            }, (code) => context.fail(code)),
            resolve: (input, context) => withSession(sessions, input.session, async (lease) => {
                const resources = sessionResources(options.files, lease.context, null, options.ownerRoots, options.projectNames);
                const located = await resources.readPath(input.address, {signal: context.signal});
                if (located.ok) return context.ok({path: located.value.path});
                if (located.code === "invalid-address" || located.code === "no-project") return context.fail(located.code);
                return located.code === "not-found" ? context.fail("not-found") : context.fail("address-denied");
            }, (code) => context.fail(code)),
        },
    };
}
