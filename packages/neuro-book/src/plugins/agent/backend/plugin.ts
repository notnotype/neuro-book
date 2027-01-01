/**
 * `nbook.agent` 的服务端入口：依赖、接收、激活与停止。装配在 `agent.ts`。
 *
 * 停止从 `context.signal` 开始：平台在停止时先撤回交给本入口接收者的贡献、再跑 `onStop`，而撤回会让打开着的会话
 * 重新装配、工具撤回还要等执行中的调用。所以信号一触发就关门、把会话按 `interrupted` 关掉（sessions.md 输出 14），
 * 之后的撤回落在已关的会话上什么也不做；`onStop` 等这次关闭完成。
 */

import {createHash} from "node:crypto";
import {lstat, mkdir, realpath} from "node:fs/promises";
import {join} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import type {PluginDefinition, TriggerActivationResult} from "@notnotype/nb-runtime/plugins";

import {createDialects} from "@notnotype/nb-harness/kit/commands";
import {createJsonlStore} from "@notnotype/nb-harness/kernel";
import type {ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import {traceModelPort} from "@notnotype/nb-harness/kit/requests";
import {sessionMetaExtension} from "@notnotype/nb-harness/kit/sessions";
import {SessionEditStores} from "@notnotype/nb-harness/kit/tools";

import {SCHEMES_POINT, workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {tasksKey} from "nbook/plugins/tasks/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {clockKey, runningWorkKey, serverAddressKey, serverStoppingKey, stateRootKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";
import {mcpUrl, TOOL_TIMEOUT_SECONDS} from "nbook/plugins/mcp-server/shared/contracts";
import {pluginPackagesKey} from "nbook/plugin-platform/backend/packages";
import {stickersServiceKey} from "nbook/plugins/stickers/shared/contracts";
import type {StickerPackEntry} from "nbook/plugins/stickers/shared/contracts";

import {descriptor} from "../plugin";
import {agentKey, EXTERNAL_PROFILE, externalAgentKey, MAIN_PROFILE, requestTraceKey, RULES_EXTENSION} from "../shared/contracts";
import {agentExternalContract} from "../shared/external";
import {externalApprovalsContract} from "../shared/external-approvals";
import {BOT_OWNER_PLUGIN, externalChatsContract} from "../shared/external-chats";
import type {ExternalRuntime} from "../shared/external-chats";
import {modelSwitchContract} from "../shared/model-switch";
import {agentSessionsContract} from "../shared/remote";
import {agentRequestsContract} from "../shared/requests";
import {profileAgents} from "../shared/profile-agents";
import {createRulesWriter} from "../shared/permission-rules";
import {agentSettings} from "../shared/settings";
import {ownerRootsPoint, validOwnerRoots} from "../shared/owner-roots";
import {AGENT_COMPACTION_PREFIX, AGENT_PROFILE_PREFIX, AGENT_SESSION_PREFIX, AGENT_TOOL_PREFIX, COMPACTION_METHODS_POINT, compactionMethodsPoint, evalObjectsPoint, EXTENSIONS_POINT, extensionsPoint, PROFILES_POINT, profilesPoint, SKILLS_POINT, skillsPoint, TOOLS_POINT, toolsPoint} from "../shared/points";

import {agentFacade, createAgentRuntime, revokeAgentFacade} from "./agent";
import {createAttachmentRoutes, sessionDirectoryExists} from "./attachments";
import {BUILTIN_TOOL_CONTRIBUTIONS, builtinTools} from "./builtin";
import {writeEvalDocs} from "./eval/objects";
import {EVAL_STATE_EXTENSION, EVAL_TOOL, evalDeclaration, evalStateExtension, evalTool, kernelEntry} from "./eval/tool";
import {BUILTIN_COMPACTION_CONTRIBUTIONS, builtinCompactionMethods} from "./compaction";
import {approvalPreview} from "./builtin/preview";
import {shellAutoBackground, shellBackground} from "./builtin/shell-background";
import {BUILTIN_PROFILE_CONTRIBUTIONS, builtinProfiles} from "./builtin/profiles";
import {MODES_CONTRIBUTIONS, modesImplementations} from "./permissions/modes";
import {GUARD_CONTRIBUTIONS, runGuards} from "./guards";
import {JOB_TOOL_CONTRIBUTIONS, jobTools} from "./jobs/tools";
import {ProfileShapes, SUBAGENTS_EXTENSION, subagentsPrompt} from "./subagents/prompt";
import {SUBAGENT_TOOL_CONTRIBUTIONS, subagentTools} from "./subagents/tools";
import {extensionReceiver} from "./extensions";
import {locateDocsRoot} from "./docs-root";
import {locateBuiltinSkills} from "./skills/builtin-root";
import {SkillCatalog, sourceRoot} from "./skills/catalog";
import {SKILLS_EXTENSION, skillsExtension} from "./skills/extension";
import {restoreSkills} from "./skills/restore";
import {STICKERS_EXTENSION, stickersExtension} from "./stickers/extension";
import {openFolder} from "./skills/folder";
import {SkillInstaller} from "./skills/install";
import {pluginSkillRoots} from "./skills/plugin-roots";
import {profileAllowlist} from "../shared/profile-allowlist";
import {ExternalAgent} from "./external/agent";
import {ExternalApprovals} from "./external/approvals";
import {externalApprovalsRemote} from "./external/approvals-remote";
import {ExternalCalls} from "./external/call";
import {externalRemote} from "./external/remote";
import {ExternalSessions} from "./external/sessions";
import {ExternalChats} from "./external-chats/chats";
import {createExternalChatMediaRoutes} from "./external-chats/media";
import {externalChatsRemote, modelSwitchRemote} from "./external-chats/remote";
import {ModelSwitcher} from "./external-chats/switch";
import {agentRemote, PreviewTokens} from "./remote";
import type {AgentRemoteOptions} from "./remote";
import {requestsRemote} from "./requests";
import {chatsRunningWork} from "./running-work";
import {filesFor} from "./resources";
import {AGENT_SCHEMES, agentSchemes} from "./schemes";
import {SESSION_META_CONTRIBUTION, SESSION_META_EXTENSION} from "./session-meta";
import {RULES_CONTRIBUTION, rulesOpening} from "./builtin/profiles/rules";
import {SESSION_META_TAG} from "./builtin/profiles/session-title";
import {prepareTempContainer, sweepTemps} from "./temps";

const allActivated = (result: TriggerActivationResult): boolean => result.status === "triggered" && result.results.every((item) => item.status === "activated");

export const agentBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    activationEventPrefixes: [AGENT_SESSION_PREFIX, AGENT_TOOL_PREFIX, AGENT_PROFILE_PREFIX, AGENT_COMPACTION_PREFIX],
    contributionPoints: [extensionsPoint, toolsPoint, profilesPoint, compactionMethodsPoint, skillsPoint, evalObjectsPoint, ownerRootsPoint],
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: stateRootKey}, {key: clockKey}, {key: workspaceFilesKey}, {key: modelsKey, required: false}, {key: tasksKey, required: false}, {key: runningWorkKey, required: false}, {key: serverStoppingKey, required: false}, {key: serverAddressKey, required: false}, {key: pluginPackagesKey, required: false}, {key: stickersServiceKey, required: false}, {key: projectsKey, required: false}],
        provides: [agentKey, externalAgentKey, requestTraceKey],
        remoteProvides: [agentSessionsContract, agentExternalContract, externalApprovalsContract, externalChatsContract, modelSwitchContract, agentRequestsContract],
        receives: [EXTENSIONS_POINT, TOOLS_POINT, PROFILES_POINT, COMPACTION_METHODS_POINT, SKILLS_POINT],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}, ...AGENT_SCHEMES.map((id) => ({capability: SCHEMES_POINT, id, declaration: {}})), ...BUILTIN_TOOL_CONTRIBUTIONS, ...JOB_TOOL_CONTRIBUTIONS, ...SUBAGENT_TOOL_CONTRIBUTIONS, ...BUILTIN_COMPACTION_CONTRIBUTIONS, ...BUILTIN_PROFILE_CONTRIBUTIONS, ...GUARD_CONTRIBUTIONS, ...MODES_CONTRIBUTIONS, RULES_CONTRIBUTION, SESSION_META_CONTRIBUTION, {capability: TOOLS_POINT, id: EVAL_TOOL, declaration: evalDeclaration}, {capability: EXTENSIONS_POINT, id: EVAL_STATE_EXTENSION, declaration: {}}, {capability: EXTENSIONS_POINT, id: SUBAGENTS_EXTENSION, declaration: {}}, {capability: EXTENSIONS_POINT, id: SKILLS_EXTENSION, declaration: {}}, {capability: EXTENSIONS_POINT, id: STICKERS_EXTENSION, declaration: {}}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const report = (code: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                diagnostics.record({level: "warn", event: `agent.${code}`, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
            };
            const models = await context.services.resolve(modelsKey);
            const tasks = await context.services.resolve(tasksKey);
            const pluginPackages = await context.services.resolve(pluginPackagesKey);
            const projects = await context.services.resolve(projectsKey);
            const editStores = new SessionEditStores();
            const dialects = createDialects();
            // 用户的 Skill 在 `user://skills/`；内置的随应用分发（`builtin-skills/`）；插件的随 `agent.skills` 贡献由接收者增删（skills.md 的来源）。
            // 目录按“在装”算状态，初始化又要从目录取 Skill：两者互相引用，安装器在目录打开之后接上。
            let skillInstaller: SkillInstaller | null = null;
            const userSkills = join(context.services.require(stateRootKey).path, "user", "skills");
            const skillCatalog = await SkillCatalog.open({
                roots: [sourceRoot("user", userSkills, true), sourceRoot("builtin", locateBuiltinSkills(), false)],
                clock: context.services.require(clockKey),
                report,
                installing: (id) => skillInstaller?.installing(id) ?? false,
            });
            const installer = new SkillInstaller({
                item: (id) => skillCatalog.item(id),
                refresh: (id) => skillCatalog.refresh(id),
                locksRoot: join(context.services.require(stateRootKey).path, "agent", "skills", "locks"),
                bun: process.execPath,
                clock: context.services.require(clockKey),
                // 没装 `nbook.tasks` 时安装照样能用，只是关掉确认框后看不到进度（skills.md 输出 29）。
                ...(tasks.status === "resolved" ? {tasks: tasks.instance} : {}),
            });
            skillInstaller = installer;
            // 归属插件的单数地址与自有根（resources.md 输出 22）：声明在进程生命期内不变，挑一次、诊断只在这里写一次；会话的工具、
            // 内核资源接口、审批钩子、预览与 eval 都用这一份。
            const ownerRoots = validOwnerRoots(context.declarations, report);
            const runtime = await createAgentRuntime({
                stateRoot: context.services.require(stateRootKey).path,
                settings: context.services.require(settingsKey),
                dialects,
                models: models.status === "resolved" ? models.instance : null,
                files: context.services.require(workspaceFilesKey),
                clock: context.services.require(clockKey),
                declarations: context.declarations,
                ownerRoots,
                projects: projects.status === "resolved" ? projects.instance : null,
                editStores,
                trigger: async (event) => allActivated(await context.activation.trigger(event, {signal: context.signal})),
                restoreMore: (args, previous) => restoreSkills({catalog: skillCatalog, report}, args, previous),
                report,
            });
            const attachmentRoutes = createAttachmentRoutes({
                files: context.services.require(workspaceFilesKey),
                hasSession: sessionDirectoryExists(runtime.sessionsRoot),
            });
            const clock = context.services.require(clockKey);
            // eval 的内核跟着这一次激活：会话关闭不结束内核（eval.md 输出 11），停止时会话都关完之后再全部结束。
            const evalTools = evalTool({entry: kernelEntry(), clock, toolsOf: (context) => runtime.codeTools(context), notices: runtime.evalNotices, report, ownerRoots});
            const previews = new PreviewTokens(clock);
            const previewApproval: AgentRemoteOptions["previewApproval"] = (session, tool, args, signal) => approvalPreview(tool, args, filesFor(context.services.require(workspaceFilesKey), ownerRoots, runtime.projectNames)(session, tool), editStores, session.sessionId, signal);
            const stateRoot = context.services.require(stateRootKey).path;
            const profilesRoot = join(stateRoot, "agent", "profiles");
            await mkdir(profilesRoot, {recursive: true});
            const tempContainer = await prepareTempContainer(stateRoot, (message) => report("temps-unavailable", message));
            // 注册方案之前清：这时新进程里没有工具在用这些临时目录（resources.md 输出 7）。只删能确定的：索引说已归档的，或会话
            // 目录已经不在的。索引读不了的会话不在列表里，但目录还在，按活会话保留。
            if (tempContainer !== null) {
                const archived = new Set((await runtime.listSessions()).filter((session) => session.archived).map((session) => session.id));
                await sweepTemps(tempContainer, async (session) => !archived.has(session) && (await lstat(join(runtime.sessionsRoot, session)).then(() => true, () => false)), (message) => report("temps-sweep", message));
            }
            const allowedSkills = (profile: string): ReadonlySet<string> => new Set(profileAllowlist(
                runtime.service.profiles().find((entry) => entry.key === profile)?.skills,
                context.services.require(settingsKey).get(agentSettings.settings.profileSettings)[profile]?.skills,
                skillCatalog.list().map((entry) => entry.id),
            ));
            // 表情包白名单（stickers.md 的“白名单”）：没装 `nbook.stickers` 时目录为空，槽没有内容。
            const stickerCatalog = await context.services.resolve(stickersServiceKey);
            const stickerPacks = (): readonly StickerPackEntry[] => (stickerCatalog.status === "resolved" ? stickerCatalog.instance.list() : []);
            const allowedStickers = (profile: string): readonly string[] => profileAllowlist(
                runtime.service.profiles().find((entry) => entry.key === profile)?.stickers,
                context.services.require(settingsKey).get(agentSettings.settings.profileSettings)[profile]?.stickers,
                stickerPacks().map((entry) => entry.id),
            );
            // 全局对象的文档（resources.md 输出 16）：声明在进程生命期内不变，激活时生成一次，`docs://eval/` 指到这里。
            const evalDocsContainer = join(stateRoot, "agent", "eval-docs");
            await writeEvalDocs(join(evalDocsContainer, "eval"), runtime.evalDocs());
            const schemes = agentSchemes({
                sessionsRoot: runtime.sessionsRoot,
                evalDocs: {container: evalDocsContainer, names: () => [...runtime.evalObjects.keys()]},
                profilesRoot,
                tempContainer,
                docsRoot: locateDocsRoot(),
                // 不列后台会话（resources.md 的方案表）：每个前台会话有一个标题会话，列出来会占满上限；按 id 仍然读得到。
                listSessions: async () => (await runtime.listSessions()).filter((session) => !session.archived && !session.background),
                // 根的条目只在会话出现、改标题、归档时变（会话不能删）：新建、改标题、归档都经打开着的会话写下日志，每个会话的第一条
                // 日志当作“可能是新会话”通知一次，之后只认改标题与归档，不随每次运行的活动通知；fork 不经会话表打开新会话，另听它。
                onSessionsChanged: (notify) => {
                    const seen = new Set<string>();
                    const stopLog = runtime.sessions.onLog((id, frame) => {
                        const type = frame.event.type;
                        if (seen.has(id) && type !== "titleChanged" && type !== "archived") return;
                        seen.add(id);
                        notify();
                    });
                    const stopFork = runtime.onForked(() => notify());
                    return () => {
                        stopLog();
                        stopFork();
                    };
                },
                onProfilesChanged: (notify) => runtime.profileAdmin.onCatalogChanged(notify),
                report: (code, message) => report(code, message),
                profiles: () => runtime.service.profiles(),
                relations: runtime.relations,
                activity: () => runtime.sessions.activity().filter((item): item is {id: string; state: "running" | "waiting"} => item.state !== "held"),
                skills: {userRoot: join(stateRoot, "user", "skills"), list: () => skillCatalog.list(), item: (id) => skillCatalog.item(id), onChanged: (listener) => skillCatalog.onChanged(listener), allowed: allowedSkills},
                allowedAgents: (profile) => profileAgents(runtime.service.profiles().find((entry) => entry.key === profile)?.agents, context.services.require(settingsKey).get(agentSettings.settings.profileSettings)[profile]?.agents).allowed,
            });
            const settings = context.services.require(settingsKey);
            const shapes = new ProfileShapes((key) => runtime.profiles.resolve(key));
            runtime.profileAdmin.onCatalogChanged(() => shapes.refresh());
            const agentsBinding = (profile: string) => settings.get(agentSettings.settings.profileSettings)[profile]?.agents;
            const subagents = subagentsPrompt({catalog: () => runtime.service.profiles(), binding: agentsBinding}, shapes);
            const subagentToolImplementations = subagentTools({
                table: runtime.sessions,
                service: runtime.service,
                relations: runtime.relations,
                jobs: runtime.jobs,
                children: runtime.children,
                models: runtime.models,
                catalog: () => runtime.service.profiles(),
                binding: agentsBinding,
                resolveProfile: (key) => runtime.profiles.resolve(key),
                depthLimit: () => settings.get(agentSettings.settings.subagentDepth),
                stopping: () => runtime.stopping(),
                report,
                clock: runtime.kernelClock,
            });
            // 后台任务清单的提供方（jobs.md 输出 20）：停止的第一步撤回，之后清单不再读行、不再转来停止；入口停止时门面释放也会撤回。
            // 没装 `nbook.tasks` 时不登记，别的照常。
            const revokeRows = tasks.status === "resolved" ? tasks.instance.provide(runtime.taskRows()) : () => undefined;
            // 外部调用（nbook.agent/external）：会话、调用与诊断。排障诊断是 info 级，`report` 只写 warn。
            const externalSessions = new ExternalSessions({service: runtime.service, tools: runtime.tools, clock, projects: projects.status === "resolved" ? projects.instance : null, report});
            const approvals = new ExternalApprovals(clock, createRulesWriter(settings));
            const fileMutationTools = new Set(["nbook.agent.write", "nbook.agent.edit", "nbook.agent.edit-replace"]);
            const captureFileBaseline = async (session: ToolSessionContext, toolId: string, args: Readonly<Record<string, unknown>>, signal: AbortSignal): Promise<string | null> => {
                if (!fileMutationTools.has(toolId)) return null;
                const path = args["path"];
                if (typeof path !== "string" || path.trim() === "") return null;
                const read = await filesFor(context.services.require(workspaceFilesKey), ownerRoots, runtime.projectNames)(session, toolId).read(path, {signal});
                if (!read.ok) return read.code === "not-found" ? "absent" : null;
                return `sha256:${createHash("sha256").update(read.value.bytes).digest("hex")}`;
            };
            const externalCalls = new ExternalCalls({
                approve: runtime.approve,
                approvals,
                fileBaseline: captureFileBaseline,
                sessions: externalSessions,
                tools: runtime.tools,
                settings,
                files: context.services.require(workspaceFilesKey),
                record: (event, message, data) => diagnostics.record({level: "info", event, message, data, source: {plugin: descriptor.id}}),
                report,
            });
            const address = await context.services.resolve(serverAddressKey);
            const externalChatsRoot = join(stateRoot, "agent", "external-chats");
            const chats = await ExternalChats.open({
                root: externalChatsRoot,
                clock,
                env: process.env,
                executable: () => settings.get(agentSettings.settings.codexPath),
                defaults: () => ({model: settings.get(agentSettings.settings.codexModel) || null, effort: settings.get(agentSettings.settings.codexEffort) || null}),
                antigravityExecutable: () => settings.get(agentSettings.settings.antigravityPath),
                antigravityDefaults: () => ({model: settings.get(agentSettings.settings.antigravityModel) || null, effort: settings.get(agentSettings.settings.antigravityEffort) || null}),
                modelOverrides: (rt) => settings.get(rt === "antigravity" ? agentSettings.settings.antigravityModels : agentSettings.settings.codexModels),
                endpoint: () => {
                    const origin = address.status === "resolved" ? address.instance.origin() : null;
                    return origin === null ? null : mcpUrl(origin);
                },
                toolTimeoutSeconds: TOOL_TIMEOUT_SECONDS,
                projectNames: async () => {
                    const listed = projects.status === "resolved" ? await projects.instance.list() : null;
                    return new Map(listed?.ok === true ? listed.value.map(({id, name}) => [id, name]) : []);
                },
                resolveProject: async (projectId) => {
                    if (projects.status !== "resolved") return {kind: "unregistered"};
                    const resolved = await projects.instance.resolve(projectId);
                    if (!resolved.ok) return {kind: "unavailable", detail: resolved.detail};
                    if (resolved.value === null) return {kind: "unregistered"};
                    const metadata = await projects.instance.readMetadata(projectId);
                    if (!metadata.ok) {
                        return metadata.reason === "unknown-project"
                            ? {kind: "unregistered"}
                            : {kind: "unavailable", detail: `${metadata.reason}: ${metadata.detail}`};
                    }
                    const real = await realpath(resolved.value.path).catch(() => null);
                    if (real === null) return {kind: "unavailable", detail: `Project directory is not accessible: ${resolved.value.path}`};
                    return {kind: "bound", path: real};
                },
                cancelApprovals: (chat) => approvals.cancelChat(chat),
                persona: async (botId) => await runtime.service.ownerContext(BOT_OWNER_PLUGIN)?.instructions(botId) ?? null,
                waiting: (chat) => approvals.list().some((item) => item.chat?.id === chat),
                report,
            });
            attachmentRoutes.route("/", createExternalChatMediaRoutes({
                chatsRoot: externalChatsRoot,
                hasChat: (id) => chats.hasChat(id),
                canUploadToChat: (id) => chats.canUploadToChat(id),
            }));
            approvals.onChanged(() => chats.approvalsChanged());
            const isRuntimeEnabled = (runtime: ExternalRuntime): boolean => settings.get(runtime === "antigravity" ? agentSettings.settings.antigravityEnabled : agentSettings.settings.codexEnabled);
            const switcher = new ModelSwitcher({
                chats,
                chatsRoot: externalChatsRoot,
                sessionsRoot: runtime.sessionsRoot,
                session: (id) => runtime.service.session(id),
                readLog: async (id) => {
                    const store = createJsonlStore({root: runtime.sessionsRoot});
                    const opened = await store.open(id);
                    if (!opened.ok) return opened.code === "session-not-found" ? [] : null;
                    const {events} = opened.value;
                    await store.close(opened.value);
                    return events;
                },
                header: (id) => runtime.service.header(id),
                createSession: async (project, title) => {
                    const created = await runtime.service.create({profile: MAIN_PROFILE, ...(project === null ? {} : {project})});
                    if (!created.ok) return {ok: false, code: created.code};
                    // 标题没写上不影响接住它：窗口打开没有名字的会话时会照外部对话的标题补上。
                    if (title !== "") await created.value.setTitle({commandId: crypto.randomUUID(), title});
                    return {ok: true, id: created.value.id};
                },
                discardSession: async (id) => void await runtime.service.session(id).archive({commandId: crypto.randomUUID(), archived: true}),
                models: runtime.models,
                isRuntimeEnabled,
                files: context.services.require(workspaceFilesKey),
                clock,
                report,
            });
            await switcher.recover();
            const externalAgent = new ExternalAgent({chats, sessions: externalSessions, calls: externalCalls, tools: runtime.tools, files: context.services.require(workspaceFilesKey), ownerRoots, projectNames: runtime.projectNames, attach: (owner, session) => runtime.service.ownerContext(owner.plugin)?.attach(owner.id, session), wrote: async (owner, session, details) => {
                try {
                    return await runtime.service.ownerContext(owner.plugin)?.wrote(owner.id, session, details) ?? null;
                } catch (error) {
                    // 文件已经写成了：提醒没送到只记诊断，不把这次调用改成失败。
                    report("external-owner-notice-failed", "the owner of an external chat could not be told about a write", {owner: owner.id, message: error instanceof Error ? error.message : String(error)});
                    return null;
                }
            }});
            /** 审批卡上的预览与写前核对也按 Bot 的归属认 `bot://`，否则批准之后读到的不是同一个文件。 */
            const approvalContext = (item: {readonly session: string; readonly project: {readonly id: string} | null}): ToolSessionContext => {
                const owner = externalSessions.ownerOf(item.session);
                return {sessionId: item.session, profile: EXTERNAL_PROFILE, ...(item.project === null ? {} : {project: item.project.id}), ...(owner === null ? {} : {owner})};
            };
            // 总开关关掉时，在等批准的外部调用立即结束（agent/external.md 输出 17）。
            const unwatchSettings = settings.onDidChange(() => {
                if (!settings.get(agentSettings.settings.externalCalls)) approvals.disable();
            });
            let stopped: Promise<void> | null = null;
            const stop = () => {
                revokeRows();
                unwatchSettings();
                approvals.stop();
                void chats.stopAll();
                return (stopped ??= Promise.all([chats.stopAll(), runtime.stop().finally(() => evalTools.stop()), installer.stop().then(() => skillCatalog.close())]).then(() => undefined).finally(() => previews.clear()));
            };
            context.signal.addEventListener("abort", () => void stop(), {once: true});
            context.onStop(stop);
            // 入口停止时宿主随门面撤下这条登记，不必自己 release。没有这个能力的宿主照常运行，只是不报。
            const work = await context.services.resolve(runningWorkKey);
            if (work.status === "resolved") work.instance.register(() => [...runtime.runningWork(), ...chatsRunningWork(chats.running())]);
            // 服务端开始停止时就结束等待，不等到入口停止：在途请求的排空在那之前，一张没人理的审批卡会把它拖满上限。
            const serverStopping = await context.services.resolve(serverStoppingKey);
            if (serverStopping.status === "resolved") serverStopping.instance.onStopping(() => {
                approvals.stop();
                // Codex 手里的 MCP 请求也是在途请求：先收掉它，排空不用等。
                void chats.stopAll();
            });
            return {
                // 别的插件拿到按调用方生成的门面：视图的发出者由门面盖章（sessions.md 输出 21）。
                services: [provideServicePerConsumer(agentKey, (consumer) => agentFacade(runtime.service, consumer), {release: (facade) => revokeAgentFacade(facade)}), provideService(externalAgentKey, externalAgent), provideService(requestTraceKey, {trace: (port) => traceModelPort(port, runtime.requests)})],
                remote: [provideRemote(agentSessionsContract, () => agentRemote({service: runtime.service, profileAdmin: runtime.profileAdmin, sessions: runtime.sessions, clock, catalog: runtime.catalog, hasTemps: async (sessionId) => tempContainer !== null && (await lstat(join(tempContainer, sessionId)).then((stats) => stats.isDirectory(), () => false)), skills: skillCatalog, skillInstaller: installer, skillsFolder: {path: userSkills, open: () => openFolder(userSkills, process.env, process.platform)}, previewApproval, subagents: {relations: runtime.relations, jobs: runtime.jobs, tree: runtime.tree, entry: (id) => runtime.sessionEntry(id), sessionsRoot: runtime.sessionsRoot, report}}, previews)), provideRemote(agentExternalContract, () => externalRemote({sessions: externalSessions, calls: externalCalls, agent: externalAgent, files: context.services.require(workspaceFilesKey), ownerRoots, projectNames: runtime.projectNames})), provideRemote(externalApprovalsContract, () => externalApprovalsRemote({approvals, previews, titleOf: async (id) => {
                    const read = projects.status === "resolved" ? await projects.instance.readMetadata(id).catch(() => null) : null;
                    return read?.ok === true ? read.metadata.title : null;
                }, preview: (item, signal) => previewApproval(approvalContext(item), item.tool, item.args, signal), captureBaseline: (item, signal) => captureFileBaseline(approvalContext(item), item.tool, item.args, signal)})), provideRemote(externalChatsContract, () => externalChatsRemote({chats, isRuntimeEnabled, findProject: async (reference) => (await externalSessions.project(reference))?.id ?? null, hasBot: async (botId) => await runtime.service.ownerContext(BOT_OWNER_PLUGIN)?.has(botId) ?? false})), provideRemote(modelSwitchContract, () => modelSwitchRemote(switcher)), provideRemote(agentRequestsContract, () => requestsRemote({recorder: runtime.requests, owners: runtime.requestOwners, titles: runtime.titles, sessionEntry: (id) => runtime.sessionEntry(id)}))],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: attachmentRoutes}, [SCHEMES_POINT]: schemes, [TOOLS_POINT]: {...builtinTools(editStores, ownerRoots, (sessionId, patch) => runtime.service.session(sessionId).changeSettings({commandId: crypto.randomUUID(), patch}), shellBackground(runtime.jobs, clock), shellAutoBackground(runtime.jobs, runtime.kernelClock, {seconds: () => settings.get(agentSettings.settings.shellAutoBackground), isChild: (id) => runtime.relations.parentOf(id) !== null, report})), ...jobTools(runtime.jobs, runtime.sessions, runtime.kernelClock, report), ...subagentToolImplementations, [EVAL_TOOL]: evalTools.implementation}, [COMPACTION_METHODS_POINT]: builtinCompactionMethods(), [PROFILES_POINT]: builtinProfiles(report), [EXTENSIONS_POINT]: {...runGuards(settings, runtime.treeSpend), ...modesImplementations, [RULES_EXTENSION]: rulesOpening(report), [SESSION_META_EXTENSION]: sessionMetaExtension({id: SESSION_META_EXTENSION, tag: SESSION_META_TAG, notify: (session, trigger) => runtime.meta.notify(session, trigger)}), [SUBAGENTS_EXTENSION]: subagents, [SKILLS_EXTENSION]: skillsExtension({catalog: skillCatalog, allowed: allowedSkills}), [STICKERS_EXTENSION]: stickersExtension({stickers: {list: stickerPacks}, allowed: allowedStickers}), [EVAL_STATE_EXTENSION]: evalStateExtension}},
                receivers: {
                    [EXTENSIONS_POINT]: extensionReceiver(runtime.host, (message, cause) => report("extension-revoke-failed", message, {message: cause instanceof Error ? cause.message : String(cause)}), () => runtime.profiles.extensionsChanged()),
                    [TOOLS_POINT]: runtime.tools.receiver,
                    [COMPACTION_METHODS_POINT]: runtime.compaction.receiver,
                    [PROFILES_POINT]: runtime.profiles.receiver,
                    [SKILLS_POINT]: pluginSkillRoots({catalog: skillCatalog, packages: pluginPackages.status === "resolved" ? pluginPackages.instance : null, report}),
                },
            };
        },
    })],
};
