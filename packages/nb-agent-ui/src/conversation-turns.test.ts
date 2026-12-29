import {describe, expect, it} from "bun:test";
import type {AssistantMessageView, MessageView, RunView, SystemMessageView, ToolCallView, UserMessageView} from "./types";
import {createAgentViewRegistry} from "./registry";
import {builtinToolRenderers} from "./builtin-tools";
import {agentRef} from "./text";
import {describeChildren} from "./process-summary";
import {createKernelTranscript} from "./kernel-transcript";
import {conv, defineExtension} from "@notnotype/nb-harness/kernel";
import {createTestSession} from "@notnotype/nb-harness/kernel/testing";
import type {TestSession} from "@notnotype/nb-harness/kernel/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {assignTurnKeys, buildTurns, childFiles, defaultTurnExpanded, latestSpokenIndex, notableChildren, reuseTurnGroups, splitIntoTurnGroups, type BuildTurnsInput, type ChainBlock, type ConversationTurn, type ToolGroupStep, type TurnBlock} from "./conversation-turns";

const builtinToolsContribution = {source: "builtin:tools", tools: builtinToolRenderers};
const registry = createAgentViewRegistry([builtinToolsContribution]);

let clock = 0;
const tick = () => (clock += 1000);

function user(id: string, text: string, intent: UserMessageView["intent"] = "normal"): UserMessageView {
    return {kind: "user", id, timestamp: tick(), intent, blocks: [{kind: "text", text}], contentOmitted: false};
}

function tool(id: string, name: string, args: ToolCallView["args"], status: ToolCallView["status"] = "success"): ToolCallView {
    return {id, name, status, args};
}

function assistant(id: string, patch: Partial<AssistantMessageView> = {}): AssistantMessageView {
    return {
        kind: "assistant", id, timestamp: tick(), status: "done", text: "", thinking: "", model: "m",
        toolCalls: [], contentOmitted: false, ...patch,
    };
}

function input(messages: MessageView[], patch: Partial<BuildTurnsInput> = {}): BuildTurnsInput {
    const run: RunView = {status: "idle", phase: ""};
    return {messages, registry, run, history: {hasMore: false, loading: false, error: null}, now: clock + 60_000, ...patch};
}

/** 块的种类序列；思维链写成 `chain(条目种类…)`，方便一眼对照。 */
function shape(turn: ConversationTurn, blocks: TurnBlock[] = turn.blocks): string[] {
    return blocks.map((block) => block.kind === "chain"
        ? `chain(${block.entries.map((entry) => entry.kind).join(",")})`
        : block.kind === "content" && block.final ? "reply" : block.kind);
}

function chains(turn: ConversationTurn): ChainBlock[] {
    return turn.blocks.filter((block): block is ChainBlock => block.kind === "chain");
}

const running: Partial<BuildTurnsInput> = {run: {status: "running", phase: ""}};

describe("buildTurns 轮次边界", () => {
    it("每条普通用户消息开启一轮，steer 在当前轮里常显并切开思维链", () => {
        const turns = buildTurns(input([
            user("u1", "写第一章"),
            assistant("a1", {toolCalls: [tool("t1", "read", {path: "outline.md"})]}),
            user("s1", "语气轻松一点", "steer"),
            assistant("a2", {text: "好的，第一章写完了。"}),
            user("u2", "再写第二章"),
            assistant("a3", {text: "第二章完成。"}),
        ]));

        expect(turns.map((turn) => turn.id)).toEqual(["u1", "u2"]);
        expect(shape(turns[0]!)).toEqual(["chain(tool)", "steer", "reply"]);
        expect(turns[0]!.finalReply?.id).toBe("a2");
    });

    it("第一条用户消息之前的内容组成开场轮次；系统提示词只进思维链", () => {
        const turns = buildTurns(input([
            {kind: "system", id: "p", timestamp: tick(), source: "prompt", label: "系统提示", text: "…"},
            assistant("a0", {text: "你好，我是写作助手。"}),
            user("u1", "开始"),
        ]));

        expect(turns).toHaveLength(2);
        expect(turns[0]!.user).toBeNull();
        expect(turns[0]!.truncatedStart).toBe(false);
        expect(shape(turns[0]!)).toEqual(["chain(prompt)", "reply"]);
    });

    it("历史不完整时，第一组没有用户消息的内容标记为开头不完整，且不报用时", () => {
        const turns = buildTurns(input([
            assistant("a1", {toolCalls: [tool("t1", "read", {path: "a.md"})]}),
            assistant("a2", {text: "已完成。"}),
            user("u2", "下一步"),
        ], {history: {hasMore: true, loading: false, error: null}}));

        expect(turns[0]!.truncatedStart).toBe(true);
        expect(turns[0]!.metrics.durationMs).toBeNull();
        expect(turns[1]!.truncatedStart).toBe(false);
    });
});

describe("buildTurns 三层", () => {
    it("结束后：中间 content 并入思维链，只有最终回复常显；消息边界留在思维链里", () => {
        const turns = buildTurns(input([
            user("u1", "改第三章"),
            assistant("a1", {text: "我先读一下。", toolCalls: [tool("b1", "bash", {command: "wc"})]}),
            assistant("a2", {thinking: "想想", text: "开始改。", toolCalls: [tool("e1", "edit", {path: "c3.md", edits: []})]}),
            assistant("a3", {thinking: "收尾", text: "改好了。"}),
        ]));

        expect(shape(turns[0]!)).toEqual(["chain(text,tool,boundary,thinking,text,tool,boundary,thinking)", "reply"]);
        expect(chains(turns[0]!)[0]!.summary).toMatchObject({steps: 2, filesChanged: 1, others: 1, thinking: true, messages: 3});
    });

    it("运行中：中间 content 常显，并把思维链切开", () => {
        const turns = buildTurns(input([
            user("u1", "改第三章"),
            assistant("a1", {thinking: "先想", text: "我先读一下。", toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            assistant("a2", {toolCalls: [tool("r2", "read", {path: "b.md"}, "running")]}),
        ], running));

        expect(shape(turns[0]!)).toEqual(["chain(thinking)", "content", "chain(toolGroup)"]);
        expect(chains(turns[0]!)[1]!.active?.id).toBe("r2");
    });

    it("交互控件常显并切开思维链；普通卡片留在思维链里", () => {
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("t1", "task_create", {title: "清单"}), tool("b1", "bash", {command: "ls"})]}),
            assistant("a2", {toolCalls: [tool("wf1", "run_workflow", {workflowKey: "polish"}), tool("q1", "request_user_input", {questions: []})]}),
            assistant("a3", {text: "完成"}),
        ]));

        expect(shape(turns[0]!)).toEqual(["node", "chain(tool)", "node", "node", "reply"]);
        expect(turns[0]!.blocks.filter((block) => block.kind === "node").map((block) => block.id)).toEqual(["t1", "wf1", "q1"]);
    });

    it("系统提醒常显为信息条目，压缩为分隔线；提问回答后仍在同一轮", () => {
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            {kind: "system", id: "rem", timestamp: tick(), source: "reminder", label: "提醒", text: "…"},
            {kind: "system", id: "c1", timestamp: tick(), source: "compaction", label: "上下文已压缩", text: "…"},
            {kind: "system", id: "rem2", timestamp: tick(), source: "reminder", label: "提醒", text: "…"},
            assistant("a2", {text: "ok"}),
        ]));

        expect(turns).toHaveLength(1);
        expect(shape(turns[0]!)).toEqual(["chain(tool)", "notice", "divider", "notice", "reply"]);
    });

    it("一轮中途的压缩（t11）：整轮收起时分隔线也在 processDividers 里；最终回复之后的不算", () => {
        const [turn] = buildTurns(input([
            user("u1", "写"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            {kind: "system", id: "c1", timestamp: tick(), source: "compaction", label: "上下文已压缩", text: "摘要"},
            assistant("a2", {text: "写好了"}),
            {kind: "system", id: "c2", timestamp: tick(), source: "compaction", label: "上下文已压缩", text: "又压缩"},
        ]));
        expect(turn!.foldable).toBe(true);
        expect(turn!.processDividers.map((block) => block.id)).toEqual(["c1"]);
        expect(turn!.trailing.map((block) => block.id)).toEqual(["c2"]);
    });

    it("只压缩的运行（t11）：它没有用户消息，上一轮不算运行中，仍可收起；分隔线落在上一轮后面", () => {
        const messages: MessageView[] = [
            user("u1", "写"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            assistant("a2", {text: "写好了"}),
        ];
        const [whileCompacting] = buildTurns(input(messages, {run: {status: "running", phase: "", kind: "compact"}}));
        expect(whileCompacting!.status).toBe("done");
        expect(whileCompacting!.foldable).toBe(true);
        // 对照：普通运行里最新一轮跟随运行状态。
        const [normal] = buildTurns(input(messages, running));
        expect(normal!.status).toBe("running");
        const [idle] = buildTurns(input(messages, {run: {status: "idle", phase: ""}}));
        const [after] = buildTurns(input([...messages, {kind: "system", id: "c1", timestamp: tick() + 3_600_000, source: "compaction", label: "上下文已压缩", text: "摘要"}], {run: {status: "idle", phase: ""}}));
        expect(after!.trailing.map((block) => block.id)).toEqual(["c1"]);
        expect(after!.status).toBe("done");
        // 手动压缩可以在回复完成很久之后：这一轮的用时不受它影响。
        expect(after!.metrics.durationMs).toBe(idle!.metrics.durationMs);
    });

    it("重取开场与清空上下文的线同压缩分隔线（验收 48）：轮中途的在 processDividers、整轮收起时仍在；最终回复之后的移到 trailing", () => {
        const line = (id: string, source: "reloaded" | "context_cleared") => ({kind: "system" as const, id, timestamp: tick(), source, label: agentRef(source === "reloaded" ? "harness.reloaded" : "harness.contextCleared"), text: ""});
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            line("l1", "reloaded"),
            assistant("a2", {text: "完成"}),
            line("l2", "context_cleared"),
            user("u2", "b"),
            assistant("a3", {text: "好"}),
            line("l3", "reloaded"),
        ]));
        expect(turns).toHaveLength(2);
        expect(shape(turns[0]!)).toEqual(["chain(tool)", "divider", "reply"]);
        expect(turns[0]!.foldable).toBe(true);
        expect(turns[0]!.processDividers.map((block) => block.id)).toEqual(["l1"]);
        expect(turns[0]!.trailing.map((block) => block.id)).toEqual(["l2"]);
        expect(turns[0]!.finalReply?.id).toBe("a2");
        expect(turns[1]!.trailing.map((block) => block.id)).toEqual(["l3"]);
    });

    it("对话里还没有轮次时线单独成行（ui/agent-conversation-view.md 的“消息”）：开场轮次打头的线进 leading，不算助手一侧的块；开头不完整的轮次不动", () => {
        const line = (id: string, source: "reloaded" | "context_cleared") => ({kind: "system" as const, id, timestamp: tick(), source, label: agentRef(source === "reloaded" ? "harness.reloaded" : "harness.contextCleared"), text: ""});

        // 空对话里只有一条线：一轮，没有块、没有过程，线在 leading。
        const [only] = buildTurns(input([line("l1", "reloaded")]));
        expect(only!.user).toBeNull();
        expect(only!.leading.map((block) => block.id)).toEqual(["l1"]);
        expect(only!.blocks).toEqual([]);
        expect(only!.processDividers).toEqual([]);
        expect(only!.trailing).toEqual([]);
        expect(only!.foldable).toBe(false);

        // 清空之后又重取，再开始聊：两条线都在开场轮次的 leading，之后照常分轮。
        const turns = buildTurns(input([line("l1", "context_cleared"), line("l2", "reloaded"), user("u1", "a"), assistant("a1", {text: "好"})]));
        expect(turns.map((turn) => turn.leading.map((block) => block.id))).toEqual([["l1", "l2"], []]);
        expect(turns[0]!.blocks).toEqual([]);
        expect(shape(turns[1]!)).toEqual(["reply"]);

        // 开场轮次里线在别的内容之后：照旧在助手一侧（这里跟在回复后面，进 trailing）。
        const [greeting] = buildTurns(input([assistant("g1", {text: "你好"}), line("l1", "reloaded")]));
        expect(greeting!.leading).toEqual([]);
        expect(shape(greeting!)).toEqual(["reply"]);
        expect(greeting!.trailing.map((block) => block.id)).toEqual(["l1"]);

        // 开头不完整的轮次（用户消息在没加载的历史里）：打头的线在这一轮当中，留在过程里。
        const [truncated] = buildTurns(input([line("l1", "reloaded"), assistant("a1", {text: "完成"})], {history: {hasMore: true, loading: false, error: null}}));
        expect(truncated!.truncatedStart).toBe(true);
        expect(truncated!.leading).toEqual([]);
        expect(shape(truncated!)).toEqual(["divider", "reply"]);
    });

    it("最终回复之后的分隔线移到 trailing", () => {
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            assistant("a2", {text: "完成"}),
            {kind: "system", id: "c1", timestamp: tick(), source: "compaction", label: "上下文已压缩", text: "…"},
            user("u2", "b"),
        ]));

        expect(shape(turns[0]!)).toEqual(["chain(tool)", "reply"]);
        expect(turns[0]!.trailing.map((block) => block.id)).toEqual(["c1"]);
    });
});

describe("buildTurns 最终回复", () => {
    it("带工具调用的消息不是最终回复，即使正文非空", () => {
        const turns = buildTurns(input([
            user("u1", "查一下"),
            assistant("a1", {text: "我先看看大纲。", toolCalls: [tool("t1", "read", {path: "outline.md"})]}),
        ]));

        expect(turns[0]!.finalReply).toBeNull();
        expect(shape(turns[0]!)).toEqual(["chain(text,tool)"]);
    });

    it("最终回复之后若还有工具调用，则本轮没有最终回复", () => {
        const turns = buildTurns(input([
            user("u1", "开始"),
            assistant("a1", {text: "中间总结"}),
            assistant("a2", {toolCalls: [tool("t1", "read", {path: "x.md"})]}),
        ]));

        expect(turns[0]!.finalReply).toBeNull();
    });

    it("最终回复的思考在它上方的思维链里，正文不重复", () => {
        const turns = buildTurns(input([user("u1", "开始"), assistant("a1", {thinking: "想一想", text: "结论"})]));

        expect(shape(turns[0]!)).toEqual(["chain(thinking)", "reply"]);
        expect(turns[0]!.finalReply?.text).toBe("结论");
    });
});

describe("buildTurns 探查工具分组", () => {
    it("连续探查合成一组，思考与消息边界并入组内；常显条目、说明文字与改文件结束分组", () => {
        const turns = buildTurns(input([
            user("u1", "改第三章"),
            assistant("a1", {thinking: "先读", toolCalls: [tool("r1", "read", {path: "c1.md"})]}),
            assistant("a2", {thinking: "再读", toolCalls: [tool("r2", "read", {path: "c2.md"}), tool("s1", "web_search", {query: "唐代官制"})]}),
            {kind: "system", id: "rem", timestamp: tick(), source: "reminder", label: "提醒", text: "…"},
            assistant("a3", {toolCalls: [tool("r3", "read", {path: "c3.md"}), tool("r4", "read", {path: "c4.md"})]}),
            assistant("a4", {text: "读完了，开始改。", toolCalls: [tool("e1", "edit", {path: "c3.md", edits: [{oldText: "a\nb", newText: "c"}]})]}),
            assistant("a5", {text: "改好了。"}),
        ]));

        expect(shape(turns[0]!)).toEqual(["chain(thinking,toolGroup)", "notice", "chain(toolGroup,boundary,text,tool)", "reply"]);
        const group = chains(turns[0]!)[0]!.entries[1] as ToolGroupStep;
        expect(group.tools.map((step) => step.id)).toEqual(["r1", "r2", "s1"]);
        expect(group.items.map((item) => item.kind)).toEqual(["tool", "boundary", "thinking", "tool", "tool"]);
        expect(group.phrases).toEqual([
            agentRef("toolGroup.read", {count: 2}),
            agentRef("toolGroup.search", {count: 1}),
        ]);
    });

    it("只有一次探查时不成组；组尾的思考与边界不被吞进组里", () => {
        const turns = buildTurns(input([
            user("u1", "看一下"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            assistant("a2", {thinking: "想想", toolCalls: [tool("b1", "bash", {command: "ls"})]}),
        ]));

        expect(shape(turns[0]!)).toEqual(["chain(tool,boundary,thinking,tool)"]);
    });

    it("插件登记的探查工具与内置读取并入同一组", () => {
        const withPlugin = createAgentViewRegistry([builtinToolsContribution, {
            source: "plugin:atlas",
            tools: [{id: "atlas_lookup", toolNames: ["atlas_lookup"], category: "explore", icon: "i-lucide-map", label: "查地图", summary: () => "", groupPhrase: (calls) => (agentRef("toolGroup.lookup", {count: calls.length})), presentation: "line"}],
        }]);
        const turns = buildTurns(input([
            user("u1", "查"),
            assistant("a1", {toolCalls: [tool("x1", "atlas_lookup", {}), tool("x2", "atlas_lookup", {}), tool("r1", "read", {path: "a.md"})]}),
        ], {registry: withPlugin}));

        const group = chains(turns[0]!)[0]!.entries[0] as ToolGroupStep;
        expect(group.kind).toBe("toolGroup");
        expect(group.tools).toHaveLength(3);
    });

    it("渲染器给了 phrase 的工具：折叠行写它的一句，成功的才计，不再算进“其余操作”；被拒、出错与运行中的不给 phrase 也不计", () => {
        const received: string[][] = [];
        const withPhrase = createAgentViewRegistry([builtinToolsContribution, {
            source: "plugin:atlas",
            tools: [{
                id: "atlas_write", toolNames: ["atlas_write"], category: "other", icon: "i-lucide-map", label: "改地图", summary: () => "", presentation: "line",
                phrase: (calls) => {
                    received.push(calls.map((call) => `${call.id}:${call.status}`));
                    return "改了地图";
                },
            }],
        }]);
        const turns = buildTurns(input([
            user("u1", "改"),
            assistant("a1", {toolCalls: [
                tool("w1", "atlas_write", {}), tool("w2", "atlas_write", {}, "denied"), tool("w3", "atlas_write", {}, "error"),
                tool("b1", "bash", {command: "wc"}),
            ]}),
            assistant("a2", {text: "好了。"}),
        ], {registry: withPhrase}));

        expect(received.at(-1)).toEqual(["w1:success"]);
        expect(chains(turns[0]!)[0]!.summary).toMatchObject({phrases: ["改了地图"], others: 1, failed: 1});
        // 整轮收起后看到的是整轮的摘要行，同一句也要在那里（写设定后只看到“1 次操作”的问题）。
        expect(turns[0]!.metrics.phrases).toEqual(["改了地图"]);
    });

    it("几个渲染器给出同一句话（一个插件的几个工具各登记一个渲染器）：折叠行与整轮摘要只写一次，调用仍都不算进“其余操作”；不同的句子各留一句，先后按首次出现", () => {
        const entry = (name: string, phrase: string) => ({id: `atlas_${name}`, toolNames: [`atlas_${name}`], category: "other" as const, icon: "i-lucide-map", label: name, summary: () => "", presentation: "line" as const, phrase: () => phrase});
        const withPhrases = createAgentViewRegistry([builtinToolsContribution, {
            source: "plugin:atlas",
            tools: [entry("tree", "查了设定"), entry("lookup", "查了设定"), entry("read", "查了设定"), entry("write", "改了设定")],
        }]);
        const turns = buildTurns(input([
            user("u1", "查"),
            assistant("a1", {toolCalls: [tool("c1", "atlas_tree", {}), tool("c2", "atlas_lookup", {}), tool("c3", "atlas_write", {}), tool("c4", "atlas_read", {}), tool("b1", "bash", {command: "wc"})]}),
            assistant("a2", {text: "好了。"}),
        ], {registry: withPhrases}));

        expect(chains(turns[0]!)[0]!.summary).toMatchObject({phrases: ["查了设定", "改了设定"], others: 1});
        expect(turns[0]!.metrics.phrases).toEqual(["查了设定", "改了设定"]);
    });

    it("phrase 把成功的调用全滤光（返回 null）：不写这一句，这些调用仍算进“其余操作”", () => {
        const filtered = createAgentViewRegistry([builtinToolsContribution, {
            source: "plugin:atlas",
            tools: [{id: "atlas_write", toolNames: ["atlas_write"], category: "other", icon: "i-lucide-map", label: "改地图", summary: () => "", presentation: "line", phrase: () => null}],
        }]);
        const turns = buildTurns(input([
            user("u1", "改"),
            assistant("a1", {toolCalls: [tool("w1", "atlas_write", {}), tool("w2", "atlas_write", {}), tool("b1", "bash", {command: "wc"})]}),
            assistant("a2", {text: "好了。"}),
        ], {registry: filtered}));

        expect(chains(turns[0]!)[0]!.summary).toMatchObject({phrases: [], others: 3});
        expect(turns[0]!.metrics.phrases).toEqual([]);
    });

    it("整轮摘要里各条思维链的同一类调用合起来问一次；折叠行只看自己这条链", () => {
        const counted = createAgentViewRegistry([builtinToolsContribution, {
            source: "plugin:atlas",
            tools: [{id: "atlas_write", toolNames: ["atlas_write"], category: "other", icon: "i-lucide-map", label: "改地图", summary: () => "", presentation: "line", phrase: (calls) => `改了 ${String(calls.length)} 处`}],
        }]);
        // 中间的交互控件（task_create）把思维链切成两条。
        const turns = buildTurns(input([
            user("u1", "改"),
            assistant("a1", {toolCalls: [tool("w1", "atlas_write", {})]}),
            assistant("a2", {toolCalls: [tool("t1", "task_create", {title: "清单"})]}),
            assistant("a3", {toolCalls: [tool("w2", "atlas_write", {}), tool("w3", "atlas_write", {})]}),
            assistant("a4", {text: "好了。"}),
        ], {registry: counted}));

        expect(shape(turns[0]!)).toEqual(["chain(tool)", "node", "chain(tool,tool)", "reply"]);
        expect(chains(turns[0]!).map((chain) => chain.summary.phrases)).toEqual([["改了 1 处"], ["改了 2 处"]]);
        expect(turns[0]!.metrics.phrases).toEqual(["改了 3 处"]);
    });

    it("只有被拒的调用时折叠行没有 phrase，也不算“其余操作”", () => {
        const withPhrase = createAgentViewRegistry([builtinToolsContribution, {
            source: "plugin:atlas",
            tools: [{id: "atlas_write", toolNames: ["atlas_write"], category: "other", icon: "i-lucide-map", label: "改地图", summary: () => "", presentation: "line", phrase: () => "改了地图"}],
        }]);
        const turns = buildTurns(input([
            user("u1", "改"),
            assistant("a1", {toolCalls: [tool("w1", "atlas_write", {}, "denied")]}),
            assistant("a2", {text: "没改。"}),
        ], {registry: withPhrase}));

        expect(chains(turns[0]!)[0]!.summary).toMatchObject({phrases: [], others: 0});
    });

    it("组短语按渲染器分别收到组里自己的调用，按时间顺序，出错与运行中的也在（验收 31）", () => {
        const received: string[][] = [];
        const chapters = createAgentViewRegistry([builtinToolsContribution, {
            source: "plugin:story",
            tools: [{
                id: "story_read", toolNames: ["story_read"], category: "explore", icon: "i-lucide-book-open", label: "读原文", summary: () => "", presentation: "line",
                groupPhrase: (calls) => {
                    received.push(calls.map((call) => `${call.id}:${call.status}`));
                    const done = calls.filter((call) => call.status === "success").map((call) => (call.args as {chapter: number}).chapter);
                    return `读了第 ${Math.min(...done)}–${Math.max(...done)} 章`;
                },
            }],
        }]);
        const turns = buildTurns(input([
            user("u1", "查"),
            assistant("a1", {toolCalls: [
                tool("s1", "story_read", {chapter: 33}), tool("r1", "read", {path: "a.md"}), tool("s2", "story_read", {chapter: 41}, "error"),
                tool("s3", "story_read", {chapter: 37}), tool("s4", "story_read", {chapter: 38}, "running"),
            ]}),
        ], {registry: chapters, ...running}));

        const group = chains(turns[0]!)[0]!.entries[0] as ToolGroupStep;
        expect(received.at(-1)).toEqual(["s1:success", "s2:error", "s3:success", "s4:running"]);
        expect(group.phrases).toEqual(["读了第 33–37 章", agentRef("toolGroup.read", {count: 1})]);
    });

    it("运行中的组记录当前执行项，出错项单独列出；思维链统计失败次数", () => {
        const turns = buildTurns(input([
            user("u1", "查"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"}, "error"), tool("r2", "read", {path: "b.md"}, "running")]}),
        ], {run: {status: "running", phase: "读取文件"}}));

        const chain = chains(turns[0]!)[0]!;
        const group = chain.entries[0] as ToolGroupStep;
        expect(group.active?.id).toBe("r2");
        expect(group.failed.map((step) => step.id)).toEqual(["r1"]);
        expect(chain.summary.failed).toBe(1);
        // 失败和尚未结束的调用都不算“其余操作”。
        expect(chain.summary.others).toBe(0);
        expect(chain.active?.id).toBe("r2");
    });
});

describe("buildTurns 状态", () => {
    it("最新一轮跟随运行状态；较早的轮次按结尾判定", () => {
        const messages = [user("u1", "a"), assistant("a1", {text: "ok"}), user("u2", "b"), assistant("a2", {status: "streaming"})];
        expect(buildTurns(input(messages, running)).map((turn) => turn.status)).toEqual(["done", "running"]);
        expect(buildTurns(input(messages, {run: {status: "stopping", phase: ""}}))[1]!.status).toBe("running");
        expect(buildTurns(input(messages, {run: {status: "waiting", phase: ""}}))[1]!.status).toBe("waiting");
    });

    it("出错：错误常显在末尾", () => {
        const turns = buildTurns(input([
            user("u1", "写"),
            assistant("a1", {status: "error", error: "模型服务暂时不可用"}),
        ]));

        expect(turns[0]!.status).toBe("error");
        expect(turns[0]!.blocks.at(-1)).toMatchObject({kind: "error", message: "模型服务暂时不可用"});
    });

    it("独立错误条目结束的轮次也是出错；中断视为出错", () => {
        expect(buildTurns(input([
            user("u1", "写"),
            {kind: "error", id: "e1", timestamp: tick(), message: "连接中断", retryable: true},
        ]))[0]!.status).toBe("error");
        expect(buildTurns(input([user("u1", "写"), assistant("a1", {status: "interrupted"})]))[0]!.status).toBe("error");
    });

    it("被停止：状态为 stopped，已生成的正文仍作为最终回复", () => {
        const turns = buildTurns(input([user("u1", "写"), assistant("a1", {status: "stopped", text: "写到一半"})]));

        expect(turns[0]!.status).toBe("stopped");
        expect(turns[0]!.finalReply?.id).toBe("a1");
    });
});

describe("buildTurns 整轮收起", () => {
    it("已结束且有过程的轮次可收起；只有回复、运行中或等待时不可收起", () => {
        const withProcess = [user("u1", "a"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), assistant("a2", {text: "完成"})];
        expect(buildTurns(input(withProcess))[0]!.foldable).toBe(true);
        expect(buildTurns(input([user("u1", "a"), assistant("a1", {text: "完成"})]))[0]!.foldable).toBe(false);
        expect(buildTurns(input(withProcess, running))[0]!.foldable).toBe(false);
        expect(buildTurns(input(withProcess, {run: {status: "waiting", phase: ""}}))[0]!.foldable).toBe(false);
    });

    it("结果是末尾连续的最终回复与错误；过程中途的错误属于过程", () => {
        const turn = buildTurns(input([
            user("u1", "a"),
            {kind: "error", id: "e1", timestamp: tick(), message: "网络抖动", retryable: true},
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            assistant("a2", {text: "完成"}),
        ]))[0]!;
        expect(shape(turn)).toEqual(["error", "chain(tool)", "reply"]);
        expect(turn.outcomeStart).toBe(2);
    });

    it("继续之后：同一组里旧错误块被后面的回复取代，收进过程区，状态与告警不再是出错", () => {
        const failed = [user("u1", "写"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), {kind: "error", id: "e1", timestamp: tick(), message: "模型服务繁忙（503）。", retryable: true} as const];
        // 出错停在这里：错误块是这一组最后一个非系统块，仍是结果、状态是出错。
        const stopped = buildTurns(input(failed))[0]!;
        expect(stopped.status).toBe("error");
        expect(shape(stopped)).toEqual(["chain(tool)", "error"]);
        expect(stopped.outcomeStart).toBe(1);

        // 继续中：新回复在流式，旧错误块在过程区，状态随运行。
        const streaming = assistant("a2", {status: "streaming", text: "接着写"});
        const resuming = buildTurns(input([...failed, streaming], running))[0]!;
        expect(resuming.status).toBe("running");
        expect(shape(resuming)).toEqual(["chain(tool)", "error", "reply"]);
        expect(resuming.outcomeStart).toBe(2);

        // 继续成功：旧错误块落在过程区，结果位只有新回复。
        const done = buildTurns(input([...failed, assistant("a2", {text: "写完了"})]))[0]!;
        expect(done.status).toBe("done");
        expect(shape(done)).toEqual(["chain(tool)", "error", "reply"]);
        expect(done.outcomeStart).toBe(2);
        expect(done.foldable).toBe(true);

        // 继续后又失败：新的错误块在回复之后，才是结果。
        const again = buildTurns(input([...failed, assistant("a2", {text: "写了一半", status: "error", error: "连接中断。"})]))[0]!;
        expect(again.status).toBe("error");
        expect(again.blocks.at(-1)).toMatchObject({kind: "error", message: "连接中断。"});
    });

    it("折叠摘要的告警只数失败的工具调用，不数错误块：出错停在这里与继续成功都一样", () => {
        const error = {kind: "error", id: "e1", timestamp: tick(), message: "模型服务繁忙（503）。", retryable: true} as const;
        const clean = [user("u1", "写"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), error];
        const withFailedTool = [user("u1", "写"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"}, "error")]}), error];
        const resumed = (messages: MessageView[]) => [...messages, assistant("a2", {text: "写完了"})];
        // 错误块自己不让告警出现：只有失败的工具调用才数。
        expect(buildTurns(input(clean))[0]!.metrics.failed).toBe(0);
        expect(buildTurns(input(resumed(clean)))[0]!.metrics.failed).toBe(0);
        expect(buildTurns(input(withFailedTool))[0]!.metrics.failed).toBe(1);
        // 继续成功后，更早失败的工具调用仍在告警里；旧错误块收进过程区也不多算。
        expect(buildTurns(input(resumed(withFailedTool)))[0]!.metrics.failed).toBe(1);
    });

    it("继续后又出同样的错：结果位只留最后一个错误块，较早的收进过程区", () => {
        const error = (id: string) => ({kind: "error", id, timestamp: tick(), message: "模型服务繁忙（503）。", retryable: true} as const);
        const turn = buildTurns(input([user("u1", "写"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), error("e1"), error("e2"), error("e3")]))[0]!;
        expect(shape(turn)).toEqual(["chain(tool)", "error", "error", "error"]);
        expect(turn.status).toBe("error");
        expect(turn.outcomeStart).toBe(3);
        expect(turn.blocks[turn.outcomeStart]).toMatchObject({kind: "error", id: "e3"});
    });

    it("最终回复之后的系统提醒跟着结果显示，不把最终回复收进过程", () => {
        const turn = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            assistant("a2", {text: "完成"}),
            {kind: "system", id: "s1", timestamp: tick(), source: "reminder", label: "System Reminder", text: "提醒"},
        ]))[0]!;
        expect(shape(turn)).toEqual(["chain(tool)", "reply", "notice"]);
        expect(turn.outcomeStart).toBe(1);
    });

    it("只有错误的轮次不可收起；默认只展开最新一轮的出错或停止", () => {
        const [done, error] = buildTurns(input([
            user("u1", "a"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), assistant("a2", {text: "ok"}),
            user("u2", "b"), assistant("a3", {toolCalls: [tool("r2", "read", {path: "b.md"})]}), assistant("a4", {status: "error", error: "x"}),
        ]));
        expect(buildTurns(input([user("u1", "a"), assistant("a1", {status: "error", error: "x"})]))[0]!.foldable).toBe(false);
        expect(defaultTurnExpanded(done!, false)).toBe(false);
        expect(defaultTurnExpanded(error!, true)).toBe(true);
        expect(defaultTurnExpanded(error!, false)).toBe(false);
    });
});

describe("buildTurns 结果节点（验收 20）", () => {
    const answerTool = {id: "answer", toolNames: ["answer"], category: "interact" as const, icon: "i-lucide-message-square-text", label: "作答", summary: () => "", presentation: "node" as const, outcome: true};
    const withAnswer = createAgentViewRegistry([builtinToolsContribution, {source: "test:story", tools: [answerTool]}]);

    function answered(trailingDivider: boolean, closingText = ""): ConversationTurn {
        const messages: MessageView[] = [
            user("u1", "谁知道钟声的秘密？"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "第三章.md"})]}),
            assistant("a2", {toolCalls: [tool("q1", "answer", {conclusion: "林默"}, "error")]}),
            assistant("a3", {toolCalls: [tool("q2", "answer", {conclusion: "林默知道"})]}),
        ];
        if (closingText !== "") messages.push(assistant("a4", {text: closingText}));
        if (trailingDivider) messages.push({kind: "system", id: "c1", timestamp: tick(), source: "compaction", label: "上下文已压缩", text: "…"});
        return buildTurns(input(messages, {registry: withAnswer}))[0]!;
    }

    it("交成功的那次是结果，整轮收起后仍露出；被退回的那次是思维链里的一行，前后合成同一条思维链（验收 29）", () => {
        const turn = answered(false);
        expect(shape(turn)).toEqual(["chain(tool,boundary,tool)", "node"]);
        expect(turn.blocks[turn.outcomeStart]!.id).toBe("q2");
        expect(chains(turn)[0]!.entries.map((entry) => entry.id)).toEqual(["r1", "a2:boundary", "q1"]);
        expect(turn.foldable).toBe(true);
        expect(turn.metrics.steps).toBe(2);
        expect(turn.outcomeMessage?.id).toBe("a3");
        expect(turn.outcomeCallId).toBe("q2");
    });

    it("结果之后跟着压缩分隔线时，分隔线移到 trailing，答案仍是结果", () => {
        const turn = answered(true);
        expect(shape(turn, turn.trailing)).toEqual(["divider"]);
        expect(turn.blocks[turn.outcomeStart]!.id).toBe("q2");
    });

    it("结果节点之后还有最终回复时，操作条作用于最终回复", () => {
        const turn = answered(false, "以上是我的回答。");
        expect(shape(turn).slice(turn.outcomeStart)).toEqual(["node", "reply"]);
        expect(turn.outcomeMessage?.id).toBe("a4");
        expect(turn.outcomeCallId).toBeNull();
        expect(turn.metrics.steps).toBe(2);
    });

    it("一条消息交了两个成功的结果节点：两个都不计操作次数；结果节点改的文件照常算进改动文件", () => {
        const reporting = createAgentViewRegistry([builtinToolsContribution, {source: "test:story", tools: [
            answerTool,
            {...answerTool, id: "report", toolNames: ["report"], effects: () => ({read: [], changed: [{path: "报告.md", added: 3, removed: 0}]})},
        ]}]);
        const turn = buildTurns(input([
            user("u1", "写报告并作答"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "第三章.md"})]}),
            assistant("a2", {toolCalls: [tool("q1", "answer", {conclusion: "甲"}), tool("w1", "report", {})]}),
        ], {registry: reporting}))[0]!;
        expect(shape(turn).slice(turn.outcomeStart)).toEqual(["node", "node"]);
        expect(turn.metrics.steps).toBe(1);
        expect(turn.changedFiles.map((file) => file.change.path)).toEqual(["报告.md"]);
        expect(turn.metrics.filesChanged).toBe(1);
    });

    it("全部被退回时这一轮没有结果区：只有一条思维链，整轮可以收起（验收 29）", () => {
        const turn = buildTurns(input([
            user("u1", "谁知道钟声的秘密？"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "第三章.md"})]}),
            assistant("a2", {toolCalls: [tool("q1", "answer", {conclusion: "林默"}, "error")]}),
        ], {registry: withAnswer}))[0]!;
        expect(shape(turn)).toEqual(["chain(tool,boundary,tool)"]);
        expect(turn.outcomeStart).toBe(turn.blocks.length);
        expect(turn.outcomeCallId).toBeNull();
        expect(turn.foldable).toBe(true);
    });

    it("运行中的结果调用仍是节点；参数无效的与运行结束时还没有结果的进思维链（宿主标成出错或仍留着在写都一样）", () => {
        const running = buildTurns(input([user("u1", "问"), assistant("a1", {status: "streaming", toolCalls: [tool("q1", "answer", {conclusion: "林"}, "streaming")]})], {registry: withAnswer, run: {status: "running", phase: ""}}))[0]!;
        expect(shape(running)).toEqual(["node"]);
        for (const status of ["invalid", "error", "streaming", "running"] as const) {
            const ended = buildTurns(input([user("u1", "问"), assistant("a1", {status: "stopped", toolCalls: [tool("q1", "answer", {}, status)]})], {registry: withAnswer}))[0]!;
            expect(shape(ended)).toEqual(["chain(tool)"]);
        }
    });

    it("回复之后依次是压缩分隔线与系统提醒：分隔线移到 trailing，提醒留在结果区，回复仍是结果（验收 29）", () => {
        const turn = buildTurns(input([
            user("u1", "改稿"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            assistant("a2", {text: "改好了"}),
            {kind: "system", id: "c1", timestamp: tick(), source: "compaction", label: "上下文已压缩", text: "…"},
            {kind: "system", id: "n1", timestamp: tick(), source: "reminder", label: "提醒", text: "记得保存"},
        ]))[0]!;
        expect(shape(turn).slice(turn.outcomeStart)).toEqual(["reply", "notice"]);
        expect(shape(turn, turn.trailing)).toEqual(["divider"]);
        expect(turn.outcomeMessage?.id).toBe("a2");
    });

    it("附注跟着消息：有文字时随文字（不成块），没有文字的单独成块、像信息条目一样留在结果区（验收 28）", () => {
        const note = {customType: "story.refs", text: "没核实的出处：41.20"};
        const turn = buildTurns(input([
            user("u1", "问"),
            assistant("a1", {text: "先查一下", toolCalls: [tool("r1", "read", {path: "a.md"})], annotations: [note]}),
            assistant("a2", {text: "第 37 章", annotations: [note]}),
            assistant("a3", {annotations: [note]}),
        ]))[0]!;
        expect(shape(turn)).toEqual(["chain(text,tool)", "reply", "annotations"]);
        expect(shape(turn).slice(turn.outcomeStart)).toEqual(["reply", "annotations"]);
        expect(turn.outcomeMessage?.id).toBe("a2");
        const narration = chains(turn)[0]!.entries[0]!;
        expect(narration.kind === "text" && narration.message.annotations).toEqual([note]);
    });

    it("没有声明为结果的节点不算结果", () => {
        const turn = buildTurns(input([user("u1", "列个计划"), assistant("a1", {toolCalls: [tool("k1", "task_create", {title: "计划"})]})]))[0]!;
        expect(turn.outcomeStart).toBe(turn.blocks.length);
        expect(turn.outcomeMessage).toBeNull();
    });
});

describe("buildTurns 汇总", () => {
    it("统计用时、工具次数、模型回复次数、读写文件数、tokens 与费用；改动文件按路径合并，只算成功的调用", () => {
        const start = clock + 1000;
        const turns = buildTurns(input([
            user("u1", "改稿"),
            assistant("a1", {
                usage: {input: 100, output: 20, cacheRead: 50, cacheWrite: 0, cost: 0.01},
                toolCalls: [tool("r1", "read", {path: "a.md"}), tool("r2", "read", {path: "a.md"}), tool("r3", "read", {path: "b.md"}, "error")],
            }),
            assistant("a2", {
                usage: {input: 200, output: 30, cacheRead: 0, cacheWrite: 10, cost: 0.02},
                toolCalls: [
                    tool("e1", "edit", {path: "a.md", edits: [{oldText: "x\ny", newText: "z"}]}),
                    tool("e2", "edit", {path: "a.md", edits: [{oldText: "q", newText: "q1\nq2\nq3"}]}),
                    tool("w1", "write", {path: "c.md", content: "1\n2\n"}),
                    tool("w2", "write", {path: "d.md", content: "x"}, "error"),
                ],
            }),
            assistant("a3", {text: "完成"}),
        ]));

        const {metrics, changedFiles} = turns[0]!;
        expect(metrics).toEqual({
            durationMs: clock - start, steps: 7, requests: 3, failed: 2, filesRead: 1, filesChanged: 2, phrases: [], tokens: 410, cost: 0.03,
            usage: {input: 300, output: 50, cacheRead: 50, cacheWrite: 10},
        });
        expect(changedFiles).toEqual([
            {toolCallId: "e2", change: {path: "a.md", added: 4, removed: 3}},
            {toolCallId: "w1", change: {path: "c.md", added: 2, removed: null}},
        ]);
    });

    it("没有用量数据时 tokens 与费用为 null；运行中的用时按 now 计算", () => {
        const start = clock + 1000;
        const now = start + 42_000;
        const turns = buildTurns(input([user("u1", "a"), assistant("a1", {status: "streaming"})], {...running, now}));

        expect(turns[0]!.metrics).toMatchObject({durationMs: 42_000, tokens: null, cost: null, usage: null});
    });

    // ui/agent-conversation-view 验收 56：用时是各次运行自己跑的时间，运行之间的空档不计。
    it("续跑：用时是各次运行在跑的区间与这一轮 [起点, 终点] 的交集之和；运行中的那次到 now", () => {
        const first = user("u1", "写");
        const a1 = assistant("a1", {timestamp: first.timestamp + 5_000, status: "error"});
        // 第二次运行在 10 分钟后才开始，第一条回复比第一次运行的结束晚了 600 秒。
        const a2 = assistant("a2", {timestamp: a1.timestamp + 600_000 + 3_000});
        const spans = [{from: first.timestamp, to: a1.timestamp}, {from: a1.timestamp + 600_000, to: a2.timestamp}];
        const turns = buildTurns(input([first, a1, a2], {runSpans: spans}));
        expect(turns).toHaveLength(1);
        expect(turns[0]!.metrics.durationMs).toBe(5_000 + 3_000);

        const live = assistant("a4", {timestamp: a2.timestamp + 1_000, status: "streaming"});
        const now = a2.timestamp + 11_000;
        const running = buildTurns(input([first, a1, a2, live], {run: {status: "running" as const, phase: ""}, now, runSpans: [spans[0]!, {from: spans[1]!.from, to: null}]}));
        expect(running[0]!.metrics.durationMs).toBe(5_000 + 3_000 + 11_000);
    });

    it("被插进来的消息切出的续接组：组首在接着跑的区间里，用时不被空档压成 0", () => {
        const first = user("u1", "写");
        const a1 = assistant("a1", {timestamp: first.timestamp + 5_000, status: "error"});
        const notice = {kind: "system", id: "n", timestamp: a1.timestamp + 600_000, source: "custom", label: "n", text: "t", modelVisible: true} as const;
        const a2 = assistant("a2", {timestamp: notice.timestamp + 3_000});
        const a3 = assistant("a3", {timestamp: a2.timestamp + 10_000});
        const spans = [{from: first.timestamp, to: a1.timestamp}, {from: notice.timestamp + 1_000, to: a3.timestamp}];
        expect(buildTurns(input([first, a1, notice, a2, a3], {runSpans: spans})).map((turn) => turn.metrics.durationMs)).toEqual([5_000, 0, 10_000]);
    });

    it("起点是流式中的消息（时间戳 0）时取第一条有真实时间的；一条都没有时不显示用时", () => {
        const first = user("u1", "写");
        const live = assistant("live-1", {timestamp: 0, status: "streaming"});
        const turns = buildTurns(input([first, live], {run: {status: "running" as const, phase: ""}, now: first.timestamp + 4_000, runSpans: [{from: first.timestamp, to: null}]}));
        expect(turns[0]!.metrics.durationMs).toBe(4_000);
        const onlyLive = buildTurns(input([live], {run: {status: "running" as const, phase: ""}, now: 4_000, runSpans: [{from: 1, to: null}]}));
        expect(onlyLive[0]!.metrics.durationMs).toBeNull();
    });

    it("宿主不给区间：用时照旧是最后一条减第一条", () => {
        const first = user("u1", "写");
        const reply = assistant("a1", {timestamp: first.timestamp + 12_000});
        expect(buildTurns(input([first, reply]))[0]!.metrics.durationMs).toBe(12_000);
        // 给了区间但没有一段覆盖这一轮（例如会话还没有运行）时是 0，不退回整段。
        expect(buildTurns(input([first, reply], {runSpans: []}))[0]!.metrics.durationMs).toBe(0);
    });

    it("有一条消息单价未知，整轮费用就是未知；免费模型的 0 照常相加", () => {
        const unknown = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {usage: {input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0.01}}),
            assistant("a2", {usage: {input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: null}, text: "完成"}),
        ]));
        expect(unknown[0]!.metrics).toMatchObject({tokens: 30, cost: null});

        const free = buildTurns(input([user("u2", "b"), assistant("a3", {usage: {input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0}, text: "完成"})]));
        expect(free[0]!.metrics).toMatchObject({tokens: 15, cost: 0});
    });

    it("apply_patch 按文件统计增删行", () => {
        const patch = [
            "*** Begin Patch",
            "*** Update File: ch1.md",
            "@@",
            "-旧句子",
            "+新句子",
            "+补一句",
            "*** Add File: ch2.md",
            "+第二章",
            "*** End Patch",
        ].join("\n");
        const turns = buildTurns(input([user("u1", "a"), assistant("a1", {toolCalls: [tool("p1", "apply_patch", {patch})]})]));

        expect(turns[0]!.changedFiles).toEqual([
            {toolCallId: "p1", change: {path: "ch1.md", added: 2, removed: 1}},
            {toolCallId: "p1", change: {path: "ch2.md", added: 1, removed: 0}},
        ]);
    });
});

describe("续跑的轮用时（真内核，agent/conversation.md 验收 26）", () => {
    it("出错后隔了很久才点继续：继续那一轮的用时只算两次运行各自跑的时间，不含等着的那段", async () => {
        await using session = await createTestSession();
        session.model.script({fail: "network", message: "503"});
        const failed = await session.raw.send({commandId: "c-1", input: {text: "问"}});
        if (!failed.ok || failed.value.runId === null) throw new Error("send");
        await session.raw.waitRun(failed.value.runId);
        await session.clock.advance(600_000);
        session.model.script("接着答");
        const resumed = await session.raw.start({commandId: "c-2"});
        if (!resumed.ok) throw new Error(resumed.code);
        await session.raw.waitRun(resumed.value.runId);
        await session.clock.advance(2_000);
        const transcript = createKernelTranscript({toolName: (name) => name});
        transcript.applySnapshot(await session.raw.snapshot());
        transcript.applyPath(await session.raw.path());
        const turns = buildTurns(input([...transcript.messages()], {now: session.clock.now(), runSpans: transcript.runSpans()}));
        // 继续是同一轮里新开的运行；没扣空档时这里是 600000 毫秒。
        expect(turns).toHaveLength(1);
        expect(turns[0]!.metrics.durationMs).toBe(0);
    });
});

describe("reuseTurnGroups", () => {
    it("消息逐条相同的那组沿用上一次的数组；有新消息的那组换成新的", () => {
        const messages = [user("u1", "写第一章"), assistant("a1", {text: "好。"}), user("u2", "再写第二章")];
        const before = splitIntoTurnGroups(messages);
        const after = reuseTurnGroups(before, splitIntoTurnGroups([...messages, assistant("a2", {text: "写好了。"})]));
        expect(after[0]).toBe(before[0]);
        expect(after[1]).not.toBe(before[1]);
        expect(after[1]!.map((message) => message.id)).toEqual(["u2", "a2"]);
    });

    it("宿主沿用带附注的消息对象时整轮沿用；给消息加附注换成新对象时这一轮重算（README 的引用稳定约定）", () => {
        const answered = {...assistant("a1", {text: "第 37 章"}), annotations: [{customType: "story.refs", text: "没核实的出处：41.20"}]};
        const messages = [user("u1", "谁知道？"), answered];
        const before = splitIntoTurnGroups(messages);
        expect(reuseTurnGroups(before, splitIntoTurnGroups([...messages]))[0]).toBe(before[0]);
        const reannotated = {...answered, annotations: [...answered.annotations, {customType: "story.refs", text: "没核实的出处：41.21"}]};
        expect(reuseTurnGroups(before, splitIntoTurnGroups([messages[0]!, reannotated]))[0]).not.toBe(before[0]);
    });
});

describe("assignTurnKeys", () => {
    it("更早一页只补上过程时，开头不完整的轮次仍沿用原来的 key", () => {
        const a3 = assistant("a3", {text: "继续。"});
        const first = assignTurnKeys(splitIntoTurnGroups([a3]), new Map());
        const next = assignTurnKeys(splitIntoTurnGroups([assistant("a1"), user("s1", "补充", "steer"), assistant("a2"), a3]), first);
        expect([...next.entries()]).toEqual([["a1", "a3"]]);
    });

    it("开头不完整的轮次补上用户消息后沿用原来的 key；新一轮收到回复时 key 不变", () => {
        const a1 = assistant("a1", {text: "接着写。"});
        const u2 = user("u2", "下一章");
        const first = assignTurnKeys(splitIntoTurnGroups([a1, u2]), new Map());
        expect([...first.values()]).toEqual(["a1", "u2"]);

        const u1 = user("u1", "开头");
        const a2 = assistant("a2", {text: "好的。"});
        const next = assignTurnKeys(splitIntoTurnGroups([user("u0", "更早"), u1, a1, u2, a2]), first);
        expect([...next.entries()]).toEqual([["u0", "u0"], ["u1", "a1"], ["u2", "u2"]]);
    });
});

describe("有子调用的调用（Spec“有子调用的调用”，验收场景 37）", () => {
    // eval 带三个子调用（读成功、写成功、写被拒），自己出错。
    const evalCall = (): ToolCallView => ({
        ...tool("t1", "eval", {code: "…"}, "error"),
        children: [tool("n1", "read", {path: "大纲.md"}), tool("n2", "write", {path: "第一章.md", content: "一\n二"}), tool("n3", "write", {path: "第二章.md", content: "三"}, "denied")],
    });

    it("子调用读改的文件按它自己的状态算进思维链摘要与轮末改动；步骤数、另有几次操作与失败次数只数外层", () => {
        const [turn] = buildTurns(input([user("u1", "批量改"), assistant("a1", {toolCalls: [evalCall()]}), assistant("a2", {text: "改好了一章。"})]));
        const [chain] = chains(turn!);
        expect(chain!.summary).toMatchObject({steps: 1, filesRead: 1, filesChanged: 1, others: 0, failed: 1});
        expect(turn!.metrics).toMatchObject({steps: 1, failed: 1, filesRead: 1, filesChanged: 1});
        // 改动记在外层调用名下：点开改动跳到那张卡片所在的地方。
        expect(turn!.changedFiles).toEqual([{toolCallId: "t1", change: {path: "第一章.md", added: 2, removed: null}}]);
    });

    it("参数只给了预览的子调用（内核截短了长字符串）：改的文件照算，增删行数不给", () => {
        const call: ToolCallView = {...tool("t1", "eval", {code: "…"}), children: [{...tool("n1", "write", {path: "第一章.md", content: "截短的前 2 KB…（共 9000 字节）"}), argsPreview: true}]};
        const [turn] = buildTurns(input([user("u1", "写整章"), assistant("a1", {toolCalls: [call]}), assistant("a2", {text: "写好了。"})]));
        expect(turn!.changedFiles).toEqual([{toolCallId: "t1", change: {path: "第一章.md", added: null, removed: null}}]);
        expect(notableChildren(call, registry).map((child) => child.id)).toEqual(["n1"]);
    });

    it("卡片收起时露出改了文件的与被拒的子调用，只读的不露；计数各自去重", () => {
        const call = evalCall();
        expect(notableChildren(call, registry).map((child) => child.id)).toEqual(["n2", "n3"]);
        expect(childFiles(call, registry)).toEqual({read: 1, changed: 1});
        expect(describeChildren(3, childFiles(call, registry), false)).toEqual([agentRef("process.children.called", {count: 3}), agentRef("process.files.readChanged", {read: 1, changed: 1, count: 1})]);
        expect(describeChildren(2, {read: 0, changed: 0}, true)).toEqual([agentRef("process.children.calling", {count: 2})]);
    });
});

describe("插进来的消息的分轮（Spec“分轮视图”的插进来的消息，agent/conversation.md 输出 70）", () => {
    const custom = (id: string, patch: Partial<Extract<MessageView, {kind: "system"}>> = {}): MessageView => ({kind: "system", id, timestamp: tick(), source: "custom", label: "插件", text: `正文 ${id}`, modelVisible: true, ...patch});
    const HOST = {kind: "host" as const, source: {plugin: "lab.jobs", label: "后台任务"}};

    /** 每一组的种类，`turn` 是有用户消息的，`inserted` 是插进来的消息，`continued` 是被拆开的一轮的后一组。 */
    function kinds(turns: readonly ConversationTurn[]): string[] {
        return turns.map((turn) => (turn.inserted !== null ? "inserted" : turn.continued ? "continued" : "turn"));
    }

    /** 真内核写出的日志经适配器得到的消息，与浏览器看到的一致。 */
    async function messagesOf(session: TestSession): Promise<MessageView[]> {
        const transcript = createKernelTranscript({toolName: (name) => name.slice(name.lastIndexOf(".") + 1)});
        transcript.applySnapshot(await session.raw.snapshot());
        transcript.applyPath(await session.raw.path());
        expect(transcript.problems()).toEqual([]);
        return [...transcript.messages()];
    }

    it("两轮之间：单独一项夹在两轮之间，前后两轮不受影响（真实内核：斜杠命令写的事件）", async () => {
        const extension = defineExtension({
            id: "lab.shown",
            events: {answered: conv({display: {label: "命令结果"}})},
            slashCommands: [{name: "ask", description: "ask", run: (args: string, ctx: {emit: (name: string, data: unknown) => void}) => ctx.emit("answered", {text: `答：${args}`})}],
        } as never);
        await using session = await createTestSession({extensions: [{extension, plugin: "lab"}]});
        session.model.script("第一轮的回答", "第二轮的回答");
        await session.say("问一");
        expect((await session.raw.runSlashCommand({commandId: "slash-1", name: "ask", argsText: "天气"})).ok).toBe(true);
        await session.say("问二");

        const turns = buildTurns(input(await messagesOf(session)));
        expect(kinds(turns)).toEqual(["turn", "inserted", "turn"]);
        expect(turns[1]).toMatchObject({inserted: {label: "命令结果", text: "答：天气", modelVisible: true}, user: null, blocks: [], foldable: false, status: "done"});
        expect(turns[0]!.finalReply?.text).toBe("第一轮的回答");
        expect(turns[2]!.finalReply?.text).toBe("第二轮的回答");
        expect(turns.map((turn) => turn.continued)).toEqual([false, false, false]);
    });

    it("一轮中间：在它的位置拆成两组，前一组可单独收起、摘要只算前一组的操作，后一组带续接标记（真实内核：工具执行中到的宿主提醒）", async () => {
        await using session = await createTestSession({tools: [{id: "lab.step", execute: async () => {
            const sent = await session.raw.as(HOST).notice({commandId: "mid-notice", text: "后台任务结束了"});
            if (!sent.ok) throw new Error(sent.code);
            return "做完一步";
        }}]});
        session.model.script({tools: [{tool: "lab.step"}]}, "全部完成");
        await session.say("开工");

        const turns = buildTurns(input(await messagesOf(session)));
        expect(kinds(turns)).toEqual(["turn", "inserted", "continued"]);
        const [before, inserted, after] = turns as [ConversationTurn, ConversationTurn, ConversationTurn];
        expect(inserted.inserted).toMatchObject({source: "custom", text: "后台任务结束了", modelVisible: true});
        // 前一组：只有一次操作，收起时是一行摘要；它之前没有最后的文字，所以没有结果。
        expect(before.user?.blocks).toEqual([{kind: "text", text: "开工"}]);
        expect(before.metrics).toMatchObject({steps: 1, requests: 1});
        expect(before.foldable).toBe(true);
        expect(before.finalReply).toBeNull();
        // 后一组：没有用户消息，不计前一组的操作，最终回复在这里。
        expect(after).toMatchObject({user: null, continued: true, foldable: false, metrics: {steps: 0, requests: 1}});
        expect(after.finalReply?.text).toBe("全部完成");
        expect(after.id).toBe(after.finalReply!.id);
    });

    it("一轮中间：前一组以它之前最后的文字为结果，可以单独收起（真实内核：回复完之后宿主提醒唤醒新一次运行）", async () => {
        await using session = await createTestSession({tools: [{id: "lab.step", execute: () => "做完一步"}]});
        session.model.script({tools: [{tool: "lab.step"}]}, "第一段完成", "收到回执，继续");
        await session.say("开工");
        const sent = await session.raw.as(HOST).notice({commandId: "wake-notice", text: "后台任务结束了", wake: true});
        if (!sent.ok) throw new Error(sent.code);
        await waitUntil("宿主提醒唤醒的运行回复完", async () => ((await session.eventsOf("assistant")).length >= 3 ? true : null));

        const turns = buildTurns(input(await messagesOf(session)));
        expect(kinds(turns)).toEqual(["turn", "inserted", "continued"]);
        const [before, , after] = turns as [ConversationTurn, ConversationTurn, ConversationTurn];
        expect(before.finalReply?.text).toBe("第一段完成");
        expect(before.foldable).toBe(true);
        expect(before.outcomeStart).toBe(1);
        expect(before.metrics.steps).toBe(1);
        expect(after.finalReply?.text).toBe("收到回执，继续");
        expect(after.metrics.steps).toBe(0);
    });

    it("对话开头的开场组与历史不完整的第一组没有用户消息，但不是续接：不重出角色行", () => {
        const opening = buildTurns(input([assistant("a0", {text: "你好"}), user("u1", "开始")]));
        expect(opening.map((turn) => turn.continued)).toEqual([false, false]);
        const truncated = buildTurns(input([assistant("a1", {text: "接着"}), custom("x1"), assistant("a2", {text: "再接"})], {history: {hasMore: true, loading: false, error: null}}));
        expect(kinds(truncated)).toEqual(["turn", "inserted", "continued"]);
        expect(truncated[0]).toMatchObject({truncatedStart: true, continued: false});
    });

    it("空对话：没有消息没有轮次；只有一条插进来的消息时只有它一项", () => {
        expect(buildTurns(input([]))).toEqual([]);
        const turns = buildTurns(input([custom("x1")]));
        expect(kinds(turns)).toEqual(["inserted"]);
        expect(turns[0]).toMatchObject({truncatedStart: false, continued: false, leading: []});
    });

    it("连着几条插进来的消息各是一项，之间与前后都不产生空组", () => {
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            custom("x1"), custom("x2"), custom("x3"),
            assistant("a2", {text: "好"}),
        ]));
        expect(kinds(turns)).toEqual(["turn", "inserted", "inserted", "inserted", "continued"]);
        expect(turns.map((turn) => turn.id)).toEqual(["u1", "x1", "x2", "x3", "a2"]);
        for (const turn of turns) expect(turn.user !== null || turn.inserted !== null || turn.blocks.length > 0).toBe(true);
    });

    it("后一组有自己的操作时也能整轮收起，摘要与轮末改动各算各的", () => {
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "大纲.md"})]}),
            custom("x1"),
            assistant("a2", {toolCalls: [tool("w1", "write", {path: "第一章.md", content: "一\n二"})]}),
            assistant("a3", {text: "改好了"}),
        ]));
        expect(kinds(turns)).toEqual(["turn", "inserted", "continued"]);
        const [before, , after] = turns as [ConversationTurn, ConversationTurn, ConversationTurn];
        expect([before.foldable, after.foldable]).toEqual([true, true]);
        expect(before.metrics).toMatchObject({steps: 1, filesRead: 1, filesChanged: 0});
        expect(after.metrics).toMatchObject({steps: 1, filesRead: 0, filesChanged: 1});
        expect(before.changedFiles).toEqual([]);
        expect(after.changedFiles).toEqual([{toolCallId: "w1", change: {path: "第一章.md", added: 2, removed: null}}]);
        expect(after.finalReply?.text).toBe("改好了");
    });

    it("在一轮开头（用户消息之后）或末尾：不产生空的后一组或空的前一组", () => {
        const atStart = buildTurns(input([user("u1", "a"), custom("x1"), assistant("a1", {text: "好"})]));
        expect(kinds(atStart)).toEqual(["turn", "inserted", "continued"]);
        expect(atStart[0]!.blocks).toEqual([]);
        expect(atStart[0]!.foldable).toBe(false);
        const atEnd = buildTurns(input([user("u1", "a"), assistant("a1", {text: "好"}), custom("x1")]));
        expect(kinds(atEnd)).toEqual(["turn", "inserted"]);
        expect(atEnd[0]!.finalReply?.id).toBe("a1");
        const atEndThenNext = buildTurns(input([user("u1", "a"), assistant("a1", {text: "好"}), custom("x1"), user("u2", "b")]));
        expect(kinds(atEndThenNext)).toEqual(["turn", "inserted", "turn"]);
    });

    it("运行中的轮被拆：前一组已经结束、可以收起，运行中的是后一组，不可收起", () => {
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            custom("x1"),
            assistant("a2", {toolCalls: [tool("r2", "read", {path: "b.md"}, "running")]}),
        ], running));
        expect(kinds(turns)).toEqual(["turn", "inserted", "continued"]);
        expect(turns.map((turn) => turn.status)).toEqual(["done", "done", "running"]);
        expect(turns.map((turn) => turn.foldable)).toEqual([true, false, false]);
        // 等待回答的轮次同样只让最新的一组不收起。
        const waiting = buildTurns(input([user("u1", "a"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), custom("x1"), assistant("a2", {toolCalls: [tool("q", "read", {path: "b.md"}, "running")]})], {run: {status: "waiting", phase: ""}}));
        expect(waiting.map((turn) => [turn.status, turn.foldable])).toEqual([["done", true], ["done", false], ["waiting", false]]);
    });

    it("运行中最新的一项就是插进来的消息：它带运行状态，让视图在它之后留出“正在回复”的位置", () => {
        const turns = buildTurns(input([user("u1", "a"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), custom("x1")], running));
        expect(turns.map((turn) => turn.status)).toEqual(["done", "running"]);
        expect(turns[1]!.inserted?.id).toBe("x1");
    });

    it("系统提醒不拆轮，仍收在过程里、算进这一轮的过程", () => {
        const turns = buildTurns(input([
            user("u1", "a"),
            assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}),
            {kind: "system", id: "rem", timestamp: tick(), source: "reminder", label: "提醒", text: "…"},
            assistant("a2", {toolCalls: [tool("r2", "read", {path: "b.md"})]}),
            assistant("a3", {text: "完成"}),
        ]));
        expect(kinds(turns)).toEqual(["turn"]);
        expect(shape(turns[0]!)).toEqual(["chain(tool)", "notice", "chain(tool)", "reply"]);
        expect(turns[0]!.blocks.filter((block) => block.kind === "notice")).toHaveLength(1);
        expect(turns[0]!.metrics.steps).toBe(2);
        expect(turns[0]!.foldable).toBe(true);
    });

    /** 工具被门闩卡住、扩展在 assistant 事件之后插进一条消息：这时日志是“用户消息、带运行中调用的助手消息、插进来的消息”。 */
    async function withGatedTool<T>(body: (session: TestSession, release: () => void, finished: Promise<unknown>) => Promise<T>): Promise<T> {
        const extension = defineExtension({
            id: "lab.shown",
            events: {seen: conv({display: {label: "进度"}})},
            on: {assistant: (_event: unknown, ctx: {emit: (name: string, data: unknown) => void}) => ctx.emit("seen", {text: "收到回复"})},
        } as never);
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        await using session = await createTestSession({extensions: [{extension, plugin: "lab"}], tools: [{id: "lab.slow", execute: async () => {
            await gate;
            return "做完了";
        }}]});
        session.model.script({tools: [{tool: "lab.slow"}]}, "全部完成");
        const finished = session.say("开工");
        await waitUntil("扩展插进来的消息已落盘", async () => ((await session.raw.path()).some((event) => String(event.type).includes("seen")) ? true : null));
        try {
            return await body(session, release, finished);
        } finally {
            release();
            await finished;
        }
    }

    it("工具执行中插进来消息：前一组还有运行中的调用，状态按运行中算、不可收起（真实内核：assistant 事件里发的事件）", async () => {
        await withGatedTool(async (session) => {
            const messages = await messagesOf(session);
            expect(messages.map((message) => message.kind === "assistant" ? message.toolCalls.map((call) => call.status).join() : message.kind)).toEqual(["user", "running", "system"]);
            const turns = buildTurns(input(messages, running));
            expect(kinds(turns)).toEqual(["turn", "inserted"]);
            expect(turns[0]).toMatchObject({status: "running", foldable: false});
            expect(turns[1]!.status).toBe("running");
            // 等待回答时同样；运行已结束（残留的“运行中”不再有人在跑）时照旧算已结束。
            expect(buildTurns(input(messages, {run: {status: "waiting", phase: ""}}))[0]!.status).toBe("waiting");
            expect(buildTurns(input(messages))[0]!.status).toBe("done");
            // 只压缩的运行不属于这一轮。
            expect(buildTurns(input(messages, {run: {status: "running", phase: "", kind: "compact"}}))[0]!.status).toBe("done");
        });
    });

    it("只看紧挨着插进来的消息的那一组自己的调用：更早的组里残留的运行中调用、没有在跑的调用都不让它算运行中", () => {
        const stale = tool("r0", "read", {path: "z.md"}, "running");
        const turns = buildTurns(input([
            user("u0", "更早"), assistant("a0", {toolCalls: [stale]}),
            user("u1", "a"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), custom("x1"),
        ], running));
        expect(turns.map((turn) => turn.status)).toEqual(["done", "done", "running"]);
        expect(turns.map((turn) => turn.foldable)).toEqual([true, true, false]);
    });

    it("组的 key：流式的续接组在回复落盘前后相同，组首 id 从 live-N 换成事件 id 也不重挂；用时不按时间戳 0 算（真实内核加适配器的流式帧）", async () => {
        await withGatedTool(async (session, release, finished) => {
            const transcript = createKernelTranscript({toolName: (name) => name.slice(name.lastIndexOf(".") + 1)});
            transcript.applySnapshot(await session.raw.snapshot());
            transcript.applyPath(await session.raw.path());
            // 工具还在跑时模型已经开始下一次请求的流式回复是不会发生的，这里只取“组首是流式消息”的形状：喂适配器的 delta 帧。
            transcript.applyFrame({type: "status", status: {state: "running", runId: "r", turnId: "t", phase: "streaming", request: 2}, afterSeq: 1});
            transcript.applyFrame({type: "delta", request: 2, purpose: "turn", n: 1, part: "text", text: "接着"});
            const streaming = [...transcript.messages()];
            expect(streaming.at(-1)).toMatchObject({kind: "assistant", status: "streaming", id: "live-2", timestamp: 0});
            const groupsBefore = splitIntoTurnGroups(streaming);
            expect(groupsBefore.map((group) => group[0]!.id)).toEqual([streaming[0]!.id, streaming[2]!.id, "live-2"]);
            const keysBefore = assignTurnKeys(groupsBefore, new Map());
            const now = streaming[2]!.timestamp + 20_000;
            const turnsBefore = buildTurns(input(streaming, {...running, now}));
            expect(turnsBefore[2]).toMatchObject({continued: true, metrics: {durationMs: null}});

            release();
            await finished;
            transcript.applyFrame({type: "status", status: {state: "idle"}});
            transcript.applyPath(await session.raw.path());
            const logged = [...transcript.messages()];
            const groupsAfter = splitIntoTurnGroups(logged);
            expect(groupsAfter.map((group) => group[0]!.id)).not.toContain("live-2");
            // 扩展对每条助手消息都发一条事件，最终回复后面还有一条插进来的消息；前三组与落盘前一一对应。
            expect(groupsAfter).toHaveLength(4);
            const keysAfter = assignTurnKeys(groupsAfter, keysBefore);
            expect(groupsAfter.slice(0, 3).map((group) => keysAfter.get(group[0]!.id))).toEqual(groupsBefore.map((group) => keysBefore.get(group[0]!.id)));
            // 落盘之后用时是真实的：起点是这一组第一条消息的时间。
            const turnsAfter = buildTurns(input(logged, {now: logged.at(-1)!.timestamp + 1_000}));
            const duration = turnsAfter[2]!.metrics.durationMs;
            expect(duration).not.toBeNull();
            expect(duration!).toBeGreaterThanOrEqual(0);
            expect(duration!).toBeLessThan(60_000);
        });
    });

    it("续接组的 key 取前一组的 key 加 :after，不看组首；用户消息起头的下一轮与插进来的消息自己照旧", () => {
        const first = splitIntoTurnGroups([user("u1", "a"), assistant("a1", {text: "好"}), custom("x1"), assistant("live-1", {status: "streaming"})]);
        const keys = assignTurnKeys(first, new Map());
        expect([...keys]).toEqual([["u1", "u1"], ["x1", "x1"], ["live-1", "x1:after"]]);
        const second = splitIntoTurnGroups([user("u1", "a"), assistant("a1", {text: "好"}), custom("x1"), assistant("ev-a2", {text: "接着"}), user("u2", "b"), custom("x2"), user("u3", "c")]);
        expect([...assignTurnKeys(second, keys)]).toEqual([["u1", "u1"], ["x1", "x1"], ["ev-a2", "x1:after"], ["u2", "u2"], ["x2", "x2"], ["u3", "u3"]]);
    });

    it("最新有人说话的一组：后面只跟着插进来的消息时仍是它，有了新一轮才换；默认展开按它判断", () => {
        const stopped = [user("u1", "a"), assistant("a1", {toolCalls: [tool("r1", "read", {path: "a.md"})]}), assistant("a2", {status: "stopped", text: "写到一半"})];
        const spoken = (messages: MessageView[]) => latestSpokenIndex(splitIntoTurnGroups(messages));
        expect(spoken(stopped)).toBe(0);
        expect(spoken([...stopped, custom("x1"), custom("x2")])).toBe(0);
        expect(spoken([...stopped, custom("x1"), user("u2", "b")])).toBe(2);
        expect(spoken([custom("x1")])).toBe(-1);
        const [turn] = buildTurns(input([...stopped, custom("x1")]));
        expect(turn).toMatchObject({status: "stopped", foldable: true});
        expect(defaultTurnExpanded(turn!, true)).toBe(true);
        expect(defaultTurnExpanded(turn!, false)).toBe(false);
    });

    it("插进来的消息出现在已有的轮次之后：已有的轮次沿用上一次切出的数组，它自己是新的一组", () => {
        const messages = [user("u1", "a"), assistant("a1", {text: "好"}), user("u2", "b")];
        const before = splitIntoTurnGroups(messages);
        const withInserted = splitIntoTurnGroups([...messages.slice(0, 2), custom("x1"), messages[2]!]);
        // 第一轮在它之后才插进来消息：第一轮的消息逐条相同，沿用上一次的数组。
        expect(reuseTurnGroups(before, withInserted)[0]).toBe(before[0]);
        expect(withInserted.map((group) => group.map((message) => message.id))).toEqual([["u1", "a1"], ["x1"], ["u2"]]);
    });
});

describe("批活折叠（nodeGroup）与回执折叠（hiddenInTurns）", () => {
    const batchRegistry = createAgentViewRegistry([{
        source: "test",
        tools: [{
            id: "dispatch",
            toolNames: ["agent_spawn"],
            category: "other",
            icon: "i-lucide-bot",
            label: "派活",
            summary: () => "",
            presentation: "node",
            groupOf: (_call, {placement}) => (placement === "dock" ? "dispatch" : null),
        }],
    }]);

    it("dock 档连续派出的同组 node 合成一条 nodeGroup；wizard 档照旧各自成 node", () => {
        const messages: MessageView[] = [
            user("u1", "帮我派两路去查"),
            assistant("a1", {toolCalls: [{...tool("t1", "agent_spawn", {}), invocation: "inv-1"}, {...tool("t2", "agent_spawn", {}), invocation: "inv-2"}]}),
            assistant("a2", {text: "已经派出两路了。"}),
        ];
        const [dockTurn] = buildTurns({...input(messages), registry: batchRegistry, placement: "dock"});
        expect(dockTurn!.blocks.map((block) => block.kind)).toEqual(["nodeGroup", "content"]);
        expect(dockTurn!.pinnedGroups).toHaveLength(1);
        expect(dockTurn!.pinnedGroups[0]!.steps.map((step) => step.id)).toEqual(["t1", "t2"]);
        expect(dockTurn!.foldable).toBe(false);
        expect(defaultTurnExpanded(dockTurn!, true, new Set(["inv-2"]))).toBe(true);

        const [wizardTurn] = buildTurns({...input(messages), registry: batchRegistry, placement: "wizard"});
        expect(wizardTurn!.blocks.map((block) => block.kind)).toEqual(["node", "node", "content"]);
        expect(wizardTurn!.pinnedGroups).toHaveLength(0);
    });

    it("带 hiddenInTurns 的自定义系统消息不单画但保留轮次边界，不把派活那一轮的正文回复吞进过程", () => {
        const receipt: SystemMessageView = {kind: "system", id: "r1", timestamp: tick(), source: "custom", label: "后台任务", text: "回执正文", hiddenInTurns: true};
        const messages: MessageView[] = [user("u1", "派活"), assistant("a1", {text: "派出去了。"}), receipt, assistant("a2", {text: "查完了。"})];
        const groups = splitIntoTurnGroups(messages);
        expect(groups).toHaveLength(2);
        expect(groups[0]!.map((message) => message.id)).toEqual(["u1", "a1"]);
        expect(groups[1]!.map((message) => message.id)).toEqual(["a2"]);
        const turns = buildTurns(input(messages));
        expect(turns[0]).toMatchObject({foldable: false, finalReply: {text: "派出去了。"}});
        expect(turns[1]).toMatchObject({continued: true, finalReply: {text: "查完了。"}});
        const streamingGroups = splitIntoTurnGroups([user("u1", "派活"), assistant("a1", {text: "派出去了。"}), receipt, assistant("live-2", {status: "streaming"})]);
        const keysBefore = assignTurnKeys(streamingGroups, new Map());
        const keysAfter = assignTurnKeys(groups, keysBefore);
        expect(keysAfter.get("a2")).toBe(keysBefore.get("live-2"));
    });
});
