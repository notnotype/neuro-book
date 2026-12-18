/**
 * 重录 Lab 的“内核日志回放”场景用的日志（`src/plugins/lab/web/fixtures/nb-agent-ui/harness-replay.ts`）：用 nb-harness 内核的
 * 测试会话（假模型、真内核、真日志）跑一轮——思考、两次工具调用（`web_search` 查不到，报错）、带 Markdown 粗体的最终回复与用量——
 * 再把 `raw.log({afterSeq: 0})` 的事件原样写成那个 fixture 文件。场景用 `createKernelTranscript` 把这些事件画成消息；
 * 适配器怎么吃日志事件见 `packages/nb-agent-ui/src/kernel-transcript.test.ts` 的 `follow()`。
 *
 *   bun scripts/record-lab-agent-replay.ts          # 重写 fixture 文件
 *   bun scripts/record-lab-agent-replay.ts --check  # 只比对，不写；内核的日志格式变了而 fixture 没重录时退出码 1
 *
 * 时钟固定，所以同一份内核代码重录出来的时间戳不变；事件 id 由内核生成，每次重录会变。内核的日志格式变了要重录一遍，
 * 并看 e2e `lab-agent-ui.e2e.ts` 的“内核日志回放”用例是否仍通过。
 */

import {writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";

import {createTestClock, createTestSession} from "@notnotype/nb-harness/kernel/testing";

const TARGET = fileURLToPath(new URL("../src/plugins/lab/web/fixtures/nb-agent-ui/harness-replay.ts", import.meta.url));

const HEADER = `/**
 * 一轮真实 nb-harness 内核运行的日志事件（\`raw.log({afterSeq: 0})\` 的原样结果）：用户提问、思考、两次工具调用（其中 web_search
 * 查不到、报错）、带 Markdown 粗体的最终回复与用量。“内核日志回放”场景把事件按先后交给 nb-agent-ui 的 \`createKernelTranscript\`，
 * 看真实日志画成什么样。本文件由 \`packages/neuro-book/scripts/record-lab-agent-replay.ts\` 生成，不手改；重录与适配器的喂法见
 * 那个脚本的文件头与 \`packages/nb-agent-ui/src/kernel-transcript.test.ts\`。
 */

export const harnessReplayEvents: readonly unknown[] = `;

export async function recordReplayEvents(): Promise<readonly unknown[]> {
    const shared = {concurrency: "shared" as const};
    // 手动时钟不会自己走：工具里推进它，日志里的时间才有先后，场景里才有“用时”可看。
    const clock = createTestClock(Date.UTC(2026, 9, 22, 9, 8, 16));
    await using session = await createTestSession({
        clock,
        tools: [
            {id: "lab.read", ...shared, description: "读文件", parameters: {type: "object", properties: {path: {type: "string"}}}, execute: async () => {
                await clock.advance(800);
                return "第三章 雨夜\n\n钟声敲到第十二下，雨还没有停。（/正文/第三章 雨夜.md）";
            }},
            {id: "lab.web_search", ...shared, description: "搜索", parameters: {type: "object", properties: {query: {type: "string"}}}, execute: async () => {
                await clock.advance(1200);
                return {text: "没有找到相关内容", status: "error" as const, code: "lab-not-found"};
            }},
        ],
    });
    session.model.script(
        {
            thinking: "先读第三章，再查一下钟声的说法。",
            tools: [{tool: "lab.read", args: {path: "/正文/第三章 雨夜.md"}}, {tool: "lab.web_search", args: {query: "钟楼 报时 十二下"}}],
            usage: {input: 1200, output: 80},
        },
        {text: "第三章里只有**林默**听见了第十二下钟声：他在钟表铺里数着，旁人都以为只敲了十一下。", usage: {input: 1500, output: 60, cacheRead: 1100}},
    );
    await clock.advance(1000);
    await session.say("第三章里谁听见了第十二下钟声？");
    return (await session.raw.log({afterSeq: 0})).events;
}

if (import.meta.main) {
    const text = `${HEADER}${JSON.stringify(await recordReplayEvents(), null, 2)};\n`;
    if (process.argv.includes("--check")) {
        // 事件 id 每次不同，只比对事件的类型序列。
        const current = await Bun.file(TARGET).text();
        const types = (source: string) => [...source.matchAll(/^ {4}"type": "([^"]+)"/gm)].map((match) => match[1]);
        if (JSON.stringify(types(current)) !== JSON.stringify(types(text))) {
            console.error("fixture 的事件类型序列与内核现在跑出来的不同，重录：bun scripts/record-lab-agent-replay.ts");
            process.exit(1);
        }
    } else await writeFile(TARGET, text);
}
