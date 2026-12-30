/**
 * AgentMessages、AgentMessagesSegment 与 AgentMessagesList（同名 .md）：视图段送进侧轨的三个位置（main、foot、展开时顶行的 head）或画在右边缘、
 * 换位置不重挂；收着的一组头像与“+N”、底段的展开收起按钮；展开的名单、顶行的搜索与加号、聚焦搜索与 Esc；常驻（guest）时不标当前。
 * 中段按高度截几项的规则在 `src/messages-segment-fit.test.ts`；真实的轨宽、过渡与 roving 在 e2e 与 Lab 里看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick, onMounted, ref, TransitionGroup} from "vue";

import type {MessagesAddBot, MessagesContactSection, MessagesLooseChat} from "../../types";
import AgentMessages from "./AgentMessages.vue";
import AgentMessagesList from "./AgentMessagesList.vue";
import type {MessagesSegmentPlacement} from "./placement";

afterEach(() => {
    document.body.innerHTML = "";
});

const NOW = Date.parse("2026-11-20T10:00:00Z");
const SECTIONS: MessagesContactSection[] = [{
    key: "nbook.bots",
    state: {kind: "ready"},
    contacts: [
        {key: "nbook.bots/lyra", name: "星璃", unread: 2, activity: "idle", last: {text: "这周的简报写好了。", at: NOW - 60_000}},
        {key: "nbook.bots/vega", name: "织女", unread: null, activity: "waiting", last: null, status: {kind: "waiting", text: "等你点头：查霜降的旧俗"}},
        {key: "nbook.bots/nova", name: "新星", unread: 0, activity: "running", last: {text: "旧的话", at: NOW - 120_000}, status: {kind: "running", text: "在做 3 件事"}},
    ],
}];
/** 多于 8 个：顶行才有搜索按钮。 */
const MANY: MessagesContactSection[] = [{...SECTIONS[0]!, contacts: [...SECTIONS[0]!.contacts, ...["天枢", "天璇", "天玑", "天权", "玉衡", "开阳"].map((name, index) => ({key: `nbook.bots/s${index}`, name, unread: null, activity: "idle" as const, last: null}))]}];
const ADD: MessagesAddBot = {open: false, presets: {kind: "ready", items: [{id: "p.default", name: "通用助手"}, {id: "p.research", name: "资料员"}]}, creating: null, problem: null};

let chatMounts = 0;
const Chat = defineComponent({setup: () => {
    onMounted(() => {
        chatMounts += 1;
    });
    return () => h("div", {"data-probe-chat": ""}, [h("textarea", {"data-probe-input": ""})]);
}});

/** 侧轨的替身：工作台给视图的三个位置（顶行的 head 只在展开时给）。 */
function railTargets(): {main: HTMLElement; foot: HTMLElement; head: HTMLElement} {
    const [main, foot, head] = ["main", "foot", "head"].map((name) => {
        const element = document.createElement("div");
        element.setAttribute(`data-probe-${name}`, "");
        return element;
    });
    document.body.append(head!, main!, foot!);
    return {main: main!, foot: foot!, head: head!};
}

/** 像宿主那样持有几个受控值；展开时把顶行元素交出去。 */
function mountFrame(initial: {placement?: MessagesSegmentPlacement; expanded?: boolean; selected?: {kind: "contact"; key: string} | {kind: "session"; id: string}; weak?: boolean; guest?: boolean; sections?: MessagesContactSection[]; addBot?: MessagesAddBot | null} = {}) {
    chatMounts = 0;
    const sections = ref<MessagesContactSection[]>(initial.sections ?? SECTIONS);
    const targets = railTargets();
    const expanded = ref(initial.expanded ?? false);
    const placement = ref<MessagesSegmentPlacement | null>(initial.placement ?? null);
    const addBot = ref<MessagesAddBot | null>(initial.addBot === undefined ? ADD : initial.addBot);
    const placed = (): MessagesSegmentPlacement => placement.value ?? {kind: "rail", width: 48, main: targets.main, foot: targets.foot, head: expanded.value ? targets.head : null, guest: initial.guest ?? false};
    const botQuery = ref("");
    const events: unknown[][] = [];
    const record = (name: string) => (...args: unknown[]) => events.push([name, ...args]);
    const frameRef = ref<{focusSearch(): void} | null>(null);
    const Host = defineComponent({setup: () => () => h(AgentMessages, {
        ref: frameRef,
        placement: placed(),
        expanded: expanded.value,
        botQuery: botQuery.value,
        sections: sections.value,
        selected: initial.selected ?? {kind: "contact", key: "nbook.bots/lyra"},
        weak: initial.weak ?? false,
        addBot: addBot.value,
        now: NOW,
        locale: "zh-CN",
        "onUpdate:botQuery": (next: string) => {
            botQuery.value = next;
        },
        onOpenContact: record("open-contact"),
        onShowList: record("show-list"),
        onEscapeSearch: record("escape-search"),
        onToggleExpanded: record("toggle-expanded"),
        onAddBotOpen: record("add-bot-open"),
        onAddBot: record("add-bot"),
        // 第三个参数是交回结果的回调（`settled`），宿主的替身不用它：只记联系人与目标值。
        onPinContact: (key: string, pinned: boolean) => events.push(["pin-contact", key, pinned]),
    }, {default: () => h(Chat)})});
    const wrapper = mount(Host, {attachTo: document.body});
    const frame = () => frameRef.value!;
    return {wrapper, placement, expanded, botQuery, events, frame, sections, targets, addBot};
}

const $ = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const $$ = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];

describe("AgentMessages 与 AgentMessagesSegment", () => {
    it("送进侧轨：头像在 main、展开收起按钮在 foot，各项带 data-rail-item；收着时没有新对话与会话；视图里只有聊天区", () => {
        const {wrapper, targets} = mountFrame();
        const segment = targets.main.querySelector<HTMLElement>("[data-messages-segment]")!;
        expect(segment.getAttribute("data-messages-segment-state")).toBe("collapsed");
        expect([...targets.main.querySelectorAll("[data-strip-contact]")].map((item) => item.getAttribute("data-strip-contact"))).toEqual(["nbook.bots/lyra", "nbook.bots/vega", "nbook.bots/nova"]);
        expect(document.querySelector("[data-messages-new-session], [data-strip-session], [data-messages-open]")).toBeNull();
        expect(targets.foot.querySelector("[data-rail-toggle]")).not.toBeNull();
        for (const item of [...targets.main.querySelectorAll("button"), ...targets.foot.querySelectorAll("button")]) expect(item.hasAttribute("data-rail-item")).toBe(true);
        expect(targets.head.childElementCount).toBe(0);
        expect(wrapper.find("[data-messages-chat] [data-probe-chat]").exists()).toBe(true);
        expect(wrapper.find("[data-messages-segment]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("收着：当前 bot 带 aria-current 与一圈；未读写数字、等你处理是另一种形状的点；名称带未读与等你处理", () => {
        const {wrapper} = mountFrame();
        const [lyra, vega, nova] = $$("[data-strip-contact]");
        expect([lyra!.getAttribute("aria-current"), vega!.getAttribute("aria-current")]).toEqual(["true", null]);
        expect(lyra!.closest(".acv-segment__row")!.querySelector(".acv-segment__ring")!.hasAttribute("data-shown")).toBe(true);
        expect(lyra!.querySelector(".acv-segment__count")?.textContent).toBe("2");
        expect([vega!.hasAttribute("data-strip-waiting"), vega!.querySelector(".acv-segment__dot") !== null, vega!.querySelector(".acv-segment__count")]).toEqual([true, true, null]);
        expect(nova!.querySelector(".acv-segment__count, .acv-segment__dot")).toBeNull();
        expect([lyra!.getAttribute("aria-label"), vega!.getAttribute("aria-label"), nova!.getAttribute("aria-label")]).toEqual(["星璃，2 条未读", "织女，等你处理", "新星"]);
        wrapper.unmount();
    });

    it("常驻（guest，右栏当前是别的视图）：头像照样在、能点，但没有哪个是当前", () => {
        const {wrapper, events} = mountFrame({guest: true});
        expect($$("[data-strip-contact]").map((item) => item.getAttribute("aria-current"))).toEqual([null, null, null]);
        expect($$(".acv-segment__ring[data-shown]")).toHaveLength(0);
        $("[data-strip-contact='nbook.bots/vega']")!.click();
        expect(events).toEqual([["open-contact", "nbook.bots/vega"]]);
        wrapper.unmount();
    });

    it("收着的 bot 头像：取不出来时写名字的第一个字；换了地址再取，换回取不出来过的那个地址时也重新取", async () => {
        const at = (avatar: string): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts: [{key: "nbook.bots/lyra", name: "星璃", avatar, unread: null, activity: "idle", last: null}]}];
        const {wrapper, sections} = mountFrame({sections: at("/avatar/lyra?v=p")});
        const item = () => $("[data-strip-contact='nbook.bots/lyra']")!;
        expect(item().querySelector("img")?.getAttribute("src")).toBe("/avatar/lyra?v=p");
        item().querySelector("img")!.dispatchEvent(new Event("error"));
        await nextTick();
        expect([item().querySelector("img"), item().querySelector(".acv-segment__avatar--initial")?.textContent]).toEqual([null, "星"]);
        sections.value = at("/avatar/lyra?v=u");
        await nextTick();
        expect(item().querySelector("img")?.getAttribute("src")).toBe("/avatar/lyra?v=u");
        sections.value = at("/avatar/lyra?v=p");
        await nextTick();
        expect(item().querySelector("img")?.getAttribute("src")).toBe("/avatar/lyra?v=p");
        wrapper.unmount();
    });

    it("聊天区开着没有归属的会话时没有哪个头像是当前；区域隐藏或拖到零时退成弱的（data-rail-weak）", () => {
        const {wrapper} = mountFrame({selected: {kind: "session", id: "s2"}, weak: true});
        expect($$("[data-strip-contact]").map((item) => item.getAttribute("aria-current"))).toEqual([null, null, null]);
        expect($("[data-messages-segment]")!.hasAttribute("data-rail-weak")).toBe(true);
        wrapper.unmount();
    });

    it("放不下时并成“+N”：藏起来的里有等你处理的写点，只有未读写合计；点“+N”发 show-list", async () => {
        const {wrapper, events} = mountFrame({sections: MANY});
        Object.defineProperty($("[data-messages-segment]")!, "clientHeight", {configurable: true, get: () => 120});
        await flushPromises();
        // 高 120：扣掉内边距与短线共 17，每格 40，两格：一个头像加“+N”（当前的星璃留着）。
        expect([$$("[data-strip-contact]").map((item) => item.getAttribute("data-strip-contact")), $("[data-strip-more]")?.textContent?.trim().startsWith("+8")]).toEqual([["nbook.bots/lyra"], true]);
        expect($("[data-strip-more] [data-strip-more-waiting]")).not.toBeNull();
        $("[data-strip-more]")!.click();
        expect(events).toEqual([["show-list"]]);
        wrapper.unmount();
    });

    it("展开：中段是名单（顶部一行是常驻搜索框与加号）；宿主请求展开之后调 focusSearch 直接聚焦搜索框；底段的按钮展开时也在", async () => {
        const {wrapper, expanded, frame, targets} = mountFrame();
        frame().focusSearch();
        expanded.value = true;
        await nextTick();
        await nextTick();
        await nextTick();
        expect($("[data-messages-segment]")!.getAttribute("data-messages-segment-state")).toBe("expanded");
        expect(targets.main.querySelector("[data-messages-add-bot]")).not.toBeNull();
        const searchInput = targets.main.querySelector<HTMLInputElement>("[data-messages-search] input");
        expect(searchInput).not.toBeNull();
        expect(document.activeElement).toBe(searchInput);
        expect(targets.foot.querySelector<HTMLElement>("[data-rail-toggle]")!.closest<HTMLElement>(".acv-segment__foot")!.hidden).toBe(false);
        wrapper.unmount();
    });

    it("常驻搜索框：不限人数直接可用，支持搜 Bot 与聊天标题；Esc 有字先清空、已空发 escape-search；搜索词留在宿主", async () => {
        const {wrapper, expanded, targets, botQuery, events} = mountFrame({sections: MANY, expanded: true});
        await nextTick();
        const input = () => targets.main.querySelector<HTMLInputElement>("[data-messages-search] input")!;
        input().focus();
        input().value = "天";
        input().dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect([botQuery.value, $$("[data-messages-contact]").length]).toEqual(["天", 4]);
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        expect([botQuery.value, events]).toEqual(["", []]);
        input().dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        expect(events).toEqual([["escape-search"]]);
        expect(targets.main.querySelector("[data-messages-search]")).not.toBeNull();

        // 收起再展开：搜索词在宿主那边，留着。
        input().value = "璃";
        input().dispatchEvent(new Event("input", {bubbles: true}));
        expanded.value = false;
        await nextTick();
        expanded.value = true;
        await nextTick();
        expect(botQuery.value).toBe("璃");
        expect($$("[data-messages-contact]")).toHaveLength(1);
        wrapper.unmount();
    });

    it("加号：点了发 add-bot-open；浮层里点预设发 add-bot；正在建时那一行转圈、别的行不能点；失败的原因写在那一行下面", async () => {
        const {wrapper, expanded, targets, events, addBot} = mountFrame();
        expanded.value = true;
        await nextTick();
        targets.main.querySelector<HTMLElement>("[data-messages-add-bot]")!.click();
        await flushPromises();
        expect(events).toEqual([["add-bot-open", true]]);
        addBot.value = {...ADD, open: true};
        await flushPromises();
        $("[data-add-bot-preset='p.research']")!.click();
        expect(events.at(-1)).toEqual(["add-bot", "p.research"]);
        addBot.value = {...ADD, open: true, creating: "p.research"};
        await flushPromises();
        expect([$("[data-add-bot-preset='p.research']")!.getAttribute("aria-busy") === "true", $<HTMLButtonElement>("[data-add-bot-preset='p.default']")!.disabled]).toEqual([true, true]);
        addBot.value = {...ADD, open: true, problem: {presetId: "p.default", message: "没建成（storage-failed）"}};
        await flushPromises();
        expect($("[data-add-bot-problem]")?.textContent).toContain("storage-failed");
        wrapper.unmount();
    });

    it("宿主不给加号（addBot 为 null）：没有加号", async () => {
        const {wrapper, targets} = mountFrame({expanded: true, addBot: null});
        await nextTick();
        expect(targets.main.querySelector("[data-messages-add-bot]")).toBeNull();
        wrapper.unmount();
    });

    it("展开收起按钮是视图段的：在底段，收着与展开是同一个元素、都进侧轨的工具条；被拒时给“窗口太窄”", async () => {
        const {wrapper, targets, expanded, events, placement} = mountFrame();
        const toggle = targets.foot.querySelector<HTMLElement>("[data-rail-toggle]")!;
        expect(toggle.hasAttribute("data-messages-segment-toggle")).toBe(true);
        expect([toggle.getAttribute("aria-label"), toggle.getAttribute("aria-expanded"), toggle.hasAttribute("data-rail-item")]).toEqual(["展开", "false", true]);
        toggle.click();
        expect(events).toEqual([["toggle-expanded"]]);

        expanded.value = true;
        await nextTick();
        expect(targets.foot.querySelector("[data-rail-toggle]")).toBe(toggle);
        expect([toggle.getAttribute("aria-expanded"), toggle.hasAttribute("data-rail-item")]).toEqual(["true", true]);

        // 宿主拒了展开、仍放不下（workbench-layout 输出 50 的“预算”）：收着时按钮上给“窗口太窄”，展开着不给。
        expanded.value = false;
        placement.value = {kind: "rail", width: 48, main: targets.main, foot: targets.foot, head: null, tooNarrow: true};
        await nextTick();
        expect(targets.foot.querySelector("[data-rail-toggle]")).toBe(toggle);
        expect([toggle.hasAttribute("data-rail-too-narrow"), toggle.getAttribute("aria-description")]).toEqual([true, "窗口太窄"]);
        wrapper.unmount();
    });

    it("从侧轨换到右边缘：同一个名单与按钮搬过来、搜索词还在，聊天区不重挂；none 时藏起来、换回来还是同一个视图段", async () => {
        const {wrapper, placement, expanded, events, botQuery} = mountFrame({expanded: true, sections: MANY});
        const list = $("[data-messages-list-panel]")!;
        const toggle = $("[data-rail-toggle]")!;
        botQuery.value = "天";
        placement.value = {kind: "edge", width: 260};
        await nextTick();
        const edge = wrapper.get<HTMLElement>("[data-float-rail]");
        expect(edge.element.style.width).toBe("260px");
        expect(edge.element.contains(list)).toBe(true);
        expect(edge.element.querySelector("[data-rail-toggle]")).toBe(toggle);
        // 右边缘没有顶行那一格：名单自己的顶行画在名单最上面。
        expect(edge.element.querySelector("[data-messages-head]")).not.toBeNull();
        expect($$("[data-messages-contact]").length).toBe(4);
        expect(chatMounts).toBe(1);

        expanded.value = false;
        await nextTick();
        toggle.click();
        expect(events.at(-1)).toEqual(["toggle-expanded"]);
        placement.value = {kind: "edge", width: 260, tooNarrow: true};
        await nextTick();
        expect(toggle.hasAttribute("data-rail-too-narrow")).toBe(true);

        // none：不显示，但同一个实例藏着（从浮动窗归位时中间有一刻是 none），换回来还是那一份。
        const segment = $("[data-messages-segment]")!;
        placement.value = {kind: "none"};
        await nextTick();
        expect(edge.element.style.display).toBe("none");
        placement.value = {kind: "edge", width: 260};
        await nextTick();
        expect($("[data-messages-segment]")).toBe(segment);
        expect(edge.element.style.display).toBe("");
        expect(chatMounts).toBe(1);
        wrapper.unmount();
    });
});

describe("AgentMessagesList", () => {
    const list = (sections: readonly MessagesContactSection[]) => mount(AgentMessagesList, {
        props: {sections, selectedContact: "nbook.bots/lyra", now: NOW, locale: "zh-CN"},
        attachTo: document.body,
    });
    const search = async (wrapper: ReturnType<typeof list>, value: string) => {
        await wrapper.get("[data-messages-search] input").setValue(value);
    };

    it("一个 bot 一行：status 或最后一句话在悬停提示里；等用户的整行亮；未读数；选中的行；没有“Bot / 会话”两个标签", () => {
        const wrapper = list(SECTIONS);
        const rows = wrapper.findAll("[data-messages-contact]");
        expect(rows.map((row) => row.get("[data-row-title]").attributes("title")!.split("\n")[1])).toEqual(["这周的简报写好了。", "等你点头：查霜降的旧俗", "在做 3 件事"]);
        expect(wrapper.findAll(".is-waiting [data-messages-contact]").map((row) => row.attributes("data-messages-contact"))).toEqual(["nbook.bots/vega"]);
        expect(rows.map((row) => row.find("[data-row-count]").exists())).toEqual([true, false, false]);
        expect(rows[0]!.get("[data-row-unread]").text()).toMatch(/^\d+ 条未读$/u);
        expect(rows[0]!.attributes("aria-current")).toBe("true");
        expect(wrapper.find("[role='tablist'], [data-messages-tab], [data-messages-nav]").exists()).toBe(false);
        const quiet = list([{key: "a", state: {kind: "ready"}, contacts: [{key: "a/x", name: "安静", unread: null, activity: "idle", last: null}]}]);
        expect(quiet.get("[data-row-title]").attributes("title")).toBe("安静");
    });

    it("bot 行的头像：取不出来时写名字的第一个字；换了地址再取，换回取不出来过的那个地址时也重新取", async () => {
        const at = (avatar: string): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts: [{key: "nbook.bots/lyra", name: "星璃", avatar, unread: null, activity: "idle", last: null}]}];
        const wrapper = list(at("/avatar/lyra?v=p"));
        const row = () => wrapper.get("[data-messages-contact]");
        expect(row().get("img").attributes("src")).toBe("/avatar/lyra?v=p");
        await row().get("img").trigger("error");
        expect([row().find("img").exists(), row().get(".acv-row__initial").text()]).toEqual([false, "星"]);
        await wrapper.setProps({sections: at("/avatar/lyra?v=u")});
        expect(row().get("img").attributes("src")).toBe("/avatar/lyra?v=u");
        await wrapper.setProps({sections: at("/avatar/lyra?v=p")});
        expect(row().get("img").attributes("src")).toBe("/avatar/lyra?v=p");
        wrapper.unmount();
    });

    it("bot 行的名字：联系人的 name 变了（别处改名）行上的文字跟着变，选中与未读不动；搜索按新名字筛", async () => {
        const named = (name: string): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts: [{key: "nbook.bots/lyra", name, unread: 2, activity: "idle", last: null}, ...MANY[0]!.contacts.slice(1)]}];
        const wrapper = list(named("星璃"));
        const row = () => wrapper.get("[data-messages-contact='nbook.bots/lyra']");
        expect(row().get("[data-row-title]").text()).toBe("星璃");
        await wrapper.setProps({sections: named("小璃")});
        expect(row().get("[data-row-title]").text()).toBe("小璃");
        expect(row().attributes("aria-current")).toBe("true");
        expect(row().find("[data-row-count]").exists()).toBe(true);
        await search(wrapper, "星璃");
        expect(wrapper.find("[data-messages-no-match]").exists()).toBe(true);
        await search(wrapper, "小");
        expect(wrapper.findAll("[data-messages-contact]")).toHaveLength(1);
        wrapper.unmount();
    });

    it("搜索按 Bot 名字与聊天标题筛、没有命中写没有匹配；清空按钮复原列表；加载中、失败（重试发 retry-contacts）、空写“还没有 bot”", async () => {
        const withTree: MessagesContactSection[] = [{
            key: "nbook.bots",
            state: {kind: "ready"},
            contacts: [
                {
                    ...MANY[0]!.contacts[0]!,
                    tree: {
                        open: false,
                        state: {kind: "ready"},
                        chats: [
                            {sessionId: "main", main: true, title: "主聊天", at: NOW, unread: 0, activity: "idle", unavailable: null, works: [], open: false},
                            {sessionId: "side", main: false, title: "第二卷时间线考据", at: NOW, unread: 0, activity: "idle", unavailable: null, works: [], open: false},
                        ],
                        creating: false,
                        problem: null,
                        files: null,
                    },
                },
                ...MANY[0]!.contacts.slice(1),
            ],
        }];
        const wrapper = list(withTree);
        expect(wrapper.find("[data-messages-head]").exists()).toBe(true);
        await search(wrapper, "璃");
        expect(wrapper.findAll("[data-messages-contact]")).toHaveLength(1);
        await search(wrapper, "时间线考据");
        expect(wrapper.findAll("[data-messages-contact]")).toHaveLength(1);
        expect(wrapper.find("[data-chat='side']").exists()).toBe(true);
        await search(wrapper, "不存在");
        expect(wrapper.find("[data-messages-no-match]").exists()).toBe(true);
        await wrapper.get("[data-messages-search-close]").trigger("click");
        expect([wrapper.find("[data-messages-search]").exists(), wrapper.findAll("[data-messages-contact]").length]).toEqual([true, 9]);

        expect(list([{key: "a", state: {kind: "loading"}, contacts: []}]).find("[data-messages-loading]").exists()).toBe(true);
        const failed = list([{key: "a", state: {kind: "failed", message: "读不到 bot 列表（disconnected）。"}, contacts: []}]);
        expect(failed.get("[data-messages-failed='a']").text()).toContain("disconnected");
        await failed.get("[data-messages-retry='a']").trigger("click");
        expect(failed.emitted("retry-contacts")).toEqual([["a"]]);
        expect(list([{key: "a", state: {kind: "ready"}, contacts: []}]).get("[data-messages-empty]").text()).toBe("还没有 bot");
    });
});

describe("置顶入口、图钉与换位时的焦点（docs/specs/agent/conversation.md 输出 53 的“置顶入口”“换位时的焦点与过渡”）", () => {
    const contact = (key: string, name: string, pinnedAt: number | null = null, unread: number | null = null): MessagesContactSection["contacts"][number] => ({key: `nbook.bots/${key}`, name, unread, activity: "idle", last: null, pinnedAt});
    const ordered = (...contacts: MessagesContactSection["contacts"][number][]): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts}];
    const LYRA = contact("lyra", "星璃", 5, 2);
    const VEGA = contact("vega", "织女");
    const NOVA = contact("nova", "新星");

    /**
     * 像宿主那样持有 `sections`：置顶事件记下来，次序由用例自己换（宿主调置顶、等推送之后才换）；每次置顶交来的 `settled` 也记下，
     * 用例在“宿主有了结果”的那一刻调它。搜索词也由宿主持有（`query`）：不到 9 个 bot 时名单上没有搜索按钮，用例直接写词。
     */
    function hostList(initial: MessagesContactSection[]) {
        const sections = ref(initial);
        const query = ref("");
        const pins: Array<[string, boolean]> = [];
        const settles: Array<() => void> = [];
        const wrapper = mount({render: () => h(AgentMessagesList, {
            sections: sections.value,
            selectedContact: null,
            now: NOW,
            locale: "zh-CN",
            botQuery: query.value,
            "onUpdate:botQuery": (next: string) => {
                query.value = next;
            },
            onPinContact: (key: string, pinned: boolean, settled: () => void) => {
                pins.push([key, pinned]);
                settles.push(settled);
            },
        })}, {attachTo: document.body});
        const search = async (value: string): Promise<void> => {
            query.value = value;
            await flushPromises();
        };
        return {wrapper, sections, pins, settles, search};
    }
    const row = (key: string) => $(`[data-messages-contact='nbook.bots/${key}']`)!;
    const avatar = (key: string) => $(`[data-strip-contact='nbook.bots/${key}']`)!;
    const keysOf = (selector: string, attribute: string) => $$(selector).map((item) => item.getAttribute(attribute));
    const menuItems = () => $$("[data-menu-panel] [role='menuitem']");
    const menuLabels = () => menuItems().map((item) => item.textContent?.trim());
    /**
     * 挂上收着的外框，再给侧轨的中段一个高度：happy-dom 没有布局，`clientHeight` 总是 0，收着的侧轨按高 0 放头像，
     * 一个都放不下、全收进“+N”。中段测高的 watcher 在挂上之后的下一轮刷新里才读，所以要在第一次 await 之前给。
     * 高 600 放得下三个 bot；高 120 时（扣掉内边距与短线共 17，每格 40）共 2 格：一个头像加“+N”。
     */
    function mountStrip(sections: MessagesContactSection[], height = 600, selected?: {kind: "session"; id: string}) {
        const mounted = mountFrame({sections, ...(selected === undefined ? {} : {selected})});
        Object.defineProperty($("[data-messages-segment]")!, "clientHeight", {configurable: true, get: () => height});
        return mounted;
    }
    const press = async (target: Element, key: string, init: KeyboardEventInit = {}, settle: () => Promise<unknown> = flushPromises) => {
        target.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init}));
        await settle();
    };
    const rightClick = async (target: Element, settle: () => Promise<unknown> = flushPromises) => {
        target.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 40, clientY: 40}));
        await settle();
    };

    it("列表行：置顶的行写 data-contact-pinned、画图钉，读屏文字多“已置顶”而不写 aria-label；没置顶的没有", () => {
        const {wrapper} = hostList(ordered(LYRA, VEGA));
        expect([row("lyra").hasAttribute("data-contact-pinned"), row("vega").hasAttribute("data-contact-pinned")]).toEqual([true, false]);
        expect([row("lyra").querySelector("[data-messages-pin]") !== null, row("vega").querySelector("[data-messages-pin]") !== null]).toEqual([true, false]);
        expect([row("lyra").textContent?.includes("已置顶"), row("vega").textContent?.includes("已置顶")]).toEqual([true, false]);
        expect(row("lyra").hasAttribute("aria-label")).toBe(false);
        wrapper.unmount();
    });

    it("列表行右键出菜单：一项随 pinnedAt 写“置顶”或“取消置顶”，选了发 pin-contact（key 与目标值），次序不在组件里改", async () => {
        const {wrapper, pins} = hostList(ordered(LYRA, VEGA));
        await rightClick(row("vega"));
        expect(menuLabels()).toEqual(["置顶"]);
        menuItems()[0]!.click();
        await flushPromises();
        expect(pins).toEqual([["nbook.bots/vega", true]]);
        expect(menuItems()).toEqual([]);
        expect(keysOf("[data-messages-contact]", "data-messages-contact")).toEqual(["nbook.bots/lyra", "nbook.bots/vega"]);

        await rightClick(row("lyra"));
        expect(menuLabels()).toEqual(["取消置顶"]);
        menuItems()[0]!.click();
        await flushPromises();
        expect(pins).toEqual([["nbook.bots/vega", true], ["nbook.bots/lyra", false]]);
        wrapper.unmount();
    });

    it("键盘：行上 Shift+F10 与 ContextMenu 键出菜单、焦点进菜单；Esc 关掉后焦点回到那一行", async () => {
        const {wrapper} = hostList(ordered(LYRA, VEGA));
        for (const init of [{key: "F10", shiftKey: true}, {key: "ContextMenu"}]) {
            row("vega").focus();
            await press(row("vega"), init.key, init);
            expect(menuLabels(), init.key).toEqual(["置顶"]);
            expect(document.activeElement, init.key).toBe(menuItems()[0]);
            await press(document.activeElement!, "Escape");
            expect(menuItems(), init.key).toEqual([]);
            expect(document.activeElement, init.key).toBe(row("vega"));
        }
        wrapper.unmount();
    });

    it("每行有“更多”按钮（同会话面板的行），点了出同一个菜单，选了之后焦点回到它；搜索中的行同样有", async () => {
        const {wrapper, pins, search} = hostList(ordered(LYRA, VEGA));
        await search("织");
        expect(keysOf("[data-messages-contact-more]", "data-messages-contact-more")).toEqual(["nbook.bots/vega"]);
        const more = $("[data-messages-contact-more='nbook.bots/vega']")!;
        expect([more.getAttribute("aria-label"), more.getAttribute("aria-haspopup")]).toEqual(["更多", "menu"]);
        more.click();
        await flushPromises();
        expect([menuLabels(), more.getAttribute("aria-expanded")]).toEqual([["置顶"], "true"]);
        menuItems()[0]!.click();
        await flushPromises();
        expect(pins).toEqual([["nbook.bots/vega", true]]);
        expect(document.activeElement).toBe(more);

        // 菜单开着时再点“更多”是关。
        more.click();
        await flushPromises();
        expect([menuLabels(), more.getAttribute("aria-expanded")]).toEqual([["置顶"], "true"]);
        more.click();
        await flushPromises();
        expect([menuItems(), more.getAttribute("aria-expanded")]).toEqual([[], "false"]);
        wrapper.unmount();
    });

    it("点到菜单外关掉：焦点留在用户点的地方，不拉回行或头像", async () => {
        const elsewhere = () => {
            const input = document.createElement("input");
            input.setAttribute("data-probe-elsewhere", "");
            document.body.append(input);
            return input;
        };
        const list = hostList(ordered(LYRA, VEGA));
        const outside = elsewhere();
        row("vega").focus();
        await press(row("vega"), "F10", {shiftKey: true});
        expect(menuLabels()).toEqual(["置顶"]);
        outside.focus();
        outside.click();
        await flushPromises();
        expect([menuItems(), document.activeElement]).toEqual([[], outside]);
        list.wrapper.unmount();

        const strip = mountStrip(ordered(LYRA, VEGA));
        const other = elsewhere();
        avatar("vega").focus();
        await press(avatar("vega"), "F10", {shiftKey: true});
        expect(menuLabels()).toEqual(["置顶"]);
        other.focus();
        other.click();
        await flushPromises();
        expect([menuItems(), document.activeElement]).toEqual([[], other]);
        strip.wrapper.unmount();
    });

    it("侧轨展开时头像上开着的菜单关掉（展开后头像都不在了）", async () => {
        const {wrapper, expanded} = mountStrip(ordered(LYRA, VEGA));
        await rightClick(avatar("vega"));
        expect(menuLabels()).toEqual(["置顶"]);
        expanded.value = true;
        await flushPromises();
        expect(menuItems()).toEqual([]);
        wrapper.unmount();
    });

    /**
     * 滚进视野：happy-dom 没有布局，行的 `offsetTop` 都是 0，所以列表区先滚下去一段（`scrollTop` 200），滚到那一行就是滚回顶上。
     * `scrollTop` 不再是 200 即“滚了”。
     */
    const scrolledDown = () => {
        const rows = $(".acv-messages-list__rows")!;
        rows.scrollTop = 200;
        return rows;
    };

    it("用户置顶的那一行：宿主按新次序交回后滚进列表区的视野", async () => {
        const {wrapper, sections, settles} = hostList(ordered(LYRA, VEGA, NOVA));
        const rows = scrolledDown();
        await rightClick(row("nova"));
        menuItems()[0]!.click();
        await flushPromises();
        expect(rows.scrollTop).toBe(200);
        sections.value = ordered({...NOVA, pinnedAt: 6}, LYRA, VEGA);
        await flushPromises();
        settles[0]!();
        await flushPromises();
        expect(rows.scrollTop).not.toBe(200);
        wrapper.unmount();
    });

    it("置顶失败（宿主交回结果、次序没变）之后，别处把同一行置顶：列表不滚", async () => {
        const {wrapper, sections, settles} = hostList(ordered(LYRA, VEGA, NOVA));
        const rows = scrolledDown();
        await rightClick(row("nova"));
        menuItems()[0]!.click();
        await flushPromises();
        settles[0]!();
        await flushPromises();
        // 另一个窗口置顶了新星，推来的新次序。
        sections.value = ordered({...NOVA, pinnedAt: 6}, LYRA, VEGA);
        await flushPromises();
        expect([row("nova").hasAttribute("data-contact-pinned"), rows.scrollTop]).toEqual([true, 200]);
        wrapper.unmount();
    });

    it("菜单开着时这个联系人从 sections 里没了：菜单关掉", async () => {
        const {wrapper, sections} = hostList(ordered(LYRA, VEGA));
        await rightClick(row("vega"));
        expect(menuItems()).toHaveLength(1);
        sections.value = ordered(LYRA);
        await flushPromises();
        expect(menuItems()).toEqual([]);
        wrapper.unmount();
    });

    it("菜单开着时这个联系人变成不能置顶（换了贡献方）：行与侧轨头像的菜单都关掉", async () => {
        const list = hostList(ordered(LYRA, VEGA));
        await rightClick(row("vega"));
        expect(menuLabels()).toEqual(["置顶"]);
        list.sections.value = ordered(LYRA, {...VEGA, pinnable: false});
        await flushPromises();
        expect(menuItems()).toEqual([]);
        list.wrapper.unmount();

        const strip = mountStrip(ordered(LYRA, VEGA));
        await rightClick(avatar("vega"));
        expect(menuLabels()).toEqual(["置顶"]);
        strip.sections.value = ordered(LYRA, {...VEGA, pinnable: false});
        await flushPromises();
        expect(menuItems()).toEqual([]);
        strip.wrapper.unmount();
    });

    it("宿主重排：焦点在某一行上时，重排之后仍在这个联系人的行上", async () => {
        const {wrapper, sections} = hostList(ordered(LYRA, VEGA, NOVA));
        row("nova").focus();
        sections.value = ordered(NOVA, LYRA, VEGA);
        await flushPromises();
        expect(keysOf("[data-messages-contact]", "data-messages-contact")).toEqual(["nbook.bots/nova", "nbook.bots/lyra", "nbook.bots/vega"]);
        expect(document.activeElement).toBe(row("nova"));
        wrapper.unmount();
    });

    it("键盘置顶：选了菜单项后焦点回到那一行，宿主随后按新次序交回时焦点仍在这一行", async () => {
        const {wrapper, sections, pins} = hostList(ordered(LYRA, VEGA, NOVA));
        row("nova").focus();
        await press(row("nova"), "F10", {shiftKey: true});
        menuItems()[0]!.click();
        await flushPromises();
        expect(pins).toEqual([["nbook.bots/nova", true]]);
        expect(document.activeElement).toBe(row("nova"));
        sections.value = ordered({...NOVA, pinnedAt: 6}, LYRA, VEGA);
        await flushPromises();
        expect([document.activeElement === row("nova"), row("nova").hasAttribute("data-contact-pinned")]).toEqual([true, true]);
        wrapper.unmount();
    });

    it("贡献方不支持置顶（pinnable 为 false）：行没有“更多”、右键与 Shift+F10 不开菜单也不拦；侧轨头像同样；能置顶的行照旧", async () => {
        const fixed = {...VEGA, pinnable: false};
        const {wrapper} = hostList(ordered(LYRA, fixed));
        expect([$("[data-messages-contact-more='nbook.bots/lyra']") !== null, $("[data-messages-contact-more='nbook.bots/vega']") !== null]).toEqual([true, false]);
        const menuEvent = new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 40, clientY: 40});
        row("vega").dispatchEvent(menuEvent);
        await flushPromises();
        expect([menuItems(), menuEvent.defaultPrevented]).toEqual([[], false]);
        row("vega").focus();
        await press(row("vega"), "F10", {shiftKey: true});
        expect(menuItems()).toEqual([]);
        await rightClick(row("lyra"));
        expect(menuLabels()).toEqual(["取消置顶"]);
        await press(document.activeElement!, "Escape");
        wrapper.unmount();

        const strip = mountStrip(ordered(LYRA, fixed));
        await rightClick(avatar("vega"));
        avatar("vega").focus();
        await press(avatar("vega"), "F10", {shiftKey: true});
        expect(menuItems()).toEqual([]);
        await rightClick(avatar("lyra"));
        expect(menuLabels()).toEqual(["取消置顶"]);
        await press(document.activeElement!, "Escape");
        strip.wrapper.unmount();
    });

    it("侧轨头像：置顶的写 data-contact-pinned、读屏名多“已置顶”；Shift+F10 选“置顶”经外框发 pin-contact，焦点回到头像，重排后仍在", async () => {
        const {wrapper, sections, events} = mountStrip(ordered(LYRA, VEGA, NOVA));
        expect([avatar("lyra").hasAttribute("data-contact-pinned"), avatar("vega").hasAttribute("data-contact-pinned")]).toEqual([true, false]);
        expect([avatar("lyra").getAttribute("aria-label"), avatar("vega").getAttribute("aria-label")]).toEqual(["星璃，已置顶，2 条未读", "织女"]);

        avatar("nova").focus();
        await press(avatar("nova"), "F10", {shiftKey: true});
        expect(menuLabels()).toEqual(["置顶"]);
        menuItems()[0]!.click();
        await flushPromises();
        expect(events).toEqual([["pin-contact", "nbook.bots/nova", true]]);
        expect(document.activeElement).toBe(avatar("nova"));
        sections.value = ordered({...NOVA, pinnedAt: 6}, LYRA, VEGA);
        await flushPromises();
        expect(keysOf("[data-strip-contact]", "data-strip-contact")).toEqual(["nbook.bots/nova", "nbook.bots/lyra", "nbook.bots/vega"]);
        expect(document.activeElement).toBe(avatar("nova"));
        wrapper.unmount();
    });

    it("侧轨头像：聚焦的头像因换位收进“+N”时，焦点落到“+N”上", async () => {
        const {wrapper, sections} = mountStrip(ordered(LYRA, VEGA, NOVA), 120, {kind: "session", id: "s1"});
        await flushPromises();
        expect([keysOf("[data-strip-contact]", "data-strip-contact"), $("[data-strip-more]")?.textContent?.trim()]).toEqual([["nbook.bots/lyra"], "+2"]);
        avatar("lyra").focus();
        sections.value = ordered(VEGA, NOVA, {...LYRA, pinnedAt: null});
        await flushPromises();
        expect(keysOf("[data-strip-contact]", "data-strip-contact")).toEqual(["nbook.bots/vega"]);
        expect(document.activeElement).toBe($("[data-strip-more]"));
        wrapper.unmount();
    });

    it("侧轨头像右键出菜单，置顶了的写“取消置顶”；选了发 pin-contact 的目标值是 false", async () => {
        const {wrapper, events} = mountStrip(ordered(LYRA, VEGA));
        await rightClick(avatar("lyra"));
        expect(menuLabels()).toEqual(["取消置顶"]);
        menuItems()[0]!.click();
        await flushPromises();
        expect(events).toEqual([["pin-contact", "nbook.bots/lyra", false]]);
        wrapper.unmount();
    });

    it("搜索命中多行时照 sections 交来的次序画，不另排", async () => {
        const {wrapper, sections, search} = hostList(ordered(NOVA, VEGA, LYRA));
        await search("星");
        expect(keysOf("[data-messages-contact]", "data-messages-contact")).toEqual(["nbook.bots/nova", "nbook.bots/lyra"]);
        sections.value = ordered(LYRA, VEGA, NOVA);
        await flushPromises();
        expect(keysOf("[data-messages-contact]", "data-messages-contact")).toEqual(["nbook.bots/lyra", "nbook.bots/nova"]);
        wrapper.unmount();
    });

    it("菜单里按 Tab 关掉：焦点回到打开它的行（列表）或头像（侧轨）", async () => {
        const {wrapper} = hostList(ordered(LYRA, VEGA));
        row("vega").focus();
        await press(row("vega"), "F10", {shiftKey: true});
        expect(document.activeElement).toBe(menuItems()[0]);
        await press(document.activeElement!, "Tab");
        expect(menuItems()).toEqual([]);
        expect(document.activeElement).toBe(row("vega"));
        wrapper.unmount();

        const strip = mountStrip(ordered(LYRA, VEGA));
        await flushPromises();
        avatar("vega").focus();
        await press(avatar("vega"), "F10", {shiftKey: true});
        expect(document.activeElement).toBe(menuItems()[0]);
        await press(document.activeElement!, "Tab");
        expect(menuItems()).toEqual([]);
        expect(document.activeElement).toBe(avatar("vega"));
        strip.wrapper.unmount();
    });

    it("列表换位的移动过渡：只换次序时走会动的 move-class；行的集合变了、在搜索、第一次有最后一句话时走不动的那个", async () => {
        const {wrapper, sections, search} = hostList(ordered(LYRA, VEGA, NOVA));
        const moveClass = (): unknown => wrapper.findComponent(TransitionGroup).props("moveClass");
        const MOVING = "acv-messages-list__item--moving";
        const STILL = "acv-messages-list__item--still";
        const reorder = async (...contacts: MessagesContactSection["contacts"][number][]): Promise<void> => {
            sections.value = ordered(...contacts);
            await flushPromises();
        };

        await reorder(NOVA, LYRA, VEGA);
        expect(moveClass()).toBe(MOVING);
        // 行的集合变了（删掉一个）。
        await reorder(NOVA, LYRA);
        expect(moveClass()).toBe(STILL);
        await reorder(LYRA, NOVA);
        expect(moveClass()).toBe(MOVING);
        // 在搜索：两行都命中，只换次序也直接换。
        await search("星");
        await reorder(NOVA, LYRA);
        expect(moveClass()).toBe(STILL);
        await search("");
        await reorder(LYRA, NOVA);
        expect(moveClass()).toBe(MOVING);
        // 之前每行的 last 都是 null，第一次有了最后一句话（启动时数完未读那次）。
        const spoke = {...NOVA, last: {text: "在", at: NOW - 1000}};
        await reorder(spoke, LYRA);
        expect(moveClass()).toBe(STILL);
        await reorder(LYRA, spoke);
        expect(moveClass()).toBe(MOVING);
        wrapper.unmount();
    });

    it("侧轨头像的悬停提示：置顶的写“<名字>，已置顶”，没置顶的只写名字", async () => {
        const {wrapper} = mountStrip(ordered(LYRA, VEGA));
        await flushPromises();
        // 提示的浮层里另有一份给读屏的 role=tooltip，只读它，免得把看得见的那份一起算进来。
        const tip = (): string | null => $(".nb-ui-tooltip-surface [role='tooltip']")?.textContent?.trim() ?? null;
        avatar("lyra").focus();
        await vi.waitFor(() => expect(tip()).not.toBeNull());
        expect(tip()).toBe("星璃，已置顶");
        avatar("lyra").blur();
        await vi.waitFor(() => expect(tip()).toBeNull());
        avatar("vega").focus();
        await vi.waitFor(() => expect(tip()).not.toBeNull());
        expect(tip()).toBe("织女");
        wrapper.unmount();
    });

    it("B3：名单搜索靠聊天标题自动展开后，点击展开/收起箭头仍可收起再展开；命中 Bot 名时保留全部聊天", async () => {
        const lyraTree = {
            open: false,
            state: {kind: "ready" as const},
            chats: [
                {sessionId: "main", main: true, title: "主聊天", at: NOW - 60_000, unread: 0, activity: "idle" as const, unavailable: null, works: [], open: false},
                {sessionId: "side", main: false, title: "残炉伏笔考据", at: NOW - 30_000, unread: 0, activity: "idle" as const, unavailable: null, works: [], open: false},
            ],
            creating: false,
            problem: null,
            files: null,
        };
        const view = mount(AgentMessagesList, {
            props: {
                sections: [{
                    key: "nbook.bots",
                    state: {kind: "ready"},
                    contacts: [{key: "nbook.bots/lyra", name: "星璃", unread: 0, activity: "idle", last: null, tree: lyraTree}],
                }],
                selectedContact: "nbook.bots/lyra",
                selectedSession: "main",
                now: NOW,
                locale: "zh-CN",
            },
            attachTo: document.body,
        });
        const input = view.get("[data-messages-search] input");
        await input.setValue("残炉");
        await nextTick();
        const toggle = view.get("[data-messages-tree-toggle='nbook.bots/lyra']");
        expect(toggle.attributes("aria-expanded")).toBe("true");
        // 点箭头可收起自动展开的 Bot
        await toggle.trigger("click");
        await nextTick();
        expect(toggle.attributes("aria-expanded")).toBe("false");
        // 再点又可展开
        await toggle.trigger("click");
        await nextTick();
        expect(toggle.attributes("aria-expanded")).toBe("true");
        // 树内不画独占一行的“+ 新聊天”，Bot 行右端提供轻量“+”新建聊天按钮
        expect(view.find("[data-chat-tree] [data-chat-new]").exists()).toBe(false);
        const createBtn = view.get("[data-messages-contact-new-chat='nbook.bots/lyra']");
        await createBtn.trigger("click");
        expect(view.emitted("tree")?.at(-1)).toEqual(["nbook.bots/lyra", {type: "chat.create"}]);
        view.unmount();
    });
});

describe("不归任何联系人的对话（AgentMessagesChatRow.md）", () => {
    const LOOSE: MessagesLooseChat[] = [
        {id: "chat-old", title: "旧稿的伏笔", icon: "i-lucide-rocket", source: "Antigravity", host: {key: "antigravity", label: "Antigravity 托管", icon: {kind: "class", name: "i-lucide-rocket"}}, at: NOW - 90_000, activity: "idle", unread: false, deletable: true},
        {id: "chat-new", title: "", icon: "i-lucide-square-terminal", source: "Codex", at: NOW - 10_000, activity: "waiting", unread: true},
    ];
    const pinned: MessagesContactSection[] = [{...SECTIONS[0]!, contacts: SECTIONS[0]!.contacts.map((contact, index) => (index === 0 ? {...contact, pinnedAt: 1} : contact))}];
    const order = (): string[] => $$("[data-messages-chat-row], [data-messages-contact]").map((row) => row.dataset.messagesChatRow ?? row.dataset.messagesContact!);
    const open = (props: Record<string, unknown> = {}) => mount(AgentMessagesList, {props: {sections: SECTIONS, chats: LOOSE, selectedContact: null, now: NOW, locale: "zh-CN", ...props}, attachTo: document.body});

    it("与联系人按最近活动排在一起，置顶的联系人始终在前；没有单独的一组", () => {
        const wrapper = open();
        expect(order()).toEqual(["chat-new", "nbook.bots/lyra", "chat-old", "nbook.bots/vega", "nbook.bots/nova"]);
        wrapper.unmount();
        const other = open({sections: pinned});
        expect(order()).toEqual(["nbook.bots/lyra", "chat-new", "chat-old", "nbook.bots/vega", "nbook.bots/nova"]);
        other.unmount();
    });

    it("一行写标题、标出由谁托管，等用户的不写字只亮起，没看过的画一个点；开着的那一场标当前；搜索按标题筛", async () => {
        const wrapper = open({selectedSession: "chat-old"});
        const row = (id: string): HTMLElement => $(`[data-messages-chat-row="${id}"]`)!;
        expect(row("chat-old").textContent).toContain("旧稿的伏笔");
        expect(row("chat-old").querySelector("[data-session-host]")!.getAttribute("aria-label")).toBe("Antigravity 托管");
        expect(row("chat-new").textContent).toContain("未命名会话");
        expect(row("chat-new").textContent).not.toContain("等你处理");
        expect(row("chat-new").querySelector("[role='img']")!.getAttribute("aria-label")).toBe("等你处理");
        expect([row("chat-old"), row("chat-new")].map((item) => [item.getAttribute("aria-current"), item.querySelector("[data-row-unread]") !== null])).toEqual([["true", false], [null, true]]);
        await wrapper.setProps({botQuery: "伏笔"});
        expect(order()).toEqual(["chat-old"]);
        wrapper.unmount();
    });

    it("点行发 session.select；“更多”里改名、归档，能删的才有删除", async () => {
        const wrapper = open();
        $("[data-messages-chat-row='chat-old']")!.click();
        const choose = async (id: string, label: string): Promise<string[]> => {
            const more = $(`[data-messages-chat-more='${id}']`)!;
            more.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0, pointerType: "mouse"}));
            more.click();
            await flushPromises();
            const items = $$("[role='menuitem']");
            const labels = items.map((item) => item.textContent!.trim());
            items.find((item) => item.textContent!.includes(label))!.click();
            await flushPromises();
            return labels;
        };
        expect(await choose("chat-old", "删除")).toHaveLength(3);
        expect(await choose("chat-new", "归档")).toHaveLength(2);
        expect(wrapper.emitted("chat")).toEqual([
            [{type: "session.select", sessionId: "chat-old"}],
            [{type: "session.delete", sessionId: "chat-old"}],
            [{type: "session.archive", sessionId: "chat-new"}],
        ]);
        wrapper.unmount();
    });
});
