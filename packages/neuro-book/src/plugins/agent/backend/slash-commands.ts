/**
 * `nbook.agent` 的宿主斜杠命令（docs/specs/agent/conversation.md 输出 68、docs/specs/harness/runtime.md 输出 135）：输入框里写死的
 * 内置命令改由服务端在会话里执行，与插件扩展的命令同一张命令表。`/new`、`/model` 只在浏览器里做，名字保留，扩展不能占用。
 *
 * 处理函数只转交一条内核指令：成功交回内核的值，被拒交回 `{reject: {code, detail}}`（内核的码与详情原样），浏览器按码查现有的说明。
 */

import type {CommandResult, CommandName, HostSlashCommand, HostSlashCommands, HostSlashReturn, JsonValue, SlashClosed} from "@notnotype/nb-harness/kernel/contracts";

import {AGENT_MODE_NAMES, AGENT_MODE_ORDER, AGENT_MODES_EXTENSION} from "../shared/permissions";
import type {AgentMode} from "../shared/permissions";

/** 只在浏览器里执行的命令：会话之外的事（新建会话、选模型）。 */
export const BROWSER_SLASH_COMMANDS = ["new", "model"] as const;

/** 内核指令的结果转成命令交回的值。 */
function forward<K extends CommandName>(result: CommandResult<K> | SlashClosed): HostSlashReturn {
    if (result.ok) return {value: result.value as JsonValue};
    return {reject: {code: result.code, ...("detail" in result && result.detail !== undefined ? {detail: result.detail as JsonValue} : {})}};
}

/** `/mode 名字` 认 key 与两种显示名；不写名字时切到下一种。 */
function modeNamed(name: string, current: AgentMode): AgentMode | undefined {
    if (name === "") return AGENT_MODE_ORDER[(AGENT_MODE_ORDER.indexOf(current) + 1) % AGENT_MODE_ORDER.length];
    return AGENT_MODE_ORDER.find((mode) => mode === name || Object.values(AGENT_MODE_NAMES[mode]).includes(name));
}

const currentMode = (settings: Readonly<Record<string, unknown>> | undefined): AgentMode => (settings?.mode as AgentMode | undefined) ?? "normal";

const HOST: readonly HostSlashCommand[] = [
    {name: "compact", sessions: "all", run: async (args, ctx) => forward(await ctx.compact(args === "" ? {} : {requirement: args}))},
    {name: "reload", sessions: "all", run: async (_args, ctx) => forward(await ctx.reload())},
    {name: "clear", sessions: "owned", run: async (_args, ctx) => forward(await ctx.clear())},
    {name: "fork", run: async (_args, ctx) => forward(await ctx.fork())},
    {name: "rename", run: async (args, ctx) => forward(await ctx.setTitle(args))},
    // `/plan 文字`：这里只切模式，文字由浏览器在切成之后照普通发送发出（modes.md 输出 12）。
    {name: "plan", sessions: "all", requires: AGENT_MODES_EXTENSION, run: async (_args, ctx) => {
        if (currentMode(ctx.settingsOf(AGENT_MODES_EXTENSION)) === "plan") return {value: {mode: "plan"}};
        const changed = await ctx.changeSettings({[AGENT_MODES_EXTENSION]: {mode: "plan"}});
        return changed.ok ? {value: {mode: "plan"}} : forward(changed);
    }},
    {name: "mode", sessions: "all", requires: AGENT_MODES_EXTENSION, run: async (args, ctx) => {
        const mode = modeNamed(args, currentMode(ctx.settingsOf(AGENT_MODES_EXTENSION)));
        if (mode === undefined) return {reject: {code: "unknown-mode", detail: {options: [...AGENT_MODE_ORDER]}}};
        const changed = await ctx.changeSettings({[AGENT_MODES_EXTENSION]: {mode}});
        return changed.ok ? {value: {mode}} : forward(changed);
    }},
];

/** 宿主命令的名字：它们交回内核指令的结果（例如 `{mode}`），不是界面效果，服务端不按效果核对。 */
export const HOST_SLASH_NAMES: ReadonlySet<string> = new Set(HOST.map((command) => command.name));

/** 交给内核的 `SessionEnv.slashCommands`。 */
export const agentSlashCommands: HostSlashCommands = {reservedNames: [...BROWSER_SLASH_COMMANDS], host: HOST};
