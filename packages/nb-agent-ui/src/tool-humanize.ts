/**
 * 工具名与内部资源地址的人类可读化：
 * - 统一把内部工具 ID / 英文工具名映射成面向作者的中文（或英文）说法，未知工具兜底“执行操作”，绝不向界面泄露英文内部名；
 * - 剥离内部 URI 方案前缀（`projects://<ref>/...`、`project://...`、`bots://<id>/...` 等），保留目录与文件名，原完整地址留给悬停提示；
 * - 提取章节与文档短名（`第42章_残炉.md` → `《残炉》`），用于待处理汇总行与停靠区摘要（“1 件等你 · 修改《残炉》”）。
 */

import type {AgentLocale, PendingApprovalView} from "./types";

export interface ToolMappingEntry {
    /** 精确匹配的工具 ID 或短名（按小写比对）。 */
    readonly keys: readonly string[];
    readonly zh: string;
    readonly en: string;
    readonly category: string;
}

/**
 * 全仓已登记工具的可读名称映射表。
 * 新增内置或官方插件工具时在此补充；未登记的工具一律退回通用说法（“执行操作” / “Run action”），不裸露英文内部名。
 */
export const ALL_KNOWN_TOOL_MAPPINGS: readonly ToolMappingEntry[] = [
    // 内置 Agent 核心工具
    {keys: ["read", "nbook.agent.read"], zh: "读取文件", en: "Read file", category: "agent"},
    {keys: ["view_image", "nbook.agent.view-image", "nbook.agent.view_image"], zh: "查看图片", en: "View image", category: "agent"},
    {keys: ["write", "nbook.agent.write"], zh: "写入文件", en: "Write file", category: "agent"},
    {keys: ["edit", "edit-replace", "nbook.agent.edit", "nbook.agent.edit-replace"], zh: "修改文件", en: "Edit file", category: "agent"},
    {keys: ["apply_patch", "nbook.agent.apply-patch", "nbook.agent.apply_patch"], zh: "应用补丁", en: "Apply patch", category: "agent"},
    {keys: ["grep", "nbook.agent.grep"], zh: "搜索正文", en: "Search text", category: "agent"},
    {keys: ["glob", "nbook.agent.glob"], zh: "查找文件", en: "Find files", category: "agent"},
    {keys: ["shell", "bash", "nbook.agent.shell", "nbook.agent.bash"], zh: "运行命令", en: "Run command", category: "agent"},
    {keys: ["eval", "nbook.agent.eval"], zh: "运行脚本", en: "Run script", category: "agent"},
    {keys: ["ask", "ask-form", "request_user_input", "nbook.agent.ask", "nbook.agent.ask-form"], zh: "向你提问", en: "Ask you", category: "agent"},
    {keys: ["switch_mode", "nbook.agent.switch-mode", "nbook.agent.switch_mode"], zh: "切换模式", en: "Switch mode", category: "agent"},
    {keys: ["execute_sql"], zh: "查询数据", en: "Query data", category: "agent"},

    // 子代理、后台活与任务清单
    {keys: ["agent_spawn", "nbook.agent.spawn"], zh: "派发任务", en: "Assign task", category: "subagent"},
    {keys: ["agent_send", "nbook.agent.send"], zh: "转达任务消息", en: "Message task", category: "subagent"},
    {keys: ["agent_answer", "nbook.agent.answer"], zh: "回复子任务", en: "Reply to task", category: "subagent"},
    {keys: ["agent.wait", "wait", "nbook.agent.wait"], zh: "等待任务完成", en: "Wait for task", category: "subagent"},
    {keys: ["agent.kill", "kill", "nbook.agent.kill"], zh: "停止任务", en: "Stop task", category: "subagent"},
    {keys: ["agent.jobs", "jobs", "nbook.agent.jobs"], zh: "查看任务进展", en: "Check task status", category: "subagent"},
    {keys: ["task", "create_task", "update_task", "list_tasks", "get_task"], zh: "管理任务清单", en: "Manage tasks", category: "subagent"},
    {keys: ["create_agent", "invoke_agent", "detach_agent", "report_result"], zh: "协作任务", en: "Collaborate", category: "subagent"},

    // 世界设定（nbook.canon.*）
    {keys: ["canon_lookup", "nbook.canon.lookup"], zh: "查找设定", en: "Search canon", category: "canon"},
    {keys: ["canon_read", "nbook.canon.read"], zh: "读取设定", en: "Read canon", category: "canon"},
    {keys: ["canon_tree", "nbook.canon.tree"], zh: "浏览设定目录", en: "Browse canon", category: "canon"},
    {keys: ["canon_write", "nbook.canon.write"], zh: "写入设定", en: "Update canon", category: "canon"},

    // 联网搜索与抓取（nbook.web.*）
    {keys: ["web_search", "nbook.web.search"], zh: "联网搜索", en: "Web search", category: "web"},
    {keys: ["web_fetch", "nbook.web.fetch"], zh: "读取网页", en: "Fetch webpage", category: "web"},

    // 工作流（nbook.workflow.*）
    {keys: ["workflow_list", "nbook.workflow.list"], zh: "查看工作流列表", en: "List workflows", category: "workflow"},
    {keys: ["workflow_run", "run_workflow", "nbook.workflow.run"], zh: "运行工作流", en: "Run workflow", category: "workflow"},
    {keys: ["workflow_status", "nbook.workflow.status"], zh: "查看工作流进展", en: "Check workflow status", category: "workflow"},
    {keys: ["workflow_stop", "nbook.workflow.stop"], zh: "停止工作流", en: "Stop workflow", category: "workflow"},

    // 作品管理（nbook.projects.*）
    {keys: ["project_list", "nbook.projects.list"], zh: "列出作品", en: "List projects", category: "projects"},
    {keys: ["project_info", "nbook.projects.info"], zh: "查看作品信息", en: "Inspect project", category: "projects"},
    {keys: ["project_create", "nbook.projects.create"], zh: "新建作品", en: "Create project", category: "projects"},
    {keys: ["project_add", "nbook.projects.add"], zh: "导入作品", en: "Add project", category: "projects"},
    {keys: ["project_check", "nbook.projects.check"], zh: "检查作品结构", en: "Check project", category: "projects"},
    {keys: ["project_fix", "nbook.projects.fix"], zh: "修复作品结构", en: "Fix project", category: "projects"},

    // 扫榜采风（nbook.radar.*）
    {keys: ["radar_overview", "nbook.radar.overview"], zh: "查看榜单概览", en: "View radar overview", category: "radar"},
    {keys: ["radar_status", "nbook.radar.status"], zh: "查看采风状态", en: "Check radar status", category: "radar"},
    {keys: ["radar_collect", "nbook.radar.collect"], zh: "采集榜单", en: "Collect rankings", category: "radar"},
    {keys: ["radar_collect_chapters", "nbook.radar.collect-chapters", "nbook.radar.collect_chapters"], zh: "采集样本章节", en: "Collect sample chapters", category: "radar"},
    {keys: ["radar_sample_works", "nbook.radar.sample-works", "nbook.radar.sample_works"], zh: "查看样本作品", en: "Inspect sample works", category: "radar"},
    {keys: ["radar_work_timeline", "nbook.radar.work-timeline", "nbook.radar.work_timeline"], zh: "查看榜单趋势", en: "View ranking timeline", category: "radar"},
    {keys: ["radar_hot_paragraphs", "nbook.radar.hot-paragraphs", "nbook.radar.hot_paragraphs"], zh: "查看热门段落", en: "Inspect hot paragraphs", category: "radar"},
    {keys: ["radar_export_stylelab", "nbook.radar.export-stylelab", "nbook.radar.export_stylelab"], zh: "导出文风样本", en: "Export style samples", category: "radar"},

    // 页面引导（nbook.page-agent.*）
    {keys: ["snapshot", "nbook.page-agent.snapshot"], zh: "查看界面结构", en: "Inspect page", category: "page-agent"},
    {keys: ["find", "nbook.page-agent.find"], zh: "查找界面元素", en: "Find page element", category: "page-agent"},
    {keys: ["screenshot", "nbook.page-agent.screenshot"], zh: "截取画面", en: "Capture screenshot", category: "page-agent"},
    {keys: ["highlight", "nbook.page-agent.highlight"], zh: "高亮界面位置", en: "Highlight element", category: "page-agent"},

    // 问题反馈（nbook.feedback.*）
    {keys: ["feedback_draft", "nbook.feedback.draft"], zh: "起草反馈", en: "Draft feedback", category: "feedback"},
    {keys: ["report_issue", "nbook.feedback.report", "nbook.feedback.report-issue"], zh: "提交问题反馈", en: "Report issue", category: "feedback"},

    // MCP 与剧情图谱
    {keys: ["guide", "nbook.mcp.guide"], zh: "查看使用说明", en: "Read guide", category: "mcp"},
    {keys: ["story_query", "nbstory.query"], zh: "查询剧情图谱", en: "Query story graph", category: "story"},
    {keys: ["story_ask", "nbstory.ask"], zh: "询问剧情图谱", en: "Ask story graph", category: "story"},
];

const LOOKUP = new Map<string, ToolMappingEntry>();
for (const entry of ALL_KNOWN_TOOL_MAPPINGS) {
    for (const key of entry.keys) LOOKUP.set(key.toLowerCase(), entry);
}

const BUILTIN_NAMESPACES = ["nbook.", "nbstory.", "agent."];
const HAS_CJK = /[\u4e00-\u9fff]/u;

function pickLocale(entry: ToolMappingEntry, locale: AgentLocale): string {
    return locale === "en-US" ? entry.en : entry.zh;
}

/**
 * 把工具 ID 或英文短名转为给人看的动作说法。
 * 带第三方命名空间的未知工具 ID（如 `acme.tools.shell`）不借用短名冒充内置工具，直接返回通用说法“执行操作”。
 */
export function humanizeToolAction(toolId: string | undefined, toolName: string | undefined, locale: AgentLocale = "zh-CN"): string {
    const id = toolId?.trim() ?? "";
    const name = toolName?.trim() ?? "";

    if (id !== "") {
        const byId = LOOKUP.get(id.toLowerCase());
        if (byId !== undefined) return pickLocale(byId, locale);
        // 带有第三方命名空间但不在表里：避免按末段短名误判为内置工具。
        const lowerId = id.toLowerCase();
        const isNamespaced = id.includes(".") || id.includes("/");
        if (isNamespaced && !BUILTIN_NAMESPACES.some((prefix) => lowerId.startsWith(prefix))) {
            return locale === "en-US" ? "Run action" : "执行操作";
        }
    }

    if (name !== "") {
        const byName = LOOKUP.get(name.toLowerCase());
        if (byName !== undefined) return pickLocale(byName, locale);
        if (name.toLowerCase().startsWith("list_")) {
            return locale === "en-US" ? "List items" : "列出内容";
        }
        if (HAS_CJK.test(name)) return name;
    }

    if (id !== "") {
        const tail = id.split(/[./]/u).at(-1) ?? "";
        if (tail !== "") {
            const byTail = LOOKUP.get(tail.toLowerCase());
            if (byTail !== undefined) return pickLocale(byTail, locale);
            if (tail.toLowerCase().startsWith("list_")) {
                return locale === "en-US" ? "List items" : "列出内容";
            }
        }
    }

    return locale === "en-US" ? "Run action" : "执行操作";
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
 * 如“修改《残炉》”“写入《大纲》”“运行命令”“写入设定”，不出现“要你批准 edit”等英文内部名。
 */
export function formatApprovalSummary(
    item: Pick<PendingApprovalView, "tool" | "toolId" | "title" | "args" | "preview">,
    locale: AgentLocale = "zh-CN",
): string {
    if (item.title !== undefined && item.title.trim() !== "") return item.title.trim();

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

    return humanizeToolAction(item.toolId, item.tool, locale);
}
