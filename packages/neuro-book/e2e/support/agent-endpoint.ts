/**
 * e2e 用的本机模型端点（由 Bun 跑；Playwright 在 Node 里，`Bun.serve` 用不了）：`fakeEndpoint` 加一个控制接口，用例经 HTTP 排脚本、读请求。
 * 启动后打印 `READY <模型地址> <控制地址>`，收到 stdin 结束就退出。
 */

import {fakeEndpoint} from "nbook/plugins/agent/testing/endpoint";

/** 一块材料里的各行；发给模型的材料里尖括号与 `&` 转过义。 */
function linesOf(asked: string, tag: string): readonly string[] {
    const block = asked.split(`<${tag}>\n`)[1]?.split(`\n</${tag}>`)[0] ?? "";
    return block.split("\n").map((line) => line.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
}
function matchReply(asked: string, sentences: Readonly<Record<string, string>>): string {
    const prose = linesOf(asked, "prose").map((line) => /^\[(\d+)\] (.*)$/u.exec(line)).filter((line) => line !== null);
    const lines = linesOf(asked, "beats").map((line) => {
        const [, beat, about] = /^(B\d+) (.*)$/u.exec(line)!;
        const quote = Object.entries(sentences).find(([text]) => about!.startsWith(text))?.[1];
        const at = quote === undefined ? undefined : prose.find((paragraph) => paragraph[2]!.includes(quote))?.[1];
        return JSON.stringify(at === undefined ? {beat, written: false} : {beat, at: Number(at), quote});
    });
    return [...lines, JSON.stringify({done: true})].join("\n");
}

/** 一段粗纲拆成的一条：`text` 写成什么，`people` 在场的人，`pays` 谁给了谁多少钱；人都写名字。 */
interface SplitRow {
    readonly text: string;
    readonly people?: readonly string[];
    readonly pays?: {readonly from: string; readonly to: string; readonly amount: number};
}
/** 照发来的粗纲拆：要拆的那几段里，写着哪个键就出哪一条；人换成材料里的代号。 */
function splitReply(asked: string, rows: Readonly<Record<string, SplitRow>>): string {
    const wanted = new Set([.../要拆的段：([^。（]*)/u.exec(asked)![1]!.matchAll(/(\d+)(?: 到 (\d+))?/gu)].flatMap(([, from, to]) => Array.from({length: Number(to ?? from) - Number(from) + 1}, (_, index) => Number(from) + index)));
    const code = (name: string): string => new RegExp(String.raw`^(e\d+) ${name}(?:（|：|$)`, "mu").exec(asked)![1]!;
    const lines = linesOf(asked, "draft").flatMap((line) => {
        const [, number, words] = /^\[(\d+)\] (.*)$/u.exec(line)!;
        const row = wanted.has(Number(number)) ? Object.entries(rows).find(([key]) => words!.includes(key))?.[1] : undefined;
        if (row === undefined) return [];
        const {text, people = [], pays} = row;
        const money = (who: string, add: number) => ({who: code(who), field: "panel.存款", add, state: "done"});
        return [JSON.stringify({from: [Number(number), Number(number)], text, people: people.map(code), ...(pays === undefined ? {} : {change: [money(pays.from, -pays.amount), money(pays.to, pays.amount)]})})];
    });
    return [...lines, JSON.stringify({done: true})].join("\n");
}

const endpoint = fakeEndpoint();
let hold: ReturnType<typeof endpoint.hold> | null = null;
/** 按会话的挂起（子代理的请求）：键是第一条用户消息里的标记。 */
const routeHolds = new Map<string, ReturnType<typeof endpoint.holdFor>>();
const control = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === "/script") {
            endpoint.script(...(await request.json()) as never[]);
            return Response.json({ok: true});
        }
        if (path === "/reset") {
            // 清掉没被取走的脚本回复与挂起（不动已记下的请求）：停掉一轮之后，它没用上的后半段不要留给下一个用例。
            endpoint.reset();
            routeHolds.clear();
            return Response.json({ok: true});
        }
        if (path === "/requests") return Response.json(endpoint.requests);
        if (path === "/scriptFor") {
            const {text, replies} = await request.json() as {text: string; replies: never[]};
            endpoint.scriptFor(text, ...replies);
            return Response.json({ok: true});
        }
        if (path === "/matches") {
            // 把节拍对到正文上的那次调用：真去读发来的正文与代号，哪条节拍的那一句在正文里就回哪一段，不在就说没写到。
            const {sentences} = await request.json() as {sentences: Record<string, string>};
            endpoint.answerFor("<prose>", (asked) => matchReply(asked, sentences));
            return Response.json({ok: true});
        }
        if (path === "/splits") {
            const {rows} = await request.json() as {rows: Record<string, SplitRow>};
            endpoint.answerFor("<draft>", (asked) => splitReply(asked, rows));
            return Response.json({ok: true});
        }
        if (path === "/resume") {
            endpoint.resume((await request.json() as {name: string}).name);
            return Response.json({ok: true});
        }
        if (path === "/holdFor") {
            const {text, nth} = await request.json() as {text: string; nth?: number};
            routeHolds.set(text, endpoint.holdFor(text, nth));
            return Response.json({ok: true});
        }
        if (path === "/holdFor/arrived") {
            const {text} = await request.json() as {text: string};
            await routeHolds.get(text)?.arrived;
            return Response.json({ok: true});
        }
        if (path === "/holdFor/release") {
            const {text} = await request.json() as {text: string};
            routeHolds.get(text)?.release();
            routeHolds.delete(text);
            return Response.json({ok: true});
        }
        if (path === "/hold") {
            hold = endpoint.hold();
            return Response.json({ok: true});
        }
        if (path === "/hold/arrived") {
            await hold?.arrived;
            return Response.json({ok: true});
        }
        if (path === "/hold/release") {
            hold?.release();
            return Response.json({ok: true});
        }
        return new Response(null, {status: 404});
    },
});
console.log(`READY ${endpoint.baseUrl} http://127.0.0.1:${String(control.port)}`);
process.stdin.on("end", () => process.exit(0));
process.stdin.resume();
