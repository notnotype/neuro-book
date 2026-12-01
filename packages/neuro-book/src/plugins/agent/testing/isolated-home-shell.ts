/**
 * 隔离 `HOME` 下的真实 `shell` 夹具（permissions.test.ts 的验收 16）：在本进程里起测试场地与本机模型端点，让模型逐条调工具，
 * 询问缺省拒绝，最后一行打出每条的结果。要由测试以子进程起、环境里换好 `HOME`：`shell` 的原生实现读进程启动时的环境，测试进程里改
 * `process.env.HOME` 到不了它。
 *
 * 参数是一段 JSON：`root`（场地的目录）、`approval`、`mode`（Agent 模式）、`links`（会话目录里要建的链接：名字到目标）、`files`（会话
 * 目录里预先写好的文件：相对路径到内容）、`commands`（每一步：字符串是一条 `shell` 命令、问了就拒绝；对象写明工具、参数与问了怎么答，
 * `allow-session` 用来先记下一条前缀再看后面的调用）。最后两行是 `RESULT`（每条命令的结果）与 `FILES`（跑完之后 `files` 里每个文件的
 * 内容，没了是 null）：会话目录在子进程的场地里，测试从这里看命令有没有改到它们。
 */

import {mkdir, readFile, symlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {MAIN_PROFILE} from "../shared/contracts";
import {AGENT_MODES_EXTENSION} from "../shared/permissions";
import {fakeEndpoint, localModelSettings} from "./endpoint";
import {agentWorld} from "./world";

interface Input {
    readonly root: string;
    readonly approval: "ask" | "allow-writes" | "yolo";
    readonly mode: string;
    readonly links: Readonly<Record<string, string>>;
    readonly files?: Readonly<Record<string, string>>;
    readonly commands: readonly IsolatedStep[];
}

/** 模型调的一步：字符串是一条 `shell` 命令，问了就拒绝。 */
export type IsolatedStep = string | {readonly tool: string; readonly args: Readonly<Record<string, unknown>>; readonly answer?: "deny" | "allow-session"};

/** 每条命令的结果：问了就是询问的来源（随即拒绝）；没问就是工具结果与 `toolStarted.approval`。 */
export type IsolatedOutcome =
    | {readonly asked: unknown}
    | {readonly status: string; readonly code?: string; readonly text: string; readonly approval?: unknown};

const input = JSON.parse(process.argv[2] as string) as Input;
const endpoint = fakeEndpoint();
const world = await agentWorld(input.root, {userSettings: localModelSettings(endpoint.baseUrl)});
const outcomes: IsolatedOutcome[] = [];
const after: Record<string, string | null> = {};
try {
    const created = await world.service.create({profile: MAIN_PROFILE});
    if (!created.ok) throw new Error(created.code);
    const session = created.value;
    const changed = await session.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: input.approval}, [AGENT_MODES_EXTENSION]: {mode: input.mode}}});
    if (!changed.ok) throw new Error(changed.code);
    const home = join(world.stateRoot, "agent", "sessions", session.id, "home");
    await mkdir(home, {recursive: true});
    for (const [name, target] of Object.entries(input.links)) await symlink(target, join(home, name));
    for (const [path, content] of Object.entries(input.files ?? {})) {
        await mkdir(dirname(join(home, path)), {recursive: true});
        await writeFile(join(home, path), content);
    }

    for (const step of input.commands) {
        const {tool, args, answer = "deny"} = typeof step === "string" ? {tool: "shell", args: {command: step}, answer: "deny" as const} : step;
        const before = await session.path();
        const known = new Set(before.filter((event) => event.type === "interactionRequested").map((event) => event.id));
        const results = before.filter((event) => event.type === "toolResult").length;
        endpoint.script({tool, args}, "好");
        const sent = await session.send({commandId: crypto.randomUUID(), input: {text: "做"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        const runId = sent.value.runId;
        // 停在审批上，或者跑完出了工具结果。
        type Event = Awaited<ReturnType<typeof session.path>>[number];
        const settled = async (): Promise<{readonly kind: "asked"; readonly event: Event} | {readonly kind: "done"; readonly event: Event; readonly started?: Event} | null> => {
            const events = await session.path();
            const asked = events.find((event) => event.type === "interactionRequested" && !known.has(event.id));
            if (asked !== undefined) return {kind: "asked", event: asked};
            const done = events.filter((event) => event.type === "toolResult");
            const last = done.at(-1);
            if (done.length <= results || last === undefined) return null;
            const started = events.filter((event) => event.type === "toolStarted").at(-1);
            return {kind: "done", event: last, ...(started === undefined ? {} : {started})};
        };
        await waitUntil("等审批或结果", async () => (await settled()) !== null);
        const state = await settled();
        if (state === null) throw new Error("等到之后又没有了");
        if (state.kind === "asked") {
            const data = state.event.data as unknown as {id: string; request: {cause?: unknown}};
            outcomes.push({asked: data.request.cause ?? null});
            const resolved = await session.resolve({commandId: crypto.randomUUID(), id: data.id, decision: answer});
            if (!resolved.ok) throw new Error(resolved.code);
        } else {
            const data = state.event.data as unknown as {status: string; code?: string; text?: string};
            const approval = (state.started?.data as {approval?: unknown} | undefined)?.approval;
            outcomes.push({status: data.status, ...(data.code === undefined ? {} : {code: data.code}), text: data.text ?? "", ...(approval === undefined ? {} : {approval})});
        }
        await session.waitRun(runId);
    }
    for (const path of Object.keys(input.files ?? {})) after[path] = await readFile(join(home, path), "utf8").catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
    });
} finally {
    await world.close();
    endpoint.stop();
}
process.stdout.write(`\nRESULT ${JSON.stringify(outcomes)}\nFILES ${JSON.stringify(after)}\n`);
