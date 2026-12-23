/**
 * `nbook.agent/external` 的服务端实现：把合同的五个方法接到外部会话（`sessions.ts`）与外部调用（`call.ts`）上。
 * 方法体只做翻译：会话归属、开关、调用号与工具名的判断都在下层，这里不重复。
 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import type {OwnerRoots} from "../../shared/owner-roots";
import {agentExternalContract} from "../../shared/external";
import type {ProjectNames} from "../project-names";
import {sessionResources} from "../resources";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import type {ExternalAgent} from "./agent";
import type {ExternalCalls} from "./call";
import type {ExternalSessions, ProjectInfo, SessionLease} from "./sessions";

export interface ExternalRemoteOptions {
    readonly sessions: ExternalSessions;
    readonly calls: ExternalCalls;
    readonly agent: ExternalAgent;
    readonly files: WorkspaceFiles;
    readonly ownerRoots: OwnerRoots;
    readonly projectNames: ProjectNames;
}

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
    const {sessions, calls, agent} = options;
    return {
        methods: {
            open: async (input, context) => {
                const opened = await sessions.open(input);
                if (!opened.ok) return context.fail(opened.code);
                return context.ok({session: opened.session, project: opened.project, created: opened.created});
            },
            tools: (input, context) => withSession(sessions, input.session, async (lease) => {
                const items = await agent.tools(lease.context.project ?? null);
                return context.ok({items: items.map((item) => ({...item, parameters: {...item.parameters}, ...(item.returns === undefined ? {} : {returns: {...item.returns}})}))} as never);
            }, (code) => context.fail(code)),
            call: async (input, context) => {
                const outcome = await calls.call(input, {signal: context.signal});
                if (!outcome.ok) return context.fail(outcome.code);
                const {images, ...value} = outcome.value;
                // 图片放不进一条消息：命令行的调用方有文件系统，自己打开。
                return context.ok(images === undefined ? value : {...value, text: `${value.text}\n\n[${String(images.length)} image(s) are not included here. Use \`nbook path <address>\` to get the local file path and open it yourself.]`});
            },
            context: (input, context) => withSession(sessions, input.session, async (lease) => {
                const {project, rules, guide} = await agent.guideIn(lease.context, await projectOf(sessions, lease), context.signal);
                return context.ok({project, rules: [...rules], guide});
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
