/**
 * 真实子进程崩溃夹具：启动一个工作流运行，先完成第 1 步，再在第 2 步模型请求发出后挂住并打印 `hanging <runId>`，由父测试进程强杀（SIGKILL）。
 * 标准输入关闭时自动退出，测试异常中断时不会残留孤儿进程。
 */

import {Type} from "typebox";

import type {FlowDefinition} from "../shared/contracts";
import {hanging, replied} from "./model";
import {workflowWorld} from "./world";

process.stdin.on("end", () => process.exit(0)).resume();

const root = process.argv[2]!;
const durability = (process.argv[3] as "durable" | "ephemeral-stream" | undefined) ?? "durable";

const crashFlow: FlowDefinition = {
    id: "test.writer.crash",
    version: 1,
    title: {"zh-CN": "崩溃测试流程", "en-US": "Crash Test Flow"},
    defaultDurability: durability,
    phases: {draft: {"zh-CN": "起草", "en-US": "Drafting"}, polish: {"zh-CN": "润色", "en-US": "Polishing"}},
    asks: {confirm: {answer: Type.Object({ok: Type.Boolean()}), title: {"zh-CN": "确认", "en-US": "Confirm"}}},
    steps: {
        draft: {
            kind: "model",
            run: async (_input, ctx) => {
                const reply = await ctx.generate({role: "main", system: "s", user: "draft", maxTokens: 512});
                return {text: reply.text};
            },
        },
        polish: {
            kind: "model",
            run: async (_input, ctx) => {
                const reply = await ctx.generate({role: "main", system: "s", user: "polish", maxTokens: 512});
                return {text: reply.text};
            },
        },
    },
    run: async (flow) => {
        flow.phase("draft");
        const first = await flow.step<{text: string}>("draft", null);
        flow.phase("polish");
        const second = await flow.step<{text: string}>("polish", first);
        return second;
    },
};

const world = await workflowWorld(root);
const {flows} = await world.owner("writer");
flows.register(crashFlow);

let startedRun = "";
world.model.queue(replied("初稿已完成"), (request, signal) => {
    console.log(`hanging ${startedRun}`);
    return hanging(request, signal);
});

const started = await flows.start({
    flow: crashFlow.id,
    project: "book",
    requestId: "req-crash-1",
    concurrencyKey: "writing:chapter:ch1",
    durability,
    input: {chapter: "ch1"},
});
if (!started.ok) throw new Error(started.code);
startedRun = started.value.run;
