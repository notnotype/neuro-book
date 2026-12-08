/**
 * 安装与更新前要让用户留意的几件事（docs/specs/runtime/plugin-sources.md 输出 11、18、20）。插件页的确认框与命令行共用这一个
 * 判断：页面按它决定一键更新能不能跳过确认框，命令行按它决定要不要 `--yes`，两边不各写一份。
 *
 * 只看预览（`InstallPreview`，服务端算出的事实）：来源指向了别处、被替换的安装目录被改过、代码仓库地址变了、新增了服务端代码或
 * Agent 工具，以及重启后会受阻的插件。降级不在这里：一键更新的预览只会是升级，降级由安装自己的确认处理。
 */

import {originSourceChanged} from "./origin";
import type {InstallPreview} from "./types";

export interface UpdateReminders {
    /** 与已装版本相比来源指向了别处（另一个仓库、另一个地址或另一种来源）；同一仓库的另一个标签不算。 */
    readonly sourceChanged: boolean;
    /** 被替换的安装目录里的文件与安装时不同。 */
    readonly modified: boolean;
    readonly repositoryChanged: boolean;
    readonly addedServerCode: boolean;
    readonly addedAgentTools: number;
    /** 换版本后重启时会受阻的插件个数。 */
    readonly blocked: number;
}

export function remindersOf(preview: InstallPreview): UpdateReminders {
    return {
        sourceChanged: preview.originFrom !== null && originSourceChanged(preview.originFrom, preview.origin),
        modified: preview.modified,
        repositoryChanged: preview.repositoryChanged,
        addedServerCode: preview.addedContributions.serverCode,
        addedAgentTools: preview.addedContributions.agentTools,
        blocked: preview.blocked.length,
    };
}

/** 有任何一项提醒：一键更新不能跳过确认框，命令行要 `--yes`。 */
export function hasReminders(reminders: UpdateReminders): boolean {
    return reminders.sourceChanged || reminders.modified || reminders.repositoryChanged || reminders.addedServerCode || reminders.addedAgentTools > 0 || reminders.blocked > 0;
}

/** 一键更新可以直接安装、不弹确认框：没有任何提醒（来源记录与已装的同一个来源，输出 18）。 */
export function canUpdateWithoutConfirm(preview: InstallPreview): boolean {
    return !hasReminders(remindersOf(preview));
}
