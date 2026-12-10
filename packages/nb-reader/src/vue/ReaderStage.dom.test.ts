/**
 * 阅读舞台的行为：滚动模式的块与气泡、点击判定的结果、分页的装页与翻页、重排保持阅读位置、空态与加载态、纸面的 color-scheme。
 *
 * happy-dom 没有真实布局，分页测试靠布局替身：`getBoundingClientRect` 对测量层的块返回固定高度、对章扉容器返回固定高度，
 * 分页体的 `clientWidth`、`clientHeight` 给定值。期望的页数用同样的输入直接调核心的 `paginateBlocks` 算出来对照，
 * 所以替身与装页合同对得上；真实布局、指针与滚动的验证在 Lab 的 Playwright 用例里。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";

import {paginateBlocks} from "../pagination";
import {DEFAULT_READER_PREFS} from "../prefs";
import type {ReaderPrefs} from "../prefs";
import type {ReaderBlock} from "../source";
import ReaderStage from "./ReaderStage.vue";
import {computeStageMetrics} from "./stage/metrics";
import type {ReaderChapterMeta} from "./types";

type Props = InstanceType<typeof ReaderStage>["$props"];

const CHAPTER: ReaderChapterMeta = {
    id: "c38",
    title: "第三十八章 夜航",
    volumeTitle: "第二卷",
    ordinal: "第三十八章",
    wordCount: 3200,
    updatedAt: "2026-12-01",
    authorNote: "感谢阅读",
    prevChapterId: "c37",
    nextChapterId: "c39",
};

function paragraph(index: number): ReaderBlock {
    return {blockIndex: index, paragraphKey: `p_${index}`, commentable: true, blockType: "paragraph", renderedHtml: `<p>第 ${index} 段正文</p>`};
}

const RULE: ReaderBlock = {blockIndex: 100, paragraphKey: null, commentable: false, blockType: "hr", renderedHtml: "<hr>"};

function blocksOf(count: number): ReaderBlock[] {
    return Array.from({length: count}, (_, index) => paragraph(index));
}

function source(blocks: readonly ReaderBlock[]): Props["source"] {
    return {kind: "blocks", blocks};
}

function prefs(overrides: Partial<ReaderPrefs> = {}): ReaderPrefs {
    return {...DEFAULT_READER_PREFS, ...overrides};
}

const mounted: Array<VueWrapper> = [];

function stage(overrides: Partial<Props> = {}) {
    const wrapper = mount(ReaderStage, {
        attachTo: document.body,
        props: {source: source(blocksOf(6)), chapter: CHAPTER, prefs: prefs(), effectiveMode: "scroll", isMobile: false, barsOpen: false, ...overrides},
    });
    mounted.push(wrapper);
    return wrapper;
}

/** 布局替身：测量层的块与章扉的高度，以及分页体的尺寸。 */
const LAYOUT = {blockHeight: 140, folioHeight: 80, tailHeight: 0, boxWidth: 1000, boxHeight: 760};
let measuredBlockReads = 0;

beforeEach(() => {
    measuredBlockReads = 0;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        let height = 0;
        if (this.hasAttribute("data-measure-idx")) {
            height = LAYOUT.blockHeight;
            measuredBlockReads += 1;
        } else if (this.classList.contains("nbr-measure__folio")) {
            height = LAYOUT.folioHeight;
        } else if (this.classList.contains("nbr-measure__tail")) {
            height = LAYOUT.tailHeight;
        }
        return {x: 0, y: 0, left: 0, top: 0, right: 0, bottom: height, width: 0, height, toJSON: () => ({})} as DOMRect;
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => LAYOUT.boxWidth);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => LAYOUT.boxHeight);
});

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    vi.restoreAllMocks();
    LAYOUT.boxHeight = 760;
    LAYOUT.tailHeight = 0;
});

/** 等一轮装页完成：测量状态变回 ready。 */
async function untilReady(wrapper: VueWrapper): Promise<void> {
    await vi.waitFor(() => expect(wrapper.get("[data-reader-stage]").attributes("data-measure-state")).toBe("ready"));
}

/** 与舞台同样的输入直接问核心：这份内容在替身高度下应该装成几页。 */
function expectedPages(blocks: readonly ReaderBlock[], overrides: {isSpread?: boolean; prefsOverrides?: Partial<ReaderPrefs>} = {}) {
    const p = prefs(overrides.prefsOverrides);
    const metrics = computeStageMetrics({isMobile: false, isSpread: overrides.isSpread ?? false, fontSize: p.fontSize, measure: p.measure, boxWidth: LAYOUT.boxWidth, boxHeight: LAYOUT.boxHeight});
    return paginateBlocks(
        blocks.map((block) => ({block, heightPx: LAYOUT.blockHeight})),
        {pageHeightPx: metrics.pageHeight, folioHeightPx: LAYOUT.folioHeight + 24, fontSize: p.fontSize, paraSpacing: p.paraSpacing, tailHeightPx: overrides.isSpread ? 0 : LAYOUT.tailHeight},
    );
}

function expectedPageCount(blocks: readonly ReaderBlock[], overrides: {isSpread?: boolean; prefsOverrides?: Partial<ReaderPrefs>} = {}): number {
    return expectedPages(blocks, overrides).length;
}

const attr = (wrapper: VueWrapper, name: string) => wrapper.get("[data-reader-stage]").attributes(name);
const visibleBlockIndexes = (wrapper: VueWrapper) => wrapper.findAll("[data-reader-leaf] [data-block-index], [data-reader-scroll-body] [data-block-index]").map((row) => Number(row.attributes("data-block-index")));

describe("滚动模式", () => {
    it("整章的块与章扉都渲染出来，正文列带 data-reader-prose", () => {
        const wrapper = stage({source: source([...blocksOf(5), RULE])});
        expect(attr(wrapper, "data-stage-mode")).toBe("scroll");
        expect(wrapper.findAll("[data-block-index]").map((row) => row.attributes("data-block-index"))).toEqual(["0", "1", "2", "3", "4", "100"]);
        expect(wrapper.get("h1").text()).toBe("第三十八章 夜航");
        expect(wrapper.find("[data-reader-prose]").exists()).toBe(true);
        expect(wrapper.get("[data-folio-style]").attributes("data-folio-style")).toBe("centered");
        // 一万字以下写整数，作者的话在章末。
        expect(wrapper.text()).toContain("3200 字");
        expect(wrapper.get("[data-reader-author-note]").text()).toContain("感谢阅读");
    });

    it("一万字以上按语言缩写", () => {
        const wrapper = stage({chapter: {...CHAPTER, wordCount: 12_345}});
        expect(wrapper.get("[data-folio-style]").text()).toContain("1.2万字");
    });

    it("可评论的块有气泡，分隔线没有；没传评论数（没有评论能力）时一个气泡都没有", () => {
        const blocks = [...blocksOf(2), RULE];
        const withComments = stage({source: source(blocks), paragraphCommentCounts: {p_0: 3}});
        expect(withComments.findAll("[data-reader-comment-bubble]").map((bubble) => bubble.attributes("data-para-bubble"))).toEqual(["p_0", "p_1"]);
        expect(withComments.get('[data-para-bubble="p_0"]').text()).toBe("3");
        expect(withComments.find('[data-block-index="100"] [data-reader-comment-bubble]').exists()).toBe(false);

        // 只有后端标成可评论的段落有气泡：小标题这类块即使带了段落键也没有。
        const heading: ReaderBlock = {blockIndex: 7, paragraphKey: "h_7", commentable: false, blockType: "heading", renderedHtml: "<h2>小节</h2>"};
        const mixed = stage({source: source([paragraph(0), heading]), paragraphCommentCounts: {}});
        expect(mixed.findAll("[data-reader-comment-bubble]").map((bubble) => bubble.attributes("data-para-bubble"))).toEqual(["p_0"]);

        const withoutAbility = stage({source: source(blocks)});
        expect(withoutAbility.find("[data-reader-comment-bubble]").exists()).toBe(false);
    });

    it("点气泡只发出打开该段评论的事件，不当作点正文；点链接发出 link-click 并拦住跳转", async () => {
        const wrapper = stage({source: source([{...paragraph(0), renderedHtml: '<p>见<a href="https://example.com/x">这里</a></p>'}, paragraph(1)]), paragraphCommentCounts: {}});
        await wrapper.get('[data-para-bubble="p_1"]').trigger("click");
        expect(wrapper.emitted("open-paragraph-comments")).toEqual([["p_1"]]);
        // 气泡的点击在气泡上就截住了，不会再走点正文的判定。
        expect(wrapper.emitted("tap")).toBeUndefined();

        const link = wrapper.get("a");
        const click = new MouseEvent("click", {bubbles: true, cancelable: true});
        link.element.dispatchEvent(click);
        expect(click.defaultPrevented).toBe(true);
        expect(wrapper.emitted("link-click")).toEqual([[{href: "https://example.com/x", text: "这里"}]]);
    });

    it("点正文空白：栏收着发出 toggle-bars，栏开着发出 close-bars", async () => {
        const wrapper = stage();
        await wrapper.get("[data-reader-track]").trigger("click");
        expect(wrapper.emitted("tap")?.at(-1)).toEqual(["toggle-bars"]);
        await wrapper.setProps({barsOpen: true});
        await wrapper.get("[data-reader-track]").trigger("click");
        expect(wrapper.emitted("tap")?.at(-1)).toEqual(["close-bars"]);
    });

    it("章末的上一章、下一章按钮发出事件；没有对应章时禁用", async () => {
        const wrapper = stage({chapter: {...CHAPTER, prevChapterId: null}});
        const prev = wrapper.get('[data-reader-nav="prev-chapter"]');
        expect(prev.attributes("disabled")).toBeDefined();
        await wrapper.get('[data-reader-nav="next-chapter"]').trigger("click");
        expect(wrapper.emitted("next-chapter")).toHaveLength(1);
        expect(wrapper.emitted("prev-chapter")).toBeUndefined();
    });

    it("chapter-end 插槽放在章末，不给时没有这一区", () => {
        const without = stage();
        expect(without.find(".nbr-chapter-end").exists()).toBe(false);
        const withSlot = mount(ReaderStage, {
            attachTo: document.body,
            props: {source: source(blocksOf(2)), chapter: CHAPTER, prefs: prefs(), effectiveMode: "scroll", isMobile: false, barsOpen: false},
            slots: {"chapter-end": '<section data-test="end">章评</section>'},
        });
        mounted.push(withSlot);
        expect(withSlot.get('[data-test="end"]').text()).toBe("章评");
    });

    it("手机收栏时贴底有进度线，栏展开时它淡出", async () => {
        const wrapper = stage({isMobile: true});
        const line = wrapper.get("[data-reader-mobile-progress-line]");
        expect(line.classes()).not.toContain("is-hidden");
        await wrapper.setProps({barsOpen: true});
        expect(wrapper.get("[data-reader-mobile-progress-line]").classes()).toContain("is-hidden");
    });
});

describe("空态与加载态", () => {
    it("加载中画骨架并标 data-reader-state=loading", () => {
        const wrapper = stage({loading: true});
        expect(wrapper.get("[data-reader-state]").attributes("data-reader-state")).toBe("loading");
        expect(wrapper.find("[data-block-index]").exists()).toBe(false);
        expect(wrapper.text()).toContain("正在加载章节");
    });

    it("没有章时画“章节不存在”，宿主给的标题优先；点返回发出 back-from-missing", async () => {
        const wrapper = stage({chapter: null, missingTitle: "这一章被撤回了"});
        expect(wrapper.get('[data-reader-state="missing"]').text()).toContain("这一章被撤回了");
        await wrapper.get("button").trigger("click");
        expect(wrapper.emitted("back-from-missing")).toHaveLength(1);
    });

    it("内容来源不是块序列时画“暂不支持”", () => {
        const wrapper = stage({source: {kind: "epub"} as unknown as Props["source"]});
        expect(wrapper.get('[data-reader-state="unsupported"]').text()).toContain("暂不支持这种内容");
    });
});

describe("纸面的 color-scheme", () => {
    it("偏好为浅色与深色时舞台根带不同的 color-scheme，跟随时沿用宿主主题", async () => {
        const wrapper = stage({prefs: prefs({theme: "light"})});
        const root = () => wrapper.get("[data-reader-stage]").element as HTMLElement;
        expect(root().style.getPropertyValue("color-scheme")).toBe("light");
        await wrapper.setProps({prefs: prefs({theme: "dark"})});
        expect(root().style.getPropertyValue("color-scheme")).toBe("dark");
        await wrapper.setProps({prefs: prefs({theme: "follow"})});
        expect(root().style.getPropertyValue("color-scheme")).toContain("var(--color-scheme");
    });

    it("排版参数换成 --nb-reader-* 变量交给块渲染", () => {
        const wrapper = stage({prefs: prefs({fontSize: 19, lineHeight: 2.05, paraSpacing: 1.35, fontFamily: "sans"})});
        const root = wrapper.get("[data-reader-stage]").element as HTMLElement;
        expect(root.style.getPropertyValue("--nb-reader-font-size")).toBe("19px");
        expect(root.style.getPropertyValue("--nb-reader-line-height")).toBe("2.05");
        expect(root.style.getPropertyValue("--nb-reader-para-spacing")).toBe("1.35");
        expect(root.style.getPropertyValue("--nb-reader-font-family")).toBe("var(--font-ui)");
    });

    it("字体三选：宋体与楷体先取内置字体族、以主题字体收尾，黑体取界面字体；楷体不合成粗体，加粗字重随字体", async () => {
        const wrapper = stage({prefs: prefs({fontFamily: "serif"})});
        const root = () => wrapper.get("[data-reader-stage]").element as HTMLElement;
        const read = () => ({
            family: root().style.getPropertyValue("--nb-reader-font-family"),
            strong: root().style.getPropertyValue("--nb-reader-strong-weight"),
            synthesis: root().style.getPropertyValue("font-synthesis-weight"),
        });
        expect(read()).toEqual({family: '"Noto Serif SC", var(--font-display)', strong: "700", synthesis: "auto"});
        await wrapper.setProps({prefs: prefs({fontFamily: "kai"})});
        expect(read()).toEqual({family: '"LXGW WenKai GB Screen", KaiTi, STKaiti, "Kaiti SC", var(--font-display)', strong: "400", synthesis: "none"});
        await wrapper.setProps({prefs: prefs({fontFamily: "sans"})});
        expect(read()).toEqual({family: "var(--font-ui)", strong: "var(--weight-medium)", synthesis: "auto"});
    });
});

describe("分页模式", () => {
    const BLOCKS = blocksOf(24);

    it("按块高装页：页数与核心 paginateBlocks 的结果一致，测量层不留着块节点", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        const total = expectedPageCount(BLOCKS);
        expect(total).toBeGreaterThan(2);
        expect(attr(wrapper, "data-page-count")).toBe(String(total));
        expect(attr(wrapper, "data-current-page")).toBe("1");
        expect(wrapper.get("[data-reader-measure-layer]").findAll("[data-measure-idx]")).toHaveLength(0);
        // 首页有章扉，且只渲染这一页的块。
        expect(wrapper.find("[data-reader-leaf] h1").exists()).toBe(true);
        expect(visibleBlockIndexes(wrapper).length).toBeLessThan(BLOCKS.length);
    });

    it("翻页发出 page-change 与 progress，页码跟着变；末页再往后发出 next-chapter，首页再往前发出 prev-chapter", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        const total = Number(attr(wrapper, "data-page-count"));
        const first = wrapper.emitted("page-change")!.length;

        await wrapper.get('[data-reader-pager="next"]').trigger("click");
        expect(attr(wrapper, "data-current-page")).toBe("2");
        const change = wrapper.emitted("page-change")!.at(-1)![0] as {pageIndex: number; totalPages: number; firstBlockIndex: number};
        expect(wrapper.emitted("page-change")!.length).toBe(first + 1);
        expect(change).toMatchObject({pageIndex: 1, totalPages: total});
        expect(wrapper.emitted("progress")!.at(-1)![0]).toMatchObject({percent: Math.round((1 / (total - 1)) * 100), firstBlockIndex: change.firstBlockIndex});

        await wrapper.get('[data-reader-pager="prev"]').trigger("click");
        expect(attr(wrapper, "data-current-page")).toBe("1");
        await wrapper.get('[data-reader-pager="prev"]').trigger("click");
        expect(wrapper.emitted("prev-chapter")).toHaveLength(1);

        (wrapper.vm as unknown as {jumpToPage(index: number): void}).jumpToPage(total - 1);
        await flushPromises();
        expect(attr(wrapper, "data-current-page")).toBe(String(total));
        await wrapper.get('[data-reader-pager="next"]').trigger("click");
        expect(wrapper.emitted("next-chapter")).toHaveLength(1);
        // 末页底部有下一章；没有评论能力（不传段评数表）时没有本章评论。
        expect(wrapper.find('[data-reader-nav="next-chapter"]').exists()).toBe(true);
        expect(wrapper.find("[data-paged-chapter-comments]").exists()).toBe(false);
    });

    it("跳到末页：装页未完成时排队，装完后落在最后一页；对开时落在最后一对的左页", async () => {
        const single = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        (single.vm as unknown as {jumpToLastPage(): void}).jumpToLastPage();
        await untilReady(single);
        expect(attr(single, "data-current-page")).toBe(attr(single, "data-page-count"));

        const spread = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-spread"}), effectiveMode: "paged-spread"});
        await untilReady(spread);
        (spread.vm as unknown as {jumpToLastPage(): void}).jumpToLastPage();
        await flushPromises();
        const total = Number(attr(spread, "data-page-count"));
        expect(Number(attr(spread, "data-current-page"))).toBe(total % 2 === 0 ? total - 1 : total);
    });

    it("有评论能力时，分页末页有本章评论入口", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single", paragraphCommentCounts: {}, chapterCommentCount: 4});
        await untilReady(wrapper);
        (wrapper.vm as unknown as {jumpToPage(index: number): void}).jumpToPage(Number(attr(wrapper, "data-page-count")) - 1);
        await flushPromises();
        expect(wrapper.get("[data-paged-chapter-comments]").text()).toContain("4");
    });

    it("点正文空白：桌面分页只切栏", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        await wrapper.get("[data-reader-track]").trigger("click");
        expect(wrapper.emitted("tap")?.at(-1)).toEqual(["toggle-bars"]);
        expect(attr(wrapper, "data-current-page")).toBe("1");
    });

    it("第一轮装页完成前宿主发来的跳转不丢，装完后执行", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        (wrapper.vm as unknown as {jumpToPage(index: number): void}).jumpToPage(2);
        await untilReady(wrapper);
        expect(attr(wrapper, "data-current-page")).toBe("3");
    });

    it("起始块序号在分页里也生效：装完页后落在含该块的页", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single", initialBlockIndex: 20});
        await untilReady(wrapper);
        expect(visibleBlockIndexes(wrapper)).toContain(20);
    });

    it("重排保持阅读位置：字号变了重新装页，仍停在含原首块的页", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        (wrapper.vm as unknown as {jumpToPage(index: number): void}).jumpToPage(2);
        await flushPromises();
        const anchorBlock = visibleBlockIndexes(wrapper)[0]!;
        const versionBefore = Number(attr(wrapper, "data-measure-version"));

        await wrapper.setProps({prefs: prefs({mode: "paged-single", fontSize: 21})});
        await vi.waitFor(() => expect(Number(attr(wrapper, "data-measure-version"))).toBeGreaterThan(versionBefore));
        await untilReady(wrapper);
        expect(attr(wrapper, "data-page-count")).toBe(String(expectedPageCount(BLOCKS, {prefsOverrides: {fontSize: 21}})));
        expect(visibleBlockIndexes(wrapper)).toContain(anchorBlock);
    });

    it("换字体会重新量块；字体加载完成（loadingdone）后也重新量，页数与新块高一致", async () => {
        const fontSet = new EventTarget() as EventTarget & {status: string; ready: Promise<unknown>};
        fontSet.status = "loaded";
        fontSet.ready = Promise.resolve(fontSet);
        Object.defineProperty(document, "fonts", {configurable: true, value: fontSet});
        try {
            const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
            await untilReady(wrapper);
            const pagesBefore = Number(attr(wrapper, "data-page-count"));

            // 换字体族：缓存的块高按旧字体量的，必须重新量。
            const versionAfterMount = Number(attr(wrapper, "data-measure-version"));
            await wrapper.setProps({prefs: prefs({mode: "paged-single", fontFamily: "kai"})});
            await vi.waitFor(() => expect(Number(attr(wrapper, "data-measure-version"))).toBeGreaterThan(versionAfterMount));
            await untilReady(wrapper);

            // 字体片后到：浏览器发 loadingdone，块变高（替身里把块高调大），分页要跟着变。
            const versionBeforeLoad = Number(attr(wrapper, "data-measure-version"));
            LAYOUT.blockHeight = 280;
            fontSet.dispatchEvent(new Event("loadingdone"));
            await vi.waitFor(() => expect(Number(attr(wrapper, "data-measure-version"))).toBeGreaterThan(versionBeforeLoad));
            await untilReady(wrapper);
            expect(Number(attr(wrapper, "data-page-count"))).toBeGreaterThan(pagesBefore);
        } finally {
            LAYOUT.blockHeight = 140;
            Reflect.deleteProperty(document, "fonts");
        }
    });

    it("只变高度（块高仍在缓存里）时重新装页但不重新量块", async () => {
        const resizeCallbacks: Array<(entries: unknown[]) => void> = [];
        vi.stubGlobal(
            "ResizeObserver",
            class {
                constructor(callback: (entries: unknown[]) => void) {
                    resizeCallbacks.push(callback);
                }
                observe(): void {}
                disconnect(): void {}
            },
        );
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        const readsAfterFirst = measuredBlockReads;
        const pagesBefore = Number(attr(wrapper, "data-page-count"));
        const versionBefore = Number(attr(wrapper, "data-measure-version"));

        LAYOUT.boxHeight = 1400;
        resizeCallbacks.forEach((callback) => callback([{contentRect: {width: LAYOUT.boxWidth, height: 1400}}]));
        await vi.waitFor(() => expect(Number(attr(wrapper, "data-measure-version"))).toBeGreaterThan(versionBefore));
        expect(measuredBlockReads).toBe(readsAfterFirst);
        expect(Number(attr(wrapper, "data-page-count"))).toBeLessThan(pagesBefore);
        expect(attr(wrapper, "data-page-count")).toBe(String(expectedPageCount(BLOCKS)));
        vi.unstubAllGlobals();
    });

    it("换章后旧章的页作废，新章装完再显示", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        (wrapper.vm as unknown as {jumpToPage(index: number): void}).jumpToPage(2);
        await flushPromises();
        const next = blocksOf(8).map((block) => ({...block, blockIndex: block.blockIndex + 500, paragraphKey: `n_${block.blockIndex}`}));
        await wrapper.setProps({chapter: {...CHAPTER, id: "c39"}, source: source(next), chapterTransitionKey: 1});
        await vi.waitFor(() => expect(attr(wrapper, "data-measure-state")).toBe("ready"));
        expect(attr(wrapper, "data-current-page")).toBe("1");
        expect(attr(wrapper, "data-page-count")).toBe(String(expectedPageCount(next)));
        expect(visibleBlockIndexes(wrapper).every((index) => index >= 500)).toBe(true);
    });

    it("双页对开：页码按左页起算，读数写页码范围", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-spread"}), effectiveMode: "paged-spread"});
        await untilReady(wrapper);
        expect(attr(wrapper, "data-stage-mode")).toBe("paged-spread");
        expect(attr(wrapper, "data-page-count")).toBe(String(expectedPageCount(BLOCKS, {isSpread: true})));
        expect(wrapper.find('[data-reader-leaf="left"]').exists()).toBe(true);
        expect(wrapper.find('[data-reader-leaf="right"]').exists()).toBe(true);
        expect(wrapper.get("[data-reader-page-indicator]").text()).toMatch(/第 1–2 \/ \d+ 页/u);
        await wrapper.get('[data-reader-pager="next"]').trigger("click");
        expect(attr(wrapper, "data-current-page")).toBe("3");
    });

    /** 在替身高度下找一份对开页数奇偶性符合要求、至少两对的块。 */
    function spreadBlocksWithPageParity(parity: "even" | "odd"): ReaderBlock[] {
        const count = Array.from({length: 40}, (_, index) => index + 8).find((n) => {
            const total = expectedPageCount(blocksOf(n), {isSpread: true});
            return total >= 4 && total % 2 === (parity === "even" ? 0 : 1);
        })!;
        expect(count).toBeDefined();
        return blocksOf(count);
    }

    /** 点“下一页”直到收尾屏出现，返回点了几次；最多点页数次，免得收尾屏不出现时死循环。 */
    async function flipToChapterEnd(wrapper: VueWrapper): Promise<number> {
        let clicks = 0;
        while (!wrapper.find(".nbr-leaf-end").exists() && clicks < 40) {
            await wrapper.get('[data-reader-pager="next"]').trigger("click");
            clicks += 1;
        }
        return clicks;
    }

    it("双页对开偶数页：末尾多一屏“本章完”，收尾只有一份且下一章按钮在里面，它不算正文页，往回翻回到最后一对正文", async () => {
        const blocks = spreadBlocksWithPageParity("even");
        const pages = expectedPages(blocks, {isSpread: true});
        const wrapper = stage({source: source(blocks), prefs: prefs({mode: "paged-spread"}), effectiveMode: "paged-spread", chapter: {...CHAPTER, authorNote: "感谢阅读"}});
        await untilReady(wrapper);
        const total = pages.length;
        const lastPair = pages.slice(-2).flatMap((page) => page.items.map((item) => item.blockIndex));

        // 翻到最后一对正文时章末还没有收尾；再翻一次才是收尾屏，所以点击次数是对数（含章末对）减一。
        expect(await flipToChapterEnd(wrapper)).toBe(total / 2);
        expect(wrapper.findAll(".nbr-leaf-end")).toHaveLength(1);
        expect(wrapper.findAll("[data-reader-author-note]")).toHaveLength(1);
        expect(wrapper.findAll('[data-reader-nav="next-chapter"]')).toHaveLength(1);
        expect(wrapper.get(".nbr-leaf-end").find('[data-reader-nav="next-chapter"]').exists()).toBe(true);
        // 收尾在左叶，右叶是没有页眉、页码与块的空白纸。
        expect(wrapper.get('[data-reader-leaf="left"]').find(".nbr-leaf-end").exists()).toBe(true);
        const right = wrapper.get('[data-reader-leaf="right"]');
        expect(right.attributes("data-leaf-blank")).toBeDefined();
        expect(right.find("[data-block-index]").exists()).toBe(false);
        expect(right.find(".nbr-running-head").exists()).toBe(false);
        expect(right.get(".nbr-leaf-foot").text()).toBe("");
        expect(wrapper.get('[data-reader-leaf="left"] .nbr-leaf-foot').text()).toBe("");

        // 不算正文页：总页数、页码读数的总数、上报的页下标与进度都不含它，阅读位置仍是最后一对正文的块。
        expect(attr(wrapper, "data-page-count")).toBe(String(total));
        expect(attr(wrapper, "data-current-page")).toBe(String(total - 1));
        expect(wrapper.get("[data-reader-page-indicator]").text()).toBe(`第 ${total} / ${total} 页`);
        expect(wrapper.emitted("page-change")!.at(-1)![0]).toMatchObject({pageIndex: total - 2, totalPages: total});
        expect(wrapper.emitted("progress")!.at(-1)![0]).toMatchObject({percent: 100, firstBlockIndex: pages[total - 2]!.items[0]!.blockIndex});

        // 重排（作者的话变了，缓存键变）后仍停在收尾屏，不被挤回上一对。
        const version = Number(attr(wrapper, "data-measure-version"));
        await wrapper.setProps({chapter: {...CHAPTER, authorNote: "新的作者的话"}});
        await vi.waitFor(() => expect(Number(attr(wrapper, "data-measure-version"))).toBeGreaterThan(version));
        await untilReady(wrapper);
        expect(wrapper.findAll(".nbr-leaf-end")).toHaveLength(1);

        // 在收尾屏上再往后是下一章；往回翻回到最后一对正文，收尾消失。
        await wrapper.get('[data-reader-pager="next"]').trigger("click");
        expect(wrapper.emitted("next-chapter")).toHaveLength(1);
        await wrapper.get('[data-reader-pager="prev"]').trigger("click");
        expect(wrapper.find(".nbr-leaf-end").exists()).toBe(false);
        expect(visibleBlockIndexes(wrapper)).toEqual(lastPair);
        expect(wrapper.get("[data-reader-page-indicator]").text()).toBe(`第 ${total - 1}–${total} / ${total} 页`);
    });

    it("双页对开奇数页：收尾在最后一对的右叶，没有多出来的一屏，页码仍写最后一页", async () => {
        const blocks = spreadBlocksWithPageParity("odd");
        const total = expectedPageCount(blocks, {isSpread: true});
        const wrapper = stage({source: source(blocks), prefs: prefs({mode: "paged-spread"}), effectiveMode: "paged-spread"});
        await untilReady(wrapper);

        expect(await flipToChapterEnd(wrapper)).toBe((total - 1) / 2);
        expect(wrapper.findAll(".nbr-leaf-end")).toHaveLength(1);
        expect(wrapper.get('[data-reader-leaf="right"]').find(".nbr-leaf-end").exists()).toBe(true);
        expect(wrapper.get('[data-reader-leaf="right"]').attributes("data-leaf-blank")).toBeUndefined();
        expect(wrapper.get("[data-reader-page-indicator]").text()).toBe(`第 ${total} / ${total} 页`);
        expect(attr(wrapper, "data-current-page")).toBe(String(total));
        await wrapper.get('[data-reader-pager="next"]').trigger("click");
        expect(wrapper.emitted("next-chapter")).toHaveLength(1);
    });

    it("末页块装得接近满页时，收尾区的高度进分页：最后一块挪到新页，收尾区跟着它", async () => {
        LAYOUT.tailHeight = 220;
        // 在替身高度下找一份“不留收尾区时末页恰好装满、留了就要多一页”的块数，不写死页高账。
        const count = Array.from({length: 30}, (_, index) => index + 1).find((n) => {
            LAYOUT.tailHeight = 0;
            const without = expectedPageCount(blocksOf(n));
            LAYOUT.tailHeight = 220;
            return expectedPageCount(blocksOf(n)) === without + 1;
        })!;
        expect(count).toBeDefined();
        const blocks = blocksOf(count);
        const expected = expectedPages(blocks);

        const wrapper = stage({source: source(blocks), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        expect(attr(wrapper, "data-page-count")).toBe(String(expected.length));
        (wrapper.vm as unknown as {jumpToPage(index: number): void}).jumpToPage(expected.length - 1);
        await flushPromises();
        const lastPage = expected[expected.length - 1]!;
        expect(visibleBlockIndexes(wrapper)).toEqual(lastPage.items.map((item) => item.blockIndex));
        // 真实纸面上的收尾区只有一份：测量层里的那份不带定位属性。
        expect(wrapper.findAll("[data-reader-author-note]")).toHaveLength(1);
        expect(wrapper.findAll('[data-reader-nav="next-chapter"]')).toHaveLength(1);
        expect(wrapper.get('[data-reader-leaf="single"]').attributes("data-leaf-overflow")).toBe(String(lastPage.overflowScroll));
    });

    it("长章分批测量：几百个块也能装完，页数与核心结果一致，测量层最后是空的", async () => {
        const long = blocksOf(600);
        const wrapper = stage({source: source(long), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single"});
        await untilReady(wrapper);
        expect(attr(wrapper, "data-page-count")).toBe(String(expectedPageCount(long)));
        expect(measuredBlockReads).toBe(600);
        expect(wrapper.get("[data-reader-measure-layer]").findAll("[data-measure-idx]")).toHaveLength(0);
    });

    it("手机分页：右下角写页码，读数不随栏打开而写入无障碍树", async () => {
        const wrapper = stage({source: source(BLOCKS), prefs: prefs({mode: "paged-single"}), effectiveMode: "paged-single", isMobile: true});
        await untilReady(wrapper);
        const readout = wrapper.get("[data-reader-mobile-page-indicator]");
        expect(readout.text()).toMatch(/^第 1 \/ \d+ 页$/u);
        expect(readout.attributes("aria-hidden")).toBeUndefined();
        await wrapper.setProps({barsOpen: true});
        expect(wrapper.get("[data-reader-mobile-page-indicator]").attributes("aria-hidden")).toBe("true");
    });
});
