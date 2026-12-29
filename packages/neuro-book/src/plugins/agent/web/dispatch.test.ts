/**
 * 派出去的活（docs/specs/agent/conversation.md 输出 83、84，docs/specs/bots/view.md 输出 2）：子代理树换成活的状态与次序、名单第二行、经过的说法，
 * 以及按根借用的树订阅。文字用与窗口同一个宿主引擎的严格模式，缺键、缺插值参数会抛错。
 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";
import type {DisplayLocale} from "nbook/shared/localized-text";

import type zhCN from "../locales/zh-CN.json";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import type {TreeItem} from "../shared/subagents";
import {contactStatusOf, countWorks, createDispatchTrees, RELEASE_AFTER_MS, worksOf} from "./dispatch";
import {phraseOf} from "./step-phrase";
import {agentCatalogs} from "./text";
import {contactStatusText, stepSay, workLine} from "./work-text";

const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[AGENT_TEXT_NAMESPACE]: agentCatalogs}), AGENT_TEXT_NAMESPACE);
const zh = textIn("zh-CN");
const en = textIn("en-US");
const ROOT = "bot-lyra";

const item = (id: string, patch: Partial<TreeItem> = {}): TreeItem => ({id, parent: ROOT, callId: null, invocation: null, forked: false, profile: "nbook.researcher", name: id, state: "idle", runs: [], ...patch});
const ended = (reason: string, endedAt: number, line?: string) => ({runId: `r-${endedAt}`, reason, endedAt, ...(line === undefined ? {} : {line})});

describe("活的状态（输出 83 的状态表）", () => {
    test("直接派出、不是 fork 的子会话各是一件；后代算在派它的那件里：孙子在等，这件就是等你", () => {
        const tree = [
            item("a", {state: "running", runId: "ra", startedAt: 100, step: {tool: "nbook.agent.read", target: "project://正文/第一章.md"}}),
            item("a1", {parent: "a", state: "waiting", runId: "ra1", pending: [{id: "p1", kind: "approval", callId: "c1", request: {tool: "nbook.agent.edit", args: {path: "project://正文/第二章.md"}}}]}),
            item("fork", {forked: true, state: "running"}),
            item("b", {runs: [ended("completed", 50, "查到了三条旧俗。")]}),
        ];
        const works = worksOf(ROOT, tree);
        expect(works.map((work) => [work.id, work.state])).toEqual([["a", "wait"], ["b", "done"]]);
        expect(works[0]!.running).toEqual([{sessionId: "a", runId: "ra"}, {sessionId: "a1", runId: "ra1"}]);
        expect(workLine(works[0]!, zh, () => null)).toBe("等你点头：改《第二章》");
        expect(workLine(works[1]!, zh, () => null)).toBe("");
    });

    test("收口：completed 与 finished 做完、error 没成（有原因写原因）、interrupted 中断了、aborted 停掉了、没有收口状态未知；question 写在等派它的 bot", () => {
        const tree = [
            item("done", {runs: [ended("finished", 10)]}),
            item("err", {runs: [ended("error", 20)]}),
            item("int", {runs: [ended("interrupted", 30)]}),
            item("abo", {runs: [ended("aborted", 40)]}),
            item("none"),
            item("ask", {state: "question", runId: "rq", startedAt: 5}),
        ];
        const works = worksOf(ROOT, tree);
        // 次序：等你、在做、没成、停掉、做完；同一种按最近活动。
        expect(works.map((work) => work.id)).toEqual(["ask", "int", "err", "abo", "none", "done"]);
        const line = (id: string) => workLine(works.find((work) => work.id === id)!, zh, (sessionId) => (sessionId === "err" ? "模型那边出错了" : null));
        expect(["ask", "err", "int", "abo", "none"].map(line)).toEqual(["在等派它的 bot 回答", "模型那边出错了", "中断了", "停掉了", "状态未知"]);
        expect(workLine(works.find((work) => work.id === "err")!, zh, () => null)).toBe("没成");
        expect(countWorks(works)).toEqual({wait: 0, run: 1, fail: 2, stop: 2, done: 1});
    });

    test("在做时写最深那个在跑的当前一步", () => {
        const tree = [item("a", {state: "running", runId: "ra", step: {tool: "nbook.agent.spawn"}}), item("a1", {parent: "a", state: "running", runId: "rb", step: {tool: "nbook.web.search", target: "霜降 旧俗"}})];
        expect(workLine(worksOf(ROOT, tree)[0]!, zh, () => null)).toBe("在上网搜“霜降 旧俗”");
    });
});

describe("名单第二行（bots/view.md 输出 2）", () => {
    const waitingWork = item("w", {state: "waiting", name: "查霜降的旧俗", runId: "rw"});
    test("等你点头先于在做；一件写标题，多件写件数，主对话自己在等写“等你点头”", () => {
        const one = worksOf(ROOT, [waitingWork, item("r", {state: "running", runId: "rr"})]);
        expect(contactStatusText(contactStatusOf("running", one, "running"), zh)).toEqual({kind: "waiting", text: "等你点头：查霜降的旧俗"});
        const two = worksOf(ROOT, [waitingWork, item("w2", {state: "waiting", runId: "r2"})]);
        expect(contactStatusText(contactStatusOf("idle", two, "waiting"), zh)?.text).toBe("等你点头 2 件");
        expect(contactStatusText(contactStatusOf("waiting", [], "idle"), zh)?.text).toBe("等你点头");
    });

    test("在做：一件写它的当前一步，多件写件数，只有主对话在回复写“正在回复…”；都没有交 null（写最近一句）", () => {
        const one = worksOf(ROOT, [item("r", {state: "running", runId: "rr", step: {tool: "nbook.agent.read", target: "project://设定/人物.md"}})]);
        expect(contactStatusText(contactStatusOf("idle", one, "running"), zh)).toEqual({kind: "running", text: "在读《人物》"});
        const three = worksOf(ROOT, ["x", "y", "z"].map((id) => item(id, {state: "running", runId: id})));
        expect(contactStatusText(contactStatusOf("idle", three, "running"), en)?.text).toBe("Working on 3 things");
        expect(contactStatusText(contactStatusOf("running", [], "idle"), zh)?.text).toBe("正在回复…");
        expect(contactStatusOf("idle", [], "idle")).toBeNull();
    });

    test("树还没读到时只按活动写", () => {
        expect(contactStatusText(contactStatusOf("idle", null, "waiting"), zh)?.text).toBe("等你点头");
        expect(contactStatusText(contactStatusOf("idle", null, "running"), zh)?.text).toBe("正在回复…");
    });
});

describe("经过的说法（输出 84）", () => {
    const say = stepSay(zh);
    test("按完整工具 id；文件取最后一段去掉 .md；词取 pattern、query 或 queries 的第一条（多条加“等 N 条”）；主机名", () => {
        expect(phraseOf({tool: "nbook.agent.read", args: {path: "project://正文/第一章.md"}}, "done", say)).toBe("读了《第一章》");
        expect(phraseOf({tool: "nbook.agent.read", args: {path: "project://正文/第一章.md"}}, "done", say, {count: 5})).toBe("读了《第一章》等 5 篇");
        expect(phraseOf({tool: "nbook.agent.grep", args: {pattern: "霜降"}}, "now", say)).toBe("在找“霜降”");
        expect(phraseOf({tool: "nbook.web.search", args: {queries: ["霜降 旧俗", "立冬", "小雪"]}}, "done", say)).toBe("上网搜了“霜降 旧俗”等 2 条");
        expect(phraseOf({tool: "nbook.web.fetch", args: {url: "https://example.org/a"}}, "done", say)).toBe("打开了example.org的网页");
        expect(phraseOf({tool: "nbook.agent.shell", args: {command: "ls"}}, "now", say)).toBe("在跑一条命令");
        expect(phraseOf({tool: "nbook.agent.ask"}, "now", say)).toBe("在等你回答");
        expect(phraseOf({tool: "nbook.agent.ask-form"}, "now", say)).toBe("在等你回答");
        expect(phraseOf({tool: "nbook.agent.ask-form"}, "done", say)).toBe("问了你一个问题");
        expect(phraseOf({tool: "nbook.canon.lookup", args: {query: "残炉"}}, "now", say)).toBe("查找设定残炉");
        expect(phraseOf({tool: "nbook.canon.tree"}, "done", say)).toBe("浏览设定目录");
        expect(phraseOf({tool: "nbook.agent.eval"}, "now", say)).toBe("运行脚本");
        // 未知第三方工具走通用人话且无对象时不强拼“文件”
        expect(phraseOf({tool: "acme.plugin.sync"}, "done", say)).toBe("执行操作");
        expect(phraseOf({tool: "mcp__github__find"}, "now", say)).toBe("执行操作");
        expect(phraseOf({tool: "nbook.agent.read", args: {path: "project://正文/第一章.md"}}, "done", stepSay(en), {count: 5})).toBe("Read “第一章” and others (5 in all)");
    });
});

describe("按根借用的树订阅", () => {
    type Listener = (items: readonly TreeItem[]) => void;
    function fakeRemote() {
        const listeners = new Map<string, Listener>();
        let reads = 0;
        let releases = 0;
        const remote = {
            tree: async () => {
                reads += 1;
                return {ok: true as const, value: [item("a")]};
            },
            events: {treeChanged: {subscribe: async (filter: {sessionId: string}, listener: Listener) => {
                listeners.set(filter.sessionId, listener);
                return {ok: true as const, value: {release: () => void (releases += 1)}};
            }}},
        };
        return {remote, listeners, counts: () => ({reads, releases})};
    }

    test("同一个根只订一次；最后一个借用者还回之后留 30 秒再退订，期间再借不重订", async () => {
        const {remote, listeners, counts} = fakeRemote();
        const timers: {ms: number; run: () => void; cancelled: boolean}[] = [];
        const trees = createDispatchTrees({remote: remote as never, report: () => undefined, later: (ms, run) => {
            const timer = {ms, run, cancelled: false};
            timers.push(timer);
            return () => void (timer.cancelled = true);
        }});
        const first = trees.borrow(ROOT);
        const second = trees.borrow(ROOT);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(counts()).toEqual({reads: 1, releases: 0});
        expect(trees.trees.value.get(ROOT)?.items?.map((entry) => entry.id)).toEqual(["a"]);
        listeners.get(ROOT)!([item("a"), item("b")]);
        expect(trees.trees.value.get(ROOT)?.items?.length).toBe(2);
        first();
        first();
        expect(timers).toEqual([]);
        second();
        expect(timers.map((timer) => timer.ms)).toEqual([RELEASE_AFTER_MS]);
        const again = trees.borrow(ROOT);
        expect(timers[0]!.cancelled).toBe(true);
        again();
        timers[1]!.run();
        expect(counts().releases).toBe(1);
        expect(trees.trees.value.has(ROOT)).toBe(false);
    });
});
