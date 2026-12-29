/**
 * 书房的看板娘入口（同名 .md，docs/specs/agent/conversation.md 输出 54）：入口的几种状态（未读带计数与最后一句、等你处理、没有联系人、
 * 读不到）、心情、点开时借用宿主并打开联系人、没有会话时的盖层、联系人不能用时的盖层、联系人消失或被删时关面板、被删后代表下一个。宿主与归属插件是只实现入口用到的那几样的
 * 响应式替身（同 messages-model.test.ts）；真实宿主、真实 bots 提供者与面板里的对话在 e2e bots-chat 的书房一组。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, ref, shallowRef} from "vue";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {OwnerContact, OwnerContactsState, SessionOwnerProvider} from "../../shared/contracts";
import type {ActivityItem} from "../../shared/remote";
import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import DeskCompanion from "./DeskCompanion.vue";
import {agentCatalogs} from "../text";

const textOf = (locale: "zh-CN" | "en-US") => ({provide: provideText(testTextPort(locale, {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))});

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const LYRA: OwnerContact = {id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId: "bot-lyra", unavailable: null};

/** 面板里的对话替身：收 `close`，画一个“关闭”按钮。 */
const Conversation = defineComponent({
    props: {close: {type: Function, required: true}},
    setup(props, {expose}) {
        expose({focusComposer: () => undefined});
        return () => h("button", {type: "button", "data-fake-close": "", onClick: () => (props.close as () => void)()}, "关闭");
    },
});

function setup(contacts: OwnerContact[] = [LYRA], locale: "zh-CN" | "en-US" = "zh-CN", externalUnread?: (sessionId: string) => boolean) {
    const contactList = shallowRef(contacts);
    const state = shallowRef<OwnerContactsState>({kind: "ready"});
    const opens: string[] = [];
    /** 面板打开时对宿主与提供者的调用先后：借用之后才重定未读线（借用可能就地重新订阅），再取主对话。 */
    const calls: string[] = [];
    /** `open` 交回什么：缺省取到；联系人不能用时测试换成带原因的失败。 */
    let answer: (id: string) => Awaited<ReturnType<SessionOwnerProvider["open"]>> = (id) => ({ok: true, sessionId: `bot-${id}`});
    const provider: SessionOwnerProvider = {
        contacts: contactList,
        state,
        reload: () => undefined,
        open: async (id) => {
            opens.push(id);
            calls.push("open");
            return answer(id);
        },
        seen: () => undefined,
    };
    const providers = shallowRef([{plugin: "nbook.bots", provider}]);
    const activity = shallowRef<readonly ActivityItem[]>([]);
    const sessionId = ref<string | null>(null);
    const owner = ref<SessionOwner | null | undefined>(null);
    let borrowed = 0;
    const host = {
        sessionId, owner, shownSeq: ref(0), opened: ref(0),
        open: async (id: string) => {
            sessionId.value = id;
            owner.value = {plugin: "nbook.bots", id: id.slice(4)};
        },
        detach: () => {
            sessionId.value = null;
            owner.value = null;
        },
        borrow: () => {
            borrowed += 1;
            calls.push("borrow");
            return () => {
                borrowed -= 1;
            };
        },
        markOpened: () => void calls.push("markOpened"),
    };
    const moods: string[] = [];
    const Host = defineComponent({
        setup() {
            return () => h(DeskCompanion, {
                externalUnread,
                providers: providers.value, activity: activity.value, hasModel: true, host, conversation: Conversation,
                modelConnect: {panelAt: () => null, position: () => null, open: () => undefined, finish: () => undefined, leave: () => undefined}, ensureStarted: () => undefined,
                "onUpdate:mood": (mood: string) => moods.push(mood),
            });
        },
    });
    const wrapper = mount(Host, {global: textOf(locale), attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, contactList, state, providers, activity, opens, calls, moods, host, borrowed: () => borrowed, answer: (next: typeof answer) => {
        answer = next;
    }};
}

const button = (): HTMLButtonElement | null => document.querySelector("[data-desk-companion-button]");
const badge = (): string | null => document.querySelector("[data-desk-badge]")?.textContent?.trim() ?? null;
const bubble = (): string | null => document.querySelector("[data-desk-bubble]")?.textContent?.trim() ?? null;
const panel = (): Element | null => document.querySelector("[data-side-panel]");
/** 面板标题：SidePanel 把 label 写成只给读屏的 DialogTitle（h2）。 */
const panelTitle = (): string | null => document.querySelector("[data-side-panel] h2")?.textContent?.trim() ?? null;

describe("书房的看板娘入口", () => {
    it("没有未读时不加东西；有未读时右上角计数、气泡写最后一句；等你处理时换成“!”与“等你处理”、猫换提问的表情", async () => {
        const {contactList, activity, moods} = setup();
        await flushPromises();
        expect(button()?.getAttribute("aria-label")).toBe("星璃");
        expect(badge()).toBeNull();
        expect(bubble()).toBeNull();
        expect(moods.at(-1)).toBe("idle");

        contactList.value = [{...LYRA, unread: 3, seenSeq: 0, last: {text: "新书榜的类型我数完了，要看看吗？", at: 1}}];
        await flushPromises();
        expect(badge()).toBe("3");
        expect(bubble()).toBe("新书榜的类型我数完了，要看看吗？");
        expect(button()?.getAttribute("aria-label")).toBe("星璃，3 条未读");

        contactList.value = [{...LYRA, unread: 120, seenSeq: 0, last: {text: "又一句", at: 2}}];
        await flushPromises();
        expect(badge()).toBe("99+");

        // 子代理在等也算这个 bot 在等（按会话树的根）。
        activity.value = [{id: "child-1", state: "waiting", root: "bot-lyra"}];
        await flushPromises();
        expect(badge()).toBe("!");
        expect(bubble()).toBe("等你处理");
        expect(button()?.getAttribute("aria-label")).toBe("星璃，等你处理");
        expect(moods.at(-1)).toBe("ask");
    });

    it("主对话在外部模型上的未读也计数；只有它没看过时不把会话里的旧话写进气泡", async () => {
        const {contactList} = setup([LYRA], "zh-CN", (id) => id === "bot-lyra");
        await flushPromises();
        expect(badge()).toBe("1");
        expect(bubble()).toBeNull();
        contactList.value = [{...LYRA, unread: 2, last: {text: "新的一句", at: 3}}];
        await flushPromises();
        expect(badge()).toBe("3");
        expect(bubble()).toBe("新的一句");
    });

    it("联系人改名（botsChanged 推来新名字）后，入口按钮的名称与打开的面板标题跟着变，不用重开", async () => {
        const {contactList} = setup();
        await flushPromises();
        expect(button()?.getAttribute("aria-label")).toBe("星璃");
        button()!.click();
        await flushPromises();
        expect(panel()).not.toBeNull();
        expect(panelTitle()).toBe("星璃");

        contactList.value = [{...LYRA, name: "小璃"}];
        await flushPromises();
        expect(button()?.getAttribute("aria-label")).toBe("小璃");
        expect(panelTitle()).toBe("小璃");
        // 面板没有因为改名被收起。
        expect(panel()).not.toBeNull();
    });

    it("conversation.md 输出 54：代表归属插件交出的第一个联系人，不按显示次序：第二个置顶且有更新的最后一句时仍是星璃，点开取她的主对话", async () => {
        const nova: OwnerContact = {id: "nova", name: "诺瓦", unread: 0, seenSeq: 0, last: null, sessionId: "bot-nova", unavailable: null, pinnedAt: null};
        const {contactList, opens} = setup([{...LYRA, pinnedAt: null, last: {text: "早", at: 1}}, nova]);
        await flushPromises();
        expect(button()?.getAttribute("aria-label")).toBe("星璃");
        contactList.value = [{...LYRA, pinnedAt: null, last: {text: "早", at: 1}}, {...nova, pinnedAt: 9, last: {text: "刚说的", at: 50}, unread: 1}];
        await flushPromises();
        expect(button()?.getAttribute("aria-label")).toBe("星璃");
        button()!.click();
        await flushPromises();
        expect(opens).toEqual(["lyra"]);
    });

    it("没有联系人时是不能点的猫；读不到时提示原因", async () => {
        const {state, contactList} = setup([]);
        await flushPromises();
        expect(button()).toBeNull();
        state.value = {kind: "failed", code: "disconnected"};
        contactList.value = [];
        await flushPromises();
        expect(document.querySelector("[data-desk-companion]")?.getAttribute("title")).toBe("读不到 bot（disconnected）");
    });

    it("点开：借用宿主、取这个联系人的主对话并打开；关上交还借用；面板里没有会话时盖着“找不到 bot”", async () => {
        const {opens, calls, host, borrowed} = setup();
        await flushPromises();
        button()!.click();
        await flushPromises();
        expect(panel()).not.toBeNull();
        expect(borrowed()).toBe(1);
        expect(opens).toEqual(["lyra"]);
        expect(calls).toEqual(["borrow", "markOpened", "open"]);
        expect(host.sessionId.value).toBe("bot-lyra");
        expect(document.querySelector("[data-messages-cover]")).toBeNull();
        expect(document.querySelector(".desk-companion__conversation")?.classList.contains("desk-companion__conversation--covered")).toBe(false);

        (document.querySelector("[data-fake-close]") as HTMLButtonElement).click();
        await flushPromises();
        expect(panel()).toBeNull();
        expect(borrowed()).toBe(0);

        // 面板开着、宿主却没有会话（例如主对话被别处关了）：盖“找不到 bot”，不露出会隐式新建会话的第一屏。盖层盖住了对话的头，
        // 它自己右上角有“关闭”。
        button()!.click();
        await flushPromises();
        host.sessionId.value = null;
        await flushPromises();
        expect(document.querySelector("[data-messages-missing]")).not.toBeNull();
        expect(document.querySelector(".desk-companion__conversation")?.classList.contains("desk-companion__conversation--covered")).toBe(true);
        (document.querySelector("[data-messages-cover-close]") as HTMLButtonElement).click();
        await flushPromises();
        expect(panel()).toBeNull();
        expect(borrowed()).toBe(0);
    });

    it("联系人消失（bots 停用）时关面板、交还借用；联系人回来后面板不自己弹开", async () => {
        const {providers, borrowed} = setup();
        await flushPromises();
        const before = providers.value;
        button()!.click();
        await flushPromises();
        expect(panel()).not.toBeNull();
        providers.value = [];
        await flushPromises();
        expect(panel()).toBeNull();
        expect(borrowed()).toBe(0);
        providers.value = before;
        await flushPromises();
        expect(button()).not.toBeNull();
        expect(panel()).toBeNull();
    });

    it("conversation.md 输出 54：面板开着的联系人从读完的列表里没了（bot 被删，还有别的）时关面板、交还借用，看板娘随后代表下一个；删的是别的、列表还在读时不关", async () => {
        const nova: OwnerContact = {id: "nova", name: "诺瓦", unread: 0, seenSeq: 0, last: null, sessionId: "bot-nova", unavailable: null, pinnedAt: null};
        const vega: OwnerContact = {id: "vega", name: "织女", unread: 0, seenSeq: 0, last: null, sessionId: "bot-vega", unavailable: null, pinnedAt: null};
        const {contactList, state, borrowed, host} = setup([{...LYRA, pinnedAt: null}, vega, nova]);
        await flushPromises();
        button()!.click();
        await flushPromises();
        expect(panel()).not.toBeNull();
        expect(host.sessionId.value).toBe("bot-lyra");

        contactList.value = [{...LYRA, pinnedAt: null}, nova];
        await flushPromises();
        expect(panel()).not.toBeNull();

        // 列表还没读完：不算没了。
        state.value = {kind: "loading"};
        contactList.value = [nova];
        await flushPromises();
        expect(panel()).not.toBeNull();

        state.value = {kind: "ready"};
        await flushPromises();
        expect(panel()).toBeNull();
        expect(borrowed()).toBe(0);
        expect(host.sessionId.value).toBeNull();
        expect(button()?.getAttribute("aria-label")).toBe("诺瓦");
    });

    it("conversation.md 输出 54：第一个 bot 被删后看板娘代表归属插件交出的下一个，不按置顶：第三个置顶了仍是第二个", async () => {
        const vega: OwnerContact = {id: "vega", name: "织女", unread: 0, seenSeq: 0, last: null, sessionId: "bot-vega", unavailable: null, pinnedAt: null};
        const nova: OwnerContact = {id: "nova", name: "诺瓦", unread: 1, seenSeq: 0, last: {text: "刚说的", at: 50}, sessionId: "bot-nova", unavailable: null, pinnedAt: 9};
        const {contactList, opens} = setup([{...LYRA, pinnedAt: null}, vega, nova]);
        await flushPromises();
        expect(button()?.getAttribute("aria-label")).toBe("星璃");
        contactList.value = [vega, nova];
        await flushPromises();
        expect(button()?.getAttribute("aria-label")).toBe("织女");
        button()!.click();
        await flushPromises();
        expect(opens).toEqual(["vega"]);
    });

    it("联系人不能用（bots/view.md 输出 7）：点开后面板里是原因与“重试”，不取主对话；“重试”照常取；变回能用时自己打开、盖层撤掉", async () => {
        const reason = "找不到岗位 Profile user.writer";
        const {contactList, opens, host, answer} = setup([{...LYRA, unavailable: reason}]);
        await flushPromises();
        button()!.click();
        await flushPromises();
        expect(panel()).not.toBeNull();
        expect(opens).toEqual([]);
        expect(document.querySelector("[data-messages-unavailable]")?.textContent?.trim()).toBe(reason);

        answer(() => ({ok: false, code: "bot-unavailable", unavailable: reason}));
        (document.querySelector("[data-messages-open-retry]") as HTMLButtonElement).click();
        await flushPromises();
        expect(opens).toEqual(["lyra"]);
        expect(document.querySelector("[data-messages-unavailable]")?.textContent?.trim()).toBe(reason);
        expect(host.sessionId.value).toBeNull();

        answer((id) => ({ok: true, sessionId: `bot-${id}`}));
        contactList.value = [LYRA];
        await flushPromises();
        expect(opens).toEqual(["lyra", "lyra"]);
        expect(host.sessionId.value).toBe("bot-lyra");
        expect(document.querySelector("[data-messages-unavailable]")).toBeNull();
        expect(document.querySelector("[data-messages-cover]")).toBeNull();
    });

    it("联系人不能用、英文界面：面板里的原因原样写全（归属插件按当前语言写好的），按钮是“Retry”", async () => {
        const reason = "The role Profile user.writer isn't usable: missing tools read_file, web_search";
        const {opens} = setup([{...LYRA, name: "Lyra", unavailable: reason}], "en-US");
        await flushPromises();
        button()!.click();
        await flushPromises();
        expect(panel()).not.toBeNull();
        expect(opens).toEqual([]);
        expect(document.querySelector("[data-messages-unavailable]")?.textContent?.trim()).toBe(reason);
        expect(document.querySelector("[data-messages-open-retry]")?.textContent?.trim()).toBe("Retry");
        expect(document.querySelector("[data-messages-cover-close]")?.getAttribute("aria-label")).toBe("Close");
    });
});
