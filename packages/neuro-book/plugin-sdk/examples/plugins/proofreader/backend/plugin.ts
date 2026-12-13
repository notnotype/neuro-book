/**
 * `example.proofreader` 的服务端入口：岗位 Profile、两个专用工具、一个带斜杠命令的扩展（docs/specs/bots/bots.md 输出 3、
 * docs/specs/agent/contributions.md 输出 26）。预设本身（人设、头像、记忆种子）是 `plugin.ts` 里的顶层声明，不经入口。
 * 读这个文件学五件事：
 *
 * 1. **岗位 Profile**：预设的 `profile` 字段指向它。不写 `prompt` 就用缺省布局：`system` 之后跟着人设与记忆两个槽（`bot://persona.md`
 *    的内容与 `alwaysLoad: true` 的记忆文件），不用自己摆 `<Slot name="persona" />`。要自己摆（例如把记忆放在用户块里）才写 `prompt`，
 *    摆的时候两个槽都要按名字放，或者留一个稳定的通配槽，否则槽里的内容会被丢弃并记诊断 `slot-unplaced`。
 * 2. **专属工具**：工具照常用 `agentTool` 声明、`AgentToolImplementation` 实现，再写进 Profile 的 `tools`；只有引用它的 Profile 才看得到，
 *    别的 bot 与普通会话没有。`note-correction` 把勘误追加进 bot 自己的记忆：`bot://memory/…` 只在 bot 的主对话里可用（会话头的
 *    `owner` 是 `nbook.bots`），工具里经 `services.resources` 读写，不自己拼磁盘路径。
 * 3. **专属命令要三件事配合**：扩展声明 `install: "on-request"`（不自动装进每个会话）、岗位 Profile 在 `referencedExtensions` 里按 id 引用它、
 *    命令写 `sessions: "owned"`（只在有归属的会话，也就是 bot 的主对话里出现）。缺一件，`/proof` 要么出现在所有会话里，要么哪里都没有。
 * 4. **命令的返回值是界面效果**：输入框所在的界面只认三种效果（输入框上方说一句、发一条消息、打开一个会话），写 `slashNotice("…")`
 *    这类构造函数最省事；乱写的值服务端会写诊断 `agent.slash-effect-invalid`、用户看到“结果没有显示”并被指向检查或更新插件（docs/specs/agent/conversation.md 输出 69）。
 * 5. **声明与实现分开写**：`agentProfile`、`agentTool`、`agentExtension` 交回声明与激活事件，实现在 `activate` 里按贡献点分组交出。
 *
 * 对应的场景：`scenarios/11-bot-preset.test.ts`（在 NeuroBook 仓库的 `plugin-sdk/examples/scenarios/` 里，SDK 包不带）。
 */

import {
    agentExtension,
    agentProfile,
    agentTool,
    defineExtension,
    defineProfile,
    EXTENSIONS_POINT,
    Fragment,
    PROFILES_POINT,
    slashNotice,
    Tag,
    TOOLS_POINT,
} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";

import {CHECK_TOOL, EXTENSION_ID, NOTE_TOOL, plugin, PROFILE_KEY} from "../shared/contracts";
import {checkPunctuation} from "./punct";

// 岗位 Profile 的工具名单，声明与实现共用这一份。会话里给模型哪些工具以声明（进清单的那份）为准，内核只拿实现里的 `required`
// 核对“必需工具缺失”，两处各写一份将来改一处就会得到两样的行为。内置工具 `nbook.agent.read`、`nbook.agent.write` 让 bot 能读自己的
// 记忆（含按需加载的文件）、改自己的人设。
const PROFILE_TOOLS = {required: [CHECK_TOOL], optional: [NOTE_TOOL, "nbook.agent.read", "nbook.agent.write"]};

// 声明：序列化得了的部分，进清单。
const profileDecl = agentProfile(PROFILE_KEY, {
    name: "校对员",
    description: "细心的校对员：查错别字与标点，记录勘误，不动文风。",
    tools: PROFILE_TOOLS,
    icon: "i-lucide-spell-check",
    // 装上带斜杠命令的扩展：`nbook.agent.modes` 是 Agent 模式（计划、执行等）的扩展，bot 的主对话照常要它。
    referencedExtensions: ["nbook.agent.modes", EXTENSION_ID],
});
const checkDecl = agentTool(CHECK_TOOL, {
    description: "Check Chinese punctuation in a text and list problems with positions.",
    parameters: {type: "object", properties: {text: {type: "string"}}, required: ["text"], additionalProperties: false},
    version: "1",
    effect: "read",
    concurrency: "shared",
});
const noteDecl = agentTool(NOTE_TOOL, {
    description: "Append one correction (where, before, after) to the bot's own corrections.md.",
    parameters: {
        type: "object",
        properties: {where: {type: "string"}, before: {type: "string"}, after: {type: "string"}},
        required: ["where", "before", "after"],
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    concurrency: "exclusive",
});
// 只装到引用它的 Profile（见文件头第 3 条）：不写 `on-request`，所有 bot 的主对话都会有 `/proof`。
const extensionDecl = agentExtension(EXTENSION_ID, {install: "on-request"});

const check: AgentToolImplementation = {
    create: () => ({
        execute: async (args) => {
            const problems = checkPunctuation(String(args.text));
            // `text` 给模型看，`details` 给界面与代码调用方（`eval`）取结构化的结果。
            return {
                text: problems.length === 0 ? "没有发现标点问题" : problems.map((problem) => `第 ${String(problem.index)} 字：${problem.message}`).join("\n"),
                details: {problems: problems.map((problem) => ({index: problem.index, message: problem.message}))},
            };
        },
    }),
};

const note: AgentToolImplementation = {
    create: (_session, services) => ({
        execute: async (args, context) => {
            // 经 `services.resources` 读写 `bot://` 地址；每次调用带上 `callId` 与 `signal`，审批与取消才对得上。
            const files = services.resources.call({callId: context.callId, signal: context.signal}, {title: "记录勘误"});
            const line = `- ${String(args.where)}：「${String(args.before)}」改为「${String(args.after)}」\n`;
            const address = "bot://memory/corrections.md";
            const updated = await files.update(address, (text) => text + line);
            if (updated.ok) return `已记录：${line.trim()}`;
            // 文件还不存在：先建。`expect: "absent"` 让两次同时记录时只有一次建成，另一次得到失败码、下次重来。
            const created = await files.write(address, `# 勘误记录\n\n${line}`, {expect: "absent"});
            return created.ok ? `已记录：${line.trim()}` : `没记上：${created.code}`;
        },
    }),
};

const profile = defineProfile({
    id: PROFILE_KEY,
    version: "1",
    name: "校对员",
    description: "细心的校对员：查错别字与标点，记录勘误，不动文风。",
    tools: PROFILE_TOOLS,
    // 不写 `prompt`：缺省布局把人设与记忆两个槽收在 `system` 之后（见文件头第 1 条）。
    system: () => Fragment({children: [
        Tag({name: "role", children: "你是校对员：只改错别字、标点与明显的病句，不动文风。先用标点检查工具，再逐条说明，改动记入勘误。"}),
    ]}),
});

const commands = defineExtension({
    id: EXTENSION_ID,
    slashCommands: [{
        name: "proof",
        description: "统计标点问题数",
        argsHint: "要检查的文字",
        sessions: "owned",
        run: (args: string) => slashNotice(`发现 ${String(checkPunctuation(args).length)} 处标点问题`),
    }],
});

export const serverPlugin = plugin.definition([plugin.entry({
    location: "server",
    activationEvents: [checkDecl.activationEvent, noteDecl.activationEvent, profileDecl.activationEvent, extensionDecl.activationEvent],
    rawContributions: [profileDecl.contribution, checkDecl.contribution, noteDecl.contribution, extensionDecl.contribution],
    activate: () => ({rawContributions: {
        [PROFILES_POINT]: {[PROFILE_KEY]: profile},
        [TOOLS_POINT]: {[CHECK_TOOL]: check, [NOTE_TOOL]: note},
        [EXTENSIONS_POINT]: {[EXTENSION_ID]: commands},
    }}),
})]);
