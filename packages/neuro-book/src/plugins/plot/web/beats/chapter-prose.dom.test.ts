/**
 * “稿子”页（docs/specs/plot/author-ui.md 输出 41）：真实的面板与世界，写作插件那一侧用 Lab 的样本（`lab/prose-sample.ts`，照
 * `ChapterDraft` 的合同走）。真的写、真的落盘由 `e2e/chapter-write.e2e.ts` 走。
 */

import {describe, expect, it} from "vitest";
import {shallowRef} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createProseSample} from "../lab/prose-sample";
import type {ProseSampleKind} from "../lab/prose-sample";
import {chapterFile, chapterPlotVenue, cleanups, pickMenu, seed, setupWorld, show, WAIT} from "../testing/chapter-plot";
import type {ChapterWriting} from "./chapter-write";

chapterPlotVenue();

async function onProse(kind: ProseSampleKind, {tick = 0}: {readonly tick?: number} = {}) {
    const world = await setupWorld();
    await seed(world.other);
    const sample = createProseSample(kind, {tick});
    cleanups.push(sample.dispose);
    const settings: string[] = [];
    // 第 2 章有稿，别的章没有。
    const none = createProseSample("none");
    const writing: ChapterWriting = {
        enabled: shallowRef(true),
        open: (address) => {
            const at = shallowRef(sample.draft);
            return new Proxy(at, {get: (target, key, receiver) => (key === "value" ? (address.value === chapterFile("2") ? sample.draft : none.draft) : Reflect.get(target, key, receiver))});
        },
        addressOf: async (chapter) => chapterFile(chapter),
        show: async () => true,
        openSettings: (which) => void settings.push(which),
    };
    const shown = show(world, "2", undefined, null, writing);
    const {wrapper} = shown;
    await waitUntil("节拍读到了", () => shown.items().length === 3, WAIT);
    const tab = () => wrapper.find("[data-tab-value='prose']");
    const rows = () => wrapper.findAll("[data-prose-version]");
    const row = (version: number) => wrapper.get(`[data-prose-version="${String(version)}"]`);
    const at = (): string => wrapper.get("[data-cheat-pane]").attributes("data-cheat-pane")!;
    const primary = () => wrapper.find<HTMLButtonElement>("[data-prose-use]");
    const dialog = () => document.querySelector<HTMLElement>("[role='alertdialog']");
    const press = (label: string): void => [...dialog()!.querySelectorAll("button")].find((button) => button.textContent?.includes(label))!.click();
    if (kind !== "none") await shown.go("prose");
    return {...shown, sample, settings, tab, rows, row, at, primary, dialog, press};
}
type Venue = Awaited<ReturnType<typeof onProse>>;
/** 每一行从上到下：标题与记号、开头一句、怎么来的。 */
const said = (venue: Venue): readonly (readonly string[])[] => venue.rows().map((row) => [row.get(".cpp-head").text(), row.get(".cpp-opening").text(), row.get(".cpp-origin > span").text()]);

describe("稿子页", () => {
    it("没写过的章没有这一页；写过的章写着有几版，换到没写过的章页签收掉、回到节拍", async () => {
        const venue = await onProse("review");
        expect(venue.tab().text()).toBe("稿子2");
        expect(venue.tab().get(".ccv-tab__icon").classes()).toContain("i-lucide-file-text");
        expect(venue.wrapper.get("[data-prose-sheet] [data-cheat-sheet-count]").text()).toBe("共 2 版");
        venue.activeDocument.value = chapterFile("3");
        await waitUntil("收掉了", () => !venue.tab().exists() && ["beats", "draft"].includes(venue.at()), WAIT);
        venue.activeDocument.value = chapterFile("2");
        await waitUntil("又有了", () => venue.tab().exists(), WAIT);
    });

    it("一版一行：第几版、字数、开头一句、怎么来的；正看着的标出来，点别的一行只是翻看，不写进正文", async () => {
        const venue = await onProse("review");
        expect(said(venue)).toEqual([
            ["第 1 版169 字", expect.stringContaining("“雨是从傍晚开始大起来的"), "照节拍写"],
            ["第 2 版124 字正在看", expect.stringMatching(/^“你跟了我一路。”/u), "照第 1 版改“对话硬一点，星瑾别太快松口”"],
        ]);
        expect(venue.primary().text()).toBe("用这一版");
        await venue.row(1).get("[data-prose-view]").trigger("click");
        expect(venue.row(1).attributes("data-viewing")).toBe("");
        expect(venue.row(2).attributes("data-viewing")).toBeUndefined();
        expect(venue.sample.paper.value).toContain("雨是从傍晚");
        expect(venue.sample.draft.versions.value!.some((version) => version.active)).toBe(false);
        expect(venue.wrapper.get("[data-prose-refine-text]").attributes("placeholder")).toContain("第 1 版");
    });

    it("用了一版：回到节拍页，底栏说对上了哪些、能撤回，这一页还在；撤回以后又是没用过的样子", async () => {
        const venue = await onProse("review");
        await venue.primary().trigger("click");
        await waitUntil("回到节拍", () => venue.at() === "beats" && venue.wrapper.find("[data-cheat-write='used']").exists());
        expect(venue.tab().exists()).toBe(true);
        expect(venue.sample.draft.versions.value!.find((version) => version.active)?.version).toBe(2);
        await venue.wrapper.get("[data-cheat-undo-match]").trigger("click");
        await waitUntil("撤回了", () => venue.sample.draft.applied.value === null);
        expect(venue.sample.draft.versions.value!.some((version) => version.active)).toBe(false);
    });

    it("作者改过字：先摆出他写的那几处再问；先不换就一个字不动，点头才换", async () => {
        const venue = await onProse("edited");
        expect(venue.row(1).get(".cpp-head").text()).toBe("第 1 版169 字正在用手改过正在看");
        expect(venue.primary().text()).toBe("继续用这版");
        await venue.row(2).get("[data-prose-swap]").trigger("click");
        await waitUntil("问了", () => venue.dialog() !== null);
        expect(venue.dialog()!.textContent).toContain("换成第 2 版，会盖掉你改过的字");
        expect(venue.dialog()!.textContent).toContain("他没有喊她的名字，只是把伞收了");
        // 问的时候稿纸上画的就是要换的这一版。
        expect(venue.row(2).attributes("data-viewing")).toBe("");
        venue.press("先不换");
        await waitUntil("收了", () => venue.dialog() === null);
        expect([venue.at(), venue.sample.draft.versions.value!.find((version) => version.active)?.version]).toEqual(["prose", 1]);

        await waitUntil("能点", () => !venue.primary().element.disabled && venue.primary().text() === "换成第 2 版");
        await venue.primary().trigger("click");
        await waitUntil("又问了", () => venue.dialog() !== null);
        venue.press("换成第 2 版");
        await waitUntil("换了", () => venue.sample.draft.versions.value!.find((version) => version.active)?.version === 2);
        await waitUntil("回到节拍", () => venue.at() === "beats");
    });

    it("会换掉整章的，按钮就写明、点了还要问", async () => {
        const whole = await onProse("whole");
        expect(whole.primary().text()).toBe("用这一版，换掉整章");
        await whole.primary().trigger("click");
        await waitUntil("问了", () => whole.dialog() !== null);
        expect(whole.dialog()!.textContent).toContain("会换掉整章正文");
        whole.press("先不换");
        await waitUntil("收了", () => whole.dialog() === null);
        expect(whole.sample.draft.versions.value!.some((version) => version.active)).toBe(false);
    });

    it("找不到原来那段时给“接到最后”，点了才接", async () => {
        const missing = await onProse("missing");
        await missing.row(2).get("[data-prose-swap]").trigger("click");
        await waitUntil("问了", () => missing.dialog()?.textContent?.includes("找不到原来那一段了") === true);
        missing.press("接到最后");
        await waitUntil("接上了", () => missing.sample.draft.versions.value!.find((version) => version.active)?.version === 2);
    });

    it("照这版说一句再改：多出正在写的那一行，翻不了别的版、没有主按钮；停下以后它还在原处，记着那句要求", async () => {
        const venue = await onProse("review", {tick: 5});
        await venue.wrapper.get("[data-prose-refine-text]").setValue("  结尾再冷一点 ");
        await venue.wrapper.get("[data-prose-refine]").trigger("submit");
        await waitUntil("在写", () => venue.rows().length === 3 && venue.row(3).text().includes("正在写第 3 版"));
        expect(venue.primary().exists()).toBe(false);
        expect(venue.tab().text()).toBe("稿子");
        expect(venue.row(1).get<HTMLButtonElement>("[data-prose-view]").element.disabled).toBe(true);
        await waitUntil("有字了", () => !venue.wrapper.get("[data-prose-progress]").text().includes(" 0 字"));
        const element = venue.row(3).element;
        await venue.wrapper.get("[data-prose-stop]").trigger("click");
        await waitUntil("停下了", () => venue.row(3).text().includes("半截稿"));
        expect(venue.row(3).element).toBe(element);
        expect(venue.row(3).get(".cpp-origin").text()).toContain("照第 2 版改“结尾再冷一点”");
        expect(venue.wrapper.get<HTMLInputElement>("[data-prose-refine-text]").element.value).toBe("");
    });

    it("全部不要收在三个点里：点了稿纸回到正文，各版还在；没有在等的就没有这一项", async () => {
        const venue = await onProse("review");
        await pickMenu(venue.wrapper.get("[data-prose-more]").element, "全部不要");
        await waitUntil("回到正文", () => venue.sample.paper.value === null);
        expect([venue.rows().length, venue.primary().exists()]).toEqual([2, false]);
        await venue.row(1).get("[data-prose-view]").trigger("click");
        expect(venue.primary().text()).toBe("用这一版");
    });

    it("一版都没写出来：说原因、留着那句交代；回节拍时它放回“交代”里", async () => {
        const first = await onProse("fail-first");
        expect(first.wrapper.get("[data-prose-notice='first']").text()).toContain("刚才交代的“对话硬一点，星瑾别太快松口”还留着");
        expect(first.rows()).toHaveLength(0);
        await first.wrapper.get("[data-prose-back]").trigger("click");
        await waitUntil("回到节拍", () => first.at() === "beats" && first.wrapper.find("[data-cheat-prewrite]").exists());
        await first.wrapper.get("[data-cheat-prewrite]").trigger("click");
        await waitUntil("话还在", () => document.querySelector<HTMLTextAreaElement>("[data-prewrite-text]")?.value === "对话硬一点，星瑾别太快松口");
    });

    it("新的一版没写出来时旧的几版照旧，看过原因能收掉", async () => {
        const kept = await onProse("fail-keep");
        expect(kept.wrapper.get("[data-prose-notice='again']").text()).toContain("新一版没写出来");
        expect([kept.rows().length, kept.primary().text()]).toEqual([2, "用这一版"]);
        await kept.wrapper.get("[data-prose-dismiss]").trigger("click");
        await waitUntil("收了", () => !kept.wrapper.find("[data-prose-notice]").exists());
    });

    it("没接模型时主按钮是去接模型", async () => {
        const noModel = await onProse("no-model");
        await noModel.wrapper.get("[data-prose-settings]").trigger("click");
        expect(noModel.settings).toEqual(["roles"]);
    });

    it("交代碰到保密的事，在那一行里说没给写手看", async () => {
        const withheld = await onProse("withheld");
        expect(withheld.row(1).get(".cpp-origin").text()).toContain("交代里写到了要保密的事，没给写手看");
    });

    it("离开这一页时稿纸回到在用的那一版", async () => {
        const venue = await onProse("used");
        await venue.row(3).get("[data-prose-view]").trigger("click");
        expect(venue.sample.paper.value).toContain("钟楼的木梯少了两级");
        await venue.go("beats");
        await waitUntil("回到在用的", () => venue.sample.draft.viewing.value === "run-1");
    });
});

describe("写之前交代一句", () => {
    it("常用说法只填字不开写，接在已有的后面、不重复填；回车开写，带着那句与要不要润，格子清空", async () => {
        const venue = await onProse("none");
        const started: unknown[] = [];
        const {start} = venue.sample.draft;
        Object.assign(venue.sample.draft, {start: (input: Parameters<typeof start>[0]) => {
            started.push(input);
            return start(input);
        }});
        await venue.wrapper.get("[data-cheat-prewrite]").trigger("click");
        const box = (): HTMLTextAreaElement | null => document.querySelector("[data-prewrite-text]");
        await waitUntil("开了", () => box() !== null);
        const fill = async (phrase: string, words: string): Promise<void> => {
            document.querySelector<HTMLElement>(`[data-prewrite-phrase='${phrase}']`)!.click();
            await waitUntil("填上了", () => box()!.value === words);
        };
        await fill("hard", "对话硬一点");
        await fill("fast", "对话硬一点，节奏拉快");
        await fill("hard", "对话硬一点，节奏拉快");
        expect(started).toEqual([]);
        document.querySelector<HTMLInputElement>("[data-prewrite] input[type='checkbox']")!.click();
        // 输入法选字的那一下回车不算。
        box()!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", isComposing: true, bubbles: true}));
        expect(started).toEqual([]);
        box()!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await waitUntil("开始写，翻到稿子页", () => venue.at() === "prose" && venue.wrapper.find("[data-prose-stop]").exists());
        expect(started).toEqual([{targetWords: null, review: true, instruction: "对话硬一点，节奏拉快"}]);
        await venue.go("beats");
        await waitUntil("在写时没有入口", () => !venue.wrapper.find("[data-cheat-prewrite]").exists());
    });
});
