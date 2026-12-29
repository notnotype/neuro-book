/**
 * 经过的说法（docs/specs/agent/conversation.md 输出 84）：派出去的活每一次工具调用写成一句人话，做完一种写法、在做一种写法。
 * 按完整工具 id 认；文字从调用方给的目录取（`say`），这里只定用哪一句、对象怎么取。表里没有的工具写“动作名 + 对象”，动作名由调用方按对话视图的注册表给。
 */

import {humanizeToolAction, isTrustedBuiltinTool, type AgentLocale} from "@notnotype/nb-agent-ui";

import {BUILTIN_WRITE_TOOLS} from "../shared/contracts";

/** 一次工具调用：完整工具 id 与参数（参数只读几个已知的键）。 */
export interface StepCall {
    readonly tool: string;
    readonly args?: Readonly<Record<string, unknown>> | null;
    /** `tree` 的 `step.target`：只有这一个对象、没有参数时用它。 */
    readonly target?: string;
}

/** 表里每一行的文字键；`done` 与 `now` 各一句。 */
export type StepPhraseKey = "read" | "write" | "edit" | "grep" | "glob" | "search" | "fetch" | "shell" | "spawn" | "send" | "ask" | "other";

/**
 * 一句的时态：`done` 做完、`now` 在做、`want` 等你点头时说它要做什么（“改《第一章》”）。
 */
export type StepMode = "done" | "now" | "want";

/** 取文字：`key` 是上表的行；`vars` 里有 `file`、`word`、`host`、`action`、`count`、`more`。 */
export type StepSay = (key: StepPhraseKey, mode: StepMode, vars: Readonly<Record<string, string | number>>) => string;

const ROW: Readonly<Record<string, StepPhraseKey>> = {
    "nbook.agent.read": "read",
    "nbook.agent.view-image": "read",
    "nbook.agent.view_image": "read",
    [BUILTIN_WRITE_TOOLS.write]: "write",
    [BUILTIN_WRITE_TOOLS.edits[0]]: "edit",
    [BUILTIN_WRITE_TOOLS.edits[1]]: "edit",
    "nbook.agent.apply-patch": "edit",
    "nbook.agent.apply_patch": "edit",
    "nbook.agent.grep": "grep",
    "nbook.agent.glob": "glob",
    "nbook.web.search": "search",
    "nbook.web.fetch": "fetch",
    "nbook.agent.shell": "shell",
    "nbook.agent.bash": "shell",
    "nbook.agent.spawn": "spawn",
    "nbook.agent.send": "send",
    "nbook.agent.answer": "send",
    "nbook.agent.ask": "ask",
    "nbook.agent.ask-form": "ask",
};

/** 词至多 40 字。 */
const WORD_MAX = 40;

const clip = (text: string): string => {
    const chars = Array.from(text.trim());
    return chars.length > WORD_MAX ? `${chars.slice(0, WORD_MAX).join("")}…` : chars.join("");
};

/** 地址最后一段去掉 `.md`：`project://正文/第二章.md` → `第二章`。 */
export function fileOf(address: string): string {
    const trimmed = address.replace(/[\\/]+$/u, "");
    const last = trimmed.split(/[\\/]/u).at(-1) ?? trimmed;
    const name = last.replace(/^[a-z][a-z0-9+.-]*:\/\/+/iu, "");
    return name.replace(/\.md$/iu, "");
}

const stringArg = (args: StepCall["args"], key: string): string | null => {
    const value = args?.[key];
    return typeof value === "string" && value.trim() !== "" ? value : null;
};

/** `<词>`：`pattern`、`query`，或 `queries` 的第一条（多条时另给条数）。 */
function wordOf(call: StepCall): {readonly word: string; readonly more: number} | null {
    const direct = stringArg(call.args, "pattern") ?? stringArg(call.args, "query");
    if (direct !== null) return {word: clip(direct), more: 0};
    const queries = call.args?.["queries"];
    if (Array.isArray(queries)) {
        const strings = queries.filter((item): item is string => typeof item === "string" && item.trim() !== "");
        if (strings.length > 0) return {word: clip(strings[0]!), more: strings.length - 1};
    }
    return call.target === undefined ? null : {word: clip(call.target), more: 0};
}

const pathOf = (call: StepCall): string | null => stringArg(call.args, "path") ?? stringArg(call.args, "file_path") ?? call.target ?? null;

function hostOf(call: StepCall): string | null {
    const url = stringArg(call.args, "url") ?? call.target ?? null;
    if (url === null) return null;
    try {
        return new URL(url).hostname || null;
    } catch {
        return null;
    }
}

/** 判断是否已是面向用户的本地化标签（而非带分隔符或纯 ASCII 英文内部名）。 */
const looksInternalId = (value: string): boolean => /[./:_]/u.test(value) || /^[a-z0-9-]+$/iu.test(value);

/**
 * 一次调用的说法。`count` 是连着几次同一个工具（合成一条时，“读了《第一章》等 5 篇”）；`action` 是表里没有的工具的动作名。
 * 对象取不到时 `vars` 里给空串，目录的句子要能写成没有对象的样子（例如“在读”）。
 */
export function phraseOf(call: StepCall, mode: StepMode, say: StepSay, options: {readonly count?: number; readonly action?: string; readonly locale?: AgentLocale} = {}): string {
    const key = ROW[call.tool] ?? "other";
    const count = options.count ?? 1;
    switch (key) {
        case "read":
        case "write":
        case "edit": {
            const path = pathOf(call);
            return say(key, mode, {file: path === null ? "" : fileOf(path), count});
        }
        case "grep":
        case "glob":
        case "search": {
            const word = wordOf(call);
            return say(key, mode, {word: word?.word ?? "", more: word?.more ?? 0, count});
        }
        case "fetch":
            return say(key, mode, {host: hostOf(call) ?? "", count});
        case "other": {
            const target = pathOf(call) ?? wordOf(call)?.word ?? "";
            const loc = options.locale ?? "zh-CN";
            const customAction = options.action?.trim() ?? "";
            // 优先走安全内置白名单（如 nbook.canon.*、nbook.agent.eval、nbook.workflow.*）；仅保留已本地化的自定义标签，绝不把内部英文 ID 裸露成“nbook.xxx文件”。
            const action = isTrustedBuiltinTool(call.tool, undefined)
                ? humanizeToolAction(call.tool, undefined, loc)
                : customAction !== "" && !looksInternalId(customAction)
                    ? customAction
                    : humanizeToolAction(call.tool, customAction || undefined, loc);
            return say(key, mode, {action, file: target === "" ? "" : fileOf(target), count});
        }
        default:
            return say(key, mode, {count});
    }
}
