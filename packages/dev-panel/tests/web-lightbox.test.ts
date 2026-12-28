import {describe, expect, test} from "bun:test";
import {JSDOM} from "jsdom";
import {effectScope, ref, type EffectScope} from "vue";
import type {MarksDocument} from "../src/core/marks.js";
import {answerBridgeScript} from "../src/server/artifact-bridge.js";
import type {LightboxImageItem, PageMessage, ShellMessage} from "../src/web/bridge/protocol.js";
import {emptyAnswerDraft, type AnswerDraft} from "../src/web/host/answers.js";
import {useArtifactBridge} from "../src/web/host/artifact-bridge.js";
import {readLightboxCompareMode, writeLightboxCompareMode} from "../src/web/host/prefs.js";
import {until, useWebEnv} from "./web-env.js";
import {TAKEOVER_CHECK_MS} from "../src/web/bridge/lightbox-trigger.js";

const script = await answerBridgeScript();

const scopes: EffectScope[] = [];
useWebEnv(() => {
    for (const scope of scopes.splice(0)) scope.stop();
});

describe("放大看图与 data-nbdev-compare 触发器（t27 阶段 4）", () => {
    test("普通图片默认可点/回车放大，data-nbdev-compare 自动配对；页面自己处理的点击绝不抢", async () => {
        const html = `
            <div data-nbdev-compare>
                <figure><figcaption>定稿</figcaption><img id="draft-img" src="img/draft.webp" alt="定稿"></figure>
                <figure><figcaption>真机</figcaption><img id="real-img" src="img/real.webp" alt="真机"></figure>
            </div>
            <img id="plain-img" src="img/plain.webp" alt="普通图">
            <a href="#go"><img id="link-img" src="img/link.webp" alt="链接里的图"></a>
            <button type="button"><img id="btn-img" src="img/btn.webp" alt="按钮里的图"></button>
            <img id="inline-onclick" src="img/click.webp" alt="自带 onclick" onclick="window.__clicked=1">
            <img id="prevented-img" src="img/prevent.webp" alt="阻止默认点击">
            <img id="dialog-img" src="img/dialog.webp" alt="自己弹 dialog">
            <img id="no-zoom-img" src="img/optout.webp" alt="禁用放大" data-nbdev-no-zoom>
            <dialog id="own-dlg"></dialog>
        `;
        const shell = new JSDOM("<!doctype html><body></body>", {url: "http://127.0.0.1:4490/"}).window;
        const page = new JSDOM(`<!doctype html><body>${html}</body>`, {url: "http://127.0.0.1:4491/a/p/main/artifacts/board/index.html", runScripts: "outside-only"}).window;
        Object.defineProperty(page, "parent", {configurable: true, get: () => shell});
        const sent: PageMessage[] = [];
        shell.postMessage = ((message: unknown) => void sent.push(JSON.parse(JSON.stringify(message)) as PageMessage)) as typeof shell.postMessage;

        page.eval(script);

        // 页面自己的事件处理：一个 preventDefault，一个打开自己的 <dialog open>。
        page.document.querySelector("#prevented-img")!.addEventListener("click", (e) => e.preventDefault());
        page.document.querySelector("#dialog-img")!.addEventListener("click", () => {
            page.document.querySelector("#own-dlg")!.setAttribute("open", "");
        });

        // 平台点击后要等一会儿看页面接不接手。
        const click = async (id: string) => {
            page.document.querySelector<HTMLImageElement>(id)!.click();
            await Bun.sleep(TAKEOVER_CHECK_MS * 2);
        };
        const opens = () => sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lightbox-open"}> => m.type === "nbdev:lightbox-open");

        // 1. 点击对比左图 → 打开画廊并标明 comparePartnerIndex 与 compareRole。
        await click("#draft-img");
        expect(opens()).toHaveLength(1);
        const first = opens()[0]!;
        expect(first.activeIndex).toBe(0);
        expect(first.gallery[0]).toMatchObject({
            src: "http://127.0.0.1:4491/a/p/main/artifacts/board/img/draft.webp",
            caption: "定稿",
            comparePartnerIndex: 1,
            compareRole: "left",
        });
        expect(first.gallery[1]).toMatchObject({
            src: "http://127.0.0.1:4491/a/p/main/artifacts/board/img/real.webp",
            caption: "真机",
            comparePartnerIndex: 0,
            compareRole: "right",
        });
        expect(first.gallery[2]).toMatchObject({
            src: "http://127.0.0.1:4491/a/p/main/artifacts/board/img/plain.webp",
            comparePartnerIndex: null,
            compareRole: null,
        });

        // 2. 键盘回车也能放大，收到 nbdev:lightbox-closed 后焦点回到触发图片。
        const plain = page.document.querySelector<HTMLImageElement>("#plain-img")!;
        expect(plain.tabIndex).toBe(0);
        plain.dispatchEvent(new page.KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        expect(opens()).toHaveLength(2);
        expect(opens()[1]?.activeIndex).toBe(2);

        page.dispatchEvent(new page.MessageEvent("message", {data: {type: "nbdev:lightbox-closed"} satisfies ShellMessage, source: shell}));
        expect(page.document.activeElement).toBe(plain);

        // 3. 页面自己处理点击的图一律不抢。
        for (const id of ["#link-img", "#btn-img", "#inline-onclick", "#prevented-img", "#dialog-img", "#no-zoom-img"]) {
            await click(id);
        }
        expect(opens()).toHaveLength(2);

        // 4. 页面用事件委托接手（排在平台之后的监听、没有 preventDefault）：换掉图片或在图上盖东西，平台都让开。
        const plainBox = page.document.querySelector<HTMLImageElement>("#real-img")!;
        const cover = page.document.createElement("div");
        page.document.elementFromPoint = () => (cover.isConnected ? cover : plainBox);
        page.addEventListener("click", () => page.document.body.append(cover), {once: true});
        await click("#real-img");
        expect(opens()).toHaveLength(2);
        cover.remove();
        await click("#real-img");
        expect(opens()).toHaveLength(3);
        const draft = page.document.querySelector<HTMLImageElement>("#draft-img")!;
        page.document.addEventListener("click", () => draft.remove(), {once: true});
        await click("#draft-img");
        expect(opens()).toHaveLength(3);
    });

    test("宿主 useArtifactBridge 校验 nbdev:lightbox-open 的图片协议并透传关闭焦点通知", () => {
        const frameSent: ShellMessage[] = [];
        const frame = {postMessage: (msg: ShellMessage) => void frameSent.push(msg)} as unknown as Window;
        const draft = ref<AnswerDraft>(emptyAnswerDraft());
        const opened: Array<{gallery: LightboxImageItem[]; activeIndex: number}> = [];
        const scope = effectScope();
        scopes.push(scope);
        const bridge = scope.run(() =>
            useArtifactBridge({
                frame: () => frame,
                questions: () => null,
                draft,
                disabledReason: () => null,
                onLightboxOpen: (payload) => opened.push(payload),
            }),
        )!;
        const receive = (data: PageMessage) => window.dispatchEvent(Object.assign(new Event("message"), {data, source: frame}));
        receive({type: "nbdev:ready"});

        const validItem: LightboxImageItem = {
            src: "http://127.0.0.1:4491/a/p/main/artifacts/board/img/a.webp",
            alt: "a",
            caption: "图 A",
            selector: 'img[src="img/a.webp"]',
            page: null,
            naturalWidth: 1440,
            naturalHeight: 900,
            agentMarks: [],
            hiddenCategories: [],
            comparePartnerIndex: null,
            compareRole: null,
        };
        const unsafeItem: LightboxImageItem = {...validItem, src: "javascript:alert(1)"};

        receive({type: "nbdev:lightbox-open", gallery: [unsafeItem, validItem], activeIndex: 1});
        expect(opened).toHaveLength(1);
        expect(opened[0]).toEqual({gallery: [validItem], activeIndex: 0});

        bridge.notifyLightboxClosed();
        expect(frameSent.at(-1)).toEqual({type: "nbdev:lightbox-closed"});
    });

    test("放大看图对比模式偏好：缺省“单图”铺满，切换并排或叠图后记住选择", () => {
        expect(readLightboxCompareMode()).toBe("single");
        writeLightboxCompareMode("side");
        expect(readLightboxCompareMode()).toBe("side");
        writeLightboxCompareMode("overlay");
        expect(readLightboxCompareMode()).toBe("overlay");
        writeLightboxCompareMode("single");
        expect(readLightboxCompareMode()).toBe("single");
    });

    test("data-nbdev-crop 局部图与 cards 标注卡点开整屏原图，携带所属 questionId 与 initialMarkId，关闭后归还焦点（t29 第 2 批）", async () => {
        const marksDoc: MarksDocument = {
            categories: [{id: "r", name: "红", color: "#c2203f", title: "不照搬"}],
            marks: [
                {category: "r", box: {x: 10, y: 12, w: 30, h: 18}, label: "顶栏按钮偏挤", suggestion: "收成一组"},
                {category: "r", box: {x: 55, y: 40, w: 25, h: 20}, label: "底部留白不足", suggestion: "加 16px"},
            ],
        };
        const fakeFetch = (async () => new Response(JSON.stringify(marksDoc), {status: 200, headers: {"Content-Type": "application/json"}})) as unknown as typeof fetch;

        const html = `
            <section data-nbdev-question="q-crop" data-nbdev-type="single" data-nbdev-options="a:方案 A|b:方案 B">
                <h2>局部对比</h2>
                <div data-nbdev-compare>
                    <figure><figcaption>定稿局部</figcaption><img id="crop-left" src="img/draft.webp" alt="定稿" data-nbdev-crop="0,0,50,40"></figure>
                    <figure><figcaption>真机局部</figcaption><img id="crop-right" src="img/real.webp" alt="真机" data-nbdev-crop="0,0,50,40"></figure>
                </div>
            </section>
            <section data-nbdev-question="q-cards" data-nbdev-type="confirm">
                <h2>逐条核对</h2>
                <figure data-nbdev-marks="marks/c.json" data-nbdev-marks-view="cards">
                    <figcaption>原图</figcaption>
                    <img src="img/cards.webp" alt="原图">
                </figure>
            </section>
        `;
        const shell = new JSDOM("<!doctype html><body></body>", {url: "http://127.0.0.1:4490/"}).window;
        const page = new JSDOM(`<!doctype html><body>${html}</body>`, {url: "http://127.0.0.1:4491/a/p/main/artifacts/board/index.html", runScripts: "outside-only"}).window;
        Object.defineProperty(page, "parent", {configurable: true, get: () => shell});
        Object.defineProperty(page, "fetch", {configurable: true, value: fakeFetch});
        const sent: PageMessage[] = [];
        shell.postMessage = ((message: unknown) => void sent.push(JSON.parse(JSON.stringify(message)) as PageMessage)) as typeof shell.postMessage;

        page.eval(script);
        await until(() => page.document.querySelectorAll(".nbdev-mc-card").length, (n) => n === 2, 2_000, "cards 视图挂载完成");

        const opens = () => sent.filter((m): m is Extract<PageMessage, {type: "nbdev:lightbox-open"}> => m.type === "nbdev:lightbox-open");

        // 1. data-nbdev-crop 自动包成可聚焦视口；点局部图直开整屏原图，保留 compare 与 questionId。
        const cropLeftImg = page.document.querySelector<HTMLImageElement>("#crop-left")!;
        const cropViewport = cropLeftImg.closest<HTMLElement>("[data-nbdev-crop-viewport]")!;
        expect(cropViewport !== null).toBe(true);
        cropLeftImg.click();
        await until(() => opens().length, (n) => n === 1, 1_000, "局部图打开整屏原图");
        expect(opens()[0]!.activeIndex).toBe(0);
        expect(opens()[0]!.gallery[0]).toMatchObject({
            src: "http://127.0.0.1:4491/a/p/main/artifacts/board/img/draft.webp",
            questionId: "q-crop",
            comparePartnerIndex: 1,
            compareRole: "left",
        });

        // 关闭后焦点归还到触发的局部视口元素。
        page.dispatchEvent(new page.MessageEvent("message", {data: {type: "nbdev:lightbox-closed"} satisfies ShellMessage, source: shell}));
        expect(page.document.activeElement).toBe(cropViewport);

        // 2. 点第二张 cards 局部裁图：画廊按原图去重（只占 1 项），且带 initialMarkId 指向第 2 条标注及所属 questionId。
        const secondCardImg = page.document.querySelectorAll<HTMLImageElement>(".nbdev-mc-card [data-nbdev-crop-viewport] img")[1]!;
        secondCardImg.click();
        await until(() => opens().length, (n) => n === 2, 1_000, "cards 局部裁图打开整屏原图");
        const cardsOpen = opens()[1]!;
        const activeCardsItem = cardsOpen.gallery[cardsOpen.activeIndex]!;
        expect(activeCardsItem).toMatchObject({
            src: "http://127.0.0.1:4491/a/p/main/artifacts/board/img/cards.webp",
            questionId: "q-cards",
            initialMarkId: "marks/c.json#1",
        });
        expect(cardsOpen.gallery.filter((item) => item.src.endsWith("/img/cards.webp"))).toHaveLength(1);
        expect(activeCardsItem.agentMarks).toHaveLength(2);
    });

    test("宿主 useArtifactBridge 透传 questionId / initialMarkId，并把 nbdev:page-error 转给 onPageError（t29 第 2 批）", () => {
        const frame = {postMessage: () => undefined} as unknown as Window;
        const draft = ref<AnswerDraft>(emptyAnswerDraft());
        const opened: Array<{gallery: LightboxImageItem[]; activeIndex: number}> = [];
        const errors: string[] = [];
        const scope = effectScope();
        scopes.push(scope);
        scope.run(() =>
            useArtifactBridge({
                frame: () => frame,
                questions: () => null,
                draft,
                disabledReason: () => null,
                onLightboxOpen: (payload) => opened.push(payload),
                onPageError: (message) => errors.push(message),
            }),
        );
        const receive = (data: PageMessage) => window.dispatchEvent(Object.assign(new Event("message"), {data, source: frame}));
        receive({type: "nbdev:ready"});
        receive({
            type: "nbdev:lightbox-open",
            activeIndex: 0,
            gallery: [{
                src: "http://127.0.0.1:4491/a/p/main/artifacts/board/img/a.webp",
                alt: "a",
                caption: "图 A",
                selector: "img",
                page: null,
                naturalWidth: 1200,
                naturalHeight: 800,
                agentMarks: [],
                hiddenCategories: [],
                comparePartnerIndex: null,
                compareRole: null,
                questionId: "q1",
                initialMarkId: "marks/a.json#0",
            }],
        });
        expect(opened[0]?.gallery[0]).toMatchObject({questionId: "q1", initialMarkId: "marks/a.json#0"});

        receive({type: "nbdev:page-error", message: "ReferenceError: foo is not defined"});
        expect(errors).toEqual(["ReferenceError: foo is not defined"]);
    });
});
