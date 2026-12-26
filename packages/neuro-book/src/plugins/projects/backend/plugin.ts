/**
 * `nbook.projects` 服务端入口：把宿主能力 `projectsKey` 包成远程服务 `nbook.projects/projects`（版本 8）：列出、登记、作品模板（输出 30 到 34）、
 * 书架、新建、修改作品信息、移出书架、作品目录与列目录、记下上次的作品（docs/specs/runtime/projects.md 输出第 10、13 到 15、17 到 20 条）；
 * 封面与启动时打开经 `http.routes` 的路由（第 21 条与“启动时打开”）；作品管理的 Agent 工具经 `agent.tools`（第 24 条，`agent-tools.ts`），作品检查经贡献点 `projects.checks`（第 27、28 条，`check/`）。
 * 不管生命周期：打开项目经客户端握手的绑定，不经这里；书架也不为显示统计打开项目（见 `shelf.ts`）。
 * 作品目录是本插件的设置，宿主不读插件配置，所以新建时 `parent` 省略由这里读设置（或算缺省）再交给宿主。
 */

import {dirname} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import {TOOLS_POINT} from "@notnotype/nb-plugin-sdk/agent";

import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {clockKey, stateRootKey, userDirectoriesKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";
import {revealFolder} from "nbook/backend/open-folder";
import {isInsideStateRoot} from "nbook/server/projects/identity";

import {descriptor} from "../plugin";
import {PROJECTS_AGENT_TOOL_CONTRIBUTIONS, projectsAgentTools} from "./agent-tools";
import {IDENTITY_CHECK_DECLARATION, IDENTITY_CHECK_ID, identityCheck} from "./check/identity";
import {CheckRegistry} from "./check/registry";
import {checksPoint, PROJECT_CHECKS_POINT} from "../shared/check";
import {ON_PROJECT_TEMPLATE_SECTIONS, PROJECT_TEMPLATE_SECTIONS_POINT, PROJECT_TEMPLATE_SECTIONS_PREFIX, PROJECT_TEMPLATES_POINT, sectionsPoint, templatesPoint} from "../shared/templates";
import type {TemplateDeclaration, TemplateEntry} from "../shared/templates";
import {TemplateRegistry} from "./templates/registry";
import {librarySetting, projectStatsRemoteContract, projectsRemoteContract} from "../shared/contracts";
import {browseDirectory} from "./browse";
import {createCoverRoutes} from "./cover-routes";
import {createResumeRoutes, recordOpened} from "./last-opened";
import {effectiveLibrary} from "./library";
import {buildShelf} from "./shelf";

/**
 * 问运行中项目的统计状态的上限：一个卡住的项目实例不能拖住整张书架（页面同一时间只留一个书架请求），过了就按记录显示。
 * 项目实例里的 `current()` 只读内存里的状态，正常远在这之内返回。
 */
const LIVE_STATS_TIMEOUT_MS = 2000;

export const projectsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [checksPoint, templatesPoint, sectionsPoint],
    activationEventPrefixes: [PROJECT_TEMPLATE_SECTIONS_PREFIX],
    entries: [defineEntry({
        id: "server",
        location: "server",
        // 启动时就激活：启动类入口第一个请求就是 `resume` 路由（桌面壳在服务端就绪后立刻打开它），路由只在入口激活之后才在
        // `http.routes` 里；等远程调用触发激活的话，这一下是 404。激活只是包远程服务、交路由，不读盘。
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: projectsKey}, {key: settingsKey}, {key: storageKey}, {key: clockKey}, {key: userDirectoriesKey}, {key: stateRootKey}],
        remoteProvides: [projectsRemoteContract],
        // 作品检查：本插件拥有 `projects.checks`，自己也贡献“身份与登记”一项；别的插件（文件夹清单、以后的活页夹）经同一个点加入。
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}, ...PROJECTS_AGENT_TOOL_CONTRIBUTIONS, {capability: PROJECT_CHECKS_POINT, id: IDENTITY_CHECK_ID, declaration: IDENTITY_CHECK_DECLARATION}],
        receives: [PROJECT_CHECKS_POINT, PROJECT_TEMPLATE_SECTIONS_POINT],
        activate: (context) => {
            const projects = context.services.require(projectsKey);
            const settings = context.services.require(settingsKey);
            const diagnostics = context.services.require(diagnosticsKey);
            const clock = context.services.require(clockKey);
            const directories = context.services.require(userDirectoriesKey);
            const stateRoot = context.services.require(stateRootKey).path;
            const stats = context.remote.use(projectStatsRemoteContract);
            const record = (input: Parameters<typeof diagnostics.record>[0]) => void diagnostics.record({...input, source: {plugin: descriptor.id}});
            const shelfSources = {
                projects,
                storage: context.services.require(storageKey),
                live: (id: string) => stats.at({project: id}).current({}, {timeout: LIVE_STATS_TIMEOUT_MS}),
                now: () => clock.now(),
                record,
            };
            const library = () => effectiveLibrary(settings.get(librarySetting), directories);
            const lastOpened = {projects, storage: shelfSources.storage, settings, record};
            // 作品模板（输出 30 到 34）：模板是顶层声明、随时读；初始化段由各插件的服务端入口经 `projects.template-sections` 交实现。
            const templateRegistry = new TemplateRegistry();
            // 提供段的入口按需激活：列模板与新建前先触发一次，已激活的入口不受影响（触发失败的入口只是它的段没出现，模板不可选）。
            const activateSections = () => context.activation.trigger(ON_PROJECT_TEMPLATE_SECTIONS, {signal: context.signal});
            const declaredTemplates = (): TemplateEntry[] => context.declarations.list<TemplateDeclaration>(PROJECT_TEMPLATES_POINT).map(({id, declaration}) => ({id, declaration}));
            const remote = provideRemote(projectsRemoteContract, () => ({
                methods: {
                    templates: async () => (await activateSections(), {ok: true, value: templateRegistry.available(declaredTemplates()).map(({id, declaration: {sections: _sections, ...shown}}) => ({id, ...shown}))}),
                    list: async () => {
                        const listed = await projects.list();
                        if (!listed.ok) return {ok: false, code: "registry-invalid", detail: {detail: listed.detail}};
                        return {ok: true, value: listed.value.map(({id, name, path, state, generation}) => ({id, name, path, state, generation}))};
                    },
                    register: async ({path}) => {
                        const registered = await projects.register(path);
                        if (!registered.ok) return {ok: false, code: "register-failed", detail: {reason: registered.reason, detail: registered.detail}};
                        return {ok: true, value: registered.project};
                    },
                    shelf: async () => {
                        const shelf = await buildShelf(shelfSources);
                        if (!shelf.ok) return {ok: false, code: "registry-invalid", detail: {detail: shelf.detail}};
                        return {ok: true, value: shelf.value};
                    },
                    library: async () => {
                        const current = library();
                        return {ok: true, value: {...current, ...(await isInsideStateRoot(current.path, stateRoot) ? {insideStateRoot: true as const} : {})}};
                    },
                    revealLibrary: async () => {
                        const revealed = await revealFolder(library().path, process.env, process.platform);
                        if (revealed.ok) return {ok: true, value: {}};
                        if (revealed.detail !== undefined) record({level: "warn", event: "projects.library-reveal-failed", message: `Opening the works folder failed: ${revealed.code}`, data: {detail: revealed.detail}});
                        return {ok: false, code: revealed.code, detail: {}};
                    },
                    browse: async ({path}) => {
                        const listed = await projects.list();
                        if (!listed.ok) return {ok: false, code: "registry-invalid", detail: {detail: listed.detail}};
                        const options = {cwd: process.cwd(), home: directories.home, stateRoot, registered: listed.value};
                        if (path !== undefined) {
                            const browsed = await browseDirectory(path, options);
                            return browsed.ok ? {ok: true, value: browsed.value} : {ok: false, code: "invalid-parent", detail: {reason: browsed.reason, detail: browsed.detail}};
                        }
                        // 作品目录还没建出来（第一次新建前）时从它的上一级开始，用户在那里能看到它将来会在哪。
                        const current = library().path;
                        const browsed = await browseDirectory(current, options);
                        const chosen = !browsed.ok && browsed.reason === "invalid-path" ? await browseDirectory(dirname(current), options) : browsed;
                        return chosen.ok ? {ok: true, value: chosen.value} : {ok: false, code: "invalid-parent", detail: {reason: chosen.reason, detail: chosen.detail}};
                    },
                    create: async ({title, description, parent, template, sections = []}) => {
                        const target = parent ?? library().path;
                        // 先核对模板再建任何东西：未知、缺段与选项不合都在这里拒绝，什么也不留（输出 31、32）。
                        if (template !== undefined || sections.length > 0) await activateSections();
                        const missing = templateRegistry.missingSections(sections);
                        if (missing.length > 0) return {ok: false, code: "template-unavailable", detail: {missing}};
                        let setup: {readonly entry: TemplateEntry; readonly options: Readonly<Record<string, string | boolean>>} | null = null;
                        if (template !== undefined) {
                            const checked = templateRegistry.check(declaredTemplates(), template.id, template.options);
                            if (!checked.ok) {
                                switch (checked.reason) {
                                    case "unknown-template":
                                        return {ok: false, code: "unknown-template", detail: {id: template.id}};
                                    case "template-unavailable":
                                        return {ok: false, code: "template-unavailable", detail: {missing: [...checked.missing]}};
                                    case "invalid-template-options":
                                        return {ok: false, code: "invalid-template-options", detail: {problems: checked.problems.map(({key, reason}) => ({key, reason}))}};
                                }
                            }
                            setup = {entry: checked.template, options: checked.options};
                        }
                        const created = await projects.create({
                            title,
                            parent: target,
                            ...(description === undefined ? {} : {description}),
                            ...(setup === null ? {} : {color: setup.entry.declaration.accent.color}),
                            ...(setup === null && sections.length === 0 ? {} : {
                                initialize: async (root, signal) => {
                                    const context = {root, title, signal};
                                    const ran = setup === null ? {ok: true as const} : await templateRegistry.run(setup.entry, setup.options, context);
                                    return ran.ok ? templateRegistry.runSections(sections, context) : ran;
                                },
                            }),
                        });
                        if (created.ok) return {ok: true, value: created.project};
                        switch (created.reason) {
                            case "invalid-metadata":
                                return {ok: false, code: "invalid-metadata", detail: {field: created.field, detail: created.detail}};
                            case "invalid-parent":
                                return {ok: false, code: "invalid-parent", detail: {reason: created.cause, detail: created.detail}};
                            case "exists":
                                return {ok: false, code: "exists", detail: {path: created.path}};
                            case "write-failed":
                                return {ok: false, code: "write-failed", detail: {detail: created.detail}};
                            case "template-failed":
                                return {ok: false, code: "template-failed", detail: {detail: created.detail, path: created.path}};
                            case "register-failed":
                                return {ok: false, code: "register-failed", detail: {reason: created.cause, detail: created.detail, path: created.path}};
                        }
                    },
                    update: async ({id, ...patch}) => {
                        const updated = await projects.updateMetadata(id, patch);
                        if (updated.ok) return {ok: true, value: {id, ...updated.metadata}};
                        if (updated.reason === "invalid-metadata") return {ok: false, code: "invalid-metadata", detail: {field: updated.field, detail: updated.detail}};
                        return {ok: false, code: updated.reason, detail: {detail: updated.detail}};
                    },
                    opened: async ({id}) => {
                        const written = await recordOpened(lastOpened, id);
                        return written.ok ? {ok: true, value: {}} : {ok: false, code: written.code, detail: {detail: written.detail}};
                    },
                    unregister: async ({id}) => {
                        const removed = await projects.unregister(id);
                        if (removed.ok) return {ok: true, value: {id: removed.project.id, name: removed.project.name}};
                        if (removed.reason === "project-running") return {ok: false, code: "project-running", detail: {state: removed.state}};
                        return {ok: false, code: removed.reason, detail: {detail: removed.detail}};
                    },
                },
            }));
            // 一个插件在 `http.routes` 只交一个应用：封面与启动时打开挂在同一个 `/api/nbook.projects/` 下。
            const routes = createCoverRoutes({projects, record}).route("/", createResumeRoutes(lastOpened));
            // 作品管理的六个 Agent 工具（`agent-tools.ts`）：与远程服务共用宿主的项目管理，新建时 `parent` 省略同样用作品目录。
            const checks = new CheckRegistry();
            const tools = projectsAgentTools({projects, checks, library: () => library().path, home: directories.home});
            return {
                remote: [remote],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: routes}, [TOOLS_POINT]: tools, [PROJECT_CHECKS_POINT]: {[IDENTITY_CHECK_ID]: identityCheck}},
                receivers: {[PROJECT_CHECKS_POINT]: checks.receiver, [PROJECT_TEMPLATE_SECTIONS_POINT]: templateRegistry.receiver},
            };
        },
    })],
};
