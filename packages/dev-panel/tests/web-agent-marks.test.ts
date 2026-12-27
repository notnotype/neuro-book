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
});
