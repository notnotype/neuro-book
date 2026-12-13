/**
 * 设定工具在对话里的画法（`agent.toolCards`，docs/specs/agent/contributions.md 输出 28）：入口把四个工具的卡登记给 `nbook.agent`。
 * - 写设定：折进“过程”的一行（`line`），标题按调用的状态与结果写（`title`），审批卡的标题与一句话（`approval`），折叠行写“改了设定”（`phrase`），
 *   展开的内容是 `CanonWriteLine`。
 * - 查设定（`lookup`、`tree`、`read`）：同样一行，没有自己的展开内容（不给 `load`，画默认的原始参数与结果），标题与折叠行写“查了设定”；
 *   不登记它们时 `nbook.canon.read` 会按显示名落到内置读文件的渲染器上，被折进“读了 N 个文件”。
 *
 * 点 id 与工具 id 写字面量而不导入 `agent/shared/tool-card-point`、`backend/agent-tools`：跨插件的运行时导入只能指向对方的 `shared/contracts.ts`
 * （`architecture.test.ts`），后者还带着后端的依赖；`agent-tools.test.ts` 与 `agent/web/tool-cards.canon.dom.test.ts` 核对它们与真的一致。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";

import type {AgentToolCardDeclaration, AgentToolCardImplementation} from "nbook/plugins/agent/shared/tool-card-point";

import {windowProjectKey} from "nbook/shared/projects";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";

import {OPEN_ENTRY_COMMAND} from "../shared/contracts";
import {canonText} from "../shared/text";
import {canonWriteApproval} from "./approval";
import {readPhrase, readTitle, writePhrase, writeTitle} from "./card-titles";
import {OPEN_RECEIPT_COMMAND} from "./commands";
import {provideWriteLineEnv} from "./write-line-env";

/** `agent.toolCards` 的点 id；写字面量的理由见文件头。 */
const TOOL_CARDS_POINT = "agent.toolCards";

/** 工具 id：不导入 `backend/agent-tools`（它带着后端的依赖），`agent-tools.test.ts` 核对两处一致。 */
const WRITE_TOOL = "nbook.canon.write";
const READ_TOOLS = {read: "nbook.canon.read", lookup: "nbook.canon.lookup", tree: "nbook.canon.tree"} as const;

/** 贡献 id 以插件 id 开头（`agent.toolCards` 的 `idPrefix: "plugin"`）。 */
export const WRITE_CARD = "nbook.canon.write-card";
export const READ_CARD = "nbook.canon.read-card";
export const LOOKUP_CARD = "nbook.canon.lookup-card";
export const TREE_CARD = "nbook.canon.tree-card";

const WRITE_CARD_DECLARATION: AgentToolCardDeclaration = {tool: WRITE_TOOL, presentation: "line", title: canonText("approval.title")};
export const WRITE_CARD_IMPLEMENTATION: AgentToolCardImplementation = {
    load: () => import("./components/CanonWriteLine.vue"),
    approval: canonWriteApproval,
    title: writeTitle,
    phrase: writePhrase,
};

/** 查设定的三个工具共用一份实现；静态标题只在 `title` 不给结果时用。 */
export const READ_CARD_IMPLEMENTATION: AgentToolCardImplementation = {title: readTitle, phrase: readPhrase};
const readDeclaration = (tool: string): AgentToolCardDeclaration => ({tool, presentation: "line", title: canonText("toolCard.readDone")});

export const canonToolCardsEntry = defineEntry({
    id: "tool-cards",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: windowProjectKey}, {key: commandServiceKey, required: false}],
    contributions: [
        {capability: TOOL_CARDS_POINT, id: WRITE_CARD, declaration: WRITE_CARD_DECLARATION},
        {capability: TOOL_CARDS_POINT, id: READ_CARD, declaration: readDeclaration(READ_TOOLS.read)},
        {capability: TOOL_CARDS_POINT, id: LOOKUP_CARD, declaration: readDeclaration(READ_TOOLS.lookup)},
        {capability: TOOL_CARDS_POINT, id: TREE_CARD, declaration: readDeclaration(READ_TOOLS.tree)},
    ],
    activate: async (context) => {
        // 结果行点条目要窗口绑定的书与命令服务。命令服务缺（只装世界客户端的测试窗口）时按“没绑书”报：名字与回执入口画成纯文字，
        // 不画一个点了没有反应的按钮。命令执行失败（条目页打不开）时命令层不提示，这里也不另加：与别处用命令打开页面的写法一致。
        const windowProject = context.services.require(windowProjectKey);
        const resolved = await context.services.resolve(commandServiceKey);
        const commands = resolved.status === "resolved" ? resolved.instance : null;
        const run = (command: string, args: Record<string, string>): void => {
            void commands?.execute(command, args);
        };
        context.onStop(provideWriteLineEnv({
            boundProject: () => (commands === null ? null : windowProject.project?.id ?? null),
            openEntry: (id) => run(OPEN_ENTRY_COMMAND, {id}),
            openReceipt: (revision) => run(OPEN_RECEIPT_COMMAND, {revision}),
        }));
        return {contributions: {[TOOL_CARDS_POINT]: {
            [WRITE_CARD]: WRITE_CARD_IMPLEMENTATION,
            [READ_CARD]: READ_CARD_IMPLEMENTATION,
            [LOOKUP_CARD]: READ_CARD_IMPLEMENTATION,
            [TREE_CARD]: READ_CARD_IMPLEMENTATION,
        }}};
    },
});
