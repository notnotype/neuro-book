/** 开放工具在 MCP 里的样子（docs/specs/agent/mcp-server.md 输出 5 到 9）：名字、清单、`guide` 与结果。 */

import type {CallToolResult, Tool} from "@modelcontextprotocol/server";

import type {ExternalCallResult, ExternalGuide, ExternalProject, ExternalToolItem} from "nbook/plugins/agent/shared/contracts";

export const GUIDE_TOOL = "guide";

/** 各家模型接口收得下的工具名。 */
const MCP_NAME = /^[A-Za-z0-9_-]{1,64}$/u;

export interface NamedTools {
    /** MCP 里的名字 → 工具。 */
    readonly tools: ReadonlyMap<string, ExternalToolItem>;
    /** 没列出来的：换完名字撞了（含撞上 `guide`）或不合规。 */
    readonly conflicts: readonly string[];
}

/** 对外名里的 `.` 换成 `_`（`canon.edit` → `canon_edit`）。撞名的几个都不列：留下哪一个都可能不是对方要的那个。 */
export function namedTools(items: readonly ExternalToolItem[]): NamedTools {
    const groups = new Map<string, ExternalToolItem[]>();
    for (const item of items) {
        const name = item.name.replaceAll(".", "_");
        groups.set(name, [...(groups.get(name) ?? []), item]);
    }
    const tools = new Map<string, ExternalToolItem>();
    const conflicts: string[] = [];
    for (const [name, group] of groups) {
        if (group.length === 1 && name !== GUIDE_TOOL && MCP_NAME.test(name)) tools.set(name, group[0]!);
        else conflicts.push(...group.map((item) => item.id));
    }
    return {tools, conflicts};
}

export function toolList({tools}: NamedTools): Tool[] {
    return [
        {
            name: GUIDE_TOOL,
            description: "开工前先调一次：交回这条连接绑定的作品、作品与用户的规则文件，以及在 NeuroBook 里工作与写作的约定。不写任何东西。",
            inputSchema: {type: "object", properties: {}, additionalProperties: false},
            annotations: {readOnlyHint: true},
        },
        ...[...tools].map(([name, item]): Tool => ({
            name,
            description: item.description,
            inputSchema: item.parameters as Tool["inputSchema"],
            ...(item.effect === "read" ? {annotations: {readOnlyHint: true}} : {}),
        })),
    ];
}

/** 失败：第一行是码，外部 Agent 与人都先看到它。 */
export function failed(code: string, text: string): CallToolResult {
    return {isError: true, content: [{type: "text", text: `${code}\n${text}`}]};
}

/**
 * 有的工具把数据放在结构化值里、文字只写摘要（`canon_history` 的文字只有条数）：结构化值以 JSON 作第二段文字交出，外部 Agent 拿到的
 * 与命令行 `nbook tool call` 的 `details` 是同一份。不用 `structuredContent`：它要配 `outputSchema`，工具没有声明返回的形状。
 */
export function toolResult(result: ExternalCallResult): CallToolResult {
    const tail = result.truncated !== true ? "" : `\n\n（结果太长，后面的没有给出${result.artifact === undefined ? "" : `；全文在 ${result.artifact}，用 read 分页读`}）`;
    const details = result.details === undefined ? [] : [{type: "text" as const, text: JSON.stringify(result.details)}];
    if (result.status === "error") {
        const refused = failed(result.code ?? "tool-failed", `${result.text}${tail}`);
        return {...refused, content: [...refused.content, ...details]};
    }
    return {content: [
        {type: "text", text: `${result.text}${tail}`},
        ...details,
        ...(result.images ?? []).map((image) => ({type: "image" as const, data: image.data, mimeType: image.mime})),
    ]};
}

/** 连接时的说明：客户端把它放进模型的上下文，只写不看就会做错的。 */
export function instructionsFor(project: ExternalProject | null, missing: string | null): string {
    const book = missing !== null
        ? `这条连接指向的作品“${missing}”在 NeuroBook 里找不到，工具都会失败；请用户检查 MCP 配置里的 project。`
        : project === null
            ? "这条连接没有绑定作品：要作品的工具都写 project 参数（短名，用 project_list 看），文件写成 projects://<短名>/…。"
            : `这条连接绑定作品“${project.name}”：它的文件写成 project://…（例如 project://manuscripts.binder），也可以写别的作品的 projects://<短名>/…。`;
    return [
        "NeuroBook 是本地的长篇写作工作区。这里的工具与它自己的 Agent 用的是同一套：正文、设定与剧情。",
        book,
        "开工前先调 guide。",
        "用户把审批设成先问时，写入会停在 NeuroBook 的窗口里等批准，最长 5 分钟；被拒绝时照用户的话改，不要换个写法重试。",
        "写代码、运行命令、读写文件用你自己的工具就好。改世界设定与剧情账优先用这里的工具：账本前后一致，改动的来源也记得下来。",
        "不要直接修改作品的 `.nbook/` 目录：里面是 NeuroBook 的控制数据，改坏了作品可能打不开。",
    ].join("\n");
}

export function guideText({project, rules, guide}: ExternalGuide): string {
    const book = project === null ? "没有绑定作品。" : `作品：${project.name}（id ${project.id}，目录 ${project.path}）`;
    const files = rules.map((rule) => rule.exists ? `## ${rule.address}\n\n${rule.text ?? "（读不出内容）"}` : `## ${rule.address}\n\n（没有这个文件）`);
    return [book, "# 规则文件", ...files, "# 工作", guide.work, "# 写作", guide.writing].join("\n\n");
}
