/**
 * “Bot”页“人设与记忆”一组的两个动作（docs/specs/bots/bots.md 输出 18）：执行编辑器与资源管理器的命令，地址是 `bots://` 方案下这个 bot 的目录。
 * 命令 id 写字面量：两条命令的常量在 editor、explorer 的 `web/` 里，跨插件只能引对方的 `shared/contracts.ts`（同 `projects` 的欢迎页）。
 *
 * 命令失败时发工作台通知，色调与写法同命令面板的失败通知（`workbench/web/commands/failure-notice.ts`）：标题说哪一步没成，正文是命令交回的
 * 原因，诊断原文进详情；同时记一条诊断。通知服务取不到的窗口只记诊断。
 *
 * 这个文件也由不带 DOM 类型的 tsc 检查（`page-host.ts` 导入它），只用类型与纯函数。
 */

import type {CommandFailure, CommandResult} from "nbook/plugins/commands/shared/contracts";
import type {NotificationInput} from "nbook/plugins/workbench/shared/contracts";
import {diagnosticText} from "nbook/shared/localized-text";

import {botsText} from "../shared/text";

const EDITOR_OPEN_COMMAND = "nbook.editor.open";
const FILES_REVEAL_COMMAND = "nbook.files.reveal";

/** bot 目录的全局地址：不带末尾的 `/`（files-explorer.md 命令表里 `reveal` 的地址写法）。 */
export const botFolderAddress = (botId: string): string => `bots://${botId}`;
export const memoriesAddress = (botId: string): string => `${botFolderAddress(botId)}/memory`;
export const personaAddress = (botId: string): string => `${botFolderAddress(botId)}/persona.md`;

/** 交回做成了没有：做成了页面让设置窗口让开，它盖着编辑区与资源管理器。 */
export interface BotMemoryActions {
    /** “人设”一行的“打开”：以正式标签打开这个 bot 的 `persona.md`。 */
    openPersona(botId: string): Promise<boolean>;
    /**
     * “记忆”一行的“在资源管理器中显示”：定位并展开这个 bot 的目录。不直接定位 `memory/`：旧版本建出的 bot 与用户删过的没有它，
     * 展开 bot 目录后 `persona.md` 与 `memory/` 都在下面。
     */
    revealMemory(botId: string): Promise<boolean>;
}

export interface BotMemoryDeps {
    /** 以用户身份执行命令（`CommandService.execute` 带 `{source: "user"}`）。 */
    readonly execute: (id: string, args: Record<string, unknown>) => Promise<CommandResult<unknown>>;
    /** 工作台通知；这个窗口取不到通知服务时为 null。 */
    readonly notify: ((input: NotificationInput) => void) | null;
    readonly report: (code: string, message: string) => void;
}

export function createBotMemoryActions(deps: BotMemoryDeps): BotMemoryActions {
    const run = async (id: string, args: Record<string, unknown>, title: NotificationInput["title"]): Promise<boolean> => {
        const result = await deps.execute(id, args);
        if (!result.ok) failed(id, result, title);
        return result.ok;
    };
    const failed = (id: string, failure: CommandFailure, title: NotificationInput["title"]): void => {
        // 有诊断原文时排在原因前面：诊断按条截断，原因用户在通知里看得到（同 `failureDiagnostic`）。
        const reason = diagnosticText(failure.reason);
        deps.report("memory-command-failed", `${id} failed (${failure.code}): ${failure.detail === undefined ? reason : `${failure.detail}; reason: ${reason}`}`);
        deps.notify?.({
            tone: "warning",
            ...(title === undefined ? {} : {title}),
            message: failure.reason,
            ...(failure.detail === undefined ? {} : {detail: failure.detail}),
        });
    };
    return {
        openPersona: (botId) => run(EDITOR_OPEN_COMMAND, {address: personaAddress(botId), mode: "permanent"}, botsText("memory.openFailed")),
        revealMemory: (botId) => run(FILES_REVEAL_COMMAND, {address: botFolderAddress(botId), expand: true}, botsText("memory.revealFailed")),
    };
}
