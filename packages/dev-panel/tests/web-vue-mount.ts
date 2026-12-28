import {plugin} from "bun";
import {afterEach, beforeEach} from "bun:test";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {JSDOM} from "jsdom";
import {compileScript, compileTemplate, parse} from "vue/compiler-sfc";
import {envelope, FakeSocket, type FetchCall, type Reply} from "./web-env.js";

/**
 * 在 `bun test --isolate` 里挂载真实 `.vue` 单文件组件（含 nb-ui 子组件）的轻量宿主。
 * 注意：`@vue/runtime-dom` 在模块首次求值时就捕获 `globalThis.document`，所以导入本文件时即装好
 * 一份 JSDOM 文档与 `.vue` 编译器插件，每个用例前清空 DOM、存储与假请求队列，不依赖额外运行器。
 */

let pluginInstalled = false;

export function ensureVueTestLoader(): void {
    if (pluginInstalled) return;
    pluginInstalled = true;
    plugin({
        name: "dev-panel-vue-sfc-test-loader",
        setup(build) {
            build.onLoad({filter: /\.css$/u}, () => ({contents: "", loader: "js"}));
            build.onLoad({filter: /\.vue$/u}, ({path}) => {
                const source = readFileSync(path, "utf8");
                const id = createHash("sha256").update(path).digest("hex").slice(0, 8);
                const {descriptor, errors} = parse(source, {filename: path});
                if (errors.length > 0) throw errors[0];
                if (descriptor.scriptSetup) {
                    const compiled = compileScript(descriptor, {id, inlineTemplate: true, isProd: false});
                    return {contents: compiled.content, loader: compiled.lang === "ts" ? "ts" : "js"};
                }
                const script = descriptor.script ? compileScript(descriptor, {id, isProd: false}) : {content: "export default {};", lang: "js"};
                const tpl = descriptor.template ? compileTemplate({source: descriptor.template.content, filename: path, id}) : null;
                const code = tpl
                    ? `${script.content.replace(/export default\s+/u, "const __sfc__ = ")}\n${tpl.code.replace(/export function render/u, "function __render__")}\n__sfc__.render = __render__;\nexport default __sfc__;`
                    : script.content;
                return {contents: code, loader: script.lang === "ts" ? "ts" : "js"};
            });
        },
    });
}

type Handler = (call: FetchCall) => Reply | undefined;

export type DomEnv = {
    dom: JSDOM;
    root: HTMLElement;
    calls: FetchCall[];
    respond(handler: Handler): void;
    sockets: () => FakeSocket[];
};

const DOM_GLOBALS = [
    "window",
    "document",
    "navigator",
    "location",
    "history",
    "localStorage",
    "HTMLElement",
    "HTMLInputElement",
    "HTMLTextAreaElement",
    "HTMLButtonElement",
    "HTMLAnchorElement",
    "HTMLIFrameElement",
    "SVGElement",
    "Element",
    "Node",
    "Text",
    "Comment",
    "DocumentFragment",
    "NodeFilter",
    "Range",
    "Event",
    "MouseEvent",
    "KeyboardEvent",
    "FocusEvent",
    "InputEvent",
    "CustomEvent",
    "MessageEvent",
    "PopStateEvent",
    "MutationObserver",
    "DOMParser",
    "getComputedStyle",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "ResizeObserver",
    "DOMMatrix",
] as const;

let sharedDom: JSDOM | null = null;
let currentHandlers: Handler[] = [];
let currentCalls: FetchCall[] = [];

function bootstrapSharedDom(): JSDOM {
    if (sharedDom) return sharedDom;
    ensureVueTestLoader();
    const dom = new JSDOM('<!doctype html><html><head><meta name="nbdev-csrf" content="test-csrf"></head><body><div id="app"></div></body></html>', {
        url: "http://127.0.0.1:4490/",
    });
    const win = dom.window as unknown as Record<string, unknown>;
    Object.defineProperty(dom.window, "matchMedia", {
        configurable: true,
        writable: true,
        value: () => ({
            matches: false,
            media: "",
            onchange: null,
            addEventListener() {},
            removeEventListener() {},
            addListener() {},
            removeListener() {},
            dispatchEvent: () => false,
        }),
    });
    Object.defineProperty(dom.window, "ResizeObserver", {
        configurable: true,
        writable: true,
        value: class FakeResizeObserver {
            observe() {}
            unobserve() {}
            disconnect() {}
        },
    });
    if (!("DOMMatrix" in win)) {
        Object.defineProperty(dom.window, "DOMMatrix", {
            configurable: true,
            writable: true,
            value: class FakeDOMMatrix {
                a = 1;
                b = 0;
                c = 0;
                d = 1;
                e = 0;
                f = 0;
            },
        });
    }
    Object.defineProperty(dom.window.HTMLElement.prototype, "scrollIntoView", {
        configurable: true,
        writable: true,
        value: () => {},
    });
    if (!("requestAnimationFrame" in win)) {
        win.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);
        win.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);
    }

    const fakeFetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const signal = init.signal ?? null;
        const call: FetchCall = {
            url,
            method: init.method ?? "GET",
            body: typeof init.body === "string" ? JSON.parse(init.body) : null,
            aborted: () => signal?.aborted === true,
        };
        currentCalls.push(call);
        const reply = currentHandlers.map((handler) => handler(call)).find((entry) => entry !== undefined)
            ?? {status: 404, errors: [{code: "not_found", message: `测试没有给 ${url} 回应`}]};
        if (reply.wait) {
            await new Promise<void>((resolve, reject) => {
                const fail = () => reject(new DOMException("The operation was aborted.", "AbortError"));
                if (signal?.aborted) return fail();
                signal?.addEventListener("abort", fail, {once: true});
                reply.wait!.then(() => resolve(), reject);
            });
        }
        if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
        return envelope(reply);
    };

    const define = (name: string, value: unknown) => Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
    for (const name of DOM_GLOBALS) {
        if (name in win) define(name, win[name]);
    }
    define("fetch", fakeFetch);
    define("WebSocket", FakeSocket);
    sharedDom = dom;
    return dom;
}

// 导入本模块时立即装好 JSDOM 与 `.vue` 插件，确保随后按需导入的 `@vue/runtime-dom` 捕获到真实 document。
bootstrapSharedDom();

export const vue = await import("vue");
export const vueRouter = await import("vue-router");

export function useDomEnv(teardown: () => void = () => {}): {readonly env: DomEnv} {
    const dom = bootstrapSharedDom();
    const holder: {env: DomEnv | null} = {env: null};

    beforeEach(() => {
        currentHandlers = [];
        currentCalls = [];
        FakeSocket.instances = [];
        dom.window.localStorage.clear();
        dom.window.document.body.innerHTML = '<div id="app"></div>';
        dom.window.history.replaceState(null, "", "/");
        const root = dom.window.document.getElementById("app") as HTMLElement;
        holder.env = {
            dom,
            root,
            calls: currentCalls,
            respond: (handler) => void currentHandlers.push(handler),
            sockets: () => FakeSocket.instances,
        };
    });

    afterEach(() => {
        try {
            teardown();
        } finally {
            currentHandlers = [];
            dom.window.document.body.innerHTML = '<div id="app"></div>';
            holder.env = null;
        }
    });

    return {
        get env(): DomEnv {
            if (!holder.env) throw new Error("dom-env 只在用例里可用");
            return holder.env;
        },
    };
}
