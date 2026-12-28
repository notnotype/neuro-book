/**
 * 工具名与内部资源地址的人类可读化：
 * - 中文动作名仅授予确认归属内置命名空间（`nbook.*`、`nbstory.*`、`agent.*`）或核心内置短名白名单的工具；
 * - 带第三方命名空间（`.`、`/`、`:`、`__`）或未确认身份的工具绝不按短名冒充内置工具，统一归类为非内置，审批卡上必须明示完整工具 ID 与插件来源；
 * - 剥离内部 URI 方案前缀（`projects://<ref>/...`、`project://...`、`bots://<id>/...` 等），保留目录与文件名，原完整地址留给悬停提示；
 * - 提取章节与文档短名（`第42章_残炉.md` → `《残炉》`），用于待处理汇总行与停靠区摘要（“1 件等你 · 修改《残炉》”）。
 */

import type {AgentLocale, PendingApprovalView} from "./types";

export interface ToolMappingEntry {
    /** 精确匹配的完整内置工具 ID（带 `nbook.*`/`nbstory.*`/`agent.*` 命名空间，按小写比对）。 */
    readonly keys: readonly string[];
    /**
     * 仅在调用方未提供 `toolId` 时允许匹配的内置核心短名（不收入 `find`/`wait`/`kill`/`jobs`/`task`/`guide`/`snapshot` 等高撞名短词）。
     */
    readonly shortKeys?: readonly string[];
    readonly zh: string;
    readonly en: string;
    readonly category: string;
}

export interface ToolIdentity {
    /** 尽量完整的工具标识（优先 `toolId`，缺省退回 `toolName`）。 */
    readonly fullId: string;
    /** 若带有命名空间分隔符（`__`、`:`、`/`、`.`），拆出的来源插件/命名空间名；无命名空间为 null。 */
    readonly plugin: string | null;
}

/**
 * 全仓已登记的内置工具可读名称映射表。
 * 只有命中完整内置 ID 或无 `toolId` 时的核心内置短名白名单才返回内置中文动作名；
 * 未知或第三方工具返回通用说法（“执行操作” / “Run action”），并由审批卡完整展示工具 ID 与来源插件。
 */
export const ALL_KNOWN_TOOL_MAPPINGS: readonly ToolMappingEntry[] = [
    // 内置 Agent 核心工具
    {keys: ["nbook.agent.read"], shortKeys: ["read"], zh: "读取文件", en: "Read file", category: "agent"},
    {keys: ["nbook.agent.view-image", "nbook.agent.view_image"], shortKeys: ["view_image"], zh: "查看图片", en: "View image", category: "agent"},
    {keys: ["nbook.agent.write"], shortKeys: ["write"], zh: "写入文件", en: "Write file", category: "agent"},
    {keys: ["nbook.agent.edit", "nbook.agent.edit-replace"], shortKeys: ["edit", "edit-replace"], zh: "修改文件", en: "Edit file", category: "agent"},
    {keys: ["nbook.agent.apply-patch", "nbook.agent.apply_patch"], shortKeys: ["apply_patch"], zh: "应用补丁", en: "Apply patch", category: "agent"},
    {keys: ["nbook.agent.grep"], shortKeys: ["grep"], zh: "搜索正文", en: "Search text", category: "agent"},
    {keys: ["nbook.agent.glob"], shortKeys: ["glob"], zh: "查找文件", en: "Find files", category: "agent"},
    {keys: ["nbook.agent.shell", "nbook.agent.bash"], shortKeys: ["shell", "bash"], zh: "运行命令", en: "Run command", category: "agent"},
    {keys: ["nbook.agent.eval"], shortKeys: ["eval"], zh: "运行脚本", en: "Run script", category: "agent"},
    {keys: ["nbook.agent.ask", "nbook.agent.ask-form"], shortKeys: ["ask", "ask-form", "request_user_input"], zh: "向你提问", en: "Ask you", category: "agent"},
    {keys: ["nbook.agent.switch-mode", "nbook.agent.switch_mode"], shortKeys: ["switch_mode"], zh: "切换模式", en: "Switch mode", category: "agent"},
    {keys: ["nbook.agent.execute-sql", "nbook.agent.sql"], zh: "查询数据", en: "Query data", category: "agent"},

    // 子代理、后台活与任务清单（高撞名短词 wait/kill/jobs/task 只认完整内置 ID）
    {keys: ["nbook.agent.spawn"], shortKeys: ["agent_spawn"], zh: "派发任务", en: "Assign task", category: "subagent"},
    {keys: ["nbook.agent.send"], shortKeys: ["agent_send"], zh: "转达任务消息", en: "Message task", category: "subagent"},
    {keys: ["nbook.agent.answer"], shortKeys: ["agent_answer"], zh: "回复子任务", en: "Reply to task", category: "subagent"},
    {keys: ["agent.wait", "nbook.agent.wait"], zh: "等待任务完成", en: "Wait for task", category: "subagent"},
    {keys: ["agent.kill", "nbook.agent.kill"], zh: "停止任务", en: "Stop task", category: "subagent"},
    {keys: ["agent.jobs", "nbook.agent.jobs"], zh: "查看任务进展", en: "Check task status", category: "subagent"},
    {keys: ["nbook.agent.task", "nbook.agent.create-task", "nbook.agent.update-task", "nbook.agent.list-tasks", "nbook.agent.get-task"], zh: "管理任务清单", en: "Manage tasks", category: "subagent"},
    {keys: ["nbook.agent.create-agent", "nbook.agent.invoke-agent", "nbook.agent.detach-agent", "nbook.agent.report-result"], zh: "协作任务", en: "Collaborate", category: "subagent"},

    // 世界设定（nbook.canon.*）
    {keys: ["nbook.canon.lookup"], shortKeys: ["canon_lookup"], zh: "查找设定", en: "Search canon", category: "canon"},
    {keys: ["nbook.canon.read"], shortKeys: ["canon_read"], zh: "读取设定", en: "Read canon", category: "canon"},
    {keys: ["nbook.canon.tree"], shortKeys: ["canon_tree"], zh: "浏览设定目录", en: "Browse canon", category: "canon"},
    {keys: ["nbook.canon.write"], shortKeys: ["canon_write"], zh: "写入设定", en: "Update canon", category: "canon"},

    // 联网搜索与抓取（nbook.web.*）
    {keys: ["nbook.web.search"], shortKeys: ["web_search"], zh: "联网搜索", en: "Web search", category: "web"},
    {keys: ["nbook.web.fetch"], shortKeys: ["web_fetch"], zh: "读取网页", en: "Fetch webpage", category: "web"},

    // 工作流（nbook.workflow.*）
    {keys: ["nbook.workflow.list"], shortKeys: ["workflow_list"], zh: "查看工作流列表", en: "List workflows", category: "workflow"},
    {keys: ["nbook.workflow.run"], shortKeys: ["workflow_run", "run_workflow"], zh: "运行工作流", en: "Run workflow", category: "workflow"},
    {keys: ["nbook.workflow.status"], shortKeys: ["workflow_status"], zh: "查看工作流进展", en: "Check workflow status", category: "workflow"},
    {keys: ["nbook.workflow.stop"], shortKeys: ["workflow_stop"], zh: "停止工作流", en: "Stop workflow", category: "workflow"},

    // 作品管理（nbook.projects.*）
    {keys: ["nbook.projects.list"], shortKeys: ["project_list"], zh: "列出作品", en: "List projects", category: "projects"},
    {keys: ["nbook.projects.info"], shortKeys: ["project_info"], zh: "查看作品信息", en: "Inspect project", category: "projects"},
    {keys: ["nbook.projects.create"], shortKeys: ["project_create"], zh: "新建作品", en: "Create project", category: "projects"},
    {keys: ["nbook.projects.add"], shortKeys: ["project_add"], zh: "导入作品", en: "Add project", category: "projects"},
    {keys: ["nbook.projects.check"], shortKeys: ["project_check"], zh: "检查作品结构", en: "Check project", category: "projects"},
    {keys: ["nbook.projects.fix"], shortKeys: ["project_fix"], zh: "修复作品结构", en: "Fix project", category: "projects"},

    // 扫榜采风（nbook.radar.*）
    {keys: ["nbook.radar.overview"], shortKeys: ["radar_overview"], zh: "查看榜单概览", en: "View radar overview", category: "radar"},
    {keys: ["nbook.radar.status"], shortKeys: ["radar_status"], zh: "查看采风状态", en: "Check radar status", category: "radar"},
    {keys: ["nbook.radar.collect"], shortKeys: ["radar_collect"], zh: "采集榜单", en: "Collect rankings", category: "radar"},
    {keys: ["nbook.radar.collect-chapters", "nbook.radar.collect_chapters"], shortKeys: ["radar_collect_chapters"], zh: "采集样本章节", en: "Collect sample chapters", category: "radar"},
    {keys: ["nbook.radar.sample-works", "nbook.radar.sample_works"], shortKeys: ["radar_sample_works"], zh: "查看样本作品", en: "Inspect sample works", category: "radar"},
    {keys: ["nbook.radar.work-timeline", "nbook.radar.work_timeline"], shortKeys: ["radar_work_timeline"], zh: "查看榜单趋势", en: "View ranking timeline", category: "radar"},
    {keys: ["nbook.radar.hot-paragraphs", "nbook.radar.hot_paragraphs"], shortKeys: ["radar_hot_paragraphs"], zh: "查看热门段落", en: "Inspect hot paragraphs", category: "radar"},
    {keys: ["nbook.radar.export-stylelab", "nbook.radar.export_stylelab"], shortKeys: ["radar_export_stylelab"], zh: "导出文风样本", en: "Export style samples", category: "radar"},

    // 页面引导（nbook.page-agent.*，只认完整内置 ID，避免与第三方 find/snapshot/screenshot/highlight 撞名）
    {keys: ["nbook.page-agent.snapshot"], zh: "查看界面结构", en: "Inspect page", category: "page-agent"},
    {keys: ["nbook.page-agent.find"], zh: "查找界面元素", en: "Find page element", category: "page-agent"},
    {keys: ["nbook.page-agent.screenshot"], zh: "截取画面", en: "Capture screenshot", category: "page-agent"},
    {keys: ["nbook.page-agent.highlight"], zh: "高亮界面位置", en: "Highlight element", category: "page-agent"},

    // 问题反馈（nbook.feedback.*）
    {keys: ["nbook.feedback.draft"], shortKeys: ["feedback_draft"], zh: "起草反馈", en: "Draft feedback", category: "feedback"},
    {keys: ["nbook.feedback.report", "nbook.feedback.report-issue"], shortKeys: ["report_issue"], zh: "提交问题反馈", en: "Report issue", category: "feedback"},

    // MCP 与剧情图谱（guide 只认完整内置 ID）
    {keys: ["nbook.mcp.guide"], zh: "查看使用说明", en: "Read guide", category: "mcp"},
    {keys: ["nbstory.query"], shortKeys: ["story_query"], zh: "查询剧情图谱", en: "Query story graph", category: "story"},
    {keys: ["nbstory.ask"], shortKeys: ["story_ask"], zh: "询问剧情图谱", en: "Ask story graph", category: "story"},
];

const FULL_ID_LOOKUP = new Map<string, ToolMappingEntry>();
const CORE_SHORT_LOOKUP = new Map<string, ToolMappingEntry>();
for (const entry of ALL_KNOWN_TOOL_MAPPINGS) {
    for (const key of entry.keys) FULL_ID_LOOKUP.set(key.toLowerCase(), entry);
    if (entry.shortKeys !== undefined) {
        for (const shortKey of entry.shortKeys) CORE_SHORT_LOOKUP.set(shortKey.toLowerCase(), entry);
    }
}

const BUILTIN_NAMESPACES = ["nbook.", "nbstory.", "agent."];
/** `.`、`/`、`:`、`__` 均视作命名空间分隔符（覆盖插件点分、斜杠、冒号与 MCP 双下划线）。 */
const NAMESPACE_SEP = /[./:]|__/u;

function hasNamespace(value: string): boolean {
    return NAMESPACE_SEP.test(value);
}

function isBuiltinNamespace(value: string): boolean {
    const lower = value.toLowerCase();
    return BUILTIN_NAMESPACES.some((prefix) => lower.startsWith(prefix));
}

function pickLocale(entry: ToolMappingEntry, locale: AgentLocale): string {
    return locale === "en-US" ? entry.en : entry.zh;
}

/** 精确解析已确认的内置工具表项；带第三方命名空间或未确认身份的返回 null。 */
function resolveBuiltinEntry(toolId: string | undefined, toolName: string | undefined): ToolMappingEntry | null {
    const id = toolId?.trim() ?? "";
    const name = toolName?.trim() ?? "";

    if (id !== "") {
        const lowerId = id.toLowerCase();
        const byFull = FULL_ID_LOOKUP.get(lowerId);
        if (byFull !== undefined) return byFull;
        if (hasNamespace(id)) {
            // 非内置命名空间（含 `.`/`/`/`:`/`__`）绝不借用短名冒充内置工具。
            return null;
        }
        // 未带命名空间的 id 仅查核心短名白名单。
        return CORE_SHORT_LOOKUP.get(lowerId) ?? null;
    }

    if (name !== "") {
        const lowerName = name.toLowerCase();
        const byFull = FULL_ID_LOOKUP.get(lowerName);
        if (byFull !== undefined) return byFull;
        if (hasNamespace(name)) return null;
        return CORE_SHORT_LOOKUP.get(lowerName) ?? null;
    }

    return null;
}

/** 该工具是否已确认属于内置受信任工具表（审批卡据此决定是否必须常显原始工具 ID 与插件来源）。 */
export function isTrustedBuiltinTool(toolId: string | undefined, toolName: string | undefined): boolean {
    return resolveBuiltinEntry(toolId, toolName) !== null;
}

/**
 * 提取工具的完整标识与来源插件/命名空间名，供未知/第三方工具审批卡常显，防盲批与误永久授权。
 * - `mcp__github__find` → `{fullId: "mcp__github__find", plugin: "mcp / github"}`
 * - `github:wait` → `{fullId: "github:wait", plugin: "github"}`
 * - `acme.plugin.delete_all` → `{fullId: "acme.plugin.delete_all", plugin: "acme.plugin"}`
 * - `acme/delete_all` → `{fullId: "acme/delete_all", plugin: "acme"}`
 */
export function describeToolIdentity(toolId: string | undefined, toolName: string | undefined): ToolIdentity {
    const id = toolId?.trim() ?? "";
    const name = toolName?.trim() ?? "";
    const fullId = id !== "" ? id : name;
    if (fullId === "") return {fullId: "", plugin: null};

    if (fullId.includes("__")) {
        const parts = fullId.split("__").filter((part) => part !== "");
        if (parts.length >= 2) return {fullId, plugin: parts.slice(0, -1).join(" / ")};
    }
    const colon = fullId.lastIndexOf(":");
    if (colon > 0) {
        return {fullId, plugin: fullId.slice(0, colon)};
    }
    const slash = fullId.lastIndexOf("/");
    if (slash > 0) {
        return {fullId, plugin: fullId.slice(0, slash)};
    }
    const dot = fullId.lastIndexOf(".");
    if (dot > 0) {
        return {fullId, plugin: fullId.slice(0, dot)};
    }
    return {fullId, plugin: null};
}

/**
 * 把确认的内置工具 ID 或核心短名转为给人看的动作说法。
 * 带第三方命名空间（`.`、`/`、`:`、`__`）或不在白名单里的工具绝不借用短名冒充内置工具，统一返回“执行操作”/“Run action”。
 */
export function humanizeToolAction(toolId: string | undefined, toolName: string | undefined, locale: AgentLocale = "zh-CN"): string {
    const entry = resolveBuiltinEntry(toolId, toolName);
    if (entry !== null) return pickLocale(entry, locale);
    const id = toolId?.trim() ?? "";
    if (id !== "" && isBuiltinNamespace(id)) {
        const tail = id.split(/[./]/u).at(-1)?.toLowerCase() ?? "";
        if (tail.startsWith("list-") || tail.startsWith("list_")) {
            return locale === "en-US" ? "List items" : "列出内容";
        }
    }
    return locale === "en-US" ? "Run action" : "执行操作";
}

/**
 * 格式化嵌套调用（`within`）的外层工具名：确认内置工具用中文动作名，非内置/第三方工具直接显示完整 ID，绝不冒充内置工具。
 */
export function formatWithinTool(within: {readonly tool: string; readonly toolId?: string}, locale: AgentLocale = "zh-CN"): string {
    if (isTrustedBuiltinTool(within.toolId, within.tool)) {
        return humanizeToolAction(within.toolId, within.tool, locale);
    }
    const identity = describeToolIdentity(within.toolId, within.tool);
    return identity.fullId !== "" ? identity.fullId : humanizeToolAction(within.toolId, within.tool, locale);
}

// ─── 内部资源 URI 可读化 ────────────────────────────────────────────────

const PREFIX_WITH_SCOPE = /^(?:projects|bots|sessions|profiles|temps):\/\/[^/]+\/(.+)$/iu;
const PREFIX_DIRECT = /^(?:project|bot|session|profile|tmp|user):\/\/(.+)$/iu;
const EMBEDDED_URI = /(?:projects|bots|sessions|profiles|temps|project|bot|session|profile|tmp|user):\/\/[^\s,，;；·]+/giu;

function decodeSafe(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

/**
 * 剥离内部资源地址的 URI 方案与域前缀：`projects://starflaw/正文/第42章_残炉.md` → `正文 / 第42章_残炉.md`。
 * 完整原始地址由调用方留给悬停 `title`。
 */
export function formatDisplayAddress(raw: string): string {
    const trimmed = raw.trim();
    if (trimmed === "") return "";
    const scoped = PREFIX_WITH_SCOPE.exec(trimmed);
    const direct = scoped === null ? PREFIX_DIRECT.exec(trimmed) : null;
    const inner = scoped?.[1] ?? direct?.[1];
    if (inner === undefined) return trimmed;
    const decoded = decodeSafe(inner).replace(/^\/+/u, "");
    if (decoded === "") return trimmed;
    const parts = decoded.split("/").filter((part) => part !== "");
    return parts.join(" / ");
}

/** 替换一段工具摘要文字里的所有内部资源 URI（保留后面的字数、逗号等多段结构）。 */
export function formatSummaryAddresses(summary: string): string {
    if (summary === "" || !summary.includes("://")) return summary;
    return summary.replace(EMBEDDED_URI, (match) => formatDisplayAddress(match));
}

const CHAPTER_PREFIX = /^第[零一二三四五六七八九十百千万两\d]+[章回卷节篇幕][_\-\s　：:]+(.+)$/u;

/**
 * 从路径或内部 URI 提取面向作者的短对象名：
 * - Markdown 章节文件 `第42章_残炉.md` → `《残炉》`；`第一章.md` → `《第一章》`；
 * - 其他普通文件保留文件名（如 `notes.txt`）。
 */
export function formatObjectTitle(rawAddress: string, locale: AgentLocale = "zh-CN"): string {
    const display = formatDisplayAddress(rawAddress);
    if (display === "") return "";
    const file = display.split(" / ").at(-1)?.trim() ?? display;
    if (file === "") return "";
    const isMarkdown = /\.(?:md|markdown)$/iu.test(file);
    if (!isMarkdown) return file;
    const stem = file.replace(/\.(?:md|markdown)$/iu, "").trim();
    if (stem === "") return file;
    const chapter = CHAPTER_PREFIX.exec(stem);
    const title = chapter?.[1]?.trim() || stem;
    return locale === "en-US" ? `“${title}”` : `《${title}》`;
}

// ─── 审批一句话摘要 ─────────────────────────────────────────────────────

const EDIT_KEYS = new Set(["edit", "edit-replace", "nbook.agent.edit", "nbook.agent.edit-replace", "apply_patch", "nbook.agent.apply-patch", "nbook.agent.apply_patch"]);
const WRITE_KEYS = new Set(["write", "nbook.agent.write"]);

function approvalTargetPath(item: Pick<PendingApprovalView, "args" | "preview">): string | null {
    if (item.args !== null && typeof item.args === "object" && !Array.isArray(item.args)) {
        const direct = item.args.path ?? item.args.file_path;
        if (typeof direct === "string" && direct.trim() !== "") return direct.trim();
    }
    if (item.preview.state === "ready" && item.preview.files.length > 0) {
        const first = item.preview.files[0]?.address;
        if (typeof first === "string" && first.trim() !== "") return first.trim();
    }
    return null;
}

/**
 * 为待处理汇总行、停靠区收起条和读屏播报生成自然人话的审批摘要：
 * 确认内置的改稿/写文件工具写成“修改《残炉》”“写入《大纲》”；第三方/未知工具绝不冒充内置文件改动。
 */
export function formatApprovalSummary(
    item: Pick<PendingApprovalView, "tool" | "toolId" | "title" | "args" | "preview">,
    locale: AgentLocale = "zh-CN",
): string {
    if (item.title !== undefined && item.title.trim() !== "") return item.title.trim();

    if (isTrustedBuiltinTool(item.toolId, item.tool)) {
        const key = (item.toolId ?? item.tool).trim().toLowerCase();
        const target = approvalTargetPath(item);
        if (target !== null && (EDIT_KEYS.has(key) || WRITE_KEYS.has(key))) {
            const objectTitle = formatObjectTitle(target, locale);
            if (objectTitle !== "") {
                if (locale === "en-US") {
                    return `${EDIT_KEYS.has(key) ? "Edit" : "Write"} ${objectTitle}`;
                }
                const verb = EDIT_KEYS.has(key) ? "修改" : "写入";
                return objectTitle.startsWith("《") ? `${verb}${objectTitle}` : `${verb} ${objectTitle}`;
            }
        }
    }

    return humanizeToolAction(item.toolId, item.tool, locale);
}
