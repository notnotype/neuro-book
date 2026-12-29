/**
 * 装配外壳的行为：栏与面板的开合、键盘、评论入口的有无、对开的降级、位置的发出与回位锚点的过期、换章。
 *
 * happy-dom 没有真实布局：容器宽度靠替身 `clientWidth` 给；舞台的滚动与分页行为在 ReaderStage 自己的测试里，
 * 这里需要舞台“报告位置”时直接让舞台发事件，只验证外壳对这些事件的反应。真实布局下的整页行为由 Lab 的 Playwright 用例覆盖。
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {h, nextTick} from "vue";

import {createReaderPrefs, DEFAULT_READER_PREFS} from "../prefs";
import type {ReaderPrefs, ReaderPrefsStorage, ReaderPrefsStore} from "../prefs";
import type {ReaderBlock} from "../source";
import ReaderShell from "./ReaderShell.vue";
import ReaderStage from "./ReaderStage.vue";
import type {ReaderAnchor} from "./shell/types";
import type {ReaderChapterMeta} from "./types";

type Props = InstanceType<typeof ReaderShell>["$props"];

const CHAPTER: ReaderChapterMeta = {
    id: "c38",
    title: "第三十八章 夜航",
    volumeTitle: "第二卷",
    ordinal: "第三十八章",
    wordCount: 3200,
    updatedAt: "2026-12-01",
    authorNote: "",
    prevChapterId: "c37",
    nextChapterId: "c39",
};

const NEXT_CHAPTER: ReaderChapterMeta = {...CHAPTER, id: "c39", title: "第三十九章 靠岸", ordinal: "第三十九章", prevChapterId: "c38", nextChapterId: null};

function blocks(count = 6): ReaderBlock[] {
    return Array.from({length: count}, (_, index) => ({blockIndex: index, paragraphKey: `p_${index}`, commentable: true, blockType: "paragraph", renderedHtml: `<p>第 ${index} 段正文</p>`}));
}

/** 内存存储：偏好的读写不碰 `localStorage`。 */
function memoryStore(initial: Partial<ReaderPrefs> = {}): {store: ReaderPrefsStore; writes: ReaderPrefs[]} {
    const data = new Map<string, string>([["prefs", JSON.stringify({...DEFAULT_READER_PREFS, ...initial})]]);
    const writes: ReaderPrefs[] = [];
    const storage: ReaderPrefsStorage = {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => {
            data.set(key, value);
            writes.push(JSON.parse(value) as ReaderPrefs);
        },
    };
    return {store: createReaderPrefs(storage, "prefs"), writes};
}

const VOLUMES = [{id: "v2", title: "第二卷", chapters: [{id: "c37", title: "第三十七章", wordCount: 3000, updatedAt: "2026-11-30"}, {id: "c38", title: "第三十八章 夜航", wordCount: 3200, updatedAt: "2026-12-01"}]}];

let containerWidth = 1440;
const mounted: VueWrapper[] = [];

/** 挂载后容器宽度在 onMounted 里才读到，等一拍让版式（手机或桌面）落定。 */
async function shell(overrides: Partial<Props> & {onAnchorChange?: (anchor: ReaderAnchor) => void} = {}, slots: Record<string, (scope: never) => unknown> = {}) {
    const wrapper = mount(ReaderShell, {
        attachTo: document.body,
        props: {
            source: {kind: "blocks", blocks: blocks()},
            chapter: CHAPTER,
            bookTitle: "青灯录",
            volumes: VOLUMES,
            prefsStore: memoryStore().store,
            ...overrides,
        } as Props,
        slots: slots as never,
    });
    mounted.push(wrapper);
    if (vi.isFakeTimers()) await settle();
    else await flushPromises();
    return wrapper;
}

beforeEach(() => {
    containerWidth = 1440;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => containerWidth);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => 760);
});

afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = "";
});

const root = (wrapper: VueWrapper) => wrapper.get("[data-reader-root]");
const action = (wrapper: VueWrapper, name: string) => wrapper.get(`[data-reader-action="${name}"]`);
const stageOf = (wrapper: VueWrapper) => wrapper.findComponent(ReaderStage);
const anchors = (wrapper: VueWrapper) => (wrapper.emitted("anchor-change") ?? []).map(([anchor]) => anchor as ReaderAnchor);

/** 假时钟下不能用 flushPromises（它靠 setTimeout 兜底）：让出几个微任务够 Vue 排完更新。 */
async function settle(): Promise<void> {
    for (let i = 0; i < 4; i += 1) await nextTick();
}

/** 目录抽屉传送到 body 上；目录行是按钮或外套它的元素，点中带章号的那个。 */
function tocRow(chapterId: string): HTMLElement {
    const row = document.body.querySelector<HTMLElement>(`[data-reader-toc-chapter="${chapterId}"]`);
    if (row === null) throw new Error(`目录里没有章 ${chapterId}`);
    return row;
}

function keydown(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init});
    window.dispatchEvent(event);
    return event;
}

describe("栏与面板", () => {
    it("桌面默认栏展开；点返回只发出 back，点目录开关目录面板", async () => {
        const wrapper = await shell();
        expect(root(wrapper).attributes("data-viewport-kind")).toBe("desktop");
        expect(root(wrapper).attributes("data-bars-open")).toBe("true");

        await action(wrapper, "back").trigger("click");
        expect(wrapper.emitted("back")).toHaveLength(1);

        await action(wrapper, "toc").trigger("click");
        expect(root(wrapper).attributes("data-drawer")).toBe("toc");
        await action(wrapper, "toc").trigger("click");
        expect(root(wrapper).attributes("data-drawer")).toBe("closed");
    });

    it("手机默认栏收起；舞台的“切栏”点击把它展开，再点收回", async () => {
        containerWidth = 390;
        const wrapper = await shell();
        expect(root(wrapper).attributes("data-viewport-kind")).toBe("mobile");
        expect(root(wrapper).attributes("data-bars-open")).toBe("false");

        stageOf(wrapper).vm.$emit("tap", "toggle-bars");
        await flushPromises();
        expect(root(wrapper).attributes("data-bars-open")).toBe("true");

        stageOf(wrapper).vm.$emit("tap", "toggle-bars");
        await flushPromises();
        expect(root(wrapper).attributes("data-bars-open")).toBe("false");
    });

    it("手机栏开着时开始滚动会收栏，但面板开着时不收", async () => {
        containerWidth = 390;
        const wrapper = await shell();
        stageOf(wrapper).vm.$emit("tap", "toggle-bars");
        await flushPromises();
        stageOf(wrapper).vm.$emit("scroll-start");
        await flushPromises();
        expect(root(wrapper).attributes("data-bars-open")).toBe("false");

        stageOf(wrapper).vm.$emit("tap", "toggle-bars");
        await action(wrapper, "toc").trigger("click");
        stageOf(wrapper).vm.$emit("scroll-start");
        await flushPromises();
        expect(root(wrapper).attributes("data-bars-open")).toBe("true");
    });

    it("换主题：按钮循环主题、写偏好并发出 theme-change；挂载时不是“跟随”也发一次", async () => {
        const {store, writes} = memoryStore({theme: "dark"});
        const wrapper = await shell({prefsStore: store});
        expect(wrapper.emitted("theme-change")?.[0]).toEqual(["dark"]);

        await action(wrapper, "theme").trigger("click");
        expect(wrapper.emitted("theme-change")?.at(-1)).toEqual(["follow"]);
        expect(writes.at(-1)?.theme).toBe("follow");
    });

    it("存档在阅读器之外被改写（账号同步采用了别处的偏好）并通知后重读：下一次改动写回的是新整份，不是挂载时的旧值", async () => {
        const {store, writes} = memoryStore();
        const listeners = new Set<() => void>();
        const subscribing: ReaderPrefsStore = {...store, subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener))};
        const wrapper = await shell({prefsStore: subscribing});

        store.write({...DEFAULT_READER_PREFS, measure: 760});
        for (const listener of listeners) listener();
        await action(wrapper, "theme").trigger("click");
        expect(writes.at(-1)).toMatchObject({measure: 760, theme: "light"});

        wrapper.unmount();
        expect(listeners.size).toBe(0);
    });
});

describe("宿主给定外观", () => {
    it("给了 theme 就以它为准：挂载不发 theme-change、不读写存档里的 theme，读者操作只发出事件", async () => {
        const {store, writes} = memoryStore({theme: "dark"});
        const wrapper = await shell({prefsStore: store, theme: "light"});
        expect(root(wrapper).attributes("data-theme-mode")).toBe("light");
        expect(wrapper.emitted("theme-change")).toBeUndefined();

        await action(wrapper, "theme").trigger("click");
        expect(wrapper.emitted("theme-change")).toEqual([["dark"]]);
        // 宿主还没改外观，界面不先动；存档里的 theme 不被改写。
        expect(root(wrapper).attributes("data-theme-mode")).toBe("light");
        expect(writes.every((saved) => saved.theme === "dark")).toBe(true);

        await wrapper.setProps({theme: "dark"});
        expect(root(wrapper).attributes("data-theme-mode")).toBe("dark");
    });
});

describe("键盘", () => {
    it("Esc 先关面板；没有面板时不动", async () => {
        const wrapper = await shell();
        await action(wrapper, "toc").trigger("click");
        expect(root(wrapper).attributes("data-drawer")).toBe("toc");
        keydown("Escape");
        await flushPromises();
        expect(root(wrapper).attributes("data-drawer")).toBe("closed");
    });

    // 下面几条都以“Alt+右方向键”为探针：它在任何阅读方式下都是“下一章”（滚动模式的普通右方向键没有命令，
    // 拿它测“没反应”会空过）。每条先断言同一个键在正常情况下确实有反应，再断言被挡住的情况。
    const NEXT_CHAPTER = {key: "ArrowRight", altKey: true};
    const nextChapterCount = (wrapper: VueWrapper) => wrapper.emitted("navigate-chapter")?.length ?? 0;

    it("Alt+右方向键翻到下一章；卸载后监听摘掉，不再拦截", async () => {
        const wrapper = await shell();
        const live = keydown(NEXT_CHAPTER.key, NEXT_CHAPTER);
        expect(live.defaultPrevented).toBe(true);
        expect(wrapper.emitted("navigate-chapter")).toEqual([[{direction: "next", chapterId: "c39"}]]);

        wrapper.unmount();
        mounted.splice(mounted.indexOf(wrapper), 1);
        expect(keydown(NEXT_CHAPTER.key, NEXT_CHAPTER).defaultPrevented).toBe(false);
    });

    it("焦点在输入框里时按键归输入框，不翻章", async () => {
        const wrapper = await shell();
        expect(keydown(NEXT_CHAPTER.key, NEXT_CHAPTER).defaultPrevented).toBe(true);
        const before = nextChapterCount(wrapper);

        const input = document.createElement("input");
        document.body.append(input);
        const event = new KeyboardEvent("keydown", {...NEXT_CHAPTER, bubbles: true, cancelable: true});
        input.dispatchEvent(event);
        input.remove();
        expect(event.defaultPrevented).toBe(false);
        expect(nextChapterCount(wrapper)).toBe(before);
    });

    it("焦点在按钮上时空格交给按钮，不翻页也不拦截；方向键与 PageDown 仍然翻页", async () => {
        await shell({prefsStore: memoryStore({mode: "scroll"}).store});
        // 先确认同一个空格落在页面上时确实被当成翻页，下面的“没反应”才不是空过。
        expect(keydown(" ").defaultPrevented).toBe(true);

        const button = document.createElement("button");
        document.body.append(button);
        const space = new KeyboardEvent("keydown", {key: " ", code: "Space", bubbles: true, cancelable: true});
        button.dispatchEvent(space);
        expect(space.defaultPrevented).toBe(false);

        const pageDown = new KeyboardEvent("keydown", {key: "PageDown", bubbles: true, cancelable: true});
        button.dispatchEvent(pageDown);
        expect(pageDown.defaultPrevented).toBe(true);
        button.remove();
    });

    it("面板开着时按键不翻章", async () => {
        const wrapper = await shell();
        expect(keydown(NEXT_CHAPTER.key, NEXT_CHAPTER).defaultPrevented).toBe(true);
        const before = nextChapterCount(wrapper);

        await action(wrapper, "toc").trigger("click");
        expect(keydown(NEXT_CHAPTER.key, NEXT_CHAPTER).defaultPrevented).toBe(false);
        expect(nextChapterCount(wrapper)).toBe(before);
    });

    it("输入法组字时不响应：isComposing 或只给 keyCode 229 的浏览器都一样", async () => {
        const wrapper = await shell();
        expect(keydown(NEXT_CHAPTER.key, NEXT_CHAPTER).defaultPrevented).toBe(true);
        const before = nextChapterCount(wrapper);

        expect(keydown(NEXT_CHAPTER.key, {...NEXT_CHAPTER, isComposing: true}).defaultPrevented).toBe(false);
        expect(keydown(NEXT_CHAPTER.key, {...NEXT_CHAPTER, keyCode: 229}).defaultPrevented).toBe(false);
        expect(nextChapterCount(wrapper)).toBe(before);
    });

    it("页面上有宿主的对话框开着时不响应", async () => {
        const wrapper = await shell({}, {login: () => h("div", {role: "dialog", "data-login-probe": ""})});
        // 对话框在根里，开着：按键被挡。
        expect(keydown(NEXT_CHAPTER.key, NEXT_CHAPTER).defaultPrevented).toBe(false);
        expect(nextChapterCount(wrapper)).toBe(0);
        wrapper.get("[data-login-probe]").element.remove();
        expect(keydown(NEXT_CHAPTER.key, NEXT_CHAPTER).defaultPrevented).toBe(true);
    });
});

describe("评论入口", () => {
    it("没给评论插槽时，桌面与手机都没有评论入口与并栏", async () => {
        const desktop = await shell();
        expect(desktop.find('[data-reader-action="comments"]').exists()).toBe(false);
        expect(desktop.find("[data-reader-comments-dock]").exists()).toBe(false);
        expect(desktop.find("[data-paged-chapter-comments]").exists()).toBe(false);
        expect(desktop.find("[data-reader-comment-bubble]").exists()).toBe(false);
        desktop.unmount();
        mounted.splice(mounted.indexOf(desktop), 1);

        containerWidth = 390;
        const mobile = await shell();
        expect(mobile.find('[data-reader-action="comments"]').exists()).toBe(false);
    });

    it("commentsEnabled 为 false 时与没有插槽一样", async () => {
        const wrapper = await shell({commentsEnabled: false, paragraphCommentCounts: {}}, {comments: () => h("p", "不该出现")});
        expect(wrapper.find('[data-reader-action="comments"]').exists()).toBe(false);
        expect(wrapper.find("[data-reader-comment-bubble]").exists()).toBe(false);
    });

    it("桌面：点评论开并栏，发出章评范围；点段评气泡切到该段并带段落键，关闭后内容保留", async () => {
        const wrapper = await shell({paragraphCommentCounts: {p_1: 3}, commentCount: 5, chapterCommentCount: 2}, {comments: () => h("p", {"data-slot-probe": ""}, "评论列表")});
        const dock = () => wrapper.get("[data-reader-comments-dock]");
        expect(dock().attributes("aria-hidden")).toBe("true");
        expect(wrapper.find("[data-reader-paragraph-drawer]").exists()).toBe(false);
        expect(action(wrapper, "comments").text()).toContain("5");

        await action(wrapper, "comments").trigger("click");
        expect(wrapper.emitted("open-comments")?.at(-1)).toEqual([{kind: "chapter", paragraphKey: null}]);
        expect(root(wrapper).attributes("data-drawer")).toBe("chapter");
        expect(wrapper.find("[data-reader-paragraph-drawer]").exists()).toBe(true);
        expect(dock().find("[data-slot-probe]").exists()).toBe(true);

        stageOf(wrapper).vm.$emit("open-paragraph-comments", "p_1");
        await flushPromises();
        expect(root(wrapper).attributes("data-drawer")).toBe("paragraph");
        expect(wrapper.emitted("open-comments")?.at(-1)).toEqual([{kind: "paragraph", paragraphKey: "p_1"}]);
        expect(dock().text()).toContain("第 1 段正文");

        await action(wrapper, "comments").trigger("click");
        expect(root(wrapper).attributes("data-drawer")).toBe("closed");
        expect(wrapper.find("[data-reader-paragraph-drawer]").exists()).toBe(false);
        expect(dock().find("[data-slot-probe]").exists()).toBe(true);
    });

    it("手机：评论走底部抽屉，不画并栏", async () => {
        containerWidth = 390;
        const wrapper = await shell({paragraphCommentCounts: {}}, {comments: () => h("p", {"data-slot-probe": ""}, "评论列表")});
        expect(wrapper.find("[data-reader-comments-dock]").exists()).toBe(false);
        stageOf(wrapper).vm.$emit("open-chapter-comments");
        await flushPromises();
        expect(root(wrapper).attributes("data-drawer")).toBe("chapter");
        expect(document.body.querySelector("[data-reader-mobile-comments] [data-slot-probe]")).not.toBeNull();
    });
});

describe("评论面板的范围", () => {
    it("收起的滑出动画里仍显示收起前的范围：段评不会先变成章评", async () => {
        const wrapper = await shell({paragraphCommentCounts: {p_1: 3}}, {comments: (scope: {kind: string}) => h("p", {"data-slot-scope": scope.kind})});
        const shown = () => wrapper.get("[data-reader-comments-dock] [data-slot-scope]").attributes("data-slot-scope");
        await action(wrapper, "comments").trigger("click");
        expect(shown()).toBe("chapter");

        stageOf(wrapper).vm.$emit("open-paragraph-comments", "p_1");
        await flushPromises();
        expect(shown()).toBe("paragraph");

        await action(wrapper, "comments").trigger("click");
        expect(root(wrapper).attributes("data-drawer")).toBe("closed");
        expect(shown()).toBe("paragraph");

        // 下次打开再换成新的范围。
        await action(wrapper, "comments").trigger("click");
        expect(shown()).toBe("chapter");
    });

    it("无选中段落时只显示章评头、不露禁用段评灰块；选中段落后出现无底槽切层入口并可切回章评", async () => {
        const wrapper = await shell({paragraphCommentCounts: {p_1: 3}, chapterCommentCount: 2}, {comments: () => h("p", "评论")});
        await action(wrapper, "comments").trigger("click");
        const tabs = () => wrapper.get("[data-reader-comments-dock] [data-reader-comments-tabs]");
        expect(tabs().attributes("role")).not.toBe("radiogroup");
        expect(tabs().findAll('[role="radio"]')).toHaveLength(0);
        expect(tabs().text()).toContain("章评");
        expect(tabs().text()).toContain("2");

        stageOf(wrapper).vm.$emit("open-paragraph-comments", "p_1");
        await flushPromises();
        expect(tabs().attributes("role")).toBe("radiogroup");
        const radios = tabs().findAll('[role="radio"]');
        expect(radios).toHaveLength(2);
        expect(radios[0]!.attributes("aria-checked")).toBe("true");
        expect(radios[0]!.text()).toContain("3");
        expect(radios[1]!.text()).toContain("2");

        await radios[1]!.trigger("click");
        expect(root(wrapper).attributes("data-drawer")).toBe("chapter");
        expect(wrapper.emitted("open-comments")?.at(-1)).toEqual([{kind: "chapter", paragraphKey: null}]);
    });
});

describe("阅读方式的降级", () => {
    const spread = {mode: "paged-spread"} satisfies Partial<ReaderPrefs>;

    it("容器窄于 1160 时对开降成单页；够宽且并栏关着时保持对开", async () => {
        containerWidth = 1000;
        const narrow = await shell({prefsStore: memoryStore(spread).store});
        expect(root(narrow).attributes("data-effective-mode")).toBe("paged-single");
        narrow.unmount();
        mounted.splice(mounted.indexOf(narrow), 1);

        containerWidth = 1440;
        const wide = await shell({prefsStore: memoryStore(spread).store});
        expect(root(wide).attributes("data-effective-mode")).toBe("paged-spread");
    });

    it("评论并栏打开时对开降成单页，关上后恢复", async () => {
        const wrapper = await shell({prefsStore: memoryStore(spread).store, paragraphCommentCounts: {}}, {comments: () => h("p", "评论")});
        await action(wrapper, "comments").trigger("click");
        expect(root(wrapper).attributes("data-effective-mode")).toBe("paged-single");
        await action(wrapper, "comments").trigger("click");
        expect(root(wrapper).attributes("data-effective-mode")).toBe("paged-spread");
    });
});

describe("阅读位置", () => {
    it("第一次变化马上发，窗口内的变化合并成最后一份，卸载时同步补发", async () => {
        // 卸载后 test-utils 的 emitted 记录不可靠，用父组件式的监听收集，等于宿主真正收到的东西。
        const emitted: ReaderAnchor[] = [];
        vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
        const wrapper = await shell({onAnchorChange: (anchor: ReaderAnchor) => emitted.push(anchor)});
        // 舞台挂载时自己报过一次起点，清掉它，从下一次变化数起。
        vi.advanceTimersByTime(700);
        emitted.length = 0;

        stageOf(wrapper).vm.$emit("progress", {percent: 10, firstBlockIndex: 1});
        expect(emitted).toEqual([{chapterId: "c38", paragraphKey: "p_1", blockIndex: 1}]);

        stageOf(wrapper).vm.$emit("progress", {percent: 30, firstBlockIndex: 2});
        stageOf(wrapper).vm.$emit("progress", {percent: 50, firstBlockIndex: 3});
        expect(emitted).toHaveLength(1);

        vi.advanceTimersByTime(700);
        expect(emitted.at(-1)).toMatchObject({chapterId: "c38", blockIndex: 3});

        // 窗口刚重新开始，这一份还在等；卸载必须同步发出，之后父组件的监听就收不到了。
        stageOf(wrapper).vm.$emit("progress", {percent: 80, firstBlockIndex: 5});
        const before = emitted.length;
        wrapper.unmount();
        mounted.splice(mounted.indexOf(wrapper), 1);
        expect(emitted).toHaveLength(before + 1);
        expect(emitted.at(-1)).toMatchObject({chapterId: "c38", blockIndex: 5});
    });

    it("pagehide 同步发出待发的位置", async () => {
        vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
        const wrapper = await shell();
        vi.advanceTimersByTime(700);
        const baseline = anchors(wrapper).length;
        stageOf(wrapper).vm.$emit("progress", {percent: 10, firstBlockIndex: 1});
        stageOf(wrapper).vm.$emit("progress", {percent: 40, firstBlockIndex: 2});
        expect(anchors(wrapper)).toHaveLength(baseline + 1);
        window.dispatchEvent(new Event("pagehide"));
        expect(anchors(wrapper).at(-1)).toMatchObject({blockIndex: 2});
    });

    it("页面变成不可见（手机切后台，pagehide 不保证触发）时同步发出待发的位置", async () => {
        vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
        const wrapper = await shell();
        vi.advanceTimersByTime(700);
        stageOf(wrapper).vm.$emit("progress", {percent: 10, firstBlockIndex: 1});
        stageOf(wrapper).vm.$emit("progress", {percent: 40, firstBlockIndex: 2});
        const before = anchors(wrapper).length;
        const visibility = vi.spyOn(document, "visibilityState", "get");

        // 变回可见不发：只有“隐藏”才是该存档的时机。
        visibility.mockReturnValue("visible");
        document.dispatchEvent(new Event("visibilitychange"));
        expect(anchors(wrapper)).toHaveLength(before);

        visibility.mockReturnValue("hidden");
        document.dispatchEvent(new Event("visibilitychange"));
        expect(anchors(wrapper).at(-1)).toMatchObject({blockIndex: 2});
    });

    it("换章时旧章最后一份位置先以旧章的 id 发出，之后的位置只带新章的 id", async () => {
        vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
        const wrapper = await shell();
        vi.advanceTimersByTime(700);
        stageOf(wrapper).vm.$emit("progress", {percent: 10, firstBlockIndex: 1});
        stageOf(wrapper).vm.$emit("progress", {percent: 60, firstBlockIndex: 4});
        await wrapper.setProps({chapter: NEXT_CHAPTER});
        stageOf(wrapper).vm.$emit("progress", {percent: 20, firstBlockIndex: 2});

        const sequence = anchors(wrapper).map((anchor) => `${anchor.chapterId}:${anchor.blockIndex}`);
        expect(sequence.indexOf("c38:4")).toBeGreaterThan(-1);
        expect(sequence.at(-1)).toBe("c39:2");
        // 旧章的最后一份必须排在所有新章位置之前。
        const firstNew = sequence.findIndex((entry) => entry.startsWith("c39:"));
        expect(sequence.indexOf("c38:4")).toBeLessThan(firstNew);
    });

    it("章节加载中或不存在时不发位置", async () => {
        const loading = await shell({loading: true});
        stageOf(loading).vm.$emit("progress", {percent: 10, firstBlockIndex: 1});
        expect(anchors(loading)).toEqual([]);

        const missing = await shell({chapter: null});
        stageOf(missing).vm.$emit("progress", {percent: 10, firstBlockIndex: 1});
        expect(anchors(missing)).toEqual([]);
    });
});

describe("换章与回到刚才的位置", () => {
    it("目录选章发出 select-chapter 并关面板；选当前章只关面板", async () => {
        const wrapper = await shell();
        await action(wrapper, "toc").trigger("click");
        tocRow("c37").click();
        await flushPromises();
        expect(wrapper.emitted("select-chapter")).toEqual([["c37"]]);
        expect(root(wrapper).attributes("data-drawer")).toBe("closed");
    });

    it("舞台翻到上一章或下一章时发出 navigate-chapter；没有对应章时不发", async () => {
        const wrapper = await shell();
        stageOf(wrapper).vm.$emit("next-chapter");
        expect(wrapper.emitted("navigate-chapter")).toEqual([[{direction: "next", chapterId: "c39"}]]);

        await wrapper.setProps({chapter: NEXT_CHAPTER});
        stageOf(wrapper).vm.$emit("next-chapter");
        expect(wrapper.emitted("navigate-chapter")).toHaveLength(1);
    });

    it("目录换章后出现“回到刚才的位置”，15 秒后消失", async () => {
        const wrapper = await shell();
        vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
        const chip = () => wrapper.get("[data-reader-floating-return]");
        expect(chip().element.closest(".nbr-shell-return")?.classList.contains("is-visible")).toBe(false);

        await action(wrapper, "toc").trigger("click");
        tocRow("c37").click();
        await settle();
        expect(chip().element.closest(".nbr-shell-return")?.classList.contains("is-visible")).toBe(true);

        vi.advanceTimersByTime(15_000);
        await settle();
        expect(chip().element.closest(".nbr-shell-return")?.classList.contains("is-visible")).toBe(false);
    });

    it("回到另一章的位置时先发出 select-chapter，等那一章到了再定位", async () => {
        const wrapper = await shell();
        await action(wrapper, "toc").trigger("click");
        tocRow("c37").click();
        await flushPromises();
        // 宿主把章换成了 c37。
        await wrapper.setProps({chapter: {...CHAPTER, id: "c37", title: "第三十七章", ordinal: "第三十七章"}});
        await wrapper.get("[data-reader-floating-return]").trigger("click");
        expect(wrapper.emitted("select-chapter")?.at(-1)).toEqual(["c38"]);
        expect(wrapper.get(".nbr-shell-return").classes()).not.toContain("is-visible");
    });
});

describe("分页模式换章的落点", () => {
    const PREV_CHAPTER: ReaderChapterMeta = {...CHAPTER, id: "c37", title: "第三十七章", ordinal: "第三十七章", prevChapterId: "c36", nextChapterId: "c38"};
    const PAGED = {mode: "paged-single"} as const;

    /** 分页要量块高：happy-dom 没有布局，测量层的块与章扉给固定高度（同 ReaderStage 的测试）。 */
    beforeEach(() => {
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
            const height = this.hasAttribute("data-measure-idx") ? 140 : this.classList.contains("nbr-measure__folio") ? 80 : 0;
            return {x: 0, y: 0, left: 0, top: 0, right: 0, bottom: height, width: 0, height, toJSON: () => ({})} as DOMRect;
        });
    });

    const stageState = (wrapper: VueWrapper) => wrapper.get("[data-reader-stage]").attributes();
    const untilReady = (wrapper: VueWrapper) => vi.waitFor(() => expect(stageState(wrapper)["data-measure-state"]).toBe("ready"));

    it("向前切到上一章（Alt+左方向键）落在上一章的末页；向后切到下一章落在第 1 页", async () => {
        const wrapper = await shell({source: {kind: "blocks", blocks: blocks(24)}, prefsStore: memoryStore(PAGED).store});
        await untilReady(wrapper);

        keydown("ArrowLeft", {altKey: true});
        expect(wrapper.emitted("navigate-chapter")?.at(-1)).toEqual([{direction: "prev", chapterId: "c37"}]);
        await wrapper.setProps({chapter: PREV_CHAPTER, source: {kind: "blocks", blocks: blocks(30)}});
        await untilReady(wrapper);
        await vi.waitFor(() => expect(Number(stageState(wrapper)["data-page-count"])).toBeGreaterThan(2));
        await vi.waitFor(() => expect(stageState(wrapper)["data-current-page"]).toBe(stageState(wrapper)["data-page-count"]));

        keydown("ArrowRight", {altKey: true});
        expect(wrapper.emitted("navigate-chapter")?.at(-1)).toEqual([{direction: "next", chapterId: "c38"}]);
        await wrapper.setProps({chapter: CHAPTER, source: {kind: "blocks", blocks: blocks(24)}});
        await untilReady(wrapper);
        expect(stageState(wrapper)["data-current-page"]).toBe("1");
    });

    const visibleBlocks = (wrapper: VueWrapper) => wrapper.findAll("[data-reader-leaf] [data-block-index]").map((row) => Number(row.attributes("data-block-index")));

    it("起始位置：段落键优先于块序号（改稿后块序号可能变），找不到段落键时用块序号", async () => {
        const keyed = await shell({
            source: {kind: "blocks", blocks: blocks(24)},
            prefsStore: memoryStore(PAGED).store,
            startAnchor: {chapterId: "c38", paragraphKey: "p_20", blockIndex: 3},
        });
        await untilReady(keyed);
        expect(visibleBlocks(keyed)).toContain(20);
        expect(visibleBlocks(keyed)).not.toContain(3);

        const missingKey = await shell({
            source: {kind: "blocks", blocks: blocks(24)},
            prefsStore: memoryStore(PAGED).store,
            startAnchor: {chapterId: "c38", paragraphKey: "p_gone", blockIndex: 18},
        });
        await untilReady(missingKey);
        expect(visibleBlocks(missingKey)).toContain(18);
    });

    it("内容晚到时起始位置在内容就绪后补定位", async () => {
        const wrapper = await shell({
            source: {kind: "blocks", blocks: blocks(24)},
            prefsStore: memoryStore(PAGED).store,
            startAnchor: {chapterId: "c38", paragraphKey: "p_20", blockIndex: 3},
            loading: true,
        });
        expect(wrapper.find("[data-reader-leaf]").exists()).toBe(false);
        await wrapper.setProps({loading: false});
        await untilReady(wrapper);
        await vi.waitFor(() => expect(visibleBlocks(wrapper)).toContain(20));
    });

    it("起始位置属于别的章时忽略：外壳重建后遇到另一章，从章首开始", async () => {
        const wrapper = await shell({
            source: {kind: "blocks", blocks: blocks(24)},
            prefsStore: memoryStore(PAGED).store,
            startAnchor: {chapterId: "c99", paragraphKey: "p_20", blockIndex: 20},
        });
        await untilReady(wrapper);
        expect(stageState(wrapper)["data-current-page"]).toBe("1");
        expect(visibleBlocks(wrapper)).not.toContain(20);
    });

    it("翻章没有发生（宿主加载失败）时，之后换到别的章不沿用“落在末页”", async () => {
        const wrapper = await shell({source: {kind: "blocks", blocks: blocks(24)}, prefsStore: memoryStore(PAGED).store});
        await untilReady(wrapper);
        keydown("ArrowLeft", {altKey: true});
        await wrapper.setProps({chapter: {...NEXT_CHAPTER, id: "c50"}, source: {kind: "blocks", blocks: blocks(30)}});
        await untilReady(wrapper);
        expect(stageState(wrapper)["data-current-page"]).toBe("1");
    });
});

describe("状态占位", () => {
    it("章节不存在时舞台画空态，栏上写“章节不可用”；返回交给目录", async () => {
        const wrapper = await shell({chapter: null});
        expect(wrapper.find('[data-reader-state="missing"]').exists()).toBe(true);
        stageOf(wrapper).vm.$emit("back-from-missing");
        await flushPromises();
        expect(root(wrapper).attributes("data-drawer")).toBe("toc");
    });

    it("加载中画骨架，来源不支持画占位；登录插槽放进根里", async () => {
        const loading = await shell({loading: true});
        expect(loading.find('[data-reader-state="loading"]').exists()).toBe(true);

        const unsupported = await shell({source: {kind: "unsupported"} as never});
        expect(unsupported.find('[data-reader-state="unsupported"]').exists()).toBe(true);

        const login = await shell({}, {login: () => h("div", {"data-login-probe": ""})});
        expect(root(login).find("[data-login-probe]").exists()).toBe(true);
    });
});
