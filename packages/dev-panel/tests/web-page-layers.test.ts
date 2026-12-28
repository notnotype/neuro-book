import {describe, expect, test} from "bun:test";
import {JSDOM} from "jsdom";
import {answerBridgeScript} from "../src/server/artifact-bridge.js";
import type {PageMessage, ShellMessage} from "../src/web/bridge/protocol.js";
import {until} from "./web-env.js";

const script = await answerBridgeScript();

describe("页面里的弹层报给外壳", () => {
    function mount(html: string) {
        const shell = new JSDOM("<!doctype html><body></body>", {url: "http://127.0.0.1:4490/"}).window;
        const page = new JSDOM(`<!doctype html><body>${html}</body>`, {url: "http://127.0.0.1:4491/a/p/main/artifacts/board/index.html", runScripts: "outside-only"}).window;
        Object.defineProperty(page, "parent", {configurable: true, get: () => shell});
        const counts: number[] = [];
        shell.postMessage = ((message: PageMessage) => {
            if (message.type === "nbdev:layers") counts.push(message.count);
        }) as typeof shell.postMessage;
        // jsdom 没实现 `<dialog>` 的方法；浏览器里走 `requestClose`，这里走退路（`cancel` 事件加 `close`）。
        page.HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
            this.removeAttribute("open");
        };
        page.eval(script);
        const closeTop = () => page.dispatchEvent(new page.MessageEvent("message", {data: {type: "nbdev:close-layer"} satisfies ShellMessage, source: shell}));
        const dialog = (id: string) => page.document.getElementById(id) as HTMLDialogElement;
        return {counts, closeTop, dialog};
    }

    // jsdom 没有 `showModal` 与 `:modal`：用固定定位的弹层，开合就是增删 `open` 属性。
    const HTML = `<dialog id="first" style="position:fixed"></dialog><dialog id="second" style="position:fixed"></dialog><dialog open style="position:absolute">版式里的</dialog>`;

    test("开合时报层数（版式里的 open dialog 不算）；外壳叫关时先关后开的那个，并回报剩下几层", async () => {
        const {counts, closeTop, dialog} = mount(HTML);
        dialog("second").setAttribute("open", "");
        await until(() => counts.length, (length) => length === 1, 1_000, "没报第一层");
        dialog("first").setAttribute("open", "");
        await until(() => counts.length, (length) => length === 2, 1_000, "没报第二层");
        expect(counts).toEqual([1, 2]);

        closeTop();
        expect(dialog("first").open).toBe(false);
        expect(dialog("second").open).toBe(true);
        expect(counts.at(-1)).toBe(1);
        closeTop();
        expect(dialog("second").open).toBe(false);
        expect(counts.at(-1)).toBe(0);
    });

    test("页面拦住 cancel 的弹层关不掉：仍报一层，外壳据此把记录垫回去", async () => {
        const {counts, closeTop, dialog} = mount(HTML);
        dialog("first").addEventListener("cancel", (event) => event.preventDefault());
        dialog("first").setAttribute("open", "");
        await until(() => counts.length, (length) => length === 1, 1_000, "没报层数");
        closeTop();
        expect(dialog("first").open).toBe(true);
        expect(counts.at(-1)).toBe(1);
    });
});
