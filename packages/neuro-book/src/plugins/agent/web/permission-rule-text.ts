/**
 * 将用户层 `nbook.agent/permissionRules` 中的结构化权限规则翻译为普通作者看得懂的人话（`ExternalAccessPage.vue` 展开区使用）。
 * 只解释规则在管哪个工具、什么条件和放行/询问/拒绝动作；无法识别或超深的 `when` 条件一律明确标出自定义条件与紧凑 JSON，绝不伪装成无条件放行。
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
    readonly argOps: {
        readonly eq: string;
        readonly glob: string;
        readonly contains: string;
        readonly keywords: string;
        readonly regex: string;
    };
    readonly conditionJoiner: string;
    readonly notPrefix: string;
    readonly notSuffix: string;
    readonly anyJoiner: string;
    readonly groupOpen: string;
    readonly groupClose: string;
    readonly customConditionLabel: string;
    readonly customConditionPrefix: string;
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
    argOps: {
        eq: " = ",
        glob: " 匹配 ",
        contains: " 包含 ",
        keywords: " 含关键词 ",
        regex: " 匹配正则 ",
    },
    conditionJoiner: "，且 ",
    notPrefix: "非（",
    notSuffix: "）",
    anyJoiner: " 或 ",
    groupOpen: "（",
    groupClose: "）",
    customConditionLabel: "自定义条件",
    customConditionPrefix: "自定义条件：",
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
    argOps: {
        eq: " = ",
        glob: " matches ",
        contains: " contains ",
        keywords: " has keywords ",
        regex: " matches regex ",
    },
    conditionJoiner: " and ",
    notPrefix: "not (",
    notSuffix: ")",
    anyJoiner: " or ",
    groupOpen: "(",
    groupClose: ")",
    customConditionLabel: "custom condition",
    customConditionPrefix: "custom condition: ",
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

const FALLBACK_JSON_LIMIT = 120;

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
        const access = node["access"];
        if (access !== undefined && access !== "read" && access !== "write") return null;
        const prefix = access === "write"
            ? copy.pathWritePrefix
            : access === "read"
                ? copy.pathReadPrefix
                : copy.pathAnyPrefix;
        return `${prefix}${node["glob"]}`;
    }
    if (node["type"] === "subject" && typeof node["kind"] === "string" && typeof node["glob"] === "string") {
        return `${node["kind"]}: ${node["glob"]}`;
    }
    if (node["type"] === "arg" && typeof node["path"] === "string") {
        const rawVal = node["value"];
        const values = typeof rawVal === "string"
            ? [rawVal]
            : Array.isArray(rawVal) && rawVal.every((item) => typeof item === "string")
                ? (rawVal as string[])
                : null;
        if (values === null) return null;
        const op = node["op"];
        if (op !== "eq" && op !== "glob" && op !== "contains" && op !== "keywords" && op !== "regex") {
            return null;
        }
        if (op === "regex") {
            try {
                for (const item of values) void new RegExp(item, "u");
            } catch {
                return null;
            }
        }
        const valText = op === "regex"
            ? values.map((item) => `/${item}/`).join(", ")
            : values.length === 0
                ? "[]"
                : values.join(", ");
        return `${copy.argPrefix}${node["path"]}${copy.argOps[op]}${valText}`;
    }
    if (Array.isArray(node["all"])) {
        if (node["all"].length === 0) return null;
        const parts: string[] = [];
        for (const child of node["all"]) {
            const rendered = describeMatcher(child, copy, depth + 1);
            if (rendered === null) return null;
            const isCompoundAny = typeof child === "object"
                && child !== null
                && Array.isArray((child as Record<string, unknown>)["any"])
                && ((child as Record<string, unknown>)["any"] as unknown[]).length > 1;
            parts.push(isCompoundAny ? `${copy.groupOpen}${rendered}${copy.groupClose}` : rendered);
        }
        return parts.join(copy.conditionJoiner);
    }
    if (Array.isArray(node["any"])) {
        if (node["any"].length === 0) return null;
        const parts: string[] = [];
        for (const child of node["any"]) {
            const rendered = describeMatcher(child, copy, depth + 1);
            if (rendered === null) return null;
            parts.push(rendered);
        }
        return parts.join(copy.anyJoiner);
    }
    if ("not" in node) {
        const inner = describeMatcher(node["not"], copy, depth + 1);
        return inner !== null ? `${copy.notPrefix}${inner}${copy.notSuffix}` : null;
    }
    return null;
}

function fallbackConditionText(when: unknown, copy: PermissionRuleCopy): string {
    let raw: string | undefined;
    try {
        raw = JSON.stringify(when);
    } catch {
        raw = undefined;
    }
    if (raw === undefined || raw === "") return copy.customConditionLabel;
    const clipped = raw.length > FALLBACK_JSON_LIMIT ? `${raw.slice(0, FALLBACK_JSON_LIMIT)}…` : raw;
    return `${copy.customConditionPrefix}${clipped}`;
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
    const conditionText = rule.when === undefined ? null : (matcherText ?? fallbackConditionText(rule.when, copy));
    const isShellOnlyCommand = (rule.tool === "shell" || rule.tool === "nbook.agent.shell")
        && typeof rule.when === "object"
        && rule.when !== null
        && (rule.when as Record<string, unknown>)["type"] === "command"
        && matcherText !== null;

    const joiner = locale === "en-US" ? " " : "";
    const condSep = locale === "en-US" ? " when " : " · ";
    const summary = isShellOnlyCommand
        ? `${actionLabel}${joiner}${matcherText}`
        : conditionText !== null
            ? `${actionLabel}${joiner}${shortToolName(rule.tool, copy)}${condSep}${conditionText}`
            : `${actionLabel}${joiner}${shortToolName(rule.tool, copy)}`;

    return {
        action: rule.action,
        actionLabel,
        summary,
        reason: typeof rule.reason === "string" && rule.reason.trim() !== "" ? rule.reason.trim() : null,
    };
}
