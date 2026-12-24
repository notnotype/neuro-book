/**
 * 沙箱的两半（docs/specs/roleplay/trial.md 输出 38、39）：拼出来的文档，与宿主这一侧的桥。桥经真实的 `MessageChannel` 测；页面里的行为
 * （CSP、换页、造框架）在真实浏览器里测，见 `e2e/roleplay.e2e.ts`。
 */

import {afterEach, describe, expect, test} from "bun:test";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {CardAnswer, CardReport, CardTheme} from "../../shared/card-client";
import {CALLS_MAX, CardBridge, FLOOD_MAX} from "./bridge";
import type {BridgePort} from "./bridge";
import {CARD_CSP, CARD_SANDBOX, composeCard, composeSandbox} from "./document";

const THEME: CardTheme = {appearance: "dark", tokens: {"--bg-panel": "#111"}};
const compose = (html: string, title = "卡") => composeSandbox({html, title, nonce: "n", theme: THEME});
const unescape = (value: string): string => value.replaceAll("&lt;", "<").replaceAll("&quot;", "\"").replaceAll("&amp;", "&");

describe("文档", () => {
    test("只给执行脚本这一项；两层都写死同一份策略，排在卡片的任何内容前面", () => {
        expect(CARD_SANDBOX).toBe("allow-scripts");
        expect(CARD_CSP).toBe("default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src blob: data:; media-src blob: data:; font-src blob: data:; connect-src 'none'; form-action 'none'; base-uri 'none';");
        const outer = compose("<b>卡片</b>");
        const [, sandbox, , srcdoc] = /<iframe sandbox="([^"]*)" title="([^"]*)" srcdoc="([^"]*)">/u.exec(outer)!;
        expect(sandbox).toBe("allow-scripts");
        const inner = unescape(srcdoc!);
        for (const page of [outer, inner]) expect(page.indexOf(`content="${CARD_CSP}"`)).toBeLessThan(page.indexOf("<script>"));
        expect(inner.indexOf("NBCard")).toBeLessThan(inner.indexOf("<b>卡片</b>"));
    });

    test("卡片的文字跳不出属性，也合不上垫片的脚本", () => {
        const hostile = "\"></iframe><script>parent.pwned=1</script>&quot;";
        const outer = compose(hostile, "\"><script>1</script>");
        // 外框自己只有一段脚本：卡片写的都还在属性里。
        expect(outer.match(/<script>/gu)).toHaveLength(1);
        expect(outer.match(/<\/iframe>/gu)).toHaveLength(1);
        const seeded = composeCard({html: "", title: "", nonce: "</script>", theme: THEME, seed: {a: "</script><script>1"}});
        expect(seeded.match(/<\/script>/gu)).toHaveLength(1);
    });
});

const bridges: CardBridge[] = [];
afterEach(() => {
    for (const bridge of bridges.splice(0)) bridge.close();
});
function link(options: {readonly answer?: (method: string, params: unknown, gesture: boolean) => Promise<CardAnswer>} = {}) {
    const calls = new MessageChannel();
    const guard = new MessageChannel();
    const asked: Array<readonly [string, unknown, boolean]> = [];
    const heights: number[] = [];
    const reports: CardReport[] = [];
    const stopped: string[] = [];
    const due: Array<() => void> = [];
    let now = 0;
    const bridge = new CardBridge(calls.port1 as BridgePort, guard.port1 as BridgePort, {
        nonce: "n",
        theme: () => THEME,
        call: options.answer ?? (async (method, params, gesture) => {
            asked.push([method, params, gesture]);
            return {ok: true, value: method};
        }),
        resize: (height) => heights.push(height),
        report: (items) => reports.push(...items),
        stop: (reason) => stopped.push(reason),
        now: () => now,
        schedule: (work) => {
            due.push(work);
            return () => void due.splice(due.indexOf(work), due.includes(work) ? 1 : 0);
        },
    });
    bridges.push(bridge);
    // 外框照实答；缺省没有点过。
    guard.port2.onmessage = ({data}) => guard.port2.postMessage({type: "gesture", id: data.id, active: false});
    const got: Array<Readonly<Record<string, unknown>>> = [];
    calls.port2.onmessage = ({data}) => void got.push(data);
    const send = (message: object, nonce = "n"): void => calls.port2.postMessage({jsonrpc: "2.0", nonce, ...message});
    /** 端口按次序送达：这一条答完，前面发的也都到了。 */
    const settle = async (): Promise<void> => {
        send({id: 999_999, method: "getThemeTokens"});
        const count = got.filter((item) => item["id"] === 999_999).length;
        await waitUntil("前面的消息都处理完", () => got.filter((item) => item["id"] === 999_999).length > count);
    };
    return {bridge, guard: guard.port2, asked, heights, reports, stopped, got, send, settle, run: () => due.splice(0).forEach((work) => work()), pass: (ms: number) => void (now += ms)};
}

describe("桥", () => {
    test("编号对不上、不成样子的消息不理；主题就地答，别的交给服务端", async () => {
        const table = link();
        table.send({id: 1, method: "getSnapshot"}, "别的");
        table.send({id: "1", method: "getSnapshot"});
        table.send({id: 2, method: "getSnapshot", params: {}});
        await table.settle();
        expect(table.asked).toEqual([["getSnapshot", {}, false]]);
        expect(table.got.find((item) => item["id"] === 2)).toMatchObject({result: "getSnapshot"});
        expect(table.got.find((item) => item["id"] === 999_999)).toMatchObject({result: THEME});
    });

    test("拒绝带着种类交回去；服务端连不上也有回音", async () => {
        const table = link({answer: async (method) => {
            if (method === "rollDice") throw new Error("断了");
            return {ok: false, kind: "PermissionDenied", message: "没有允许"};
        }});
        table.send({id: 1, method: "fillDraft", params: {text: "x"}});
        table.send({id: 2, method: "rollDice", params: {}});
        await waitUntil("两个都有回音", () => table.got.length === 2);
        expect(table.got.map((item) => (item["error"] as {data: {kind: string}}).data.kind)).toEqual(["PermissionDenied", "Unavailable"]);
    });

    test("要用户允许的事先问外框用户刚点过没有；卡片自己说点过不算", async () => {
        const table = link();
        let active = false;
        table.guard.onmessage = ({data}) => table.guard.postMessage({type: "gesture", id: data.id, active});
        table.send({id: 1, method: "submitAction", params: {text: "走"}, gesture: true});
        await waitUntil("第一次问完", () => table.asked.length === 1);
        active = true;
        table.send({id: 2, method: "submitAction", params: {text: "走"}});
        table.send({id: 3, method: "generateScoped", params: {slot: "omen"}});
        await waitUntil("后两次问完", () => table.asked.length === 3);
        expect(table.asked.map(([, , gesture]) => gesture)).toEqual([false, true, true]);
    });

    test("高度攒一小会儿只改一次，取最后的；不是数的不理", async () => {
        const table = link();
        for (const height of [100, 200, 300, "400", NaN]) table.send({method: "resize", params: {height}});
        await table.settle();
        table.run();
        expect(table.heights).toEqual([300]);
    });

    test("同一件事合成一条记次数；编造的原因不收", async () => {
        const table = link();
        for (let index = 0; index < 3; index += 1) table.send({method: "report", params: {reason: "network", action: "connect-src https://evil.example"}});
        table.send({method: "report", params: {reason: "denied", action: "冒充服务端判的"}});
        table.send({method: "report", params: {reason: "host", action: "\u202ewindow.parent\n.document"}});
        await table.settle();
        table.run();
        expect(table.reports).toEqual([{reason: "network", action: "connect-src https://evil.example", times: 3}, {reason: "host", action: "window.parent.document", times: 1}]);
    });

    test("调得太频繁就地拒绝，过一会儿又能用；刷个不停整块停用", async () => {
        const table = link();
        for (let id = 1; id <= CALLS_MAX + 5; id += 1) table.send({id, method: "getSnapshot", params: {}});
        await waitUntil("都有回音", () => table.got.length === CALLS_MAX + 5);
        expect(table.asked).toHaveLength(CALLS_MAX);
        expect(table.got.at(-1)).toMatchObject({error: {data: {kind: "QuotaExceeded"}}});
        table.pass(5000);
        table.send({id: 5000, method: "getSnapshot", params: {}});
        await waitUntil("又能用了", () => table.asked.length === CALLS_MAX + 1);
        for (let index = 0; index <= FLOOD_MAX; index += 1) table.send({method: "resize", params: {height: 1}});
        await waitUntil("停用", () => table.stopped.length === 1);
        expect(table.stopped).toEqual(["flood"]);
        expect(table.reports.some((item) => item.reason === "flood")).toBe(true);
    });

    test("里面那一页想换成别的地址：停用并记下", async () => {
        const table = link();
        table.guard.postMessage({type: "escaped"});
        await waitUntil("停用", () => table.stopped.length === 1);
        expect(table.stopped).toEqual(["navigation"]);
        expect(table.reports).toEqual([{reason: "navigation", action: "location", times: 1}]);
    });
});
