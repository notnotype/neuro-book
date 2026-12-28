import {describe, expect, test} from "bun:test";
import {JSDOM} from "jsdom";
import type {MarksDocument} from "../src/core/marks.js";
import {answerBridgeScript} from "../src/server/artifact-bridge.js";
import type {PageMessage, ShellMessage} from "../src/web/bridge/protocol.js";
import {until} from "./web-env.js";

const script = await answerBridgeScript();

const DOC_A: MarksDocument = {
    categories: [
        {id: "g", name: "绿", color: "#0b7a53", title: "做得到", summary: "照稿子重做"},
        {id: "r", name: "红", color: "#c2203f", title: "不照搬", summary: "给了改法"},
    ],
    marks: [
        {category: "g", box: {x: 10, y: 10, w: 30, h: 20}, label: "主区白纸"},
        {category: "g", box: {x: 50, y: 10, w: 30, h: 15}, label: "顶栏成组"},
    ],
};

const DOC_A_PARALLEL: MarksDocument = {
    categories: [{id: "g", name: "绿", color: "#0b7a53"}],
    numbering: "parallel",
    marks: [
        {category: "g", box: {x: 10, y: 10, w: 30, h: 20}, label: "糊在一起"},
        {category: "g", box: {x: 50, y: 10, w: 30, h: 15}, label: "散在两头"},
    ],
};

const DOC_B: MarksDocument = {
    categories: [
        {id: "g", name: "绿", color: "#0b7a53", title: "做得到"},
        {id: "r", name: "红", color: "#c2203f", title: "不照搬"},
    ],
    marks: [
        {category: "g", box: {x: 15, y: 20, w: 40, h: 10}, label: "收成一条", reason: "现在散成卡片", suggestion: "照稿子收成一条"},
        {category: "r", box: {x: 60, y: 60, w: 20, h: 10}, label: "颜色意思相反", reason: "蓝是在跑黄是等你", suggestion: "跟应用走"},
    ],
};

describe("页面内 Agent 标注渲染、分类开关、联动与回复（t27 阶段 3）", () => {
    test("连续编号、parallel 对照、分类开关、双向悬停联动与点“不改”/写一句回复", async () => {
        const files: Record<string, MarksDocument> = {
            "http://127.0.0.1:4491/a/p/main/artifacts/board/marks/a.json": DOC_A,
            "http://127.0.0.1:4491/a/p/main/artifacts/board/marks/a-real.json": DOC_A_PARALLEL,
            "http://127.0.0.1:4491/a/p/main/artifacts/board/marks/b.json": DOC_B,
        };
        const fakeFetch = (async (input: string | URL | Request) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            const doc = files[url];
            if (!doc) return new Response("not found", {status: 404});
            return new Response(JSON.stringify(doc), {status: 200, headers: {"Content-Type": "application/json"}});
        }) as unknown as typeof fetch;

        const html = [
            '<div data-nbdev-marks-legend></div>',
            '<figure id="fig-a" data-nbdev-marks="marks/a.json"><figcaption>定稿</figcaption><img src="img/a.webp" alt="定稿"></figure>',
            '<figure id="fig-a2" data-nbdev-marks="marks/a-real.json"><figcaption>真机</figcaption><img src="img/a-real.webp" alt="真机"></figure>',
            '<figure id="fig-b" data-nbdev-marks="marks/b.json"><img src="img/b.webp" alt="聊天"></figure>',
        ].join("\n");

        const shell = new JSDOM("<!doctype html><body></body>", {url: "http://127.0.0.1:4490/"}).window;
        const page = new JSDOM(`<!doctype html><body>${html}</body>`, {url: "http://127.0.0.1:4491/a/p/main/artifacts/board/index.html", runScripts: "outside-only"}).window;
        Object.defineProperty(page, "parent", {configurable: true, get: () => shell});
        Object.defineProperty(page, "fetch", {configurable: true, value: fakeFetch});

        const sent: PageMessage[] = [];
        shell.postMessage = ((message: unknown) => void sent.push(JSON.parse(JSON.stringify(message)) as PageMessage)) as typeof shell.postMessage;
        page.eval(script);

        // 等待异步 fetch 渲染完 3 张图与图例条。
        await until(
            () => page.document.querySelectorAll(".nbdev-mk-label").length,
            (count) => count === 6,
            2_000,
            "Agent 标注标签渲染完成",
        );

        const keysByFigure = (id: string) => [...page.document.querySelectorAll(`#${id} .nbdev-mk-label`)].map((el) => el.getAttribute("data-nbdev-mark-key"));
        expect([keysByFigure("fig-a"), keysByFigure("fig-a2"), keysByFigure("fig-b")]).toEqual([
            ["绿1", "绿2"],
            ["绿1", "绿2"],
            ["绿3", "红1"],
        ]);

        // 无 reason/suggestion 的对照图不画旁侧列表；有 reason/suggestion 的图自动画旁侧列表。
        expect([
            page.document.querySelectorAll("#fig-a .nbdev-mk-list").length,
            page.document.querySelectorAll("#fig-b .nbdev-mk-item").length,
        ]).toEqual([0, 2]);

        // 分类开关：去重统计（绿 3，红 1），点击关闭红类后隐藏红类框/标签/列表项。
        const barButtons = [...page.document.querySelectorAll<HTMLButtonElement>("[data-nbdev-marks-bar] button")];
        expect(barButtons.map((b) => b.textContent)).toEqual(["绿 3 · 做得到照稿子重做", "红 1 · 不照搬给了改法"]);
        const redToggle = barButtons[1]!;
        redToggle.click();
        expect(redToggle.getAttribute("aria-pressed")).toBe("false");
        expect(page.document.querySelector('#fig-b .nbdev-mk-box[data-nbdev-mark-key="红1"]')?.classList.contains("is-hidden")).toBe(true);
        expect(page.document.querySelector('#fig-b .nbdev-mk-item[data-nbdev-mark-key="红1"]')?.classList.contains("is-hidden")).toBe(true);
        redToggle.click();
        expect(page.document.querySelector('#fig-b .nbdev-mk-box[data-nbdev-mark-key="红1"]')?.classList.contains("is-hidden")).toBe(false);

        // 悬停联动：悬停 fig-a 的绿1 同时高亮 fig-a2 的绿1；悬停 fig-b 列表项高亮对应图框。
        const aLabel1 = page.document.querySelector<HTMLButtonElement>('#fig-a .nbdev-mk-label[data-nbdev-mark-key="绿1"]')!;
        aLabel1.dispatchEvent(new page.MouseEvent("mouseenter"));
        expect(page.document.querySelector('#fig-a2 .nbdev-mk-box[data-nbdev-mark-key="绿1"]')?.classList.contains("is-hot")).toBe(true);
        aLabel1.dispatchEvent(new page.MouseEvent("mouseleave"));
        expect(page.document.querySelector('#fig-a2 .nbdev-mk-box[data-nbdev-mark-key="绿1"]')?.classList.contains("is-hot")).toBe(false);

        // 点击红1标签 → 弹出回复气泡 → 点“不改”发出带 mark="红1" 的结构化标注。
        const redLabel = page.document.querySelector<HTMLButtonElement>('#fig-b .nbdev-mk-label[data-nbdev-mark-key="红1"]')!;
        redLabel.click();
        const popRoot = page.document.querySelector("[data-nbdev-marks-popover]")!.shadowRoot!;
        expect(popRoot.querySelector(".pop")?.classList.contains("open")).toBe(true);
        popRoot.querySelector<HTMLButtonElement>("button.btn-keep")!.click();

        const added = sent.find((msg): msg is Extract<PageMessage, {type: "nbdev:annotation-add"}> => msg.type === "nbdev:annotation-add");
        expect(added?.annotation).toEqual({
            target: {
                page: null,
                selector: 'img[src="img/b.webp"]',
                tag: "img",
                excerpt: "颜色意思相反",
                box: {x: 60, y: 60, w: 20, h: 10},
                mark: "红1",
                markId: "marks/b.json#1",
            },
            note: "不改",
        });

        // 宿主回推草稿状态后，红1标签与旁侧列表均标出“回复：不改”。
        const replyAnn = {
            id: "ann-red-1",
            target: {
                page: null,
                selector: 'img[src="img/b.webp"]',
                tag: "img",
                excerpt: "颜色意思相反",
                box: {x: 60, y: 60, w: 20, h: 10},
                mark: "红1",
                markId: "marks/b.json#1",
            },
            note: "不改",
        };
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {type: "nbdev:state", questions: [], disabledReason: null, annotations: [replyAnn], canAnnotate: true} satisfies ShellMessage,
            source: shell,
        }));
        expect(redLabel.classList.contains("is-replied")).toBe(true);
        expect(page.document.querySelector('#fig-b .nbdev-mk-item[data-nbdev-mark-key="红1"] .nbdev-mk-reply-chip')?.textContent).toBe("回复：不改");
    });

    test("横图窄于 1238px 时列表移到图下分 2–3 列，竖图保持列表在右边（t27）", async () => {
        const files: Record<string, MarksDocument> = {
            "http://127.0.0.1:4491/a/p/main/artifacts/board/marks/wide.json": DOC_B,
            "http://127.0.0.1:4491/a/p/main/artifacts/board/marks/tall.json": DOC_B,
        };
        const fakeFetch = (async (input: string | URL | Request) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            const doc = files[url];
            return doc ? new Response(JSON.stringify(doc), {status: 200, headers: {"Content-Type": "application/json"}}) : new Response("not found", {status: 404});
        }) as unknown as typeof fetch;

        const html = [
            '<figure id="fig-wide" data-nbdev-marks="marks/wide.json"><img src="img/chat.webp" alt="聊天"></figure>',
            '<figure id="fig-tall" data-nbdev-marks="marks/tall.json"><img src="img/side.webp" alt="侧栏"></figure>',
        ].join("\n");

        const shell = new JSDOM("<!doctype html><body></body>", {url: "http://127.0.0.1:4490/"}).window;
        const page = new JSDOM(`<!doctype html><body>${html}</body>`, {url: "http://127.0.0.1:4491/a/p/main/artifacts/board/index.html", runScripts: "outside-only"}).window;
        Object.defineProperty(page, "parent", {configurable: true, get: () => shell});
        Object.defineProperty(page, "fetch", {configurable: true, value: fakeFetch});
        shell.postMessage = (() => undefined) as typeof shell.postMessage;

        const figWide = page.document.querySelector<HTMLElement>("#fig-wide")!;
        const imgWide = figWide.querySelector<HTMLImageElement>("img")!;
        const figTall = page.document.querySelector<HTMLElement>("#fig-tall")!;
        const imgTall = figTall.querySelector<HTMLImageElement>("img")!;

        let wideWidth = 984;
        let tallWidth = 700;
        const setRect = (el: Element, getW: () => number) => {
            Object.defineProperty(el, "getBoundingClientRect", {
                configurable: true,
                value: () => ({left: 0, top: 0, width: getW(), height: 600, right: getW(), bottom: 600, x: 0, y: 0, toJSON: () => ({})}),
            });
        };
        setRect(figWide, () => wideWidth);
        setRect(figTall, () => tallWidth);
        Object.defineProperty(imgWide, "naturalWidth", {configurable: true, value: 2000});
        Object.defineProperty(imgWide, "naturalHeight", {configurable: true, value: 1250});
        Object.defineProperty(imgTall, "naturalWidth", {configurable: true, value: 310});
        Object.defineProperty(imgTall, "naturalHeight", {configurable: true, value: 860});

        page.eval(script);
        await until(() => page.document.querySelectorAll(".nbdev-mk-layout").length, (n) => n === 2, 2_000, "两张图完成挂载");

        const wideLayout = figWide.querySelector<HTMLElement>(".nbdev-mk-layout")!;
        const wideList = figWide.querySelector<HTMLElement>(".nbdev-mk-list")!;
        const tallLayout = figTall.querySelector<HTMLElement>(".nbdev-mk-layout")!;

        // 1. 横图在 984px（答题栏打开时）：列表收到底部 3 列；竖图在 700px：列表仍在右边。
        expect([wideLayout.classList.contains("is-stacked"), wideLayout.classList.contains("is-portrait"), wideList.style.getPropertyValue("--nb-mk-cols")]).toEqual([true, false, "3"]);
        expect([tallLayout.classList.contains("is-stacked"), tallLayout.classList.contains("is-portrait")]).toEqual([false, true]);

        // 2. 横图缩到 680px → 2 列；拉宽到 1360px（答题栏收起时）→ 列表回右边；竖图缩到 390px → 收到底部 1 列。
        wideWidth = 680;
        tallWidth = 390;
        page.dispatchEvent(new page.Event("resize"));
        expect([wideLayout.classList.contains("is-stacked"), wideList.style.getPropertyValue("--nb-mk-cols")]).toEqual([true, "2"]);
        expect(tallLayout.classList.contains("is-stacked")).toBe(true);

        wideWidth = 1360;
        page.dispatchEvent(new page.Event("resize"));
        expect(wideLayout.classList.contains("is-stacked")).toBe(false);
    });

    test("data-nbdev-marks-view=cards 直配局部大图卡：说明写在图上方、无编号胶囊无页顶图例、“不同意”就地留意见（t29 第 2 批）", async () => {
        const files: Record<string, MarksDocument> = {
            "http://127.0.0.1:4491/a/p/main/artifacts/board/marks/cards.json": DOC_B,
        };
        const fakeFetch = (async (input: string | URL | Request) => {
            const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            const doc = files[url];
            return doc ? new Response(JSON.stringify(doc), {status: 200, headers: {"Content-Type": "application/json"}}) : new Response("not found", {status: 404});
        }) as unknown as typeof fetch;

        const html = `
            <div data-nbdev-compare>
                <figure id="fig-cards" data-nbdev-marks="marks/cards.json" data-nbdev-marks-view="cards">
                    <figcaption>定稿</figcaption>
                    <img src="img/draft.webp" alt="定稿">
                </figure>
                <figure id="fig-real">
                    <figcaption>真机</figcaption>
                    <img src="img/real.webp" alt="真机">
                </figure>
            </div>
        `;

        const shell = new JSDOM("<!doctype html><body></body>", {url: "http://127.0.0.1:4490/"}).window;
        const page = new JSDOM(`<!doctype html><body>${html}</body>`, {url: "http://127.0.0.1:4491/a/p/main/artifacts/board/index.html", runScripts: "outside-only"}).window;
        Object.defineProperty(page, "parent", {configurable: true, get: () => shell});
        Object.defineProperty(page, "fetch", {configurable: true, value: fakeFetch});

        const sent: PageMessage[] = [];
        shell.postMessage = ((message: unknown) => void sent.push(JSON.parse(JSON.stringify(message)) as PageMessage)) as typeof shell.postMessage;
        page.eval(script);

        await until(
            () => page.document.querySelectorAll(".nbdev-mc-card").length,
            (count) => count === 2,
            2_000,
            "直配局部大图卡渲染完成",
        );

        // 1. 不画图上编号胶囊，也不生成页顶编号图例条；每张卡上方写说明，下方并排定稿与真机局部裁图。
        expect(page.document.querySelectorAll(".nbdev-mk-label").length).toBe(0);
        expect(page.document.querySelectorAll("[data-nbdev-marks-bar]").length).toBe(0);
        const cards = [...page.document.querySelectorAll<HTMLElement>(".nbdev-mc-card")];
        expect(cards[0]?.querySelector(".nbdev-mc-title")?.textContent).toBe("收成一条");
        expect(cards[0]?.querySelector(".nbdev-mc-desc")?.textContent).toBe("现在散成卡片");
        expect(cards[0]?.querySelector(".nbdev-mc-sug")?.textContent).toBe("照稿子收成一条");
        expect(cards[0]?.querySelectorAll("[data-nbdev-crop-viewport]").length).toBe(2);

        // 2. 点击第一张卡右上角“不同意” -> 弹出回复浮层 -> 输入意见并保存 -> 发送结构化标注。
        const objBtn = cards[0]!.querySelector<HTMLButtonElement>("button.nbdev-mc-disagree")!;
        expect(objBtn.textContent).toBe("不同意");
        objBtn.click();
        const popRoot = page.document.querySelector("[data-nbdev-marks-popover]")!.shadowRoot!;
        const ta = popRoot.querySelector<HTMLTextAreaElement>("textarea")!;
        ta.value = "卡片保留现状更好看";
        ta.dispatchEvent(new page.Event("input"));
        popRoot.querySelector<HTMLButtonElement>("button.btn-primary")!.click();

        const added = sent.find((msg): msg is Extract<PageMessage, {type: "nbdev:annotation-add"}> => msg.type === "nbdev:annotation-add");
        expect(added?.annotation).toMatchObject({
            target: {
                page: null,
                tag: "img",
                excerpt: "收成一条",
                mark: "绿1",
                markId: "marks/cards.json#0",
            },
            note: "卡片保留现状更好看",
        });

        // 3. 宿主回推草稿后，卡片标出“已写意见”和“你的意见：…”。
        page.dispatchEvent(new page.MessageEvent("message", {
            data: {
                type: "nbdev:state",
                questions: [],
                disabledReason: null,
                annotations: [{
                    id: "ann-card-0",
                    target: {
                        page: null,
                        selector: 'img[src="img/draft.webp"]',
                        tag: "img",
                        excerpt: "收成一条",
                        box: {x: 15, y: 20, w: 40, h: 10},
                        mark: "绿1",
                        markId: "marks/cards.json#0",
                    },
                    note: "卡片保留现状更好看",
                }],
                canAnnotate: true,
            } satisfies ShellMessage,
            source: shell,
        }));
        expect(objBtn.textContent).toBe("已写意见");
        expect(cards[0]?.classList.contains("is-objected")).toBe(true);
        expect(cards[0]?.querySelector(".nbdev-mc-user-note")?.textContent).toContain("卡片保留现状更好看");
    });
});
