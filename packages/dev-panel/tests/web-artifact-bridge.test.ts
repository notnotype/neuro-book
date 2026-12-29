import {describe, expect, test} from "bun:test";
import {JSDOM} from "jsdom";
import {effectScope, nextTick, ref, type EffectScope} from "vue";
import type {AnswerAnnotation} from "../src/core/annotations.js";
import {answerBridgeScript} from "../src/server/artifact-bridge.js";
import {
    CANVAS_WIDTH_PRESETS,
    classifyToolbarDensity,
    clientPointToIframeLogical,
    computeCanvasFitLayout,
    formatCanvasDimsLabel,
    iframeLogicalRectToClientRect,
} from "../src/web/bridge/lab-layout.js";
import type {BridgeContext, BridgeQuestion, NbdevSdk, PageMessage, ShellMessage} from "../src/web/bridge/protocol.js";
import {anchorFromDragRect, buildElementSelector, resolveAnnotationRect} from "../src/web/bridge/selector.js";
import {acceptPageAnnotationAdd, acceptPageAnnotationRemove, acceptPageAnnotationUpdate, acceptPageComment, acceptPageDraft, bridgeQuestions, resolveArtifactSubpageUrl, sanitizeLabFullscreenUrl, syncLabFullscreenTheme, useArtifactBridge} from "../src/web/host/artifact-bridge.js";
import {emptyAnswerDraft, setDraftValue, type AnswerDraft} from "../src/web/host/answers.js";
import type {QuestionState, VersionQuestion} from "../src/web/host/types.js";
import {until, useWebEnv} from "./web-env.js";

/**
 * 页面里作答与统一标注（t23、t25、t27）的两头：评审板页面里的桥接脚本，与产物页收消息、写草稿的一侧。
 *
 * 评审板页面里的脚本跑的是产物来源实际回的那份打包结果（`answerBridgeScript()`）。
 * 页面是一个 jsdom 窗口，外壳是另一个；把页面的 `parent` 指到外壳窗口，就是面板 iframe 里的样子。
 */
const script = await answerBridgeScript();

const PAGE = `
<h1 id="page-title">评审画布样板</h1>
<section data-nbdev-question="layout" data-nbdev-type="single"><h2>用卡片还是表</h2><p>材料</p></section>
<section data-nbdev-question="groups" data-nbdev-type="multi"><h2>分几组</h2></section>
<section data-nbdev-question="note" data-nbdev-type="text"><h2>命名</h2></section>
<section data-nbdev-question="approve" data-nbdev-type="confirm"><h2>批准</h2></section>
<section data-nbdev-question="done" data-nbdev-type="single"><h2>已答的题</h2></section>`;

function question(id: string, type: BridgeQuestion["type"], extra: Partial<BridgeQuestion> = {}): BridgeQuestion {
    const options = type === "single" || type === "multi" ? [{value: "a", label: "甲"}, {value: "b", label: "乙"}] : [];
    return {id, type, label: id, options, required: false, recommend: [], state: "pending", value: null, changed: false, answerText: null, ...extra};
}
const QUESTIONS: BridgeQuestion[] = [
    question("layout", "single", {required: true, recommend: ["a"]}),
    question("groups", "multi"),
    question("note", "text"),
    question("approve", "confirm"),
    question("done", "single", {state: "answered", answerText: "乙"}),
    question("asked", "text"),
];

function mount(options: {inFrame?: boolean; html?: string; fetch?: typeof fetch} = {}) {
    const shell = new JSDOM("<!doctype html><body></body>", {url: "http://127.0.0.1:4490/"}).window;
    const page = new JSDOM(`<!doctype html><body>${options.html ?? PAGE}</body>`, {url: "http://127.0.0.1:4491/a/p/main/artifacts/review/index.html", runScripts: "outside-only"}).window;
    if (options.inFrame !== false) Object.defineProperty(page, "parent", {configurable: true, get: () => shell});
    if (options.fetch) Object.defineProperty(page, "fetch", {configurable: true, value: options.fetch});
    const sent: PageMessage[] = [];
    shell.postMessage = ((message: unknown) => void sent.push(JSON.parse(JSON.stringify(message)) as PageMessage)) as typeof shell.postMessage;
    page.eval(script);
    const send = (message: ShellMessage, source: Window = shell) => page.dispatchEvent(new page.MessageEvent("message", {data: message, source}));
    const block = (id: string) => page.document.querySelector(`[data-nbdev-answer="${id}"]`)?.shadowRoot ?? null;
    const inputs = (id: string) => [...(block(id)?.querySelectorAll("input") ?? [])];
    const drafts = () => sent.filter((message) => message.type === "nbdev:draft");
    const sdk = () => (page as unknown as {nbdev: NbdevSdk}).nbdev;
    return {shell, page, sent, send, block, inputs, drafts, sdk};
}
const state = (questions: BridgeQuestion[] = QUESTIONS, disabledReason: string | null = null): ShellMessage => ({type: "nbdev:state", questions, disabledReason});

function mockRect(el: Element, rect: {left: number; top: number; width: number; height: number}): void {
    Object.defineProperty(el, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            right: rect.left + rect.width,
            bottom: rect.top + rect.height,
            x: rect.left,
            y: rect.top,
            toJSON: () => rect,
        }),
    });
}

describe("页面里的答题控件与统一标注", () => {
    test("贴图（事项 #86）：控件里粘贴图片、SDK 的 draft.attach 都把字节随消息交给外壳；不是图片的在页面里就拒；外壳回的张数写在控件里", async () => {
        const {shell, page, send, block, sdk} = mount();
        const raw: Array<{message: PageMessage; transfer: unknown[]}> = [];
        shell.postMessage = ((message: PageMessage, _origin: string, transfer: unknown[] = []) => void raw.push({message, transfer})) as typeof shell.postMessage;
        send(state());
        const png = new page.File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "截图.png", {type: "image/png"});
        const paste = new page.Event("paste", {bubbles: true, cancelable: true});
        Object.defineProperty(paste, "clipboardData", {value: {files: [png], items: []}});
        block("note")!.querySelector("textarea")!.dispatchEvent(paste);
        const attached = await until(() => raw.filter((entry) => entry.message.type === "nbdev:attach"), (entries) => entries.length === 1, 1_000, "粘贴发出的 attach");
        const first = attached[0]!;
        expect(paste.defaultPrevented).toBe(true);
        expect(first.message).toMatchObject({type: "nbdev:attach", id: "note", name: "截图.png", mime: "image/png"});
        const data = (first.message as Extract<PageMessage, {type: "nbdev:attach"}>).data;
        expect([Object.prototype.toString.call(data), first.transfer[0] === data]).toEqual(["[object ArrayBuffer]", true]);

        await sdk().draft.attach(null, new page.Blob([new Uint8Array([1, 2, 3])], {type: "image/webp"}), "参考.webp");
        expect(raw.filter((entry) => entry.message.type === "nbdev:attach").map((entry) => [(entry.message as {id: string | null}).id, (entry.message as {name: string}).name])).toEqual([["note", "截图.png"], [null, "参考.webp"]]);
        await expect(sdk().draft.attach("note", new page.Blob(["<svg/>"], {type: "image/svg+xml"}))).rejects.toThrow("只能附 PNG、JPEG、WebP 或 GIF 图片");

        send(state(QUESTIONS.map((entry) => (entry.id === "note" ? {...entry, attachments: 2} : entry))));
        expect(block("note")!.querySelector(".images")?.textContent).toBe("已附 2 张图片，在右下核对单看");
        expect(sdk().draft.getState().attachments).toEqual({note: 2});
    });

    test("不在面板的 iframe 里（单独打开）什么也不做：不发消息、不画控件", () => {
        const {sent, send, page} = mount({inFrame: false});
        send(state(), page);
        expect([sent, page.document.querySelectorAll("[data-nbdev-answer]").length]).toEqual([[], 0]);
    });

    test("载入就发 ready；收到题表后在每道题的元素末尾放控件，页面上没有元素的题不画，已答的题只写答案", () => {
        const {sent, send, block, inputs, page} = mount();
        expect(sent).toEqual([{type: "nbdev:ready"}]);
        send(state());
        const hosts = [...page.document.querySelectorAll("[data-nbdev-answer]")];
        expect(hosts.map((host) => [host.getAttribute("data-nbdev-answer"), host.parentElement?.getAttribute("data-nbdev-question"), host === host.parentElement?.lastElementChild])).toEqual([
            ["layout", "layout", true], ["groups", "groups", true], ["note", "note", true], ["approve", "approve", true], ["done", "done", true],
        ]);
        expect(inputs("layout").map((input) => [input.type, input.value])).toEqual([["radio", "a"], ["radio", "b"], ["radio", "__other__"]]);
        expect(block("layout")?.textContent).toContain("必答");
        expect(block("layout")?.querySelector(".rec")?.textContent).toBe("推荐");
        expect(inputs("groups").map((input) => [input.type, input.value])).toEqual([["checkbox", "a"], ["checkbox", "b"], ["checkbox", "__other__"]]);
        expect(inputs("approve").map((input) => input.value)).toEqual(["true", "false"]);
        expect(block("note")?.querySelector("textarea")).not.toBeNull();
        expect([inputs("done").length, block("done")?.textContent?.includes("已答：乙")]).toEqual([0, true]);
    });

    test("改了取值就发草稿：单选发选项值、多选发数组（全取消发 null）、确认发布尔值、清除选择发 null；不发提交", () => {
        const {send, inputs, block, drafts, page} = mount();
        send(state());
        const click = (input: HTMLInputElement) => {
            input.checked = !input.checked;
            input.dispatchEvent(new page.Event("change"));
        };
        click(inputs("layout")[1]!);
        click(inputs("groups")[0]!);
        click(inputs("groups")[1]!);
        click(inputs("groups")[0]!);
        click(inputs("groups")[1]!);
        click(inputs("approve")[1]!);
        block("layout")?.querySelector<HTMLButtonElement>("button.clear")?.click();
        expect(drafts()).toEqual([
            {type: "nbdev:draft", id: "layout", value: "b"},
            {type: "nbdev:draft", id: "groups", value: ["a"]},
            {type: "nbdev:draft", id: "groups", value: ["a", "b"]},
            {type: "nbdev:draft", id: "groups", value: ["b"]},
            {type: "nbdev:draft", id: "groups", value: null},
            {type: "nbdev:draft", id: "approve", value: false},
            {type: "nbdev:draft", id: "layout", value: null},
        ]);
        expect(page.document.querySelectorAll("form, [type=submit]").length).toBe(0);
    });

    test("文字题离开文字框时发；只剩空白发 null", () => {
        const {send, block, drafts, page} = mount();
        send(state());
        const textarea = block("note")!.querySelector("textarea")!;
        textarea.value = "叫 nbdev";
        textarea.dispatchEvent(new page.Event("input"));
        textarea.dispatchEvent(new page.Event("blur"));
        textarea.value = "  ";
        textarea.dispatchEvent(new page.Event("input"));
        textarea.dispatchEvent(new page.Event("blur"));
        expect(drafts()).toEqual([{type: "nbdev:draft", id: "note", value: "叫 nbdev"}, {type: "nbdev:draft", id: "note", value: null}]);
    });

    test("再收到题表时按草稿就地更新：选中项、文字、“已填，还没提交”；正在输入的文字框不被改写", () => {
        const {send, inputs, block, page} = mount();
        send(state());
        const textarea = block("note")!.querySelector("textarea")!;
        send(state(QUESTIONS.map((entry) => entry.id === "layout" ? {...entry, value: "a", changed: true} : entry.id === "groups" ? {...entry, value: ["b"], changed: true} : entry.id === "note" ? {...entry, value: "侧栏里写的", changed: true} : entry)));
        expect([inputs("layout").map((input) => input.checked), inputs("groups").map((input) => input.checked), textarea.value]).toEqual([[true, false, false], [false, true, false], "侧栏里写的"]);
        expect([block("layout")?.querySelector(".status")?.textContent, block("approve")?.querySelector(".status")?.textContent]).toEqual(["已填，还没提交：在右下核对单提交", ""]);
        expect(block("note")!.querySelector("textarea")).toBe(textarea);
        textarea.focus();
        textarea.value = "正在打";
        textarea.dispatchEvent(new page.Event("input"));
        send(state(QUESTIONS.map((entry) => entry.id === "note" ? {...entry, value: "别处来的", changed: true} : entry)));
        expect(textarea.value).toBe("正在打");
    });

    test("只读时控件禁用并写原因；题表里没有了的题，控件拿掉", () => {
        const {send, block, page} = mount();
        send(state(QUESTIONS, "只能对最新一版（v2）答复"));
        expect([block("layout")?.querySelector("fieldset")?.disabled, block("layout")?.textContent?.includes("只能对最新一版（v2）答复")]).toEqual([true, true]);
        send(state(QUESTIONS.filter((entry) => entry.id !== "groups")));
        expect([block("groups"), block("layout")?.querySelector("fieldset")?.disabled]).toEqual([null, false]);
        expect(page.document.querySelectorAll("[data-nbdev-answer]").length).toBe(4);
    });

    test("只听父窗口：别的来源发来的题表与滚动不理", () => {
        const {send, page} = mount();
        const other = new JSDOM("<!doctype html><body></body>").window;
        send(state(), other);
        expect(page.document.querySelectorAll("[data-nbdev-answer]").length).toBe(0);
    });

    test("reveal 把那道题滚进视口", () => {
        const {send, page} = mount();
        send(state());
        const scrolled: string[] = [];
        page.HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
            scrolled.push(this.getAttribute("data-nbdev-question") ?? "");
        };
        send({type: "nbdev:reveal", id: "approve"});
        send({type: "nbdev:reveal", id: "asked"});
        expect(scrolled).toEqual(["approve"]);
    });

    test("window.nbdev SDK（t25、t27）：删除旧 window.nbdev.pins，data-nbdev-ui=custom 跳过默认 Shadow DOM，draft/context/stage 闭环", () => {
        const html = `
            <section data-nbdev-question="layout" data-nbdev-type="single" data-nbdev-ui="custom"><h2>自绘选卡</h2></section>
            <section data-nbdev-question="approve" data-nbdev-type="confirm"><h2>默认控件</h2></section>
        `;
        const {sent, send, block, sdk, page} = mount({html});
        expect("pins" in (sdk() as Record<string, unknown>)).toBe(false);

        const observedDrafts: Array<Record<string, unknown>> = [];
        const observedThemes: string[] = [];
        const unsubDraft = sdk().draft.onChange((snap) => observedDrafts.push(snap.values));
        const unsubCtx = sdk().onContextChange((ctx) => observedThemes.push(ctx.theme));

        send({
            type: "nbdev:context",
            context: {theme: "dark", workId: "w00022-dev-panel", taskId: "t27-review-canvas", artifactId: "review", version: 2, devUrls: ["http://127.0.0.1:4217/"]},
        });
        expect([sdk().context.theme, sdk().context.version, sdk().context.devUrls, page.document.documentElement.dataset.nbAppearance, observedThemes]).toEqual([
            "dark", 2, ["http://127.0.0.1:4217/"], "dark", ["dark"],
        ]);

        const ann: AnswerAnnotation = {id: "ann-1", target: {page: null, selector: "h2", excerpt: "自绘选卡", tag: "h2", box: null, mark: null, markId: null}, note: "对齐"};
        send({
            type: "nbdev:state",
            questions: [
                question("layout", "single", {value: "b", changed: true, comment: "更省空间"}),
                question("approve", "confirm"),
            ],
            disabledReason: null,
            note: "整体满意",
            annotations: [ann],
        });
        expect([block("layout"), block("approve") !== null]).toEqual([null, true]);
        expect(sdk().draft.getState().values).toEqual({layout: "b"});
        expect(sdk().draft.getState().comments).toEqual({layout: "更省空间"});
        expect(sdk().draft.getState().note).toBe("整体满意");
        expect(sdk().draft.getState().annotations).toEqual([ann]);
        expect(observedDrafts).toEqual([{layout: "b"}]);

        sdk().draft.set("layout", "a");
        sdk().draft.comment("layout", "A 更直观");
        sdk().stage.openFullscreen("r2/demo.html", "交互原型");
        expect(sent.slice(1).filter((msg) => msg.type !== "nbdev:annotation-status")).toEqual([
            {type: "nbdev:draft", id: "layout", value: "a"},
            {type: "nbdev:comment", id: "layout", text: "A 更直观"},
            {type: "nbdev:stage-fullscreen", path: "r2/demo.html", title: "交互原型"},
        ]);

        unsubDraft();
        unsubCtx();
    });

    test("页内标注全键盘路径与缺失元素汇报（t27 阶段 2）：进标注 → 选元素 → 写字 → 回车保存 → Esc 退出；元素删掉时报 missingIds", () => {
        const html = `<main><h1 id="hero">主标题</h1><button id="cta">立即试用</button></main>`;
        const {sent, send, page} = mount({html});
        const hero = page.document.querySelector("#hero")!;
        const cta = page.document.querySelector("#cta")!;
        mockRect(hero, {left: 20, top: 20, width: 200, height: 32});
        mockRect(cta, {left: 20, top: 80, width: 120, height: 36});

        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [], canAnnotate: true});
        send({type: "nbdev:annotate-mode", active: true, focus: true});

        // 已经自动选中第一个可见元素（hero），按一次 ArrowDown 移到 cta，回车打开输入框。
        page.dispatchEvent(new page.KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
        page.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));

        const overlay = page.document.querySelector("[data-nbdev-overlay-host]")!.shadowRoot!;
        const textarea = overlay.querySelector<HTMLTextAreaElement>("textarea.pop-textarea")!;
        expect(overlay.querySelector(".popover")?.classList.contains("open")).toBe(true);
        textarea.value = "按钮换个更直白的动词";
        textarea.dispatchEvent(new page.Event("input"));
        textarea.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));

        const added = sent.find((msg): msg is Extract<PageMessage, {type: "nbdev:annotation-add"}> => msg.type === "nbdev:annotation-add");
        expect(added?.annotation).toEqual({
            target: {page: null, selector: "#cta", tag: "button", excerpt: "立即试用", box: null},
            note: "按钮换个更直白的动词",
        });

        // 按 Esc 退出标注模式，通知外壳。
        page.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        expect(sent.some((msg) => msg.type === "nbdev:annotate-exit")).toBe(true);

        // 宿主下发这条标注后，页面绘制它的框；把元素移除后再更新状态，上报 missingIds。
        const saved: AnswerAnnotation = {id: "ann-cta", target: {page: null, selector: "#cta", tag: "button", excerpt: "立即试用", box: null, mark: null, markId: null}, note: "按钮换个更直白的动词"};
        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [saved], canAnnotate: true});
        expect(overlay.querySelectorAll(".ann-box").length).toBe(1);

        cta.remove();
        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [saved], canAnnotate: true});
        const statusMsgs = sent.filter((msg): msg is Extract<PageMessage, {type: "nbdev:annotation-status"}> => msg.type === "nbdev:annotation-status");
        expect(statusMsgs.at(-1)).toEqual({type: "nbdev:annotation-status", page: null, missingIds: ["ann-cta"]});
    });

    test("selector.ts 拖拽框选锚定图片与元素，滚动/缩放后按百分比盒还原位置", () => {
        const dom = new JSDOM(`<!doctype html><body><figure><img id="shot" src="img/chat.webp" alt="聊天截图"></figure><article><p>第一段</p><p>第二段文字</p></article></body>`);
        const doc = dom.window.document;
        const img = doc.querySelector("#shot")!;
        mockRect(img, {left: 100, top: 200, width: 400, height: 200});

        const target = anchorFromDragRect({left: 140, top: 250, width: 100, height: 50}, doc);
        expect(target).toEqual({
            selector: "#shot",
            tag: "img",
            excerpt: "聊天截图",
            box: {x: 10, y: 25, w: 25, h: 25},
        });

        // 窗口改宽且页面滚动后，图片移动到新坐标与新尺寸，标注框随百分比精准跟随。
        mockRect(img, {left: 20, top: -50, width: 800, height: 400});
        const resolved = resolveAnnotationRect({selector: target.selector, box: target.box}, doc);
        expect(resolved?.rect).toEqual({left: 100, top: 50, width: 200, height: 100});

        const secondP = doc.querySelectorAll("p")[1]!;
        const sel = buildElementSelector(secondP, doc);
        expect(doc.querySelector(sel)).toBe(secondP);
    });

    test("nbdev.embed 与 data-nbdev-embed：同产物 CORS fetch + 注入 <base href> + 沙箱 srcdoc iframe + 子页标注透传", async () => {
        const fetched: string[] = [];
        const fakeFetch = (async (input: string | URL | Request) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            fetched.push(url);
            return new Response('<!doctype html><html><head><title>Demo</title><script src="/a/p/_nbdev/libs/tailwind.js"></script></head><body><button>点我</button></body></html>', {status: 200});
        }) as unknown as typeof fetch;

        const html = '<div id="auto" data-nbdev-embed="r2/demo.html" data-height="640" data-title="自动原型"></div><div id="manual"></div>';
        const {page, sdk, sent} = mount({html, fetch: fakeFetch});
        const autoFrame = await until(
            () => page.document.querySelector<HTMLIFrameElement>("#auto iframe"),
            (el) => el !== null,
            2_000,
            "data-nbdev-embed 自动挂载 iframe",
        );
        expect(autoFrame).not.toBeNull();
        expect([
            autoFrame!.getAttribute("sandbox"),
            autoFrame!.style.height,
            autoFrame!.title,
            autoFrame!.srcdoc.includes('<base href="http://127.0.0.1:4491/a/p/main/artifacts/review/r2/demo.html">'),
        ]).toEqual(["allow-scripts allow-forms allow-popups", "640px", "自动原型", true]);

        // 模拟内嵌子页 iframe 发来的 ready 与 annotation-add，主桥接自动标上 subpage 路径并转发给外壳。
        const fakeChildWin = {postMessage: () => undefined};
        Object.defineProperty(autoFrame!, "contentWindow", {configurable: true, get: () => fakeChildWin});
        page.dispatchEvent(new page.MessageEvent("message", {data: {type: "nbdev:annotation-add", annotation: {target: {selector: "button", tag: "button", excerpt: "点我"}, note: "内嵌按钮偏窄"}}, source: fakeChildWin as unknown as Window}));
        const forwarded = sent.find((msg): msg is Extract<PageMessage, {type: "nbdev:annotation-add"}> => msg.type === "nbdev:annotation-add");
        expect(forwarded?.annotation.target.page).toBe("r2/demo.html");

        const manualHost = page.document.querySelector<HTMLElement>("#manual")!;
        const manualFrame = await sdk().embed(manualHost, "r2/other.html", {height: 480, title: "手动原型"});
        expect([manualFrame.style.height, manualFrame.title, fetched]).toEqual([
            "480px",
            "手动原型",
            [
                "http://127.0.0.1:4491/a/p/main/artifacts/review/r2/demo.html",
                "http://127.0.0.1:4491/a/p/main/artifacts/review/r2/other.html",
            ],
        ]);
        await expect(sdk().embed(manualHost, "https://evil.example/x.html")).rejects.toThrow();
    });

    test("单选与多选默认提供「其他」自由输入，显式定义 value=other 时不重复渲染，选中后展开输入框并发送 comment（t26）", () => {
        const html = `
            <section data-nbdev-question="layout" data-nbdev-type="single"><h2>默认无 other</h2></section>
            <section data-nbdev-question="explicit" data-nbdev-type="single"><h2>显式 other</h2></section>
            <section data-nbdev-question="groups" data-nbdev-type="multi"><h2>多选</h2></section>
        `;
        const {send, inputs, block, sent, page} = mount({html});
        send(state([
            question("layout", "single"),
            question("explicit", "single", {options: [{value: "a", label: "甲"}, {value: "other", label: "自定义"}]}),
            question("groups", "multi"),
        ]));
        expect(inputs("layout").map((input) => input.value)).toEqual(["a", "b", "__other__"]);
        expect(inputs("explicit").map((input) => input.value)).toEqual(["a", "other"]);
        expect(inputs("groups").map((input) => input.value)).toEqual(["a", "b", "__other__"]);

        const otherWrap = block("layout")!.querySelector<HTMLElement>(".other-wrap")!;
        const otherInput = otherWrap.querySelector<HTMLTextAreaElement>("textarea.other-input")!;
        expect(otherWrap.hidden).toBe(true);
        const otherRadio = inputs("layout")[2]!;
        otherRadio.checked = true;
        otherRadio.dispatchEvent(new page.Event("change"));
        expect(otherWrap.hidden).toBe(false);
        otherInput.value = "自由输入方案";
        otherInput.dispatchEvent(new page.Event("input"));
        otherInput.dispatchEvent(new page.Event("blur"));
        expect(sent.slice(1)).toEqual([
            {type: "nbdev:draft", id: "layout", value: "__other__"},
            {type: "nbdev:comment", id: "layout", text: "自由输入方案"},
        ]);

        block("layout")!.querySelector<HTMLButtonElement>("button.clear")!.click();
        expect(otherWrap.hidden).toBe(true);
        expect(sent.slice(-2)).toEqual([
            {type: "nbdev:draft", id: "layout", value: null},
            {type: "nbdev:comment", id: "layout", text: ""},
        ]);
    });

    test("data-nbdev-option 选项元素直接可选，题末只留“其他”、说明、附图；内部链接与按钮不误触发选中（t27）", () => {
        const html = `
            <div class="q" data-nbdev-question="tray" data-nbdev-type="single" data-nbdev-recommend="line">
                <h3>1. 托盘里的“看一件”拿掉，行吗</h3>
                <div data-nbdev-option="line"><h4>拿掉，只留一行</h4><p>说明 <a id="inner-link" href="#detail">看图</a></p><button id="inner-btn" type="button">试一下</button></div>
                <div data-nbdev-option="keep"><h4>留着，能就地看</h4><p>第二项</p></div>
            </div>
            <div class="q" data-nbdev-question="tags" data-nbdev-type="multi" data-nbdev-recommend="a">
                <h3>2. 多选</h3>
                <div data-nbdev-option="a"><h4>甲</h4></div>
                <div data-nbdev-option="b"><h4>乙</h4></div>
            </div>
        `;
        const {send, block, drafts, sent, page} = mount({html});
        send(state([
            question("tray", "single", {
                options: [{value: "line", label: "拿掉，只留一行"}, {value: "keep", label: "留着，能就地看"}],
                recommend: ["line"],
            }),
            question("tags", "multi", {
                options: [{value: "a", label: "甲"}, {value: "b", label: "乙"}],
                recommend: ["a"],
            }),
        ]));

        const trayQ = page.document.querySelector<HTMLElement>('[data-nbdev-question="tray"]')!;
        const optLine = trayQ.querySelector<HTMLElement>('[data-nbdev-option="line"]')!;
        const optKeep = trayQ.querySelector<HTMLElement>('[data-nbdev-option="keep"]')!;
        const trayFoot = block("tray")!;

        // 1. 读屏角色与推荐标记直接挂在选项元素上，题末不再重复列一遍选项。
        expect([trayQ.getAttribute("role"), optLine.getAttribute("role"), optKeep.getAttribute("role")]).toEqual(["radiogroup", "radio", "radio"]);
        expect([optLine.tabIndex, optKeep.tabIndex]).toEqual([0, -1]);
        expect(optLine.querySelector(".nbdev-opt-rec")?.textContent).toBe("推荐");
        expect(optKeep.querySelector(".nbdev-opt-rec")).toBeNull();
        expect([...trayFoot.querySelectorAll<HTMLInputElement>("input")].map((i) => i.value)).toEqual(["__other__"]);
        expect(trayFoot.querySelector("button.comment-toggle")?.textContent).toBe("说明");
        expect(trayFoot.querySelector("button.attach")?.textContent).toBe("附图片");

        // 2. 选项里的链接与按钮照常工作，不当成选中。
        let btnClicks = 0;
        const innerBtn = optLine.querySelector<HTMLButtonElement>("#inner-btn")!;
        innerBtn.addEventListener("click", () => { btnClicks += 1; });
        innerBtn.click();
        optLine.querySelector<HTMLAnchorElement>("#inner-link")!.click();
        expect([btnClicks, drafts().length, optLine.getAttribute("aria-checked")]).toEqual([1, 0, "false"]);

        // 3. 点击选项元素选中并同步发草稿；键盘方向键切到下一项并选中。
        optLine.click();
        expect([optLine.getAttribute("aria-checked"), optLine.getAttribute("data-nbdev-selected"), optKeep.getAttribute("aria-checked")]).toEqual(["true", "true", "false"]);
        optLine.dispatchEvent(new page.KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
        expect([optKeep.getAttribute("aria-checked"), optKeep.tabIndex, optLine.tabIndex]).toEqual(["true", 0, -1]);
        expect(drafts()).toEqual([
            {type: "nbdev:draft", id: "tray", value: "line"},
            {type: "nbdev:draft", id: "tray", value: "keep"},
        ]);

        // 4. 点题末“其他”选中 __other__ 并展开说明框，取消选中页面选项。
        const otherInput = trayFoot.querySelector<HTMLInputElement>("input.other-toggle")!;
        otherInput.checked = true;
        otherInput.dispatchEvent(new page.Event("change"));
        const commentWrap = trayFoot.querySelector<HTMLElement>(".inline-comment")!;
        const commentTa = commentWrap.querySelector<HTMLTextAreaElement>("textarea.other-input")!;
        expect([commentWrap.hidden, optKeep.getAttribute("aria-checked")]).toEqual([false, "false"]);
        commentTa.value = "折中做";
        commentTa.dispatchEvent(new page.Event("input"));
        commentTa.dispatchEvent(new page.Event("blur"));
        expect(sent.slice(-2)).toEqual([
            {type: "nbdev:draft", id: "tray", value: "__other__"},
            {type: "nbdev:comment", id: "tray", text: "折中做"},
        ]);

        // 5. 多选题：role="checkbox"，空格与点击切换多选状态，全取消发 null。
        const optA = page.document.querySelector<HTMLElement>('[data-nbdev-question="tags"] [data-nbdev-option="a"]')!;
        const optB = page.document.querySelector<HTMLElement>('[data-nbdev-question="tags"] [data-nbdev-option="b"]')!;
        expect([optA.getAttribute("role"), optB.getAttribute("role")]).toEqual(["checkbox", "checkbox"]);
        optA.click();
        optB.dispatchEvent(new page.KeyboardEvent("keydown", {key: " ", bubbles: true, cancelable: true}));
        optA.click();
        optB.click();
        expect(drafts().filter((m) => m.id === "tags").map((m) => m.value)).toEqual([["a"], ["a", "b"], ["b"], null]);
    });

    test("标注元素滚出视口或被顶部导航遮住时不画框与编号，也不报缺失；滚回后恢复显示（t27）", () => {
        const html = `<nav id="top-nav" style="position:sticky;top:0">导航</nav><section><h2 id="sec">融合后</h2></section>`;
        const {sent, send, page} = mount({html});
        const nav = page.document.querySelector("#top-nav")!;
        const sec = page.document.querySelector("#sec")!;
        mockRect(nav, {left: 0, top: 0, width: 1024, height: 38});
        mockRect(sec, {left: 20, top: 120, width: 300, height: 32});

        const ann: AnswerAnnotation = {
            id: "ann-sec",
            target: {page: null, selector: "#sec", tag: "h2", excerpt: "融合后", box: null, mark: null, markId: null},
            note: "这里再紧凑点",
        };
        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [ann], canAnnotate: true});
        const overlay = page.document.querySelector("[data-nbdev-overlay-host]")!.shadowRoot!;
        expect([overlay.querySelectorAll(".ann-box").length, overlay.querySelectorAll(".ann-pill").length]).toEqual([1, 1]);

        // 向上滚出画面（rect.bottom = -168 < 0）：框与编号均不画，且不算 missingIds。
        mockRect(sec, {left: 20, top: -200, width: 300, height: 32});
        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [ann], canAnnotate: true});
        expect([overlay.querySelectorAll(".ann-box").length, overlay.querySelectorAll(".ann-pill").length]).toEqual([0, 0]);
        const latestMissing = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:annotation-status"}> => m.type === "nbdev:annotation-status").at(-1);
        expect(latestMissing?.missingIds ?? []).toEqual([]);

        // 元素刚好藏在 38px 顶部导航后面（top=2, bottom=34 <= 38）：同样不画编号贴在导航上。
        mockRect(sec, {left: 20, top: 2, width: 300, height: 32});
        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [ann], canAnnotate: true});
        expect([overlay.querySelectorAll(".ann-box").length, overlay.querySelectorAll(".ann-pill").length]).toEqual([0, 0]);

        // 滚回可见区：重新画出框与编号。
        mockRect(sec, {left: 20, top: 160, width: 300, height: 32});
        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [ann], canAnnotate: true});
        expect([overlay.querySelectorAll(".ann-box").length, overlay.querySelectorAll(".ann-pill").length]).toEqual([1, 1]);
    });

    test("data-nbdev-layout=ribbon 单行题条：单行呈现、自动补“其他，按我说的来”、已有编号不重复、视觉选项容器不被藏（t29 第 2 批）", () => {
        const html = `
            <section id="sec-ribbon" data-nbdev-question="layout" data-nbdev-type="single" data-nbdev-layout="ribbon" data-nbdev-recommend="a">
                <h2 id="orig-h2">1. 顶栏布局选哪版？</h2>
                <p id="orig-desc" data-nbdev-desc>推荐 A：把纵向高度留给画面。</p>
                <div id="visual-opt" data-nbdev-option="a" data-nbdev-label="A 单行"><img src="a.webp" alt="A"></div>
                <div id="text-opt" data-nbdev-option="b" data-nbdev-label="B 双行">B 双行</div>
            </section>
            <section id="sec-classic" data-nbdev-question="classic" data-nbdev-type="single">
                <h2>经典旧板题目</h2>
            </section>
        `;
        const {send, sent, page} = mount({html});
        send(state([
            question("layout", "single", {
                label: "1. 顶栏布局选哪版？",
                options: [{value: "a", label: "A 单行"}, {value: "b", label: "B 双行"}],
                recommend: ["a"],
            }),
            question("classic", "single", {label: "经典旧板题目"}),
        ]));

        const secRibbon = page.document.querySelector<HTMLElement>("#sec-ribbon")!;
        const ribbonHost = secRibbon.firstElementChild as HTMLElement;
        expect(ribbonHost.getAttribute("data-nbdev-answer")).toBe("layout");
        const rbRoot = ribbonHost.shadowRoot!;

        // 1. 已有前导编号“1. ”时不额外生成 .rb-num；纯文字原标题/desc/纯文字选项隐藏，但包含图片的视觉选项容器保留显示！
        expect(rbRoot.querySelector(".rb-num") === null).toBe(true);
        expect(rbRoot.querySelector(".rb-title")?.textContent).toBe("1. 顶栏布局选哪版？");
        expect(rbRoot.querySelector(".rb-desc")?.textContent).toBe("推荐 A：把纵向高度留给画面。");
        expect(page.document.querySelector("#orig-h2")?.getAttribute("data-nbdev-ribbon-hidden")).toBe("true");
        expect(page.document.querySelector("#orig-desc")?.getAttribute("data-nbdev-ribbon-hidden")).toBe("true");
        expect(page.document.querySelector("#text-opt")?.getAttribute("data-nbdev-ribbon-hidden")).toBe("true");
        expect(page.document.querySelector("#visual-opt")?.hasAttribute("data-nbdev-ribbon-hidden")).toBe(false);

        // 2. 选项自动补“按我说的来”（无障碍名“其他，按我说的来”）；未填时清除钮占槽但 data-empty="true"。
        const optBtns = [...rbRoot.querySelectorAll<HTMLButtonElement>("button.rb-opt")];
        expect(optBtns.map((b) => [b.getAttribute("data-opt-val"), b.querySelector(".rb-opt-label")?.textContent])).toEqual([
            ["a", "A 单行"],
            ["b", "B 双行"],
            ["__other__", "按我说的来"],
        ]);
        expect(optBtns[2]?.getAttribute("aria-label")).toBe("其他，按我说的来");
        const clearBtn = rbRoot.querySelector<HTMLButtonElement>("button.clear")!;
        expect(clearBtn.getAttribute("data-empty")).toBe("true");

        // 3. 点“按我说的来”自动展开输入行，写字后发出 __other__ 与 comment。
        optBtns[2]!.click();
        expect(clearBtn.getAttribute("data-empty")).toBe("false");
        const extra = rbRoot.querySelector<HTMLElement>(".rb-extra")!;
        expect(extra.hidden).toBe(false);
        const ta = extra.querySelector<HTMLTextAreaElement>("textarea.rb-comment-input")!;
        ta.value = "按我说的改成更紧一点";
        ta.dispatchEvent(new page.Event("input"));
        ta.dispatchEvent(new page.Event("blur"));
        expect(sent.slice(-2)).toEqual([
            {type: "nbdev:draft", id: "layout", value: "__other__"},
            {type: "nbdev:comment", id: "layout", text: "按我说的改成更紧一点"},
        ]);

        // 4. 经典旧板仍挂在 section 末尾的传统答题盒里，不受单行题条影响。
        const secClassic = page.document.querySelector<HTMLElement>("#sec-classic")!;
        expect(secClassic.lastElementChild?.getAttribute("data-nbdev-answer")).toBe("classic");
        expect(secClassic.lastElementChild?.shadowRoot?.querySelector(".box") !== null).toBe(true);
    });

    test("底部审阅条让位：页底预留空位，输入框被底部 96px 挡住时聚焦自动往上滚；页面抛错通知宿主（t29 第 2 批）", async () => {
        const html = `<section data-nbdev-question="q1" data-nbdev-type="single"><h2>第一题</h2></section>`;
        const {send, sent, page, block} = mount({html});
        send(state([question("q1", "single")]));

        // 1. 注入了页底空位（>= 96px）与 scroll-padding-bottom 样式。
        expect(Number.parseFloat(page.document.body.style.paddingBottom)).toBeGreaterThanOrEqual(96);
        expect(page.document.querySelector("style[data-nbdev-dock-clearance-style]") !== null).toBe(true);

        // 2. 选中“其他”展开 textarea，模拟 1440x900 视口下 textarea 底边落在 880px（被底部审阅条挡住）。
        Object.defineProperty(page, "innerHeight", {configurable: true, value: 900});
        const scrollCalls: Array<{top: number}> = [];
        page.scrollBy = ((opts: ScrollToOptions | number, y?: number) => {
            scrollCalls.push({top: typeof opts === "number" ? (y ?? 0) : (opts.top ?? 0)});
        }) as typeof page.scrollBy;

        const root = block("q1")!;
        const otherRadio = root.querySelectorAll<HTMLInputElement>('input[type="radio"]')[2]!;
        const otherTa = root.querySelector<HTMLTextAreaElement>("textarea.other-input")!;
        mockRect(otherTa, {left: 40, top: 820, width: 400, height: 60});
        otherRadio.checked = true;
        otherRadio.dispatchEvent(new page.Event("change"));
        await until(() => scrollCalls.length, (n) => n >= 1, 1_000, "输入框自动滚到审阅条上方");
        // 880 - (900 - 96) + 12 = 88px，至少滚出底部审阅条高度。
        expect(scrollCalls.at(-1)!.top).toBeGreaterThanOrEqual(80);

        // 3. 页面脚本未捕获错误 -> 发送 nbdev:page-error 通知宿主亮起核对单降级入口。
        page.dispatchEvent(new page.ErrorEvent("error", {message: "TypeError: broken custom card"}));
        const pageErr = sent.find((m): m is Extract<PageMessage, {type: "nbdev:page-error"}> => m.type === "nbdev:page-error");
        expect(pageErr?.message).toContain("broken custom card");
    });

    test("B4：data-nbdev-layout=ribbon 支持写在祖先元素上，并允许个别子题覆写退出；无编号标题统一带点", () => {
        const html = `
            <div data-nbdev-layout="ribbon">
                <section id="q-anc" data-nbdev-question="q-anc" data-nbdev-type="single"><h2>祖先声明启用单行题条</h2></section>
                <section id="q-optout" data-nbdev-question="q-optout" data-nbdev-type="single" data-nbdev-layout="default"><h2>子题显式退出单行题条</h2></section>
            </div>
        `;
        const {send, page} = mount({html});
        send(state([
            question("q-anc", "single", {label: "祖先声明启用单行题条"}),
            question("q-optout", "single", {label: "子题显式退出单行题条"}),
        ]));

        const ancHost = page.document.querySelector<HTMLElement>("#q-anc")!.firstElementChild as HTMLElement;
        expect(ancHost.getAttribute("data-nbdev-answer")).toBe("q-anc");
        expect(ancHost.shadowRoot?.querySelector(".rb") !== null).toBe(true);
        // 统一题号格式带点（“1.”）
        expect(ancHost.shadowRoot?.querySelector(".rb-num")?.textContent).toBe("1.");

        const optOutHost = page.document.querySelector<HTMLElement>("#q-optout")!.lastElementChild as HTMLElement;
        expect(optOutHost.getAttribute("data-nbdev-answer")).toBe("q-optout");
        expect(optOutHost.shadowRoot?.querySelector(".box") !== null).toBe(true);
    });

    test("S1：可滚动内嵌子页收到 nbdev:subpage 后不注入多余 96px 底部留白", () => {
        const html = `<div style="height: 400px">可滚动内嵌原型</div>`;
        const {send, page} = mount({html});
        // 模拟内嵌子页：父页先推 nbdev:subpage，再推 nbdev:state。
        send({type: "nbdev:subpage", page: "r2/demo.html"});
        send({type: "nbdev:state", questions: [], disabledReason: null, annotations: [], canAnnotate: true});
        expect(page.document.body.style.paddingBottom).toBe("");
        expect(page.document.querySelector("style[data-nbdev-dock-clearance-style]") === null).toBe(true);
    });

    test("题条（ribbon）与内联作答的“按我说的来 / 补一句”输入框：打开至少 4 行、随内容长高到视口约四成后滚动、支持右下角拖高并记住手动高度", () => {
        const html = `
            <section id="sec-rb" data-nbdev-question="rb-q" data-nbdev-type="single" data-nbdev-layout="ribbon">
                <h2>单行题条</h2>
            </section>
            <section id="sec-inline" data-nbdev-question="in-q" data-nbdev-type="single">
                <h2>内联题</h2>
                <div data-nbdev-option="a">甲</div>
                <div data-nbdev-option="b">乙</div>
            </section>
        `;
        const {send, page} = mount({html});
        Object.defineProperty(page, "innerHeight", {configurable: true, value: 900});
        send(state([
            question("rb-q", "single", {label: "单行题条"}),
            question("in-q", "single", {label: "内联题"}),
        ]));

        // 1. ribbon 模式点“按我说的来”展开输入框：至少 4 行、可竖向拖拽（resize: vertical）。
        const rbRoot = page.document.querySelector("#sec-rb [data-nbdev-answer]")!.shadowRoot!;
        const rbStyle = rbRoot.querySelector("style")!.textContent ?? "";
        expect(rbStyle).toMatch(/\.rb-comment-input[\s\S]*?resize:\s*vertical/u);
        rbRoot.querySelector<HTMLButtonElement>('button.rb-opt[data-opt-val="__other__"]')!.click();
        const rbTa = rbRoot.querySelector<HTMLTextAreaElement>("textarea.rb-comment-input")!;
        expect(Number(rbTa.getAttribute("rows"))).toBeGreaterThanOrEqual(4);
        const minH = Number.parseFloat(rbTa.style.height);
        expect(minH).toBeGreaterThanOrEqual(80);
        expect(rbTa.style.overflowY).toBe("hidden");

        // 2. 输入 8 行内容：高于 4 行但低于 900 * 0.4 = 360px，自动长高且不出滚动条。
        rbTa.value = Array.from({length: 8}, (_, i) => `第 ${i + 1} 行意见`).join("\n");
        rbTa.dispatchEvent(new page.Event("input"));
        const h8 = Number.parseFloat(rbTa.style.height);
        expect(h8).toBeGreaterThan(minH);
        expect(h8).toBeLessThanOrEqual(360);
        expect(rbTa.style.overflowY).toBe("hidden");

        // 3. 输入 30 行内容：封顶在视口可用高度四成左右（<= 360px）并切为框内滚动。
        rbTa.value = Array.from({length: 30}, (_, i) => `第 ${i + 1} 行长说明`).join("\n");
        rbTa.dispatchEvent(new page.Event("input"));
        const hCap = Number.parseFloat(rbTa.style.height);
        expect(hCap).toBeLessThanOrEqual(360);
        expect(hCap).toBeGreaterThanOrEqual(320);
        expect(rbTa.style.overflowY).toBe("auto");

        // 4. 用户手动从右下角拖到 260px 后松手：记住这次高度，后续清空或继续打字不再被自动长高覆盖，收起再开也保持 260px。
        rbTa.style.height = "260px";
        rbTa.dispatchEvent(new page.Event("mouseup", {bubbles: true}));
        rbTa.value = "只剩一行字";
        rbTa.dispatchEvent(new page.Event("input"));
        expect(rbTa.style.height).toBe("260px");
        expect(rbTa.style.overflowY).toBe("auto");
        // 收起再展开，记住的手动高度仍在。
        const toggleBtn = rbRoot.querySelector<HTMLButtonElement>("button.comment-toggle")!;
        toggleBtn.click();
        toggleBtn.click();
        expect(rbTa.style.height).toBe("260px");

        // 5. 内联模式点“说明”打开的输入框同样至少 4 行并可拖高。
        const inRoot = page.document.querySelector("#sec-inline [data-nbdev-answer]")!.shadowRoot!;
        inRoot.querySelector<HTMLButtonElement>("button.comment-toggle")!.click();
        const inTa = inRoot.querySelector<HTMLTextAreaElement>("textarea.other-input")!;
        expect(Number(inTa.getAttribute("rows"))).toBeGreaterThanOrEqual(4);
        expect(Number.parseFloat(inTa.style.height)).toBeGreaterThanOrEqual(80);
    });
});

/**
 * 外壳一侧（`host/artifact-bridge.ts`）：页面能伪造任何消息，所以只认主/子页 iframe 发来的、按核心规则校验、只写草稿。
 */
const scopes: EffectScope[] = [];
useWebEnv(() => {
    for (const scope of scopes.splice(0)) scope.stop();
});

const versionQuestion = (id: string, patch: Partial<VersionQuestion> = {}): VersionQuestion => ({id, type: "single", label: id, options: [{value: "a", label: "甲"}, {value: "b", label: "乙"}], required: false, recommend: ["a"], origin: "markup", page: "index.html", about: null, since: 1, outcome: null, ...patch});
const questionState = (q: VersionQuestion, name: QuestionState["state"], value?: unknown): QuestionState => ({question: q, state: name, answer: value === undefined ? null : {answerId: "x", value, artifactVersion: 1, submittedAt: "2026-11-10T00:00:00.000Z", comment: null}, stale: null});
const SHEET: QuestionState[] = [
    questionState(versionQuestion("pick"), "open"),
    questionState(versionQuestion("many", {type: "multi"}), "open"),
    questionState(versionQuestion("words", {type: "text", options: [], recommend: []}), "open"),
    questionState(versionQuestion("done"), "answered", "b"),
    questionState(versionQuestion("old", {page: null}), "answered", "a"),
    questionState(versionQuestion("gone", {outcome: {kind: "withdrawn", in: 1, reason: "explicit"}}), "withdrawn"),
];

describe("外壳发给页面的题表", () => {
    test("只发这一版待答与已答的题；待答的带草稿里改过的取值，已答的带答案文字", () => {
        const draft = setDraftValue(emptyAnswerDraft(), "pick", "b", false);
        expect(bridgeQuestions(SHEET, draft).map((entry) => [entry.id, entry.state, entry.value, entry.changed, entry.answerText])).toEqual([
            ["pick", "pending", "b", true, null], ["many", "pending", null, false, null], ["words", "pending", null, false, null], ["done", "answered", null, false, "乙"],
        ]);
    });
});

describe("页面发来的取值", () => {
    const accept = (id: unknown, value: unknown, draft: AnswerDraft = emptyAnswerDraft(), disabledReason: string | null = null) => acceptPageDraft({questions: SHEET, draft, disabledReason, id, value});

    test("待答题的合法取值写进草稿并标“页面里填的”；null 与空白是清空，标记也去掉；侧栏里再改就去掉标记", () => {
        const picked = accept("pick", "b");
        expect("draft" in picked && [picked.draft.values.pick, picked.draft.touched.pick, picked.draft.fromPage]).toEqual(["b", true, {pick: true}]);
        const draft = "draft" in picked ? picked.draft : emptyAnswerDraft();
        const cleared = accept("pick", null, draft);
        expect("draft" in cleared && [cleared.draft.touched.pick, cleared.draft.fromPage]).toEqual([false, {}]);
        const blank = accept("words", "   ", draft);
        expect("draft" in blank && [blank.draft.touched.words, blank.draft.fromPage]).toEqual([false, {pick: true}]);
        expect(setDraftValue(draft, "pick", "a", false).fromPage).toEqual({});
        const otherSingle = accept("pick", "__other__");
        expect("draft" in otherSingle && otherSingle.draft.values.pick).toBe("__other__");
        const otherMulti = accept("many", ["a", "__other__"]);
        expect("draft" in otherMulti && otherMulti.draft.values.many).toEqual(["a", "__other__"]);
    });

    test("不收：已答的题、之前几版的题、撤回的题、不认识的题号、不合法的取值、表单只读时", () => {
        const reasons = [accept("done", "a"), accept("old", "a"), accept("gone", "a"), accept("nope", "a"), accept(7, "a"), accept("pick", "c"), accept("many", ["a", "a"]), accept("words", "带\u0007控制字符"), accept("pick", "a", emptyAnswerDraft(), "产物已关闭，不能再答")];
        expect(reasons.map((outcome) => "rejected" in outcome)).toEqual(Array(9).fill(true));
    });
});

describe("产物页和页面的对话", () => {
    function mountShell(options: {disabledReason?: string | null} = {}) {
        const frameSent: ShellMessage[] = [];
        const frame = {postMessage: (message: ShellMessage) => void frameSent.push(message)} as unknown as Window;
        const draft = ref<AnswerDraft>(emptyAnswerDraft());
        const disabledReason = ref<string | null>(options.disabledReason ?? null);
        const scope = effectScope();
        scopes.push(scope);
        const bridge = scope.run(() => useArtifactBridge({frame: () => frame, questions: () => SHEET, draft, disabledReason: () => disabledReason.value}))!;
        const receive = (data: PageMessage, source: unknown = frame) => window.dispatchEvent(Object.assign(new Event("message"), {data, source}));
        return {frameSent, frame, draft, disabledReason, bridge, receive, scope};
    }
    const states = (sent: ShellMessage[]) => sent.filter((message) => message.type === "nbdev:state");

    test("页面报的层数在返回键那里各占一层：按返回叫页面关最上面那层；页面自己关掉的、重新载入后剩下的都注销", () => {
        const frameSent: ShellMessage[] = [];
        const frame = {postMessage: (message: ShellMessage) => void frameSent.push(message)} as unknown as Window;
        const open: Array<() => void> = [];
        const scope = effectScope();
        scopes.push(scope);
        scope.run(() => useArtifactBridge({
            frame: () => frame,
            questions: () => null,
            draft: ref<AnswerDraft>(emptyAnswerDraft()),
            disabledReason: () => null,
            openLayer(close) {
                open.push(close);
                return () => void open.splice(open.indexOf(close), 1);
            },
        }));
        const receive = (data: PageMessage) => window.dispatchEvent(Object.assign(new Event("message"), {data, source: frame}));
        receive({type: "nbdev:layers", count: 2});
        expect(open).toHaveLength(2);
        // 返回键关掉最上面那层：那层从账上摘掉，页面回报剩 1 层时不再重复注销。
        open.pop()!();
        expect(frameSent.at(-1)).toEqual({type: "nbdev:close-layer"});
        receive({type: "nbdev:layers", count: 1});
        expect(open).toHaveLength(1);
        receive({type: "nbdev:layers", count: 0});
        expect(open).toHaveLength(0);
        // 伪造的大数夹住；重新载入清零。
        receive({type: "nbdev:layers", count: 1000});
        expect(open).toHaveLength(8);
        receive({type: "nbdev:ready"});
        expect(open).toHaveLength(0);
    });

    test("页面发 ready 之前不发题表；ready 之后发一份，草稿或只读原因变了再发", async () => {
        const shell = mountShell();
        shell.draft.value = setDraftValue(shell.draft.value, "pick", "a", false);
        await nextTick();
        expect(shell.frameSent).toEqual([]);
        shell.receive({type: "nbdev:ready"});
        expect(states(shell.frameSent).map((message) => message.type === "nbdev:state" && message.questions.find((entry) => entry.id === "pick")?.value)).toEqual(["a"]);
        shell.disabledReason.value = "正在提交";
        await nextTick();
        const last = states(shell.frameSent).at(-1);
        expect(last?.type === "nbdev:state" && last.disabledReason).toBe("正在提交");
    });

    test("iframe 发来的合法取值进草稿；别的来源发来的不理；不收的取值写警告并重发题表，页面回到草稿的样子", async () => {
        const shell = mountShell();
        shell.receive({type: "nbdev:ready"});
        shell.receive({type: "nbdev:draft", id: "pick", value: "b"}, {postMessage: () => undefined});
        expect(shell.draft.value.touched).toEqual({});
        shell.receive({type: "nbdev:draft", id: "pick", value: "b"});
        expect([shell.draft.value.values.pick, shell.draft.value.fromPage]).toEqual(["b", {pick: true}]);
        const before = states(shell.frameSent).length;
        const warn = console.warn;
        const warnings: unknown[][] = [];
        console.warn = (...args: unknown[]) => void warnings.push(args);
        try {
            shell.receive({type: "nbdev:draft", id: "done", value: "a"});
        } finally {
            console.warn = warn;
        }
        expect([shell.draft.value.values.done, warnings.length, states(shell.frameSent).length > before]).toEqual([undefined, 1, true]);
    });

    test("表单只读时页面发来的取值不收；reveal 发给页面；页面卸载后不再收消息", () => {
        const shell = mountShell({disabledReason: "只能对最新一版（v2）答复"});
        shell.receive({type: "nbdev:ready"});
        const warn = console.warn;
        console.warn = () => undefined;
        try {
            shell.receive({type: "nbdev:draft", id: "pick", value: "a"});
        } finally {
            console.warn = warn;
        }
        expect(shell.draft.value.touched).toEqual({});
        shell.bridge.reveal("pick");
        expect(shell.frameSent.at(-1)).toEqual({type: "nbdev:reveal", id: "pick"});
        shell.scope.stop();
        shell.disabledReason.value = null;
        shell.receive({type: "nbdev:draft", id: "pick", value: "a"});
        expect(shell.draft.value.touched).toEqual({});
    });

    test("t27 宿主能力：结构化标注增改删、Agent 标注 markId 去重更新、全屏子页标注同步与路径守卫", async () => {
        const commented = acceptPageComment({questions: SHEET, draft: emptyAnswerDraft(), disabledReason: null, id: "pick", text: "优先 A"});
        expect("draft" in commented && [commented.draft.comments.pick, commented.draft.commenting.pick]).toEqual(["优先 A", true]);
        expect("rejected" in acceptPageComment({questions: SHEET, draft: emptyAnswerDraft(), disabledReason: null, id: "done", text: "不收已答题"})).toBe(true);
        expect("rejected" in acceptPageComment({questions: SHEET, draft: emptyAnswerDraft(), disabledReason: "只读", id: "pick", text: "x"})).toBe(true);

        const added = acceptPageAnnotationAdd({
            draft: emptyAnswerDraft(),
            canAnnotate: true,
            annotation: {target: {selector: "#hdr", tag: "header", excerpt: "页头"}, note: "略高"},
        });
        expect("draft" in added).toBe(true);
        if ("draft" in added) {
            const updated = acceptPageAnnotationUpdate({draft: added.draft, canAnnotate: true, id: added.annotation.id, note: "压到 44px"});
            expect("draft" in updated && updated.draft.annotations[0]?.note).toBe("压到 44px");
            const removed = acceptPageAnnotationRemove({draft: "draft" in updated ? updated.draft : added.draft, canAnnotate: true, id: added.annotation.id});
            expect("draft" in removed && removed.draft.annotations).toEqual([]);
        }
        expect("rejected" in acceptPageAnnotationAdd({draft: emptyAnswerDraft(), canAnnotate: false, annotation: {target: {selector: "#hdr", excerpt: "页头"}, note: "x"}})).toBe(true);

        // 对同一处 Agent 标注回复两次时就地更新，不重复堆两条。
        const m1 = acceptPageAnnotationAdd({
            draft: emptyAnswerDraft(),
            canAnnotate: true,
            annotation: {target: {selector: "img", tag: "img", excerpt: "红框", box: {x: 10, y: 10, w: 20, h: 20}, mark: "红7", markId: "chat.marks.json#7"}, note: "不改"},
        });
        expect("draft" in m1).toBe(true);
        const m2 = acceptPageAnnotationAdd({
            draft: "draft" in m1 ? m1.draft : emptyAnswerDraft(),
            canAnnotate: true,
            annotation: {target: {selector: "img", tag: "img", excerpt: "红框", box: {x: 10, y: 10, w: 20, h: 20}, mark: "红7", markId: "chat.marks.json#7"}, note: "改成浅灰"},
        });
        expect("draft" in m2 && [m2.draft.annotations.length, m2.draft.annotations[0]?.note]).toEqual([1, "改成浅灰"]);

        const pageUrl = "http://127.0.0.1:4491/a/p/main/.agents/works/w00022/tasks/t27/artifacts/review/index.html";
        expect(resolveArtifactSubpageUrl(pageUrl, "r2/demo.html")).toBe("http://127.0.0.1:4491/a/p/main/.agents/works/w00022/tasks/t27/artifacts/review/r2/demo.html");
        expect(resolveArtifactSubpageUrl(pageUrl, "../other/index.html")).toBeNull();
        expect(resolveArtifactSubpageUrl(pageUrl, "https://example.com/a.html")).toBeNull();

        // 完整 useArtifactBridge 集成：0 题产物（questions: null）+ 主页面与全屏子页双向标注同步。
        const frameSent: ShellMessage[] = [];
        const subSent: ShellMessage[] = [];
        const frame = {postMessage: (message: ShellMessage) => void frameSent.push(message)} as unknown as Window;
        const subWin = {postMessage: (message: ShellMessage) => void subSent.push(message)} as unknown as Window;
        const subpage = ref<{window: Window; page: string} | null>(null);
        const draft = ref<AnswerDraft>(emptyAnswerDraft());
        const annotateMode = ref(false);
        const theme = ref<"light" | "dark">("light");
        const missingReports: Array<{page: string | null; ids: string[]}> = [];
        const opened: Array<{path: string; title: string | null}> = [];
        const scope = effectScope();
        scopes.push(scope);
        const bridge = scope.run(() =>
            useArtifactBridge({
                frame: () => frame,
                subpageFrame: () => subpage.value,
                questions: () => null,
                draft,
                disabledReason: () => null,
                canAnnotate: () => true,
                annotateMode,
                context: (): BridgeContext => ({theme: theme.value, workId: "w00022", taskId: "t27", artifactId: "gap-board", version: 1, devUrls: []}),
                onOpenFullscreen: (target) => opened.push(target),
                onMissingChange: (page, ids) => missingReports.push({page, ids}),
            }),
        )!;
        const receive = (data: PageMessage, source: unknown = frame) => window.dispatchEvent(Object.assign(new Event("message"), {data, source}));
        receive({type: "nbdev:ready"});
        expect(frameSent.some((msg) => msg.type === "nbdev:context" && msg.context.theme === "light")).toBe(true);
        theme.value = "dark";
        await nextTick();
        expect(frameSent.at(-1)).toMatchObject({type: "nbdev:context", context: {theme: "dark"}});

        // 主页面 0 题时照常收标注。
        receive({type: "nbdev:annotation-add", annotation: {target: {selector: "main", tag: "main", excerpt: "主区域"}, note: "对齐左缘"}});
        expect(draft.value.annotations.length).toBe(1);
        expect(draft.value.annotations[0]?.note).toBe("对齐左缘");

        // 全屏子页打开后自动下发 subpage、context 与只属于它的标注，新增标注自动标上子页路径。
        receive({type: "nbdev:stage-fullscreen", path: "r2/demo.html", title: "全屏原型"});
        expect(opened).toEqual([{path: "r2/demo.html", title: "全屏原型"}]);
        subpage.value = {window: subWin, page: "r2/demo.html"};
        await nextTick();
        receive({type: "nbdev:ready"}, subWin);
        expect(subSent[0]).toEqual({type: "nbdev:subpage", page: "r2/demo.html"});
        receive({type: "nbdev:annotation-add", annotation: {target: {selector: "#btn", tag: "button", excerpt: "确认"}, note: "子页按钮"}}, subWin);
        expect(draft.value.annotations[1]?.target.page).toBe("r2/demo.html");

        receive({type: "nbdev:annotation-status", page: null, missingIds: ["ann-missing"]}, subWin);
        expect(missingReports.at(-1)).toEqual({page: "r2/demo.html", ids: ["ann-missing"]});

        bridge.setAnnotateMode(true, {focus: true});
        expect(subSent.at(-1)).toEqual({type: "nbdev:annotate-mode", active: true, focus: true});
        receive({type: "nbdev:annotate-exit"}, subWin);
        expect(annotateMode.value).toBe(false);
    });

    test("t30 Phase 1：sanitizeLabFullscreenUrl 纵深校验、syncLabFullscreenTheme 与 useArtifactBridge 透传", () => {
        expect(sanitizeLabFullscreenUrl("http://127.0.0.1:4217/lab?embed=1&c=SettingsFieldRow")).toBe("http://127.0.0.1:4217/lab?embed=1&c=SettingsFieldRow");
        expect(sanitizeLabFullscreenUrl("http://localhost:5173/lab?c=Button")).toBe("http://localhost:5173/lab?c=Button");
        expect(sanitizeLabFullscreenUrl("https://evil.example/lab?c=Button")).toBeNull();
        expect(sanitizeLabFullscreenUrl("http://127.0.0.1:4217/settings")).toBeNull();
        expect(sanitizeLabFullscreenUrl("javascript:alert(1)")).toBeNull();
        // P2-5 纵深防御：拒绝凭据段、缺失端口与面板自身端口
        expect(sanitizeLabFullscreenUrl("http://user:pass@127.0.0.1:4217/lab?c=Button")).toBeNull();
        expect(sanitizeLabFullscreenUrl("http://127.0.0.1/lab?c=Button")).toBeNull();
        expect(sanitizeLabFullscreenUrl("http://127.0.0.1:4400/lab?c=Button", {disallowedPorts: ["4400"]})).toBeNull();

        // P1-1 全屏 Lab 明暗同步：仅 kind === "lab" 且 followTheme === true 时下发 nb-lab:set-state
        const labMessages: unknown[] = [];
        const fakeLabFullscreenWin = {postMessage: (msg: unknown) => void labMessages.push(msg)} as unknown as Window;
        expect(syncLabFullscreenTheme(fakeLabFullscreenWin, {url: "http://127.0.0.1:4217/lab?embed=1&embedId=lab-emb-abc-1", kind: "lab", followTheme: true}, "dark")).toBe(true);
        expect(syncLabFullscreenTheme(fakeLabFullscreenWin, {url: "http://127.0.0.1:4217/lab?embed=1&embedId=lab-emb-abc-1", kind: "lab", followTheme: false}, "light")).toBe(false);
        expect(syncLabFullscreenTheme(fakeLabFullscreenWin, {url: "http://127.0.0.1:4401/a/p/main/demo.html", kind: "subpage", followTheme: true}, "dark")).toBe(false);
        expect(labMessages).toEqual([{type: "nb-lab:set-state", embedId: "lab-emb-abc-1", cw: "dark"}]);

        const frameSent: ShellMessage[] = [];
        const frame = {postMessage: (message: ShellMessage) => void frameSent.push(message)} as unknown as Window;
        const ensureCalls: Array<{requestId: string; checkout: string | null; forceLowMem: boolean; retry: boolean}> = [];
        const fullscreenCalls: Array<{url: string; title: string | null; openExternalUrl: string | null; followTheme: boolean}> = [];
        const scope = effectScope();
        scopes.push(scope);
        scope.run(() =>
            useArtifactBridge({
                frame: () => frame,
                questions: () => null,
                draft: ref<AnswerDraft>(emptyAnswerDraft()),
                disabledReason: () => null,
                onLabEnsure: (payload) => {
                    ensureCalls.push({requestId: payload.requestId, checkout: payload.checkout, forceLowMem: payload.forceLowMem, retry: payload.retry});
                    payload.reply({requestId: payload.requestId, checkout: payload.checkout, status: "ready", checkoutKey: "main", baseUrl: "http://127.0.0.1:4217"});
                },
                onLabFullscreen: (payload) => fullscreenCalls.push(payload),
            }),
        );
        const receive = (data: PageMessage) => window.dispatchEvent(Object.assign(new Event("message"), {data, source: frame}));
        receive({type: "nbdev:lab-ensure", requestId: "req-1", checkout: "wt-a", forceLowMem: true});
        expect(ensureCalls).toEqual([{requestId: "req-1", checkout: "wt-a", forceLowMem: true, retry: false}]);
        expect(frameSent.at(-1)).toEqual({type: "nbdev:lab-status", requestId: "req-1", checkout: "wt-a", status: "ready", checkoutKey: "main", baseUrl: "http://127.0.0.1:4217"});

        receive({type: "nbdev:lab-fullscreen", url: "http://127.0.0.1:4217/lab?embed=1&c=Button", title: "Button", openExternalUrl: "http://127.0.0.1:4217/lab?c=Button", followTheme: true});
        receive({type: "nbdev:lab-fullscreen", url: "https://evil.example/lab?c=Button", title: "Bad"});
        expect(fullscreenCalls).toEqual([{url: "http://127.0.0.1:4217/lab?embed=1&c=Button", title: "Button", openExternalUrl: "http://127.0.0.1:4217/lab?c=Button", followTheme: true}]);
    });

    test("t30 Phase 1：data-nbdev-lab 自动挂载、data-nbdev-no-select 防误选、mem_low 覆盖、亮暗同步、resize 与标注护罩", async () => {
        const html = `
            <section data-nbdev-question="card-pick" data-nbdev-type="single">
                <h2>选哪种样式</h2>
                <div id="opt-a" data-nbdev-option="a">
                    <h4>方案 A</h4>
                    <div id="lab-host" data-nbdev-lab="SettingsFieldRow" data-scene="modified" data-vp="480x240" data-cw="auto"></div>
                </div>
                <div id="opt-b" data-nbdev-option="b"><h4>方案 B</h4></div>
            </section>
        `;
        const {send, sent, drafts, page} = mount({html});
        send(state([question("card-pick", "single", {options: [{value: "a", label: "方案 A"}, {value: "b", label: "方案 B"}]})]));

        const host = page.document.querySelector<HTMLElement>("#lab-host")!;
        await until(() => host.hasAttribute("data-nbdev-no-select"), Boolean, 1_000, "data-nbdev-lab 自动挂载");
        expect(host.hasAttribute("data-nbdev-no-select")).toBe(true);

        // 1. 应主动发出带随机 scopeId 的 nbdev:lab-ensure；点击画布内元素不误触发外层选项选中。
        const ensureMsg = sent.find((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure");
        expect(ensureMsg).toBeDefined();
        expect(ensureMsg!.requestId).toMatch(/^lab-req-[a-z0-9]+-1$/u);
        host.click();
        expect(drafts()).toEqual([]);

        // P1-2 回归：尚未挂载 iframe 时，同页伪造 nb-lab:ready 不能绕过来源校验写入场景下拉。
        const guessedEmbedId = ensureMsg!.requestId.replace("lab-req-", "lab-emb-");
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:ready", embedId: guessedEmbedId, component: "SettingsFieldRow", scene: "spoofed", scenes: [{id: "spoofed", label: "伪造"}, {id: "b", label: "B"}], displayMode: "tight", height: 240},
            source: page as unknown as Window,
        }));
        expect(host.getAttribute("data-scene")).toBe("modified");

        // P2-4 回归：样式表不含非法 font 简写，暗色宿主补 color-scheme: dark。
        const labStyleText = page.document.querySelector("style[data-nbdev-lab-style]")?.textContent ?? "";
        expect(labStyleText).not.toContain("font: 500 12.5px/1 inherit");
        expect(labStyleText).toContain("color-scheme: dark;");

        // 2. 收到 mem_low 显示可手动覆盖卡片，点“仍要启动”重新发送 forceLowMem: true。
        send({type: "nbdev:lab-status", requestId: ensureMsg!.requestId, checkout: null, status: "mem_low", checkoutKey: "main", baseUrl: null, availableMiB: 1024, message: "可用内存不足"});
        const forceBtn = host.querySelector<HTMLButtonElement>("button.nbdev-lab-action-btn--primary")!;
        expect(forceBtn.textContent).toContain("仍要启动");
        forceBtn.click();
        const retryMsg = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure").at(-1)!;
        expect(retryMsg.forceLowMem).toBe(true);

        // 3. 收到 ready 挂载真实 iframe，并把亮暗切换转发为 nb-lab:set-state；收到子帧 nb-lab:resize 增高容器。
        send({type: "nbdev:lab-status", requestId: retryMsg.requestId, checkout: null, status: "ready", checkoutKey: "main", baseUrl: "http://127.0.0.1:4217"});
        const iframe = host.querySelector<HTMLIFrameElement>("iframe.nbdev-lab-iframe")!;
        expect(iframe).not.toBeNull();
        expect(iframe.src).toContain("http://127.0.0.1:4217/lab?");
        expect(iframe.src).toContain("embed=1");
        expect(iframe.src).toContain("c=SettingsFieldRow");
        expect(iframe.src).toContain("s=modified");
        const embedId = new URL(iframe.src).searchParams.get("embedId")!;

        const childMessages: unknown[] = [];
        const fakeLabWin = {postMessage: (msg: unknown) => void childMessages.push(msg)};
        Object.defineProperty(iframe, "contentWindow", {configurable: true, get: () => fakeLabWin});

        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:ready", embedId, component: "SettingsFieldRow", scene: "modified", scenes: [{id: "modified", label: "已修改"}, {id: "error", label: "错误"}], displayMode: "tight", height: 240},
            source: fakeLabWin as unknown as Window,
        }));
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:resize", embedId, contentHeight: 240, hasOpenOverlay: true, requiredHeight: 560},
            source: fakeLabWin as unknown as Window,
        }));
        expect(iframe.style.height).toBe("560px");
        // P1-3 双端封顶回归：异常超大高度封顶在 2400px，不无限撑高。
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:resize", embedId, contentHeight: 240, hasOpenOverlay: true, requiredHeight: 99999},
            source: fakeLabWin as unknown as Window,
        }));
        expect(iframe.style.height).toBe("2400px");

        // P1-2 多文档防撞号回归：第二个独立页面生成的 requestId 与第一页不同。
        const secondPage = mount({html: '<div data-nbdev-lab="SettingsFieldRow" data-scene="modified"></div>'});
        await until(() => secondPage.sent.some((m) => m.type === "nbdev:lab-ensure"), Boolean, 1_000, "第二个文档发出 lab-ensure");
        const secondEnsure = secondPage.sent.find((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure")!;
        expect(secondEnsure.requestId).not.toBe(ensureMsg!.requestId);

        send({type: "nbdev:context", context: {theme: "dark", workId: "w00022", taskId: "t30", artifactId: "review", version: 1, devUrls: []}});
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:set-state", embedId, cw: "dark"});

        // 4. 开启标注模式激活 .nbdev-lab-annotate-shield；在护罩上拖拽/点选锚定到 [data-nbdev-lab] 容器。
        const shield = host.querySelector<HTMLElement>(".nbdev-lab-annotate-shield")!;
        expect(shield.getAttribute("data-active")).toBe("false");
        send({type: "nbdev:annotate-mode", active: true});
        expect(shield.getAttribute("data-active")).toBe("true");
        mockRect(host, {left: 40, top: 80, width: 480, height: 300});
        mockRect(shield, {left: 40, top: 80, width: 480, height: 300});
        const dragTarget = anchorFromDragRect({left: 88, top: 110, width: 96, height: 60}, page.document);
        expect(dragTarget).toEqual({
            selector: "#lab-host",
            tag: "div",
            excerpt: "Lab: SettingsFieldRow (modified)",
            box: {x: 10, y: 10, w: 20, h: 20},
        });

        // 5. Phase 2 标注态子组件精确拾取：悬停转发 nb-lab:probe，收到 nb-lab:probe-result 后单击生成高可读子组件标注锚点。
        mockRect(iframe, {left: 40, top: 80, width: 480, height: 300});
        page.document.elementsFromPoint = () => [shield, host, page.document.body];
        const moveEv = new page.MouseEvent("pointermove", {bubbles: true, clientX: 120, clientY: 160});
        page.document.dispatchEvent(moveEv);
        await until(() => childMessages.some((m) => (m as {type?: string})?.type === "nb-lab:probe"), Boolean, 1_000, "发送 nb-lab:probe");
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:probe", embedId, x: 80, y: 80});

        page.dispatchEvent(new page.MessageEvent("message", {
            data: {
                type: "nb-lab:probe-result",
                embedId,
                node: {
                    componentName: "NbButton",
                    selector: "[data-lab-subject] > button",
                    tag: "button",
                    text: "连接服务",
                    rect: {left: 48, top: 60, width: 96, height: 30},
                },
            },
            source: fakeLabWin as unknown as Window,
        }));

        page.document.dispatchEvent(new page.MouseEvent("pointerdown", {bubbles: true, button: 0, clientX: 120, clientY: 160}));
        page.document.dispatchEvent(new page.MouseEvent("pointerup", {bubbles: true, button: 0, clientX: 120, clientY: 160}));
        const overlayHost = page.document.querySelector("[data-nbdev-overlay-host]")!;
        const popExcerpt = overlayHost.shadowRoot!.querySelector<HTMLElement>(".pop-excerpt")!;
        expect(popExcerpt.textContent).toBe('Lab: SettingsFieldRow#modified › NbButton ("连接服务")');
        const textarea = overlayHost.shadowRoot!.querySelector<HTMLTextAreaElement>(".pop-textarea")!;
        textarea.value = "这个按钮对齐偏右 2px";
        textarea.dispatchEvent(new page.Event("input", {bubbles: true}));
        overlayHost.shadowRoot!.querySelector<HTMLFormElement>("form.popover")!.dispatchEvent(new page.Event("submit", {bubbles: true, cancelable: true}));
        const addedAnn = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:annotation-add"}> => m.type === "nbdev:annotation-add").at(-1)!;
        expect(addedAnn.annotation).toEqual({
            note: "这个按钮对齐偏右 2px",
            target: {
                selector: "#lab-host",
                tag: "button",
                excerpt: 'Lab: SettingsFieldRow#modified › NbButton ("连接服务")',
                box: {x: 10, y: 20, w: 20, h: 10},
                page: null,
            },
        });

        // 6. P1-1 回归：越界矩形、NaN/负宽高、非字符串字段与退出/清探针后的迟到回包。
        const probeAndClick = async (node: unknown) => {
            const beforeCount = childMessages.filter((m) => (m as {type?: string})?.type === "nb-lab:probe").length;
            page.document.dispatchEvent(new page.MouseEvent("pointermove", {bubbles: true, clientX: 120, clientY: 160}));
            await until(
                () => childMessages.filter((m) => (m as {type?: string})?.type === "nb-lab:probe").length > beforeCount,
                Boolean,
                1_000,
                "等待下一次 nb-lab:probe",
            );
            page.dispatchEvent(new page.MessageEvent("message", {
                data: {type: "nb-lab:probe-result", embedId, node},
                source: fakeLabWin as unknown as Window,
            }));
            page.document.dispatchEvent(new page.MouseEvent("pointerdown", {bubbles: true, button: 0, clientX: 120, clientY: 160}));
            page.document.dispatchEvent(new page.MouseEvent("pointerup", {bubbles: true, button: 0, clientX: 120, clientY: 160}));
            const excerpt = popExcerpt.textContent;
            // 按 Esc 关闭输入框，准备下一项断言
            page.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Escape", cancelable: true}));
            return excerpt;
        };

        // 6a. 右下越界与左上负越界矩形均回退整画布标注，不绘 4x4 幽灵框。
        expect(await probeAndClick({componentName: "OffscreenRight", tag: "button", text: "越界", rect: {left: 800, top: 800, width: 100, height: 50}}))
            .toBe("Lab: SettingsFieldRow (modified)");
        expect(await probeAndClick({componentName: "OffscreenLeft", tag: "button", text: "负越界", rect: {left: -200, top: -100, width: 50, height: 40}}))
            .toBe("Lab: SettingsFieldRow (modified)");

        // 6b. NaN / 负宽高被拒并回退整画布。
        expect(await probeAndClick({componentName: "BadRectNaN", tag: "button", rect: {left: Number.NaN, top: 10, width: 40, height: 20}}))
            .toBe("Lab: SettingsFieldRow (modified)");
        expect(await probeAndClick({componentName: "BadRectNeg", tag: "button", rect: {left: 10, top: 10, width: -20, height: 20}}))
            .toBe("Lab: SettingsFieldRow (modified)");

        // 6c. 异常非字符串 text / componentName 不抛 TypeError。
        expect(await probeAndClick({componentName: 42, hostComponentName: "SafeHost", tag: "button", text: {bad: true}, rect: {left: 48, top: 60, width: 96, height: 30}}))
            .toBe("Lab: SettingsFieldRow#modified › SafeHost");

        // 6d. 退出标注后迟到的 nb-lab:probe-result 被丢弃；重新进入标注直接单击不命中过期子组件。
        send({type: "nbdev:annotate-mode", active: false});
        expect(shield.getAttribute("data-active")).toBe("false");
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {
                type: "nb-lab:probe-result",
                embedId,
                node: {componentName: "StaleBtn", selector: "button", tag: "button", text: "过期按钮", rect: {left: 20, top: 20, width: 80, height: 28}},
            },
            source: fakeLabWin as unknown as Window,
        }));
        send({type: "nbdev:annotate-mode", active: true});
        page.document.dispatchEvent(new page.MouseEvent("pointerdown", {bubbles: true, button: 0, clientX: 120, clientY: 160}));
        page.document.dispatchEvent(new page.MouseEvent("pointerup", {bubbles: true, button: 0, clientX: 120, clientY: 160}));
        expect(popExcerpt.textContent).toBe("Lab: SettingsFieldRow (modified)");
        page.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Escape", cancelable: true}));
        send({type: "nbdev:annotate-mode", active: false});

        // 7. P2-5 回归：只读态（canAnnotate: false）下收到 nbdev:annotate-mode 不激活护罩，不误拦截组件交互。
        send({
            type: "nbdev:state",
            questions: [question("card-pick", "single", {options: [{value: "a", label: "方案 A"}, {value: "b", label: "方案 B"}]})],
            disabledReason: "历史版本只读",
            canAnnotate: false,
        });
        send({type: "nbdev:annotate-mode", active: true});
        expect(shield.getAttribute("data-active")).toBe("false");
    });

    test("t30 Phase 3：可调尺寸画布（预设档位 + 拖拽调宽调高 + 双击复原）与归档海报兜底（missing_checkout + 唤醒 main）", async () => {
        const html = `
            <div id="live-canvas" data-nbdev-lab="SettingsFieldRow" data-scene="modified" data-checkout="wt-live"></div>
            <div id="archived-formal" data-nbdev-lab="SettingsFieldRow" data-scene="modified" data-checkout="wt-merged" data-poster="_posters/formal.webp"></div>
            <div id="archived-draft" data-nbdev-lab="Draft_W76_T14_Picker" data-scene="r1-a" data-checkout="wt-draft-gone" data-poster="_posters/draft.webp"></div>
        `;
        const {send, sent, page} = mount({html});

        const liveHost = page.document.querySelector<HTMLElement>("#live-canvas")!;
        const formalHost = page.document.querySelector<HTMLElement>("#archived-formal")!;
        const draftHost = page.document.querySelector<HTMLElement>("#archived-draft")!;
        await until(() => sent.some((m) => m.type === "nbdev:lab-ensure"), Boolean, 1_000, "等待首个 lab-ensure");

        const firstEnsure = sent.find((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure")!;
        send({type: "nbdev:lab-status", requestId: firstEnsure.requestId, checkout: "wt-live", checkoutKey: "wt-live", status: "ready", baseUrl: "http://127.0.0.1:4217"});

        const iframe = liveHost.querySelector<HTMLIFrameElement>("iframe.nbdev-lab-iframe")!;
        const embedId = new URL(iframe.src).searchParams.get("embedId")!;
        const childMessages: unknown[] = [];
        const fakeLabWin = {postMessage: (msg: unknown) => void childMessages.push(msg)};
        Object.defineProperty(iframe, "contentWindow", {configurable: true, get: () => fakeLabWin});

        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:ready", embedId, component: "SettingsFieldRow", scene: "modified", scenes: [{id: "modified", label: "已修改"}], displayMode: "tight", height: 320},
            source: fakeLabWin as unknown as Window,
        }));

        // 1. 宽度预设：点击 700 档位居中限宽、更新 aria-pressed、显示复原按钮并同步 nb-lab:set-state
        const stageWrap = liveHost.querySelector<HTMLElement>(".nbdev-lab-stage-wrap")!;
        const canvasShell = liveHost.querySelector<HTMLElement>(".nbdev-lab-canvas-shell")!;
        const btn700 = liveHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-preset="700"]')!;
        const btn390 = liveHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-preset="390"]')!;
        const resetBtn = liveHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-reset="true"]')!;
        expect(resetBtn.hidden).toBe(true);

        btn700.click();
        expect(stageWrap.getAttribute("data-constrained")).toBe("true");
        expect(canvasShell.style.width).toBe("700px");
        expect(btn700.getAttribute("aria-pressed")).toBe("true");
        expect(resetBtn.hidden).toBe(false);
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:set-state", embedId, vp: "700x0"});

        btn390.click();
        expect(canvasShell.style.width).toBe("390px");
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:set-state", embedId, vp: "390x0"});

        // 2. 自由拖拽右下角把手（se）：拖动中对 iframe 置 pointer-events: none 并显示实时像素气泡，松手同步 vp
        mockRect(stageWrap, {left: 0, top: 0, width: 1200, height: 600});
        mockRect(canvasShell, {left: 405, top: 40, width: 390, height: 320});
        mockRect(iframe, {left: 405, top: 40, width: 390, height: 320});
        const handleSE = liveHost.querySelector<HTMLElement>('[data-nbdev-lab-resize="se"]')!;
        const bubble = liveHost.querySelector<HTMLElement>('[data-nbdev-lab-size-bubble="true"]')!;
        expect(handleSE.hidden).toBe(false);

        handleSE.dispatchEvent(new page.MouseEvent("mousedown", {bubbles: true, button: 0, clientX: 795, clientY: 360}));
        expect(canvasShell.getAttribute("data-resizing")).toBe("true");
        expect(iframe.style.pointerEvents).toBe("none");
        expect(bubble.hidden).toBe(false);

        page.dispatchEvent(new page.MouseEvent("mousemove", {bubbles: true, clientX: 900, clientY: 460}));
        // 宽：390 + (900 - 795) * 2 = 600；高：320 + (460 - 360) = 420
        expect(canvasShell.style.width).toBe("600px");
        expect(iframe.style.height).toBe("420px");
        expect(bubble.textContent).toBe("600 × 420 px");

        page.dispatchEvent(new page.MouseEvent("mouseup", {bubbles: true}));
        expect(canvasShell.hasAttribute("data-resizing")).toBe(false);
        expect(iframe.style.pointerEvents).toBe("");
        expect(bubble.hidden).toBe(true);
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:set-state", embedId, vp: "600x420"});

        // 双击把手复原至自适应尺寸
        handleSE.dispatchEvent(new page.MouseEvent("dblclick", {bubbles: true}));
        expect(stageWrap.getAttribute("data-constrained")).toBe("false");
        expect(canvasShell.style.width).toBe("100%");
        expect(iframe.style.height).toBe("320px");
        expect(resetBtn.hidden).toBe(true);
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:set-state", embedId, vp: "free"});

        // 3. 归档海报回退：热身后后两个节点发出 lab-ensure，返回 missing_checkout 后展示归档海报
        await until(() => sent.filter((m) => m.type === "nbdev:lab-ensure").length >= 3, Boolean, 1_000, "等待其余两个 lab-ensure");
        const ensures = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure");
        const formalReq = ensures.find((m) => m.checkout === "wt-merged")!;
        const draftReq = ensures.find((m) => m.checkout === "wt-draft-gone")!;

        send({type: "nbdev:lab-status", requestId: formalReq.requestId, checkout: "wt-merged", checkoutKey: "wt-merged", status: "missing_checkout", baseUrl: null});
        send({type: "nbdev:lab-status", requestId: draftReq.requestId, checkout: "wt-draft-gone", checkoutKey: "wt-draft-gone", status: "missing_checkout", baseUrl: null});

        // 正式组件归档海报：展示图片、温和角标与“在 main 唤醒现行真机组件”按钮
        const formalImg = formalHost.querySelector<HTMLImageElement>("img.nbdev-lab-poster-img")!;
        expect(formalImg).not.toBeNull();
        expect(formalImg.src).toContain("_posters/formal.webp");
        expect(formalHost.textContent).toContain("已归档快照 · 原分支已清理");
        const wakeBtn = formalHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-wake-main="true"]')!;
        expect(wakeBtn).not.toBeNull();
        wakeBtn.click();
        const wakeMsg = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure").at(-1)!;
        expect(wakeMsg.checkout).toBe("main");

        // 一次性草稿组件归档海报：展示海报与角标，不提供“在 main 唤醒现行真机组件”
        const draftImg = draftHost.querySelector<HTMLImageElement>("img.nbdev-lab-poster-img")!;
        expect(draftImg).not.toBeNull();
        expect(draftImg.src).toContain("_posters/draft.webp");
        expect(draftHost.querySelector('[data-nbdev-lab-wake-main="true"]')).toBeNull();
    });

    test("Item 206：页面内文字框粘贴图片先刷未防抖文字并附带光标选区；收到 nbdev:attach-inserted 后就地更新文本并落位光标", async () => {
        const {shell, page, send, block} = mount();
        const raw: Array<{message: PageMessage; transfer: unknown[]}> = [];
        shell.postMessage = ((message: PageMessage, _origin: string, transfer: unknown[] = []) => void raw.push({message, transfer})) as typeof shell.postMessage;
        send(state());

        const ta = block("note")!.querySelector<HTMLTextAreaElement>("textarea")!;
        ta.value = "前后两段";
        ta.dispatchEvent(new page.Event("input", {bubbles: true}));
        ta.focus();
        ta.setSelectionRange(2, 2);

        const png = new page.File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "in-page.png", {type: "image/png"});
        const paste = new page.Event("paste", {bubbles: true, cancelable: true});
        Object.defineProperty(paste, "clipboardData", {value: {files: [png], items: []}});
        ta.dispatchEvent(paste);

        const attached = await until(() => raw.filter((entry) => entry.message.type === "nbdev:attach"), (entries) => entries.length === 1, 1_000, "页内贴图消息");
        // 先刷出了还在防抖里的文字草稿，再发 attach 并附带 field 与 selectionStart/End。
        expect(raw.some((entry) => entry.message.type === "nbdev:draft" && entry.message.id === "note" && entry.message.value === "前后两段")).toBe(true);
        expect(attached[0]!.message).toMatchObject({
            type: "nbdev:attach",
            id: "note",
            field: "value",
            selectionStart: 2,
            selectionEnd: 2,
        });

        // 外壳插入 [图 1] 后回推 nbdev:attach-inserted，页面内输入框即使仍聚焦也会更新并把光标落到 [图 1] 后。
        send({type: "nbdev:attach-inserted", id: "note", field: "value", value: "前后 [图 1] 两段", caret: 8});
        expect(ta.value).toBe("前后 [图 1] 两段");
        expect(ta.selectionStart).toBe(8);
        expect(ta.selectionEnd).toBe(8);
    });

    test("宽横屏预设（1440 / 1280）、半栏等比缩放、全宽 1:1 展示、缩放态标注坐标换算与全屏不退化", async () => {
        // 1. 纯布局与坐标换算契约
        expect(CANVAS_WIDTH_PRESETS.map((item) => item.id)).toEqual(["auto", "1440", "1280", "1024", "700", "390"]);
        const fitHalf1280 = computeCanvasFitLayout({logicalWidth: 1280, logicalHeight: 760, containerInnerWidth: 730});
        expect(fitHalf1280.scaled).toBe(true);
        expect(fitHalf1280.scalePercent).toBe(57);
        expect(fitHalf1280.visualWidth).toBe(730);
        expect(fitHalf1280.visualHeight).toBe(433);
        expect(formatCanvasDimsLabel(1280, 760, fitHalf1280.scale)).toBe("1280×760 (57%)");

        const fitFull1440 = computeCanvasFitLayout({logicalWidth: 1440, logicalHeight: 820, containerInnerWidth: 1500});
        expect(fitFull1440).toEqual({
            scaled: false,
            scale: 1,
            scalePercent: 100,
            logicalWidth: 1440,
            logicalHeight: 820,
            visualWidth: 1440,
            visualHeight: 820,
        });
        expect(formatCanvasDimsLabel(1440, 820, 1)).toBe("1440×820");

        expect([classifyToolbarDensity(760), classifyToolbarDensity(580), classifyToolbarDensity(420)]).toEqual(["full", "compact", "tight"]);

        const scaledIframeRect = {left: 100, top: 50, width: 720, height: 410};
        const logicalPt = clientPointToIframeLogical(460, 255, scaledIframeRect, 0.5);
        expect(logicalPt).toEqual({x: 720, y: 410});
        expect(clientPointToIframeLogical(50, 100, scaledIframeRect, 0.5)).toBeNull();
        expect(iframeLogicalRectToClientRect({left: 200, top: 100, width: 160, height: 60}, scaledIframeRect, 0.5)).toEqual({
            left: 200,
            top: 100,
            width: 80,
            height: 30,
        });

        // 2. 真实打包桥接脚本端到端验证：半栏 760px 大画布（data-height="820"）与 data-width 兼容
        const html = `
            <div id="half-col" data-nbdev-lab="WorkbenchPage" data-scene="default" data-height="820"></div>
            <div id="preset-width" data-nbdev-lab="SettingsFieldRow" data-scene="modified" data-width="1280"></div>
        `;
        const {send, sent, page} = mount({html});
        const halfHost = page.document.querySelector<HTMLElement>("#half-col")!;
        const presetWidthHost = page.document.querySelector<HTMLElement>("#preset-width")!;
        await until(() => sent.some((m) => m.type === "nbdev:lab-ensure"), Boolean, 1_000, "等待首个 lab-ensure");

        const firstEnsure = sent.find((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure")!;
        send({type: "nbdev:lab-status", requestId: firstEnsure.requestId, checkout: null, checkoutKey: "main", status: "ready", baseUrl: "http://127.0.0.1:4217"});

        const stageWrap = halfHost.querySelector<HTMLElement>(".nbdev-lab-stage-wrap")!;
        const canvasShell = halfHost.querySelector<HTMLElement>(".nbdev-lab-canvas-shell")!;
        const bodyWrap = halfHost.querySelector<HTMLElement>(".nbdev-lab-body")!;
        const iframe = halfHost.querySelector<HTMLIFrameElement>("iframe.nbdev-lab-iframe")!;
        const shield = halfHost.querySelector<HTMLElement>(".nbdev-lab-annotate-shield")!;
        const dimsLabel = halfHost.querySelector<HTMLElement>('[data-nbdev-lab-dims="true"]')!;
        const embedId = new URL(iframe.src).searchParams.get("embedId")!;

        const childMessages: unknown[] = [];
        const fakeLabWin = {postMessage: (msg: unknown) => void childMessages.push(msg)};
        Object.defineProperty(iframe, "contentWindow", {configurable: true, get: () => fakeLabWin});

        // 工具栏完整提供 6 档预设
        const presetIds = [...halfHost.querySelectorAll<HTMLButtonElement>("[data-nbdev-lab-preset]")].map((b) => b.getAttribute("data-nbdev-lab-preset"));
        expect(presetIds).toEqual(["auto", "1440", "1280", "1024", "700", "390"]);

        // 模拟半栏 760px 宽（可用内宽 730px）
        mockRect(stageWrap, {left: 0, top: 0, width: 760, height: 820});
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:ready", embedId, component: "WorkbenchPage", scene: "default", scenes: [{id: "default", label: "默认"}, {id: "wide", label: "宽栏"}], displayMode: "fill", height: 820},
            source: fakeLabWin as unknown as Window,
        }));

        // 2a. 半栏点击 1280：按 1280×760 等比缩放适配进 730px 内宽，去掉底部多余 minHeight 留白
        const btn1280 = halfHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-preset="1280"]')!;
        btn1280.click();
        expect(stageWrap.getAttribute("data-constrained")).toBe("true");
        expect(stageWrap.getAttribute("data-scaled")).toBe("true");
        expect(stageWrap.style.minHeight).toBe("");
        expect(canvasShell.style.width).toBe("730px");
        expect(bodyWrap.style.width).toBe("730px");
        expect(bodyWrap.style.height).toBe("433px");
        expect(iframe.style.width).toBe("1280px");
        expect(iframe.style.height).toBe("760px");
        expect(iframe.style.transform).toContain("scale(");
        expect(dimsLabel.textContent).toBe("1280×760 (57%)");
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:set-state", embedId, vp: "1280x760"});

        // 2b. 半栏点击 1440：按 1440×820 等比缩放（51%）
        const btn1440 = halfHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-preset="1440"]')!;
        btn1440.click();
        expect(iframe.style.width).toBe("1440px");
        expect(iframe.style.height).toBe("820px");
        expect(bodyWrap.style.width).toBe("730px");
        expect(bodyWrap.style.height).toBe("416px");
        expect(dimsLabel.textContent).toBe("1440×820 (51%)");
        expect(childMessages.at(-1)).toEqual({type: "nb-lab:set-state", embedId, vp: "1440x820"});

        // 2c. 缩放态标注精确坐标换算（发送逻辑坐标给子帧，再把子帧逻辑框缩回视觉视口坐标）
        send({type: "nbdev:state", questions: [], disabledReason: null, canAnnotate: true, annotations: []});
        send({type: "nbdev:annotate-mode", active: true});
        const scale1440 = 730 / 1440;
        mockRect(halfHost, {left: 0, top: 0, width: 760, height: 480});
        mockRect(shield, {left: 0, top: 0, width: 760, height: 480});
        mockRect(iframe, {left: 15, top: 42, width: 730, height: 416});
        page.document.elementsFromPoint = () => [shield, halfHost, page.document.body];

        // 视觉点 (15 + 365, 42 + 208) 对应逻辑点 (720, ~410.3)
        page.document.dispatchEvent(new page.MouseEvent("pointermove", {bubbles: true, clientX: 380, clientY: 250}));
        await until(() => childMessages.some((m) => (m as {type?: string})?.type === "nb-lab:probe"), Boolean, 1_000, "等待缩放态 nb-lab:probe");
        const probeMsg = childMessages.at(-1) as {type: string; embedId: string; x: number; y: number};
        expect(probeMsg.type).toBe("nb-lab:probe");
        expect(probeMsg.x).toBeCloseTo(365 / scale1440, 1);
        expect(probeMsg.y).toBeCloseTo(208 / scale1440, 1);

        page.dispatchEvent(new page.MessageEvent("message", {
            data: {
                type: "nb-lab:probe-result",
                embedId,
                node: {
                    componentName: "EditorHeader",
                    selector: "header",
                    tag: "header",
                    text: "第一章",
                    rect: {left: 144, top: 82, width: 288, height: 82},
                },
            },
            source: fakeLabWin as unknown as Window,
        }));
        page.document.dispatchEvent(new page.MouseEvent("pointerdown", {bubbles: true, button: 0, clientX: 380, clientY: 250}));
        page.document.dispatchEvent(new page.MouseEvent("pointerup", {bubbles: true, button: 0, clientX: 380, clientY: 250}));
        // 真实浏览器中 pointerup 后紧跟一次 click（由标注层消费），补发以匹配真实指针序列
        page.document.dispatchEvent(new page.MouseEvent("click", {bubbles: true, button: 0, clientX: 380, clientY: 250}));
        const overlayHost = page.document.querySelector("[data-nbdev-overlay-host]")!;
        const ta = overlayHost.shadowRoot!.querySelector<HTMLTextAreaElement>(".pop-textarea")!;
        ta.value = "缩放态标头命中准确";
        ta.dispatchEvent(new page.Event("input", {bubbles: true}));
        overlayHost.shadowRoot!.querySelector<HTMLFormElement>("form.popover")!.dispatchEvent(new page.Event("submit", {bubbles: true, cancelable: true}));
        const scaledAnn = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:annotation-add"}> => m.type === "nbdev:annotation-add").at(-1)!;
        // 逻辑 rect {144, 82, 288, 82} 经 scale1440 映射回视觉 rect：left=15+73=88, top=42+41.57=83.57, w=146, h=41.57
        // 相对 halfHost (760×480)：x≈11.58%, y≈17.41%, w≈19.21%, h≈8.66%
        expect(scaledAnn.annotation.target.excerpt).toBe('Lab: WorkbenchPage#default › EditorHeader ("第一章")');
        expect(scaledAnn.annotation.target.box?.x).toBeCloseTo(11.58, 1);
        expect(scaledAnn.annotation.target.box?.w).toBeCloseTo(19.21, 1);
        send({type: "nbdev:annotate-mode", active: false});

        // 2d. 宽横屏态点「全屏」带入 1440x0；切到 390 窄屏后再点「全屏」不带窄 vp（退回满宽 free）
        const fsBtn = [...halfHost.querySelectorAll<HTMLButtonElement>(".nbdev-lab-ctrl-btn")].find((b) => b.textContent === "全屏")!;
        fsBtn.click();
        const fsWide = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lab-fullscreen"}> => m.type === "nbdev:lab-fullscreen").at(-1)!;
        expect(new URL(fsWide.url).searchParams.get("vp")).toBe("1440x0");

        halfHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-preset="390"]')!.click();
        fsBtn.click();
        const fsNarrow = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lab-fullscreen"}> => m.type === "nbdev:lab-fullscreen").at(-1)!;
        expect(new URL(fsNarrow.url).searchParams.get("vp")).toBeNull();

        // 2e. 全宽容器（1600px）点 1440：1:1 无缩放展示
        mockRect(stageWrap, {left: 0, top: 0, width: 1600, height: 900});
        btn1440.click();
        expect(stageWrap.getAttribute("data-scaled")).toBe("false");
        expect(canvasShell.style.width).toBe("1440px");
        expect(iframe.style.width).toBe("100%");
        expect(iframe.style.transform).toBe("");
        expect(dimsLabel.textContent).toBe("1440×820");

        // 2f. 第二个元素验证 data-width="1280" 初始激活与小高度 tight 组件点 1440 不被强行拉高到 820px
        await until(() => sent.filter((m) => m.type === "nbdev:lab-ensure").length >= 2, Boolean, 1_000, "等待第二个 lab-ensure");
        const secondEnsure = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure").at(-1)!;
        send({type: "nbdev:lab-status", requestId: secondEnsure.requestId, checkout: null, checkoutKey: "main", status: "ready", baseUrl: "http://127.0.0.1:4217"});
        const tightIframe = presetWidthHost.querySelector<HTMLIFrameElement>("iframe.nbdev-lab-iframe")!;
        const tightEmbedId = new URL(tightIframe.src).searchParams.get("embedId")!;
        const tightChildMsgs: unknown[] = [];
        const fakeTightWin = {postMessage: (msg: unknown) => void tightChildMsgs.push(msg)};
        Object.defineProperty(tightIframe, "contentWindow", {configurable: true, get: () => fakeTightWin});
        expect(presetWidthHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-preset="1280"]')?.getAttribute("aria-pressed")).toBe("true");
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:ready", embedId: tightEmbedId, component: "SettingsFieldRow", scene: "modified", scenes: [{id: "modified", label: "已修改"}], displayMode: "tight", height: 240},
            source: fakeTightWin as unknown as Window,
        }));
        presetWidthHost.querySelector<HTMLButtonElement>('[data-nbdev-lab-preset="1440"]')!.click();
        expect(tightIframe.style.height).toBe("240px");
        expect(tightChildMsgs.at(-1)).toEqual({type: "nb-lab:set-state", embedId: tightEmbedId, vp: "1440x0"});
    });

    test("组件引用小芯片（@[名称](ref:...) 与 data-nbdev-ref）：悬停/聚焦实时跨帧聚光、作用域与页签切换、锁定与 Escape 解锁、未就绪容错及 embed 脚手架", async () => {
        const protoHtml = `<!doctype html><html><body>
            <div id="proto-scroller" style="height:120px;overflow-y:auto;">
                <div style="height:260px"></div>
                <button id="proto-target" data-proto-btn="1">原型目标按钮</button>
            </div>
        </body></html>`;
        const fakeFetch = (async () => ({
            ok: true,
            status: 200,
            text: async () => protoHtml,
        })) as unknown as typeof fetch;

        const html = `
            <section data-nbdev-question="q1" data-nbdev-type="single" data-nbdev-layout="ribbon" data-nbdev-options="ok:通过|fix:返修">
                <h2>整体工作台核验</h2>
                <p data-nbdev-desc>
                    题条内芯片：@[本章剧情分屏钮](ref:[data-title-action="nbook.plot.title.cheat"])
                    以及不转换代码 <code>@[字面代码](ref:.literal)</code>。
                </p>
                <div class="prose-note">
                    正文芯片：<button type="button" id="chip-aux" data-nbdev-ref="WorkbenchSurface::[data-workbench-aux-header]">自适应右栏第一层</button>
                    跨签芯片：<span id="chip-wf" data-nbdev-ref="WorkflowRunsView::[data-workflow-runs]|tab=wf-panel">工作流列表</span>
                    原型芯片：@[原型按钮](ref:r2/proto.html::[data-proto-btn="1"])
                    非法芯片：<span id="chip-bad" data-nbdev-ref="[unclosed">坏选择器</span>
                </div>
            </section>
            <div class="tabs">
                <button type="button" class="btn on" data-tab="main">1 主工作台</button>
                <button type="button" class="btn" data-tab="wf-panel">2 工作流底栏</button>
            </div>
            <div id="pane-main">
                <div id="lab-wb" data-nbdev-lab="WorkbenchSurface" data-scene="default"></div>
                <div id="embed-proto" data-nbdev-embed="r2/proto.html" data-height="240"></div>
            </div>
            <div id="pane-wf" style="visibility:hidden;opacity:0;pointer-events:none;">
                <div id="lab-wf" data-nbdev-lab="WorkflowRunsView" data-scene="list"></div>
            </div>
            <dialog id="board-dialog">弹层详情</dialog>
        `;

        const {page, send, sent, block} = mount({html, fetch: fakeFetch});
        send(state([question("q1", "single")]));

        // Tab 切换逻辑（复刻真实评审板 .is-front / .is-back 切换）
        const tabMain = page.document.querySelector<HTMLButtonElement>('.btn[data-tab="main"]')!;
        const tabWf = page.document.querySelector<HTMLButtonElement>('.btn[data-tab="wf-panel"]')!;
        const paneMain = page.document.querySelector<HTMLElement>("#pane-main")!;
        const paneWf = page.document.querySelector<HTMLElement>("#pane-wf")!;
        const switchTab = (id: string) => {
            tabMain.classList.toggle("on", id === "main");
            tabWf.classList.toggle("on", id === "wf-panel");
            paneMain.style.visibility = id === "main" ? "visible" : "hidden";
            paneMain.style.opacity = id === "main" ? "1" : "0";
            paneMain.style.pointerEvents = id === "main" ? "auto" : "none";
            paneWf.style.visibility = id === "wf-panel" ? "visible" : "hidden";
            paneWf.style.opacity = id === "wf-panel" ? "1" : "0";
            paneWf.style.pointerEvents = id === "wf-panel" ? "auto" : "none";
        };
        tabMain.addEventListener("click", () => switchTab("main"));
        tabWf.addEventListener("click", () => switchTab("wf-panel"));

        // 1. 验证四种位置的芯片增强：ribbon Shadow DOM 内 [data-nbdev-desc]、声明式 <button>、声明式 <span>（含 |tab=）、正文 @[...](ref:...)
        const ribbonShadow = block("q1")!;
        const ribbonChip = ribbonShadow.querySelector<HTMLElement>(".rb-desc.has-refs .nbdev-ref-chip")!;
        expect(ribbonChip).not.toBeNull();
        expect(ribbonChip.getAttribute("data-nbdev-ref")).toBe('[data-title-action="nbook.plot.title.cheat"]');
        expect(ribbonChip.querySelector("svg.nbdev-ref-chip-icon")).not.toBeNull();
        expect(ribbonShadow.querySelector(".rb-desc code")?.textContent).toBe("@[字面代码](ref:.literal)");

        const chipAux = page.document.querySelector<HTMLButtonElement>("#chip-aux")!;
        const chipWf = page.document.querySelector<HTMLElement>("#chip-wf")!;
        const chipProto = [...page.document.querySelectorAll<HTMLElement>(".prose-note .nbdev-ref-chip")].find((el) => el.textContent?.includes("原型按钮"))!;
        const chipBad = page.document.querySelector<HTMLElement>("#chip-bad")!;

        expect(chipAux.classList.contains("nbdev-ref-chip")).toBe(true);
        expect([chipWf.getAttribute("role"), chipWf.getAttribute("tabindex"), chipWf.getAttribute("data-nbdev-tab"), chipWf.getAttribute("data-nbdev-ref")]).toEqual([
            "button",
            "0",
            "wf-panel",
            "WorkflowRunsView::[data-workflow-runs]",
        ]);
        expect(chipBad.getAttribute("data-nbdev-ref-invalid")).toBe("true");

        // 等待 data-nbdev-embed 挂载完成，并在独立子 JSDOM 窗口中真实运行 srcdoc 注入的高亮监听脚手架
        const embedIframe = await until(
            () => page.document.querySelector<HTMLIFrameElement>("#embed-proto iframe"),
            (el) => el !== null,
            2_000,
            "data-nbdev-embed 挂载",
        );
        expect(embedIframe!.srcdoc).toContain("data-nbdev-embed-highlight");
        const embedDom = new JSDOM(embedIframe!.srcdoc, {url: "http://127.0.0.1:4491/a/p/main/artifacts/review/r2/proto.html", runScripts: "outside-only"});
        const embedWin = embedDom.window;
        Object.defineProperty(embedWin, "parent", {configurable: true, get: () => page});
        const scaffoldCode = embedWin.document.querySelector('script[data-nbdev-embed-highlight="true"]')!.textContent!;
        embedWin.eval(scaffoldCode);
        // 将父子窗口双向 postMessage 同步路由，复刻同源 iframe 消息链路
        embedWin.postMessage = ((msg: unknown) => {
            embedWin.dispatchEvent(new embedWin.MessageEvent("message", {data: msg, source: page as unknown as Window}));
        }) as typeof embedWin.postMessage;
        const origPagePost = page.postMessage.bind(page);
        page.postMessage = ((msg: unknown) => {
            page.dispatchEvent(new page.MessageEvent("message", {data: msg, source: embedWin as unknown as Window}));
        }) as typeof page.postMessage;
        Object.defineProperty(embedIframe!, "contentWindow", {configurable: true, get: () => embedWin});

        const protoScroller = embedWin.document.querySelector<HTMLElement>("#proto-scroller")!;
        const protoTarget = embedWin.document.querySelector<HTMLElement>("#proto-target")!;
        Object.defineProperty(protoScroller, "clientHeight", {configurable: true, value: 120});
        Object.defineProperty(protoScroller, "scrollHeight", {configurable: true, value: 360});
        let innerScrolledBy = 0;
        protoScroller.scrollBy = ((opts?: ScrollToOptions | number) => {
            if (typeof opts === "object" && opts && typeof opts.top === "number") innerScrolledBy += opts.top;
        }) as typeof protoScroller.scrollBy;
        mockRect(protoScroller, {left: 0, top: 10, width: 320, height: 120});
        mockRect(protoTarget, {left: 24, top: 240, width: 110, height: 32});

        // 2. Lab 尚未就绪时 hover chipAux：0 报错，芯片呈 loading 轻提示；Lab 就绪后立即自动补发点亮！
        await until(() => sent.some((m) => m.type === "nbdev:lab-ensure"), Boolean, 1_000, "首个 lab-ensure");
        chipAux.dispatchEvent(new page.MouseEvent("pointerover", {bubbles: true}));
        expect(chipAux.getAttribute("data-nbdev-ref-status")).toBe("loading");
        expect(page.document.querySelector("[data-nbdev-ref-tooltip]")?.textContent).toContain("画布加载中");

        // 唤醒 WorkbenchSurface 与 WorkflowRunsView 两个 Lab 实例
        const firstEnsure = sent.find((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure")!;
        send({type: "nbdev:lab-status", requestId: firstEnsure.requestId, checkout: null, checkoutKey: "main", status: "ready", baseUrl: "http://127.0.0.1:4217"});
        const wbIframe = page.document.querySelector<HTMLIFrameElement>("#lab-wb iframe.nbdev-lab-iframe")!;
        const wbEmbedId = new URL(wbIframe.src).searchParams.get("embedId")!;
        const wbMsgs: Array<Record<string, unknown>> = [];
        const fakeWbWin = {
            postMessage: (msg: Record<string, unknown>) => {
                wbMsgs.push(msg);
                if (msg.type === "nb-lab:highlight") {
                    const matchedCount = msg.selector === "[data-missing]" ? 0 : 1;
                    page.dispatchEvent(new page.MessageEvent("message", {
                        data: {type: "nb-lab:highlight-result", embedId: wbEmbedId, requestId: msg.requestId, matchedCount},
                        source: fakeWbWin as unknown as Window,
                    }));
                }
            },
        };
        Object.defineProperty(wbIframe, "contentWindow", {configurable: true, get: () => fakeWbWin});
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:ready", embedId: wbEmbedId, component: "WorkbenchSurface", scene: "default", scenes: [{id: "default", label: "默认"}], displayMode: "fill", height: 760},
            source: fakeWbWin as unknown as Window,
        }));

        // 就绪瞬间，仍在 hover 的 chipAux 自动发出 nb-lab:highlight 并收到 matchedCount=1 清掉 loading 态！
        expect(wbMsgs.at(-1)).toMatchObject({
            type: "nb-lab:highlight",
            embedId: wbEmbedId,
            selector: "[data-workbench-aux-header]",
            label: "自适应右栏第一层",
            pinned: false,
            scrollIntoView: false,
            scale: 1,
        });
        expect(chipAux.hasAttribute("data-nbdev-ref-status")).toBe(false);

        // 唤醒第二个 Lab（WorkflowRunsView）
        await until(() => sent.filter((m) => m.type === "nbdev:lab-ensure").length >= 2, Boolean, 1_000, "第二个 lab-ensure");
        const wfEnsure = sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lab-ensure"}> => m.type === "nbdev:lab-ensure").at(-1)!;
        send({type: "nbdev:lab-status", requestId: wfEnsure.requestId, checkout: null, checkoutKey: "main", status: "ready", baseUrl: "http://127.0.0.1:4217"});
        const wfIframe = page.document.querySelector<HTMLIFrameElement>("#lab-wf iframe.nbdev-lab-iframe")!;
        const wfEmbedId = new URL(wfIframe.src).searchParams.get("embedId")!;
        const wfMsgs: Array<Record<string, unknown>> = [];
        const fakeWfWin = {
            postMessage: (msg: Record<string, unknown>) => {
                wfMsgs.push(msg);
                if (msg.type === "nb-lab:highlight") {
                    page.dispatchEvent(new page.MessageEvent("message", {
                        data: {type: "nb-lab:highlight-result", embedId: wfEmbedId, requestId: msg.requestId, matchedCount: 2},
                        source: fakeWfWin as unknown as Window,
                    }));
                }
            },
        };
        Object.defineProperty(wfIframe, "contentWindow", {configurable: true, get: () => fakeWfWin});
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nb-lab:ready", embedId: wfEmbedId, component: "WorkflowRunsView", scene: "list", scenes: [{id: "list", label: "列表"}], displayMode: "fill", height: 600},
            source: fakeWfWin as unknown as Window,
        }));

        // 3. 鼠标移出 chipAux → 发送 nb-lab:clear-highlight
        chipAux.dispatchEvent(new page.MouseEvent("pointerout", {bubbles: true}));
        expect(wbMsgs.at(-1)).toEqual({type: "nb-lab:clear-highlight", embedId: wbEmbedId});

        // 4. hover 同产物 HTML 原型芯片（r2/proto.html::[data-proto-btn="1"]）→ 真实触发 embed srcdoc 脚手架绘制聚光框 + 仅滚内部滚动区
        let outerScrollCalled = false;
        page.scrollBy = (() => {
            outerScrollCalled = true;
        }) as typeof page.scrollBy;
        chipProto.dispatchEvent(new page.MouseEvent("pointerover", {bubbles: true}));
        const embedHlHost = embedWin.document.querySelector("[data-nbdev-highlight-host]")!;
        expect(embedHlHost).not.toBeNull();
        const embedStage = embedHlHost.shadowRoot!.querySelector(".hl-stage")!;
        const embedBox = embedHlHost.shadowRoot!.querySelector<HTMLElement>(".hl-box")!;
        const embedBadge = embedHlHost.shadowRoot!.querySelector<HTMLElement>(".hl-badge")!;
        expect(embedStage.getAttribute("data-visible")).toBe("true");
        expect(embedBox.style.left).toBe("21px"); // 24 - 3px pad
        expect(embedBox.style.width).toBe("116px"); // 110 + 6px pad
        expect(embedBadge.textContent).toBe("原型按钮");
        expect(innerScrolledBy).toBeGreaterThan(0);
        expect(outerScrollCalled).toBe(false);
        expect(chipProto.hasAttribute("data-nbdev-ref-status")).toBe(false);
        chipProto.dispatchEvent(new page.MouseEvent("pointerout", {bubbles: true}));
        expect(embedStage.getAttribute("data-visible")).toBe("false");

        // 5. Ribbon Shadow DOM 内芯片 hover（无作用域，广播给当前可见的 WorkbenchSurface 与 embed，不发给隐藏页签的 WorkflowRunsView）
        const wfCountBefore = wfMsgs.length;
        ribbonChip.dispatchEvent(new page.MouseEvent("pointerover", {bubbles: true, composed: true}));
        expect(wbMsgs.at(-1)).toMatchObject({
            type: "nb-lab:highlight",
            selector: '[data-title-action="nbook.plot.title.cheat"]',
            label: "本章剧情分屏钮",
        });
        expect(wfMsgs.length).toBe(wfCountBefore);
        ribbonChip.dispatchEvent(new page.MouseEvent("pointerout", {bubbles: true, composed: true}));

        // 6. 跨签芯片：未切页签前 hover 提示“点击切换页签并定位该组件”；键盘按 Enter / 点击自动切到 wf-panel 页签、锁定高亮并派发 nbdev:ref-activate
        chipWf.dispatchEvent(new page.MouseEvent("pointerover", {bubbles: true}));
        expect(chipWf.getAttribute("data-nbdev-ref-status")).toBe("miss");
        expect(page.document.querySelector("[data-nbdev-ref-tooltip]")?.textContent).toContain("切换页签");

        const activatedEvents: Array<{ref: string; tab: string | null; pinned: boolean}> = [];
        page.document.addEventListener("nbdev:ref-activate", ((ev: CustomEvent) => {
            activatedEvents.push(ev.detail);
        }) as EventListener);

        chipWf.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        expect(tabWf.classList.contains("on")).toBe(true);
        expect(chipWf.getAttribute("aria-pressed")).toBe("true");
        expect(chipWf.getAttribute("data-nbdev-ref-pinned")).toBe("true");
        expect(chipWf.hasAttribute("data-nbdev-ref-status")).toBe(false);
        expect(activatedEvents.at(-1)).toEqual({
            ref: "WorkflowRunsView::[data-workflow-runs]",
            tab: "wf-panel",
            pinned: true,
        });
        expect(wfMsgs.at(-1)).toMatchObject({
            type: "nb-lab:highlight",
            embedId: wfEmbedId,
            selector: "[data-workflow-runs]",
            label: "工作流列表",
            pinned: true,
            scrollIntoView: true,
        });

        // 7. 缩放态联动：在锁定高亮期间把画布切到半栏 1440 横屏缩放（730/1440），自动向子帧同步新 scale
        const wfStageWrap = page.document.querySelector<HTMLElement>("#lab-wf .nbdev-lab-stage-wrap")!;
        mockRect(wfStageWrap, {left: 0, top: 0, width: 760, height: 700});
        page.document.querySelector<HTMLButtonElement>('#lab-wf [data-nbdev-lab-preset="1440"]')!.click();
        expect(wfMsgs.at(-1)).toMatchObject({
            type: "nb-lab:highlight",
            embedId: wfEmbedId,
            selector: "[data-workflow-runs]",
            pinned: true,
        });
        expect((wfMsgs.at(-1)!.scale as number)).toBeCloseTo(730 / 1440, 3);

        // 8. Escape 避让规则：有固定定位 <dialog open> 时按 Escape 不抢先解锁芯片；关闭 dialog 后按 Escape 正常解除锁定并清除高亮
        const dialog = page.document.querySelector<HTMLDialogElement>("#board-dialog")!;
        dialog.setAttribute("open", "");
        dialog.style.position = "fixed";
        page.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        expect(chipWf.getAttribute("data-nbdev-ref-pinned")).toBe("true");

        dialog.removeAttribute("open");
        page.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        expect(chipWf.hasAttribute("data-nbdev-ref-pinned")).toBe(false);
        expect(chipWf.getAttribute("aria-pressed")).toBe("false");
        expect(wfMsgs.at(-1)).toEqual({type: "nb-lab:clear-highlight", embedId: wfEmbedId});

        // 9. 点击锁定后再点页面空白处解除锁定高亮
        chipWf.dispatchEvent(new page.MouseEvent("pointerout", {bubbles: true}));
        chipWf.dispatchEvent(new page.MouseEvent("click", {bubbles: true, cancelable: true}));
        expect(chipWf.getAttribute("data-nbdev-ref-pinned")).toBe("true");
        paneWf.dispatchEvent(new page.MouseEvent("click", {bubbles: true, cancelable: true}));
        expect(chipWf.hasAttribute("data-nbdev-ref-pinned")).toBe(false);
        expect(wfMsgs.at(-1)).toEqual({type: "nb-lab:clear-highlight", embedId: wfEmbedId});

        page.postMessage = origPagePost;
        embedWin.close();
    });
});
