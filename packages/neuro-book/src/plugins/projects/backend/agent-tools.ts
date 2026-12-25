/**
 * 作品管理给 Agent 的工具（docs/specs/runtime/projects.md 输出 24 到 29）：`project_list`、`project_info`、`project_check`、`project_create`、
 * `project_add`、`project_fix`。都开放给外部调用（`external: true`），内部会话与外部 Agent 经命令行 `nbook project …` 用的是同一份实现。
 *
 * 读的三个是 `defaultForAll`；写的三个不是：`project_add` 把任意目录登记成作品，登记即把它交给 Agent 的文件工具（输出 1），所以只放进主创的
 * `optional`（`MAIN_PROFILE_TOOLS`），别的 Profile（含用户自建的、子代理与 bot）拿不到。外部会话的 Profile 没有工具集，外部只经 `call` 用它们。
 *
 * `project_check` 与 `project_fix` 的 `project` 可省略（用会话所属的作品），所以带 `book` 标记：会话没有所属作品时内核把它声明成必填，
 * 缺它在执行前被拒（`invalid-arguments`）。检查的判定与修复在 `check/`，这里只管找作品、汇总全部已发布的检查并交结果。
 *
 * 规则不在这里：登记、新建、目录校验与短名都是宿主的 `projectsKey`（与远程服务 `nbook.projects/projects` 同一套），这里只管参数、
 * 找作品（`findProject`）与交给模型和命令行的文字。写工具不写 `concurrency`（互斥执行）；重发安全由规则本身给：`add` 按真实路径幂等，
 * `create` 的目录已存在得 `exists`，所以写入层不用另按调用号去重（外部调用的声明义务，agent.external）。
 *
 * 不用 `book` 标记：作品管理工具要能在不绑书的会话里用。
 */

import {agentTool} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {JsonValue, ToolResult} from "@notnotype/nb-harness/kernel/contracts";

import {checkReport, fixReport} from "nbook/plugins/projects/shared/check";
import type {CheckContext, FixContext} from "nbook/plugins/projects/shared/check";
import {diskFiles} from "./check/disk";
import type {CheckRegistry} from "./check/registry";
import {fixChecks, runChecks} from "./check/run";
import {bookSubjects} from "nbook/shared/book-ref";
import {findProject, pathReference} from "nbook/server/projects/find";
import {projectFolderName} from "nbook/shared/projects";
import type {ProjectCreateResult, ProjectRecord, ProjectRegisterResult, ProjectState, ProjectsService} from "nbook/shared/projects";

export const PROJECT_TOOL_IDS = {list: "nbook.projects.list", info: "nbook.projects.info", check: "nbook.projects.check", create: "nbook.projects.create", add: "nbook.projects.add", fix: "nbook.projects.fix"} as const;

const PROJECT_DESCRIPTION = "哪本作品：短名或项目 id（project_list 列出的），或作品目录的绝对路径（作品里的子目录也行，指的是整本书）。";

const list = agentTool(PROJECT_TOOL_IDS.list, {
    providerName: "project_list",
    summary: {"zh-CN": "列出书架上的作品", "en-US": "Lists the books on the shelf."},
    description: "列出已登记的作品：短名、书名、目录路径、是否在运行。短名是其它工具 project 参数的写法。",
    parameters: {type: "object", properties: {}, additionalProperties: false},
    version: "1",
    effect: "read",
    concurrency: "shared",
    group: "作品",
    defaultForAll: true,
    external: true,
});

const info = agentTool(PROJECT_TOOL_IDS.info, {
    providerName: "project_info",
    summary: {"zh-CN": "看一本作品的信息", "en-US": "Shows a book's details."},
    description: "查一本作品的身份与作品信息：短名、id、书名、简介、主题色、目录路径、是否在运行。不会打开它。",
    parameters: {type: "object", properties: {project: {type: "string", minLength: 1, description: PROJECT_DESCRIPTION}}, required: ["project"], additionalProperties: false},
    version: "1",
    effect: "read",
    concurrency: "shared",
    group: "作品",
    defaultForAll: true,
    external: true,
});

const OPTIONAL_PROJECT = {type: "string", minLength: 1, description: `${PROJECT_DESCRIPTION}不写是这个会话所属的作品；会话没有所属作品时必须写。`} as const;

const check = agentTool(PROJECT_TOOL_IDS.check, {
    providerName: "project_check",
    summary: {"zh-CN": "检查一本作品的文件有没有问题", "en-US": "Checks a book's files for problems."},
    description: [
        "检查一本作品：身份文件与登记表对不对得上，内容文件夹的清单（content.xml）合不合法、与磁盘上的文件一不一致，以及别的插件加进来的检查。只读，不改任何东西。",
        "结果按严重度列出问题，每项带路径、说明与“可修”标记；有错误级的问题时状态是 error、码 check-failed（问题列表仍在结果里）。可修的用 project_fix。改动内容文件夹或活页夹里的文件之后跑一遍。",
    ].join("\n"),
    parameters: {type: "object", properties: {project: OPTIONAL_PROJECT}, additionalProperties: false},
    version: "1",
    effect: "read",
    concurrency: "shared",
    group: "作品",
    defaultForAll: true,
    external: true,
    book: true,
    errors: {"check-failed": {type: "object", properties: {issues: {type: "array"}, checks: {type: "array"}}}},
});

const fix = agentTool(PROJECT_TOOL_IDS.fix, {
    providerName: "project_fix",
    summary: {"zh-CN": "修复检查出的问题", "en-US": "Repairs the problems a check found."},
    description: [
        "修复 project_check 查出的、标了“可修”的问题：把磁盘上有而清单没列的文件加入清单，把清单里列了而磁盘上没有的条目移出清单。不动磁盘上的文件，别的问题照报。",
        "只能修已登记的作品。修完再跑一遍只剩修不了的项；同一次调用重发是安全的。",
    ].join("\n"),
    parameters: {type: "object", properties: {project: OPTIONAL_PROJECT}, additionalProperties: false},
    version: "1",
    effect: "write",
    group: "作品",
    external: true,
    book: true,
});

const create = agentTool(PROJECT_TOOL_IDS.create, {
    providerName: "project_create",
    summary: {"zh-CN": "新建一本作品", "en-US": "Creates a new book."},
    description: [
        "新建一本作品：在父目录下按书名建一个目录、写身份文件并登记。",
        "parent 是放它的目录的绝对路径，不写就放进用户设置的作品目录。目录已存在得 exists：可能是上一次同样的调用已经建好，先 project_list 核对。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            name: {type: "string", minLength: 1, description: "书名，去掉首尾空白后 1 到 80 个字；目录名由它生成。"},
            parent: {type: "string", minLength: 1, description: "放新作品目录的父目录，绝对路径；不存在会建出来。"},
            description: {type: "string", description: "简介，至多 500 个字。"},
            color: {type: "string", description: "主题色，#rrggbb（小写）。"},
        },
        required: ["name"],
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    group: "作品",
    external: true,
});

const add = agentTool(PROJECT_TOOL_IDS.add, {
    providerName: "project_add",
    summary: {"zh-CN": "把已有的文件夹加进书架", "en-US": "Adds an existing folder to the shelf."},
    description: "把一个已有的目录登记成作品（目录里没有身份文件时会创建）。登记即把这个目录交给文件工具读写，只在用户要你登记它时用。同一目录再登记得到同一本作品。",
    parameters: {type: "object", properties: {path: {type: "string", minLength: 1, description: "作品目录的绝对路径。"}}, required: ["path"], additionalProperties: false},
    version: "1",
    effect: "write",
    group: "作品",
    external: true,
});

export interface ProjectsAgentServices {
    readonly projects: ProjectsService;
    /** 贡献点 `projects.checks` 上已发布的检查（`check/registry.ts`）。 */
    readonly checks: CheckRegistry;
    /** 作品目录（新建时 `parent` 省略用它）：设置里的，或缺省的。 */
    readonly library: () => string;
    /** `~` 展开用的主目录。 */
    readonly home: string;
}

const failed = (code: string, text: string, details?: {readonly [key: string]: JsonValue}): ToolResult => ({status: "error", code, text, ...(details === undefined ? {} : {details})});

const STATE_TEXT: Readonly<Record<ProjectState["state"], string>> = {
    stopped: "没在运行",
    starting: "正在启动",
    running: "在运行",
    "idle-grace": "在运行（没人用，宽限期内）",
    stopping: "正在停止",
};

/** 交给模型与命令行的一本作品：`title` 是显示名（书名，没有书名时是目录原名）。 */
type WorkView = {
    readonly id: string;
    readonly name: string;
    readonly title: string;
    readonly description: string | null;
    readonly color: string | null;
    readonly path: string;
    readonly state: ProjectState["state"];
    readonly running: boolean;
};

/** 身份文件读不出时不拒绝：登记表里有的字段照给，书名退回目录原名，原因交回给 `info` 写出来。 */
async function viewOf(projects: ProjectsService, project: ProjectState): Promise<{readonly view: WorkView; readonly problem: string | null}> {
    const read = await projects.readMetadata(project.id).catch((error: unknown) => ({ok: false as const, detail: error instanceof Error ? error.message : String(error)}));
    const metadata = read.ok ? read.metadata : null;
    return {
        view: {id: project.id, name: project.name, title: metadata?.title ?? projectFolderName(project.path), description: metadata?.description ?? null, color: metadata?.color ?? null, path: project.path, state: project.state, running: project.state !== "stopped"},
        problem: read.ok ? null : read.detail,
    };
}

const registryFailed = (detail: string): ToolResult => failed("registry-invalid", `项目登记表读不出：${detail}。请用户看一下，修好之后再试。`, {detail});

async function registered(projects: ProjectsService): Promise<{readonly ok: true; readonly value: ReadonlyArray<ProjectState>} | {readonly ok: false; readonly result: ToolResult}> {
    const listed = await projects.list();
    return listed.ok ? listed : {ok: false, result: registryFailed(listed.detail)};
}

function listTool(services: ProjectsAgentServices): AgentToolImplementation {
    return {
        create: () => ({
            execute: async (): Promise<ToolResult> => {
                const all = await registered(services.projects);
                if (!all.ok) return all.result;
                if (all.value.length === 0) return {text: "还没有登记的作品。", details: {projects: []}};
                const views = (await Promise.all(all.value.map((project) => viewOf(services.projects, project)))).map((item) => item.view);
                const lines = views.map((view) => `- ${view.name}｜${view.title}｜${view.path}｜${STATE_TEXT[view.state]}`);
                return {text: `已登记 ${String(views.length)} 本作品（短名｜书名｜目录｜状态）：\n${lines.join("\n")}`, details: {projects: views}};
            },
        }),
    };
}

/** 找不到作品的回话：`project` 写短名、id 或作品目录的绝对路径。 */
function notFound(reference: string): ToolResult {
    return failed("project-not-found", `没有找到作品“${reference}”：project 写作品的短名或 id（project_list 看已登记的），或作品目录的绝对路径。没有登记的目录先用 project_add 登记。`, {reference});
}

function infoTool(services: ProjectsAgentServices): AgentToolImplementation {
    return {
        subjects: (args) => typeof args["project"] === "string" ? [{kind: "project", value: args["project"]}] : [],
        create: () => ({
            execute: async (args): Promise<ToolResult> => {
                const all = await registered(services.projects);
                if (!all.ok) return all.result;
                const reference = args["project"] as string;
                const found = await findProject(all.value, reference, {home: services.home});
                if (found === null) return notFound(reference);
                const {view, problem} = await viewOf(services.projects, found);
                const lines = [
                    `作品：${view.name}（${view.title}）`,
                    `id：${view.id}`,
                    `目录：${view.path}`,
                    `状态：${STATE_TEXT[view.state]}`,
                    `简介：${view.description ?? "（没写）"}`,
                    `主题色：${view.color ?? "（没设）"}`,
                    ...(problem === null ? [] : [`身份文件读不出，书名与简介没有取到：${problem}`]),
                ];
                return {text: lines.join("\n"), details: problem === null ? view : {...view, problem}};
            },
        }),
    };
}

/**
 * `check`、`fix` 的目标作品：`project` 或会话所属的作品（会话头里的项目 id），都按 `findProject` 找，所以作品里的子目录也行。
 * 两个都没有只在绕过参数校验时才到这里（`book` 标记让内核在批准之前拒掉），仍给 `invalid-arguments`。
 */
async function targetOf(services: ProjectsAgentServices, session: {readonly project?: string | undefined}, args: Readonly<Record<string, unknown>>): Promise<{readonly ok: true; readonly project: ProjectRecord} | {readonly ok: false; readonly result: ToolResult}> {
    const reference = typeof args["project"] === "string" ? args["project"] : session.project;
    if (reference === undefined) return {ok: false, result: failed("invalid-arguments", "这个会话没有所属的作品，project 参数必填：作品的短名、id 或作品目录的绝对路径。")};
    const all = await registered(services.projects);
    if (!all.ok) return {ok: false, result: all.result};
    const found = await findProject(all.value, reference, {home: services.home});
    return found === null ? {ok: false, result: notFound(reference)} : {ok: true, project: found};
}

const checkContextOf = (project: ProjectRecord): CheckContext => ({root: project.path, project: {id: project.id, name: project.name}, files: diskFiles(project.path)});

function checkTool(services: ProjectsAgentServices): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args): Promise<ToolResult> => {
                const target = await targetOf(services, session, args);
                if (!target.ok) return target.result;
                const report = checkReport(target.project.name, await runChecks(services.checks.entries(), checkContextOf(target.project)));
                return report.failed ? failed("check-failed", report.text, report.details as JsonValue as {readonly [key: string]: JsonValue}) : {text: report.text, details: report.details as JsonValue as {readonly [key: string]: JsonValue}};
            },
        }),
    };
}

function fixTool(services: ProjectsAgentServices): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session, tools) => ({
            execute: async (args, ctx): Promise<ToolResult> => {
                const target = await targetOf(services, session, args);
                if (!target.ok) return target.result;
                const entries = services.checks.entries();
                const context = checkContextOf(target.project);
                const results = await runChecks(entries, context);
                // 写入经会话绑定的资源接口：来源是调用它的会话，一次修复成一个操作分组（History 里一条）。
                const write = tools.resources.call(ctx, {title: `修复作品“${target.project.name}”的检查问题`});
                const fixContext: FixContext = {...context, write, address: (path) => `projects://${target.project.id}/${path}`};
                const report = fixReport(target.project.name, await fixChecks(entries, results, fixContext));
                return {text: report.text, details: report.details as JsonValue as {readonly [key: string]: JsonValue}};
            },
        }),
    };
}

/** `parent`、`path` 要写绝对路径：相对路径要按调用方的工作目录解析，服务端的工作目录对它没有意义。 */
const absoluteOrNull = (path: string, home: string): string | null => pathReference(path, {home}) === null ? null : path;

function createFailure(created: Exclude<ProjectCreateResult, {readonly ok: true}>): ToolResult {
    switch (created.reason) {
        case "invalid-metadata":
            return failed("invalid-metadata", `${{title: "书名", description: "简介", color: "主题色", cover: "封面"}[created.field]}不合规：${created.detail}。什么都没建。`, {field: created.field, detail: created.detail});
        case "invalid-parent":
            return failed("invalid-parent", `父目录用不了（${created.cause}）：${created.detail}。什么都没建。`, {reason: created.cause, detail: created.detail});
        case "exists":
            return failed("exists", `目录已存在：${created.path}。可能是上一次同样的调用已经建好，先 project_list 核对；不是的话换个书名。`, {path: created.path});
        case "write-failed":
            return failed("write-failed", `没建成：${created.detail}`, {detail: created.detail});
        case "template-failed":
            // 本工具不带模板，走不到这里；写出来是为了让结果类型保持穷尽。
            return failed("write-failed", `没建成：${created.detail}`, {detail: created.detail});
        case "register-failed":
            return failed("register-failed", `目录与身份文件已建好（${created.path}），登记没成（${created.cause}）：${created.detail}。解决之后用 project_add 登记这个目录。`, {reason: created.cause, detail: created.detail, path: created.path});
    }
}

function createTool(services: ProjectsAgentServices): AgentToolImplementation {
    return {
        create: () => ({
            execute: async (args): Promise<ToolResult> => {
                const {name, parent, description, color} = args as {name: string; parent?: string; description?: string; color?: string};
                if (parent !== undefined && absoluteOrNull(parent, services.home) === null) return failed("invalid-parent", `parent 要写绝对路径，收到的是“${parent}”。什么都没建。`, {reason: "invalid-path", detail: "parent 不是绝对路径"});
                const created = await services.projects.create({title: name, parent: parent ?? services.library(), ...(description === undefined ? {} : {description}), ...(color === undefined ? {} : {color})});
                if (!created.ok) return createFailure(created);
                const {id, name: short, path} = created.project;
                return {text: `已新建作品“${name.trim()}”：短名 ${short}，目录 ${path}。`, details: {id, name: short, path}};
            },
        }),
    };
}

function registerFailure(registeredResult: Exclude<ProjectRegisterResult, {readonly ok: true}>): ToolResult {
    return failed("register-failed", `登记没成（${registeredResult.reason}）：${registeredResult.detail}`, {reason: registeredResult.reason, detail: registeredResult.detail});
}

function addTool(services: ProjectsAgentServices): AgentToolImplementation {
    return {
        // 判定对象是登记的目录：磁盘路径原样比对（permissions.md 输出 8）。
        subjects: (args) => typeof args["path"] === "string" ? [{kind: "path", access: "write", address: args["path"]}] : [],
        create: () => ({
            execute: async (args): Promise<ToolResult> => {
                const path = args["path"] as string;
                if (absoluteOrNull(path, services.home) === null) return failed("register-failed", `path 要写绝对路径，收到的是“${path}”。`, {reason: "invalid-path", detail: "path 不是绝对路径"});
                const registeredResult = await services.projects.register(path);
                if (!registeredResult.ok) return registerFailure(registeredResult);
                const {id, name, path: real} = registeredResult.project;
                return {text: `已登记作品：短名 ${name}，目录 ${real}。`, details: {id, name, path: real}};
            },
        }),
    };
}

/** 六个工具的声明（贡献点上的），入口的 `contributions` 与测试用。 */
export const PROJECTS_AGENT_TOOL_CONTRIBUTIONS = [list.contribution, info.contribution, check.contribution, create.contribution, add.contribution, fix.contribution] as const;

/** 六个工具的激活事件：入口随启动激活，写在这里是给只装了它的测试场地用。 */
export const PROJECTS_AGENT_TOOL_EVENTS = [list.activationEvent, info.activationEvent, check.activationEvent, create.activationEvent, add.activationEvent, fix.activationEvent] as const;

/** 六个工具的实现，按工具 id。 */
export function projectsAgentTools(services: ProjectsAgentServices): Readonly<Record<string, AgentToolImplementation>> {
    return {
        [PROJECT_TOOL_IDS.list]: listTool(services),
        [PROJECT_TOOL_IDS.info]: infoTool(services),
        [PROJECT_TOOL_IDS.check]: checkTool(services),
        [PROJECT_TOOL_IDS.create]: createTool(services),
        [PROJECT_TOOL_IDS.add]: addTool(services),
        [PROJECT_TOOL_IDS.fix]: fixTool(services),
    };
}
