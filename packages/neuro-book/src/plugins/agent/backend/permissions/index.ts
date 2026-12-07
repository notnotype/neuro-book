/**
 * 审批钩子在 NeuroBook 一侧的选项（docs/specs/agent/permissions.md）：判定本身在宿主套件（`createApprovalHook`），这里给它
 * NeuroBook 的规则来源（设置、作品的 `.nbook/permissions.json`）、Agent 模式的闸门与它给模型的话、审批模型的称呼。询问与放行
 * 的来源（`cause`）由套件的钩子写，界面按它写为什么问（permissions.md 输出 27），这里不再传原因串。
 * 不传 `escalate`：要问人的一律交回内核问用户（w00032 t14 决定 8）。
 */

import type {ApprovalCtx, ApproveHook} from "@notnotype/nb-harness/kernel/contracts";
import {createApprovalHook, modelReviewer} from "@notnotype/nb-harness/kit/approval";
import type {ModeWriteAction} from "@notnotype/nb-harness/kit/approval";
import type {Dialects} from "@notnotype/nb-harness/kit/commands";

import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import type {Rule} from "../../shared/permissions";
import type {ToolSubject} from "../../shared/points";
import {EVAL_TOOL} from "../eval/tool";
import type {ProjectNames} from "../project-names";
import {filesFor} from "../resources";
import type {OwnerRoots} from "../../shared/owner-roots";
import {readProjectRules} from "./project-rules";

/** 模式闸门拒绝时给模型的话（进日志）：说的是 NeuroBook 的 `switch_mode` 与 discuss、plan 两种模式。 */
export const MODE_BLOCKED_TEXT = "This session is in a read-only mode (discuss or plan), so this call was not run. Call switch_mode to ask the user to change modes (without that tool, ask the user in your reply), or use a read-only approach.";
/** 项目规则读不了时的诊断消息（进日志）。 */
const PROJECT_RULES_INVALID = "the project's .nbook/permissions.json could not be read or is not a valid list of rules";

export interface PermissionHookOptions {
    readonly files: WorkspaceFiles;
    readonly userRules: () => readonly Rule[];
    readonly dialects: Dialects;
    readonly modeWriteAction: () => ModeWriteAction;
    /** 工具交出的判定对象。`activate` 为真时提供方没激活就先激活；取不到（激活失败、抛错）交回 null。 */
    readonly subjectsOf: (tool: string, args: Readonly<Record<string, unknown>>, activate: boolean) => Promise<readonly ToolSubject[] | null>;
    /** 当前 Agent 模式；`normal` 或没装扩展时没有闸门。 */
    readonly modeOf: (read: ApprovalCtx["read"]) => string;
    readonly report: (code: string, message: string, params?: Record<string, unknown>) => void;
    /** 归属插件的登记（resources.md 输出 22）：钩子展开地址与自有目录，与执行用同一份，同一个地址两处改写成同一个全局地址。 */
    readonly ownerRoots: OwnerRoots;
    /** 主项目的短名（resources.md 输出 1）：同上，与执行用同一份，本书的短名写法两处都改写成 id 写法。 */
    readonly projectNames: ProjectNames;
}

export function createPermissionHook(options: PermissionHookOptions): ApproveHook {
    const files = filesFor(options.files, options.ownerRoots, options.projectNames);
    return createApprovalHook({
        files,
        userRules: options.userRules,
        projectRules: (context, signal) => readProjectRules(options.files, context.project, signal),
        projectRulesInvalidMessage: PROJECT_RULES_INVALID,
        dialects: options.dialects,
        // 闸门名就是当时的 Agent 模式 id（询问的来源 `{kind: "gate", mode}`）；普通模式没有闸门。
        gated: (read) => {
            const mode = options.modeOf(read);
            return mode === "normal" ? null : mode;
        },
        modeWriteAction: options.modeWriteAction,
        gate: {blockedText: MODE_BLOCKED_TEXT},
        subjectsOf: options.subjectsOf,
        rememberable: (tool) => tool !== EVAL_TOOL,
        // 这两种展开失败说的是这个会话里确定没有这个根（没有作品时的 `project://`、不归属登记它的插件时的单数地址，
        // resources.md 输出 22），带它的路径条件不匹配（permissions.md 输出 8）；别的失败仍算不出来。
        rootAbsent: (code) => code === "no-project" || code === "no-owner-root",
        review: modelReviewer({
            agentDescription: "a writing and coding agent",
            provider: "nbook.agent",
            // 模型不必自己解析 `project://`：交给它全局地址，没有主项目为 null。
            projectOf: (context) => {
                const expanded = files(context, null).expand("project://");
                return expanded.ok ? expanded.address : null;
            },
            report: options.report,
        }),
        report: options.report,
    });
}
