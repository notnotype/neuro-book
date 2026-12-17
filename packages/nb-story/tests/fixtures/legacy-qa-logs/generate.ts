/**
 * 旧格式问答日志样本的生成脚本（w00047 t01 第 0 片）。
 *
 * 用途：nb-story 的问答从 nb-harness 旧运行时（nb-profile 的 `story-qa` Profile、nb-session 的线性条目）迁到新内核
 * 之后，书库里已有的旧日志要由 `nbstory qa migrate` 升到新格式。迁移测试需要真实的旧日志做输入，而换引擎之后就
 * 再也生成不出旧格式了，所以趁旧引擎还在，用它加脚本化模型把各类对话跑一遍，把存盘的记录与会话日志原样留作样本。
 *
 * 怎么跑（在仓库根或任意目录）：
 *
 *     bun packages/nb-story/tests/fixtures/legacy-qa-logs/generate.ts [输出目录]
 *
 * 输出目录缺省是本脚本所在目录；每个场景写进它下面的 `<场景名>/`：对话记录 `<对话 id>.json`、它指向的会话日志
 * `<对话 id>.<轮数>-<随机>.session.jsonl`（记录的 `log.file`）与 `scenario.json`（场景说明、书 id 与代号、阅读位置、
 * 每轮的 `logFrom`，以及日志里出现过的条目种类）。样本里的书 id、代号与对话 id 是这次临时书库里的值，迁移测试把它们
 * 改写成测试书的值，原值留在 `scenario.json`。重新运行会清掉各场景目录再写，对话 id 与时间戳随之全换：样本入库后
 * 不要手改，也不要随便重新生成。
 *
 * 只在旧引擎上能跑：脚本调的是 `src/qa/engine.ts` 的 `askQuestion` 与 `changePosition`、`testing/qa.ts` 的脚本化模型，
 * 它们依赖旧运行时。引擎迁到新内核后这个脚本会随之失效（导入或输出格式对不上），样本保留在入库的状态；要对照
 * 旧格式时读样本，不是重新生成。
 *
 * 密钥：脚本化模型不发请求，`testing/qa.ts` 只给一个测试进程里的假值，会话日志里没有密钥；脚本最后核对一遍输出里
 * 没有这个假值与常见的密钥前缀。
 */

import {cp, mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {toolCall, type ScriptedInput} from "@notnotype/nb-harness/testing";

import {openTestBook, type TestBook} from "../../../testing/api";
import {askScripted, TEST_KEY_ENV, testConfig} from "../../../testing/qa";
import type {PositionInput} from "../../../src/core/position";
import {changePosition, type QaOutcome} from "../../../src/qa/engine";
import type {QaMode} from "../../../src/core/qa-records";
import type {QaAnswerMode} from "../../../src/contract/qa-record";

/** 阅读位置：第 38 章第 57 段，和 engine.test.ts 的 P 相同。 */
const P = {chapter: 38, paragraph: 57};

/** 一个结构化作答的 `answer` 调用；`id` 要在同一轮里不重复。 */
function answer(id: string, fields: Record<string, unknown> = {}): ScriptedInput {
    return [toolCall(id, "answer", {conclusion: "结论", conclusionType: "推断", explanation: "说明", evidence: ["38.55"], coverage: "第 38 章", ...fields})];
}

const read = (id: string, from: PositionInput, to?: PositionInput): ScriptedInput => [toolCall(id, "read", to === undefined ? {from} : {from, to})];

/** 带用量的一步：日志里才有 `usage` 条目的数值可对。 */
const withUsage = (content: ScriptedInput, input: number, output: number): ScriptedInput => ({content: content as never, usage: {input, output, cacheRead: input * 2, cost: input / 1000}});

interface TurnPlan {
    /** 这一轮的问题；改位置不是一轮，单列。 */
    question: string;
    steps?: readonly ScriptedInput[];
    /** 这一轮要被 AbortSignal 中断：模型收到请求时中断，脚本化步骤只用来触发。 */
    abort?: boolean;
}

interface Scenario {
    name: string;
    description: string;
    mode: QaMode;
    answer: QaAnswerMode;
    at: PositionInput;
    maxChapters?: number;
    fullReadMaxChars?: number;
    /** 按先后执行：`turn` 问一轮，`position` 在两轮之间改阅读位置。 */
    plan: readonly ({turn: TurnPlan} | {position: PositionInput})[];
}

const scenarios: readonly Scenario[] = [
    {
        name: "graph-structured",
        description: "图当目录、结构化作答：第一轮先查人物卡与两人之间的关系，再读原文，用 answer 交卷；第二轮追问，不读原文，直接引用第一轮读过的段交卷。",
        mode: "graph",
        answer: "structured",
        at: P,
        maxChapters: 3,
        plan: [
            {
                turn: {
                    question: "苏天晴和南嘉鱼是什么关系？",
                    steps: [
                        withUsage([toolCall("c1", "card", {entity: "苏天晴"}), toolCall("c2", "between", {entity: "苏天晴", other: "南嘉鱼"})], 1200, 80),
                        withUsage(read("r1", {chapter: 38, paragraph: 55}, {chapter: 38, paragraph: 56}), 1500, 60),
                        withUsage(answer("a1", {evidence: ["38.55—38.56"], conclusion: "第一轮的结论"}), 1800, 150),
                    ],
                },
            },
            {turn: {question: "她后来呢？", steps: [withUsage(answer("a2", {evidence: ["38.55"], conclusion: "第二轮的结论"}), 2400, 120)]}},
        ],
    },
    {
        name: "markdown-recheck",
        description: "Markdown 作答：回复里写了没读过的出处 38.56，触发出处复查（日志里有 meta nb-story.reply-check 与第二次用户输入）；模型读了 38.56 后改写成功。",
        mode: "graph",
        answer: "markdown",
        at: P,
        plan: [
            {
                turn: {
                    question: "她是谁？",
                    steps: [
                        withUsage(read("r1", {chapter: 38, paragraph: 55}, {chapter: 38, paragraph: 55}), 1000, 50),
                        withUsage("她是地狱猫（38.55、38.56）。", 1400, 40),
                        withUsage(read("r2", {chapter: 38, paragraph: 56}, {chapter: 38, paragraph: 56}), 1700, 50),
                        withUsage("她是地狱猫（38.55、38.56），核对过了。", 2000, 60),
                    ],
                },
            },
        ],
    },
    {
        name: "position-change",
        description: "图当目录：问一轮后用 changePosition 把阅读位置从 38.57 改到第 40 章（日志里追加提醒用户消息与 meta qa.position），再追问一轮，读第 40 章的段交卷。",
        mode: "graph",
        answer: "structured",
        at: P,
        maxChapters: 3,
        plan: [
            {
                turn: {
                    question: "第一问",
                    steps: [withUsage(read("r1", {chapter: 26, paragraph: 1}, {chapter: 26, paragraph: 3}), 900, 40), withUsage(answer("a1", {evidence: ["26.1"]}), 1300, 100)],
                },
            },
            {position: {chapter: 40}},
            {turn: {question: "第二问", steps: [withUsage(read("r2", {chapter: 40, paragraph: 1}, {chapter: 40, paragraph: 1}), 1500, 40), withUsage(answer("a2", {evidence: ["40.1"]}), 1900, 90)]}},
        ],
    },
    {
        name: "aborted",
        description: "三轮：第一轮读原文后交卷；第二轮模型收到请求时被 AbortSignal 中断（run_end aborted，没有回复）；第三轮在同一对话里继续，文字回复。",
        mode: "graph",
        answer: "structured",
        at: P,
        maxChapters: 3,
        plan: [
            {turn: {question: "第一问", steps: [withUsage(read("r1", {chapter: 26, paragraph: 1}, {chapter: 26, paragraph: 3}), 900, 40), withUsage(answer("a1", {evidence: ["26.1"]}), 1300, 100)]}},
            {turn: {question: "第二问（会被中断）", abort: true}},
            {turn: {question: "第三问", steps: [withUsage("还在。", 1600, 10)]}},
        ],
    },
    {
        name: "failed",
        description: "一轮里模型先读原文，下一次请求报 503（run_end error，kind network）；对话以失败轮结束。",
        mode: "graph",
        answer: "structured",
        at: P,
        maxChapters: 3,
        plan: [
            {
                turn: {
                    question: "会失败的一问",
                    steps: [withUsage(read("r1", {chapter: 38, paragraph: 55}, {chapter: 38, paragraph: 55}), 1000, 50), {content: "", error: {message: "上游不可用", status: 503}}],
                },
            },
        ],
    },
    {
        name: "full-read",
        description: "全读做法：第一条用户消息带阅读位置以前的全部原文再接问题，不调查询工具直接 answer 交卷；第二轮追问，引用原文里任意一段。阅读位置选靠前的第 3 章末尾，原文较小。",
        mode: "full",
        answer: "structured",
        at: {chapter: 3},
        fullReadMaxChars: 200_000,
        plan: [
            {turn: {question: "全读的问题", steps: [withUsage(answer("a1", {evidence: ["1.1", "3.1"], coverage: "第 1 到 3 章"}), 6000, 120)]}},
            {turn: {question: "全读的追问", steps: [withUsage(answer("a2", {evidence: ["2.1"], coverage: "第 2 章"}), 6400, 100)]}},
        ],
    },
];

interface ScenarioTurn {
    question: string;
    status: string;
    /** 这一轮在会话日志里从哪一条开始（记录里的 `logFrom`，旧 seq）。 */
    logFrom: number;
    at: {chapter: number; paragraph: number};
}

interface SessionLine {
    kind: string;
    seq: number;
    key?: string;
    message?: {role?: string};
}

/** 日志里出现过的条目种类，`agent_message` 与 `meta` 再按角色与键展开。 */
function kindsOf(lines: readonly SessionLine[]): string[] {
    const kinds = new Set<string>();
    for (const line of lines) {
        kinds.add(line.kind);
        if (line.kind === "agent_message" && line.message?.role !== undefined) kinds.add(`agent_message/${line.message.role}`);
        if (line.kind === "meta" && line.key !== undefined) kinds.add(`meta/${line.key}`);
    }
    return [...kinds].sort();
}

async function runScenario(book: TestBook, scenario: Scenario, outDir: string): Promise<void> {
    let id: string | undefined;
    for (const step of scenario.plan) {
        if ("position" in step) {
            const changed = await changePosition({api: book.api, book: undefined, conversation: id!, at: step.position});
            if (!changed.changed) throw new Error(`${scenario.name}：改位置没有生效`);
            continue;
        }
        const {question, steps = [], abort} = step.turn;
        const config = testConfig({answer: scenario.answer, ...(scenario.maxChapters === undefined ? {} : {maxChapters: scenario.maxChapters}), ...(scenario.fullReadMaxChars === undefined ? {} : {fullReadMaxChars: scenario.fullReadMaxChars})});
        const controller = new AbortController();
        let release!: () => void;
        const gate = new Promise<void>(resolve => (release = resolve));
        const script: ScriptedInput[] = abort ? [{content: "不会到这里", onRequest: () => (controller.abort(), release()), gate}] : [...steps];
        const first = id === undefined;
        const outcome: QaOutcome = (
            await askScripted(book, script, {
                question,
                config,
                ...(first ? {at: scenario.at, mode: scenario.mode} : {continueFrom: id}),
                ...(abort ? {signal: controller.signal} : {}),
            })
        ).outcome;
        if (!outcome.recordSaved) throw new Error(`${scenario.name}：记录没有保存（${JSON.stringify(outcome.notSaved)}）`);
        id = outcome.result.id;
    }
    if (id === undefined) throw new Error(`${scenario.name}：没有跑任何一轮`);

    // 书库里只留最后一份：每轮保存都会换掉上一轮的日志文件。
    const qaDir = join(book.api.library.bookDir("fox"), "qa");
    const record = JSON.parse(await readFile(join(qaDir, `${id}.json`), "utf8")) as {
        id: string;
        book: string;
        generation: string;
        at: {chapter: number; paragraph: number};
        currentAt?: {chapter: number; paragraph: number};
        mode: string;
        answer?: string;
        positionChanges?: number;
        log: {file: string; sha256: string} | null;
        turns: {question: string; status: string; logFrom?: number; at: {chapter: number; paragraph: number}}[];
    };
    if (record.log === null) throw new Error(`${scenario.name}：记录没有日志`);
    const target = join(outDir, scenario.name);
    await rm(target, {recursive: true, force: true});
    await mkdir(target, {recursive: true});
    await cp(join(qaDir, `${id}.json`), join(target, `${id}.json`));
    await cp(join(qaDir, record.log.file), join(target, record.log.file));

    const lines = (await readFile(join(qaDir, record.log.file), "utf8"))
        .split("\n")
        .filter(line => line !== "")
        .map(line => JSON.parse(line) as SessionLine);
    const turns: ScenarioTurn[] = record.turns.map(turn => ({question: turn.question, status: turn.status, logFrom: turn.logFrom!, at: turn.at}));
    const meta = {
        scenario: scenario.name,
        description: scenario.description,
        /** 样本里记录与日志的原值；迁移测试把它们改写成测试书的值。 */
        original: {conversation: record.id, book: record.book, generation: record.generation, recordFile: `${id}.json`, logFile: record.log.file},
        at: record.at,
        ...(record.currentAt === undefined ? {} : {currentAt: record.currentAt}),
        mode: record.mode,
        answer: record.answer,
        positionChanges: record.positionChanges ?? 0,
        turnCount: turns.length,
        turns,
        logLines: lines.length,
        kinds: kindsOf(lines),
    };
    await writeFile(join(target, "scenario.json"), `${JSON.stringify(meta, null, 4)}\n`);
    console.log(`${scenario.name}：${turns.length} 轮、日志 ${lines.length} 行、种类 ${meta.kinds.join(" ")}`);
}

/** 输出里不该有密钥：测试进程里的假值与常见前缀。 */
async function assertNoSecrets(dir: string): Promise<void> {
    const secrets = [process.env[TEST_KEY_ENV], "sk-", "Bearer "].filter((value): value is string => value !== undefined && value !== "");
    for (const scenario of await readdir(dir, {withFileTypes: true})) {
        if (!scenario.isDirectory()) continue;
        for (const name of await readdir(join(dir, scenario.name))) {
            const text = await readFile(join(dir, scenario.name, name), "utf8");
            for (const secret of secrets) if (text.includes(secret)) throw new Error(`${scenario.name}/${name} 里出现了疑似密钥：${secret}`);
        }
    }
}

async function main(): Promise<void> {
    const outDir = process.argv[2] ?? import.meta.dir;
    const book = await openTestBook("legacy-qa-logs");
    try {
        for (const scenario of scenarios) await runScenario(book, scenario, outDir);
    } finally {
        await book.close();
    }
    await assertNoSecrets(outDir);
}

await main();
