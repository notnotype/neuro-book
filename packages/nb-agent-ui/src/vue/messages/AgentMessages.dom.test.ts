/**
 * AgentMessages、AgentMessagesSegment 与 AgentMessagesList（同名 .md）：视图段送进侧轨的两个位置或画在右边缘、换位置不重挂；收着的各项与底段，
 * 展开的列表、聚焦搜索与 Esc。中段按高度截几项的规则在 `src/messages-segment-fit.test.ts`；真实的轨宽、过渡与 roving 在 e2e 与 Lab 里看。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, nextTick, onMounted, ref, TransitionGroup} from "vue";

import type {MessagesContactSection} from "../../types";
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
        {key: "nbook.bots/vega", name: "织女", unread: null, activity: "waiting", last: null},
        {key: "nbook.bots/nova", name: "新星", unread: 0, activity: "running", last: {text: "旧的话", at: NOW - 120_000}},
    ],
}];
const RECENT = [{id: "s1", title: "第三章节奏调整", icon: "i-lucide-feather"}, {id: "s2", title: "人物卡补全", icon: "i-lucide-feather"}];

let chatMounts = 0;
const Chat = defineComponent({setup: () => {
    onMounted(() => {
        chatMounts += 1;
    });
    return () => h("div", {"data-probe-chat": ""}, [h("textarea", {"data-probe-input": ""})]);
}});

/** 侧轨的替身：工作台给视图的两个位置。 */
function railTargets(): {main: HTMLElement; foot: HTMLElement} {
    const main = document.createElement("div");
    main.setAttribute("data-probe-main", "");
    const foot = document.createElement("div");
    foot.setAttribute("data-probe-foot", "");
    document.body.append(main, foot);
    return {main, foot};
}

/** 像宿主那样持有几个受控值。 */
function mountFrame(initial: {placement?: MessagesSegmentPlacement; expanded?: boolean; selected?: {kind: "contact"; key: string} | {kind: "session"; id: string}; weak?: boolean; sections?: MessagesContactSection[]; botsOnly?: boolean} = {}) {
    chatMounts = 0;
    const sections = ref<MessagesContactSection[]>(initial.sections ?? SECTIONS);
    const placement = ref<MessagesSegmentPlacement>(initial.placement ?? {kind: "rail", width: 48, ...railTargets()});
    const expanded = ref(initial.expanded ?? false);
    const tab = ref<"bot" | "sessions">("bot");
    const botQuery = ref("");
    const events: unknown[][] = [];
    const record = (name: string) => (...args: unknown[]) => events.push([name, ...args]);
    const frameRef = ref<{focusSearch(page: "bot" | "sessions"): void} | null>(null);
    const Host = defineComponent({setup: () => () => h(AgentMessages, {
        ref: frameRef,
        placement: placement.value,
        expanded: expanded.value,
        tab: tab.value,
        botQuery: botQuery.value,
        sections: sections.value,
        selected: initial.selected ?? {kind: "contact", key: "nbook.bots/lyra"},
        recentSessions: RECENT,
        weak: initial.weak ?? false,
        botsOnly: initial.botsOnly ?? false,
        now: NOW,
        locale: "zh-CN",
        "onUpdate:tab": (next: "bot" | "sessions") => {
            tab.value = next;
            events.push(["update:tab", next]);
        },
        "onUpdate:botQuery": (next: string) => {
            botQuery.value = next;
        },
        onOpenContact: record("open-contact"),
        onOpenSession: record("open-session"),
        onNewSession: record("new-session"),
        onShowList: record("show-list"),
        onEscapeSearch: record("escape-search"),
        onToggleExpanded: record("toggle-expanded"),
        // 第三个参数是交回结果的回调（`settled`），宿主的替身不用它：只记联系人与目标值。
        onPinContact: (key: string, pinned: boolean) => events.push(["pin-contact", key, pinned]),
    }, {default: () => h(Chat), sessions: () => h("div", {"data-probe-sessions": ""}, [h("input", {"data-probe-session-search": ""})])})});
    const wrapper = mount(Host, {attachTo: document.body});
    const frame = () => frameRef.value!;
    return {wrapper, placement, expanded, tab, botQuery, events, frame, sections};
}

const $ = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const $$ = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const shown = (element: HTMLElement): boolean => element.style.display !== "none";

describe("AgentMessages 与 AgentMessagesSegment", () => {
    it("送进侧轨：中段与底段各在侧轨给的元素里，各项带 data-rail-item；视图里只有聊天区", () => {
        const {wrapper, placement} = mountFrame();
        const {main, foot} = placement.value as {main: HTMLElement; foot: HTMLElement};
        const segment = main.querySelector<HTMLElement>("[data-messages-segment]")!;
        expect(segment.getAttribute("data-messages-segment-state")).toBe("collapsed");
        expect([...main.querySelectorAll("[data-strip-contact]")].map((item) => item.getAttribute("data-strip-contact"))).toEqual(["nbook.bots/lyra", "nbook.bots/vega", "nbook.bots/nova"]);
        expect(main.querySelector("[data-messages-new-session]")).not.toBeNull();
        expect([...main.querySelectorAll("[data-strip-session]")].map((item) => item.textContent?.trim())).toEqual(["第", "人"]);
        expect([...foot.querySelectorAll("[data-messages-open]")].map((item) => item.getAttribute("data-messages-open"))).toEqual(["bot", "sessions"]);
        for (const item of [...main.querySelectorAll("button"), ...foot.querySelectorAll("button")]) expect(item.hasAttribute("data-rail-item")).toBe(true);
        expect(wrapper.find("[data-messages-chat] [data-probe-chat]").exists()).toBe(true);
        expect(wrapper.find("[data-messages-segment]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("收着：当前 bot 带 aria-current 与竖条；未读写数字、等你处理是另一种形状的点；名称带未读与等你处理；汇总徽标有等你处理时另有标记", () => {
        const {wrapper} = mountFrame();
        const [lyra, vega, nova] = $$("[data-strip-contact]");
        expect([lyra!.getAttribute("aria-current"), vega!.getAttribute("aria-current")]).toEqual(["true", null]);
        expect(lyra!.closest(".acv-segment__row")!.querySelector(".acv-segment__bar")).not.toBeNull();
        expect(lyra!.querySelector(".acv-segment__count")?.textContent).toBe("2");
        expect([vega!.hasAttribute("data-strip-waiting"), vega!.querySelector(".acv-segment__dot") !== null, vega!.querySelector(".acv-segment__count")]).toEqual([true, true, null]);
        expect(nova!.querySelector(".acv-segment__count, .acv-segment__dot")).toBeNull();
        expect([lyra!.getAttribute("aria-label"), vega!.getAttribute("aria-label"), nova!.getAttribute("aria-label")]).toEqual(["星璃，2 条未读", "织女，等你处理", "新星"]);
        const summary = $("[data-messages-open='bot'] [data-messages-summary]")!;
        expect([summary.textContent, summary.hasAttribute("data-messages-summary-waiting")]).toEqual(["2", true]);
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

    it("当前会话描边（aria-current）；区域隐藏或拖到零时退成弱的（data-rail-weak）", () => {
        const {wrapper} = mountFrame({selected: {kind: "session", id: "s2"}, weak: true});
        expect($$("[data-strip-session]").map((item) => item.getAttribute("aria-current"))).toEqual([null, "true"]);
        expect($("[data-messages-segment]")!.hasAttribute("data-rail-weak")).toBe(true);
        wrapper.unmount();
    });

    it("点 bot、会话、新对话发事件；收着时点底段的按钮或“+N”发 show-list；展开着时底段藏起来，列表底部的导航切页", async () => {
        const {wrapper, expanded, events, tab, placement} = mountFrame();
        $("[data-strip-contact='nbook.bots/vega']")!.click();
        $("[data-strip-session='s1']")!.click();
        $("[data-messages-new-session]")!.click();
        $("[data-messages-open='sessions']")!.click();
        expect(events).toEqual([["open-contact", "nbook.bots/vega"], ["open-session", "s1"], ["new-session"], ["show-list", "sessions"]]);

        events.length = 0;
        expanded.value = true;
        await nextTick();
        // 底段的元素还在侧轨给的位置里（不拆），只是整段藏起来、不进 Tab。
        const {foot} = placement.value as {foot: HTMLElement};
        expect(foot.querySelector<HTMLElement>(".acv-segment__foot")!.hidden).toBe(true);
        const nav = $("[data-messages-nav]")!;
        expect([...nav.querySelectorAll("[data-messages-tab]")].map((item) => [item.getAttribute("data-messages-tab"), item.getAttribute("aria-selected")])).toEqual([["bot", "true"], ["sessions", "false"]]);
        // 未读合计在 Bot 一项上：中性色的数字；有等你处理时另有标记；读屏名带上它。
        const summary = nav.querySelector("[data-messages-tab='bot'] [data-messages-summary]")!;
        expect([summary.textContent, summary.hasAttribute("data-messages-summary-waiting")]).toEqual(["2", true]);
        expect(nav.querySelector("[data-messages-tab='bot']")!.getAttribute("aria-label")).toBe("Bot，等你处理");
        nav.querySelector<HTMLElement>("[data-messages-tab='sessions']")!.click();
        await nextTick();
        expect(events).toEqual([["update:tab", "sessions"]]);
        expect(tab.value).toBe("sessions");
        expect(nav.querySelector("[data-messages-tab='sessions']")!.getAttribute("aria-selected")).toBe("true");

        expanded.value = false;
        await nextTick();
        expect(foot.querySelector<HTMLElement>(".acv-segment__foot")!.hidden).toBe(false);
        expect($("[data-messages-nav]")).toBeNull();
        wrapper.unmount();
    });

    it("展开：中段是完整列表；宿主请求展开之后调 focusSearch，列表挂上就聚焦这一页的搜索框；Esc 在已空的框里发 escape-search", async () => {
        const {wrapper, expanded, frame, events} = mountFrame();
        frame().focusSearch("bot");
        expanded.value = true;
        await nextTick();
        await nextTick();
        expect($("[data-messages-segment]")!.getAttribute("data-messages-segment-state")).toBe("expanded");
        const search = $<HTMLInputElement>("[data-messages-page='bot'] input")!;
        expect(document.activeElement).toBe(search);
        search.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        expect(events).toEqual([["escape-search"]]);

        // 展开着再调：直接聚焦。
        (document.activeElement as HTMLElement).blur();
        frame().focusSearch("bot");
        expect(document.activeElement).toBe(search);
        wrapper.unmount();
    });

    it("收起再展开：bot 页的搜索词留在宿主", async () => {
        const {wrapper, expanded, frame, botQuery} = mountFrame({expanded: true});
        const input = () => $<HTMLInputElement>("[data-messages-page='bot'] input")!;
        input().value = "璃";
        input().dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(botQuery.value).toBe("璃");
        expanded.value = false;
        await nextTick();
        expect($("[data-messages-page='bot']")).toBeNull();
        frame().focusSearch("sessions");
        expanded.value = true;
        await nextTick();
        expect(input().value).toBe("璃");
        expect($$("[data-messages-contact]")).toHaveLength(1);
        wrapper.unmount();
    });

    it("展开收起按钮是视图段的：中段第一项，收着与展开是同一个元素，收着时才进侧轨的工具条；被拒时给“窗口太窄”", async () => {
        const {wrapper, placement, expanded, events} = mountFrame();
        const {main} = placement.value as {main: HTMLElement};
        const toggle = main.querySelector<HTMLElement>("[data-messages-segment] > :first-child [data-rail-toggle]")!;
        expect(toggle.hasAttribute("data-messages-segment-toggle")).toBe(true);
        expect([toggle.getAttribute("aria-label"), toggle.getAttribute("aria-expanded"), toggle.hasAttribute("data-rail-item")]).toEqual(["展开", "false", true]);
        toggle.click();
        expect(events).toEqual([["toggle-expanded"]]);

        expanded.value = true;
        await nextTick();
        expect(main.querySelector("[data-rail-toggle]")).toBe(toggle);
        expect([toggle.getAttribute("aria-expanded"), toggle.hasAttribute("data-rail-item")]).toEqual(["true", false]);

        // 宿主拒了展开、仍放不下（workbench-layout 输出 50 的“预算”）：收着时按钮上给“窗口太窄”，展开着不给。
        expanded.value = false;
        placement.value = {...(placement.value as {kind: "rail"; main: HTMLElement; foot: HTMLElement; width: number}), tooNarrow: true};
        await nextTick();
        expect(main.querySelector("[data-rail-toggle]")).toBe(toggle);
        expect([toggle.hasAttribute("data-rail-too-narrow"), toggle.getAttribute("aria-description")]).toEqual([true, "窗口太窄"]);
        wrapper.unmount();
    });

    it("从侧轨换到右边缘：同一个列表与按钮搬过来、搜索词还在（浏览器里的焦点与滚动 happy-dom 测不出），聊天区不重挂；none 时藏起来、换回来还是同一个视图段", async () => {
        const {wrapper, placement, expanded, events} = mountFrame({expanded: true});
        const list = $("[data-messages-list-panel]")!;
        const toggle = $("[data-rail-toggle]")!;
        const input = $<HTMLInputElement>("[data-messages-page='bot'] input")!;
        input.value = "织";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        placement.value = {kind: "edge", width: 260};
        await nextTick();
        const edge = wrapper.get<HTMLElement>("[data-float-rail]");
        expect(edge.element.style.width).toBe("260px");
        expect(edge.element.contains(list)).toBe(true);
        expect(edge.element.querySelector("[data-rail-toggle]")).toBe(toggle);
        expect($<HTMLInputElement>("[data-messages-page='bot'] input")!.value).toBe("织");
        expect(chatMounts).toBe(1);

        expanded.value = false;
        await nextTick();
        // 右边缘：按钮在中段最上面（顶格“回到停靠”的下面），底段画在中段下面。
        expect(edge.element.querySelector("[data-messages-segment] > :first-child [data-rail-toggle]")).toBe(toggle);
        expect(edge.element.querySelector("[data-messages-open='bot']")).not.toBeNull();
        toggle.click();
        expect(events.at(-1)).toEqual(["toggle-expanded"]);
        expect(toggle.hasAttribute("data-rail-too-narrow")).toBe(false);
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
    const list = (sections: readonly MessagesContactSection[], tab: "bot" | "sessions" = "bot") => mount(AgentMessagesList, {
        props: {tab, sections, selectedContact: "nbook.bots/lyra", now: NOW, locale: "zh-CN"},
        slots: {sessions: () => h("div", {"data-probe-sessions": ""}, "会话面板")},
        attachTo: document.body,
    });

    it("两个标签：bot 标签带未读合计，点标签发 update:tab；会话页是插槽", async () => {
        const wrapper = list(SECTIONS);
        expect(wrapper.get("[data-messages-tab='bot']").text()).toContain("2");
        expect(wrapper.get("[data-messages-tab='bot']").attributes("aria-controls")).toBe(wrapper.get("[data-messages-page='bot']").attributes("id"));
        await wrapper.get("[data-messages-tab='sessions']").trigger("click");
        expect(wrapper.emitted("update:tab")).toEqual([["sessions"]]);
        const sessions = list(SECTIONS, "sessions");
        expect(shown(sessions.get<HTMLElement>("[data-messages-page='sessions']").element)).toBe(true);
        expect(sessions.get("[data-probe-sessions]").text()).toBe("会话面板");
    });

    it("两个标签是一组 tablist：当前页是 Tab 停靠点，方向键换页并把焦点带过去，到头回绕", async () => {
        const tab = ref<"bot" | "sessions">("bot");
        const wrapper = mount({render: () => h(AgentMessagesList, {
            tab: tab.value,
            sections: SECTIONS,
            selectedContact: null,
            now: NOW,
            locale: "zh-CN",
            "onUpdate:tab": (next: "bot" | "sessions") => {
                tab.value = next;
            },
        })}, {attachTo: document.body});
        const bot = wrapper.get<HTMLElement>("[data-messages-tab='bot']");
        const sessions = wrapper.get<HTMLElement>("[data-messages-tab='sessions']");
        expect(wrapper.get("[role='tablist']").attributes("aria-label")).toBe("消息列表");
        expect([bot.attributes("aria-selected"), bot.attributes("tabindex"), sessions.attributes("aria-selected"), sessions.attributes("tabindex")]).toEqual(["true", "0", "false", "-1"]);

        bot.element.focus();
        await bot.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(tab.value).toBe("sessions");
        expect(document.activeElement).toBe(sessions.element);
        expect([sessions.attributes("aria-selected"), sessions.attributes("tabindex"), bot.attributes("tabindex")]).toEqual(["true", "0", "-1"]);

        await sessions.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(tab.value).toBe("bot");
        expect(document.activeElement).toBe(bot.element);

        await bot.trigger("keydown", {key: "End"});
        await nextTick();
        expect(tab.value).toBe("sessions");
        expect(document.activeElement).toBe(sessions.element);
        await sessions.trigger("keydown", {key: "Home"});
        await nextTick();
        expect(tab.value).toBe("bot");
        expect(document.activeElement).toBe(bot.element);
        wrapper.unmount();
    });

    it("bot 行：第二行在跑写“正在回复…”、等你写“等你处理”、平时写最后一句话、没有写还没有消息；未读数；选中的行", () => {
        const wrapper = list(SECTIONS);
        const rows = wrapper.findAll("[data-messages-contact]");
        expect(rows.map((row) => row.find(".acv-messages-list__second").text())).toEqual(["这周的简报写好了。", "等你处理", "正在回复…"]);
        expect(rows[1]!.get(".acv-messages-list__second").attributes("data-activity")).toBe("waiting");
        expect(rows.map((row) => row.find("[data-messages-unread]").exists())).toEqual([true, false, false]);
        expect(rows[0]!.attributes("aria-current")).toBe("true");
        const quiet = list([{key: "a", state: {kind: "ready"}, contacts: [{key: "a/x", name: "安静", unread: null, activity: "idle", last: null}]}]);
        expect(quiet.get(".acv-messages-list__second").text()).toBe("还没有消息");
    });

    it("bot 行的头像：取不出来时写名字的第一个字；换了地址再取，换回取不出来过的那个地址时也重新取", async () => {
        const at = (avatar: string): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts: [{key: "nbook.bots/lyra", name: "星璃", avatar, unread: null, activity: "idle", last: null}]}];
        const wrapper = list(at("/avatar/lyra?v=p"));
        const row = () => wrapper.get("[data-messages-contact]");
        expect(row().get("img").attributes("src")).toBe("/avatar/lyra?v=p");
        await row().get("img").trigger("error");
        expect([row().find("img").exists(), row().get(".acv-messages-list__avatar--initial").text()]).toEqual([false, "星"]);
        await wrapper.setProps({sections: at("/avatar/lyra?v=u")});
        expect(row().get("img").attributes("src")).toBe("/avatar/lyra?v=u");
        await wrapper.setProps({sections: at("/avatar/lyra?v=p")});
        expect(row().get("img").attributes("src")).toBe("/avatar/lyra?v=p");
        wrapper.unmount();
    });

    it("bot 行的名字：联系人的 name 变了（别处改名）行上的文字跟着变，选中与未读不动；搜索按新名字筛", async () => {
        const named = (name: string): MessagesContactSection[] => [{key: "nbook.bots", state: {kind: "ready"}, contacts: [{key: "nbook.bots/lyra", name, unread: 2, activity: "idle", last: null}]}];
        const wrapper = list(named("星璃"));
        const row = () => wrapper.get("[data-messages-contact]");
        expect(row().get(".acv-messages-list__name").text()).toBe("星璃");
        await wrapper.setProps({sections: named("小璃")});
        expect(row().get(".acv-messages-list__name").text()).toBe("小璃");
        expect(row().attributes("aria-current")).toBe("true");
        expect(row().find("[data-messages-unread]").exists()).toBe(true);
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("星");
        expect(wrapper.find("[data-messages-no-match]").exists()).toBe(true);
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("小");
        expect(wrapper.findAll("[data-messages-contact]")).toHaveLength(1);
        wrapper.unmount();
    });

    it("搜索按名字筛；没有命中写没有匹配；加载中、失败（重试发 retry-contacts）、空", async () => {
        const wrapper = list(SECTIONS);
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("璃");
        expect(wrapper.findAll("[data-messages-contact]")).toHaveLength(1);
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("不存在");
        expect(wrapper.find("[data-messages-no-match]").exists()).toBe(true);

        expect(list([{key: "a", state: {kind: "loading"}, contacts: []}]).find("[data-messages-loading]").exists()).toBe(true);
        const failed = list([{key: "a", state: {kind: "failed", message: "读不到 bot 列表（disconnected）。"}, contacts: []}]);
        expect(failed.get("[data-messages-failed='a']").text()).toContain("disconnected");
        await failed.get("[data-messages-retry='a']").trigger("click");
        expect(failed.emitted("retry-contacts")).toEqual([["a"]]);
        expect(list([{key: "a", state: {kind: "ready"}, contacts: []}]).find("[data-messages-empty]").exists()).toBe(true);
    });

    it("搜索框里 Esc：有字先清空（bot 页的词经 v-model:botQuery 交回），已空时发 escape-search；会话页插槽里的搜索框同样", async () => {
        const query = ref("璃");
        const escapes: string[] = [];
        const sessionQuery = ref("第三章");
        const wrapper = mount({render: () => h(AgentMessagesList, {
            tab: "bot",
            sections: SECTIONS,
            selectedContact: null,
            now: NOW,
            locale: "zh-CN",
            botQuery: query.value,
            "onUpdate:botQuery": (next: string) => {
                query.value = next;
            },
            onEscapeSearch: () => escapes.push("escape"),
        }, {sessions: () => h("input", {"data-probe-session-search": "", value: sessionQuery.value, onInput: (event: Event) => {
            sessionQuery.value = (event.target as HTMLInputElement).value;
        }})})}, {attachTo: document.body});
        const input = wrapper.get<HTMLInputElement>("[data-messages-page='bot'] input");
        expect(input.element.value).toBe("璃");
        expect(wrapper.findAll("[data-messages-contact]")).toHaveLength(1);
        await input.trigger("keydown", {key: "Escape"});
        expect(query.value).toBe("");
        expect(escapes).toEqual([]);
        await input.trigger("keydown", {key: "Escape"});
        expect(escapes).toEqual(["escape"]);

        const session = wrapper.get<HTMLInputElement>("[data-probe-session-search]");
        await session.trigger("keydown", {key: "Escape"});
        expect(sessionQuery.value).toBe("");
        expect(escapes).toEqual(["escape"]);
        wrapper.unmount();
    });

    it("focusSearch 把焦点给这一页的搜索框：bot 页是自己的，会话页是插槽里的第一个输入框", async () => {
        const wrapper = mount(AgentMessagesList, {
            props: {tab: "bot", sections: SECTIONS, selectedContact: null, now: NOW, locale: "zh-CN"},
            slots: {sessions: () => h("input", {"data-probe-session-search": ""})},
            attachTo: document.body,
        });
        (wrapper.vm as unknown as {focusSearch(page: "bot" | "sessions"): void}).focusSearch("bot");
        expect(document.activeElement).toBe(wrapper.get("[data-messages-page='bot'] input").element);
        (wrapper.vm as unknown as {focusSearch(page: "bot" | "sessions"): void}).focusSearch("sessions");
        expect(document.activeElement).toBe(wrapper.get("[data-probe-session-search]").element);
        wrapper.unmount();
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
     * 用例在“宿主有了结果”的那一刻调它。
     */
    function hostList(initial: MessagesContactSection[]) {
        const sections = ref(initial);
        const pins: Array<[string, boolean]> = [];
        const settles: Array<() => void> = [];
        const wrapper = mount({render: () => h(AgentMessagesList, {
            tab: "bot",
            sections: sections.value,
            selectedContact: null,
            now: NOW,
            locale: "zh-CN",
            onPinContact: (key: string, pinned: boolean, settled: () => void) => {
                pins.push([key, pinned]);
                settles.push(settled);
            },
        })}, {attachTo: document.body});
        return {wrapper, sections, pins, settles};
    }
    const row = (key: string) => $(`[data-messages-contact='nbook.bots/${key}']`)!;
    const avatar = (key: string) => $(`[data-strip-contact='nbook.bots/${key}']`)!;
    const keysOf = (selector: string, attribute: string) => $$(selector).map((item) => item.getAttribute(attribute));
    const menuItems = () => $$("[data-menu-panel] [role='menuitem']");
    const menuLabels = () => menuItems().map((item) => item.textContent?.trim());
    /**
     * 挂上收着的外框，再给侧轨的中段一个高度：happy-dom 没有布局，`clientHeight` 总是 0，收着的侧轨按高 0 放头像，
     * 一个都放不下、全收进“+N”。中段测高的 watcher 在挂上之后的下一轮刷新里才读，所以要在第一次 await 之前给。
     * 高 600 放得下三个 bot；高 257 时（扣掉内边距与短线共 17，每格 40）共 6 格，去掉“新对话”、展开与留给会话的 2 格，bot 只剩 2 格：一个头像加“+N”。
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
        const {wrapper, pins} = hostList(ordered(LYRA, VEGA));
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("织");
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
        const {wrapper, sections} = mountStrip(ordered(LYRA, VEGA, NOVA), 257, {kind: "session", id: "s1"});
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
        const {wrapper, sections} = hostList(ordered(NOVA, VEGA, LYRA));
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("星");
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
        const {wrapper, sections} = hostList(ordered(LYRA, VEGA, NOVA));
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
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("星");
        await reorder(NOVA, LYRA);
        expect(moveClass()).toBe(STILL);
        await wrapper.get("[data-messages-search] input, input[data-messages-search]").setValue("");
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

    it("botsOnly 为真时隐藏底部“Bot / 会话”切换导航与会话入口，仅展示 Bot 联系人", async () => {
        const mounted = mountFrame({
            sections: ordered(LYRA, VEGA),
            expanded: true,
            botsOnly: true,
        });
        mounted.tab.value = "sessions";
        await flushPromises();
        expect($("[data-messages-nav]")).toBeNull();
        expect($("[data-messages-page='sessions']")).toBeNull();
        expect($("[data-messages-page='bot']")).not.toBeNull();
        expect(row("lyra")).not.toBeNull();
        mounted.wrapper.unmount();

        const collapsed = mountFrame({
            sections: ordered(LYRA, VEGA),
            expanded: false,
            botsOnly: true,
        });
        await flushPromises();
        expect($("[data-messages-new-session]")).toBeNull();
        expect($("[data-messages-open='sessions']")).toBeNull();
        expect($("[data-strip-session]")).toBeNull();
        expect($("[data-messages-open='bot']")).not.toBeNull();
        collapsed.wrapper.unmount();
    });
});
