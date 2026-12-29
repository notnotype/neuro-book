/**
 * 将用户层 `nbook.agent/permissionRules` 中的结构化权限规则翻译为普通作者看得懂的人话（`ExternalAccessPage.vue` 展开区使用）。
 * 只解释规则在管哪个工具、什么条件和放行/询问/拒绝动作，不暴露内部 AST 形状。
 */

import type {Rule, RuleAction} from "../shared/permissions";

export interface PermissionRuleCopy {
    readonly actionAllow: string;
    readonly actionAsk: string;
    readonly actionDeny: string;
    readonly allTools: string;
    readonly commandPrefix: string;
    readonly pathWritePrefix: string;
    readonly pathReadPrefix: string;
    readonly pathAnyPrefix: string;
    readonly argPrefix: string;
    readonly conditionJoiner: string;
    readonly notPrefix: string;
    readonly anyJoiner: string;
    readonly toolLabels: Readonly<Record<string, string>>;
}

export const ZH_PERMISSION_RULE_COPY: PermissionRuleCopy = {
    actionAllow: "允许",
    actionAsk: "每次先问",
    actionDeny: "拒绝",
    allTools: "所有工具",
    commandPrefix: "运行命令：",
    pathWritePrefix: "修改路径：",
    pathReadPrefix: "读取路径：",
    pathAnyPrefix: "访问路径：",
    argPrefix: "参数 ",
    conditionJoiner: "，且 ",
    notPrefix: "非（",
    anyJoiner: " 或 ",
    toolLabels: {
        "write": "写入文件（write）",
        "nbook.agent.write": "写入文件（write）",
        "edit": "编辑文件（edit）",
        "edit-replace": "编辑文件（edit）",
        "nbook.agent.edit": "编辑文件（edit）",
        "nbook.agent.edit-replace": "编辑文件（edit）",
        "read": "读取文件（read）",
        "nbook.agent.read": "读取文件（read）",
        "grep": "搜索文本（grep）",
        "nbook.agent.grep": "搜索文本（grep）",
        "glob": "查找文件（glob）",
        "nbook.agent.glob": "查找文件（glob）",
        "shell": "运行终端命令（shell）",
        "nbook.agent.shell": "运行终端命令（shell）",
        "eval": "执行批量脚本（eval）",
        "nbook.agent.eval": "执行批量脚本（eval）",
        "canon_write": "写入世界设定（canon_write）",
        "canon_edit": "修改世界设定（canon_edit）",
        "canon_delete": "删除世界设定（canon_delete）",
        "canon_read": "读取世界设定（canon_read）",
        "project_create": "新建作品（project_create）",
        "nbook.projects.create": "新建作品（project_create）",
        "project_add": "登记作品（project_add）",
        "nbook.projects.add": "登记作品（project_add）",
        "workflow_run": "运行工作流（workflow_run）",
        "nbook.workflow.run": "运行工作流（workflow_run）",
    },
};

export const EN_PERMISSION_RULE_COPY: PermissionRuleCopy = {
    actionAllow: "Allow",
    actionAsk: "Always ask",
    actionDeny: "Deny",
    allTools: "all tools",
    commandPrefix: "command ",
    pathWritePrefix: "writing ",
    pathReadPrefix: "reading ",
    pathAnyPrefix: "path ",
    argPrefix: "arg ",
    conditionJoiner: " and ",
    notPrefix: "not (",
    anyJoiner: " or ",
    toolLabels: {
        "write": "writing files (write)",
        "nbook.agent.write": "writing files (write)",
        "edit": "editing files (edit)",
        "edit-replace": "editing files (edit)",
        "nbook.agent.edit": "editing files (edit)",
        "nbook.agent.edit-replace": "editing files (edit)",
        "read": "reading files (read)",
        "nbook.agent.read": "reading files (read)",
        "grep": "searching text (grep)",
        "nbook.agent.grep": "searching text (grep)",
        "glob": "finding files (glob)",
        "nbook.agent.glob": "finding files (glob)",
        "shell": "running commands (shell)",
        "nbook.agent.shell": "running commands (shell)",
        "eval": "running scripts (eval)",
        "nbook.agent.eval": "running scripts (eval)",
        "canon_write": "writing canon entries (canon_write)",
        "canon_edit": "editing canon entries (canon_edit)",
        "canon_delete": "deleting canon entries (canon_delete)",
        "canon_read": "reading canon entries (canon_read)",
        "project_create": "creating books (project_create)",
        "nbook.projects.create": "creating books (project_create)",
        "project_add": "adding books (project_add)",
        "nbook.projects.add": "adding books (project_add)",
        "workflow_run": "running workflows (workflow_run)",
        "nbook.workflow.run": "running workflows (workflow_run)",
    },
};

function actionWord(action: RuleAction, copy: PermissionRuleCopy): string {
    if (action === "allow") return copy.actionAllow;
    if (action === "deny") return copy.actionDeny;
    return copy.actionAsk;
}

function shortToolName(tool: string, copy: PermissionRuleCopy): string {
    if (tool === "*") return copy.allTools;
    const known = copy.toolLabels[tool];
    if (known !== undefined) return known;
    const normalized = tool.replace(/^nbook\.[a-z0-9-]+\./iu, "");
    return copy.toolLabels[normalized] ?? normalized;
}

function describeMatcher(matcher: unknown, copy: PermissionRuleCopy, depth = 0): string | null {
    if (depth > 4 || typeof matcher !== "object" || matcher === null) return null;
    const node = matcher as Record<string, unknown>;

    if (node["type"] === "command" && typeof node["pattern"] === "string") {
        return `${copy.commandPrefix}${node["pattern"]}`;
    }
    if (node["type"] === "path" && typeof node["glob"] === "string") {
        const prefix = node["access"] === "write"
            ? copy.pathWritePrefix
            : node["access"] === "read"
                ? copy.pathReadPrefix
                : copy.pathAnyPrefix;
        return `${prefix}${node["glob"]}`;
    }
    if (node["type"] === "subject" && typeof node["kind"] === "string" && typeof node["glob"] === "string") {
        return `${node["kind"]}: ${node["glob"]}`;
    }
    if (node["type"] === "arg" && typeof node["path"] === "string") {
        const val = Array.isArray(node["value"])
            ? node["value"].map(String).join(", ")
            : typeof node["value"] === "string"
                ? node["value"]
                : JSON.stringify(node["value"]);
        return `${copy.argPrefix}${node["path"]} = ${val}`;
    }
    if (Array.isArray(node["all"])) {
        const parts = node["all"].map((child) => describeMatcher(child, copy, depth + 1)).filter((item): item is string => item !== null);
        return parts.length > 0 ? parts.join(copy.conditionJoiner) : null;
    }
    if (Array.isArray(node["any"])) {
        const parts = node["any"].map((child) => describeMatcher(child, copy, depth + 1)).filter((item): item is string => item !== null);
        return parts.length > 0 ? parts.join(copy.anyJoiner) : null;
    }
    if ("not" in node) {
        const inner = describeMatcher(node["not"], copy, depth + 1);
        return inner !== null ? `${copy.notPrefix}${inner})` : null;
    }
    return null;
}

export interface FormattedPermissionRule {
    readonly action: RuleAction;
    readonly actionLabel: string;
    readonly summary: string;
    readonly reason: string | null;
}

export function formatPermissionRule(rule: Rule, locale: "zh-CN" | "en-US" = "zh-CN"): FormattedPermissionRule {
    const copy = locale === "en-US" ? EN_PERMISSION_RULE_COPY : ZH_PERMISSION_RULE_COPY;
    const actionLabel = actionWord(rule.action, copy);
    const matcherText = rule.when === undefined ? null : describeMatcher(rule.when, copy);
    const isShellOnlyCommand = (rule.tool === "shell" || rule.tool === "nbook.agent.shell")
        && typeof rule.when === "object"
        && rule.when !== null
        && (rule.when as Record<string, unknown>)["type"] === "command"
        && matcherText !== null;

    const joiner = locale === "en-US" ? " " : "";
    const condSep = locale === "en-US" ? " when " : " · ";
    const summary = isShellOnlyCommand
        ? `${actionLabel}${joiner}${matcherText}`
        : matcherText !== null
            ? `${actionLabel}${joiner}${shortToolName(rule.tool, copy)}${condSep}${matcherText}`
            : `${actionLabel}${joiner}${shortToolName(rule.tool, copy)}`;

    return {
        action: rule.action,
        actionLabel,
        summary,
        reason: typeof rule.reason === "string" && rule.reason.trim() !== "" ? rule.reason.trim() : null,
    };
}
