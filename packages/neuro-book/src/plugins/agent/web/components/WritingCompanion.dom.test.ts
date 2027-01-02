/**
 * 写作搭子（同名 .md，docs/specs/agent/conversation.md、docs/specs/bots/view.md）：三态渲染、bot 切换条（点 chip 打开联系人、别处换会话时选中跟着变、
 * 方向键）、未读与等你处理的徽标、盖层、没有联系人时的空态、收起与停靠按钮发出的 `update:mode`、胶囊展开、收起时不算“看到”。宿主与归属插件是只实现
 * 搭子用到的那几样的响应式替身（同 messages-model.test.ts），联系人打开流程与消息状态用真的；真实宿主与对话在 e2e。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, ref, shallowRef, Teleport} from "vue";
import type {PropType, Ref} from "vue";
import type {ViewHead} from "nbook/plugins/workbench/shared/contracts";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";

import {clearAvoidZones, setAvoidZone} from "nbook/shared/floating-avoid";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {OwnerContact, OwnerContactsState, SessionOwnerProvider} from "../../shared/contracts";
import type {ActivityItem} from "../../shared/remote";
import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import {createContactOpener} from "../contact-opener";
import {gatedProvider} from "../owner-providers";
import {agentCatalogs} from "../text";
import {ORB_EDGE, ORB_FALLBACK_SIZE, ORB_STORAGE_KEY} from "./companion-orb";
import type {OrbStorage} from "./companion-orb";
import WritingCompanion from "./WritingCompanion.vue";

/**
 * 对话的替身：只留搭子用到的合同。收 `close`（给了才画头里的“关闭”，同真对话）与 `escape`（输入框里的 Esc，这里是个按钮），
 * 暴露 `focusComposer` 与 `insertIntoComposer`；真对话要整套宿主与服务才能挂，在 e2e。
 */
let conversationRenders = 0;
const Conversation = defineComponent({
    props: {
        head: {type: Object as PropType<ViewHead | null>, default: null},
        close: {type: Function, default: null},
        escape: {type: Function, default: null},
    },
    setup(props, {expose}) {
        expose({focusComposer: () => void (document.body.dataset.composerFocused = "yes"), insertIntoComposer: () => true});
        return () => {
            conversationRenders += 1;
            const slots = props.head?.slots.value ?? null;
            const placed = slots !== null;
            return h("div", {"data-fake-conversation": ""}, [
                placed ? h(Teleport, {to: slots.title as HTMLElement}, [h("span", {"data-fake-head-title": ""}, "重复名字")]) : null,
                placed && slots.afterTitle ? h(Teleport, {to: slots.afterTitle as HTMLElement}, [h("div", {"data-fake-delegates-switch": ""}, "聊天/委托单")]) : null,
                placed ? h(Teleport, {to: slots.end as HTMLElement}, [h("button", {type: "button", "data-fake-more": ""}, "⋯")]) : null,
                props.close === null ? null : h("button", {type: "button", "data-fake-close": "", onClick: () => (props.close as () => void)()}, "关闭"),
                h("button", {type: "button", "data-fake-escape": "", onClick: () => (props.escape as (() => void) | null)?.()}, "Esc"),
            ]);
        };
    },
});

const textOf = (locale: "zh-CN" | "en-US") => ({provide: provideText(testTextPort(locale, {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))});

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    clearAvoidZones();
    document.body.innerHTML = "";
    delete document.body.dataset.composerFocused;
});

// 显示次序按最后一条消息的时间倒排（`contact-order.ts`）：星璃最近有话，排在织女前。
const LYRA: OwnerContact = {id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: {text: "早", at: 5}, sessionId: "bot-lyra", unavailable: null, pinnedAt: null};
const VEGA: OwnerContact = {id: "vega", name: "织女", unread: 0, seenSeq: 0, last: {text: "晚", at: 1}, sessionId: "bot-vega", unavailable: null, pinnedAt: null};

type Mode = "float" | "dock" | "collapsed";

function memoryOrbStorage(initial: Record<string, string> = {}): OrbStorage & {readonly map: Map<string, string>} {
    const map = new Map(Object.entries(initial));
    return {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => void map.set(key, value),
        map,
    };
}

function setup(options: {
    externalUnread?: (sessionId: string) => boolean;
    contacts?: OwnerContact[];
    mode?: Mode;
    hasModel?: boolean | null;
    locale?: "zh-CN" | "en-US";
    orbLeftInset?: number;
    orbRightInset?: number;
    orbTopInset?: number;
    bottomInset?: number;
    orbStorage?: OrbStorage | null;
} = {}) {
    const contactList = shallowRef<readonly OwnerContact[]>(options.contacts ?? [LYRA, VEGA]);
    const state = shallowRef<OwnerContactsState>({kind: "ready"});
    const opens: string[] = [];
    const seen: Array<[string, number]> = [];
    let reloads = 0;
    let answer: (id: string) => Awaited<ReturnType<SessionOwnerProvider["open"]>> = (id) => ({ok: true, sessionId: `bot-${id}`});
    const raw: SessionOwnerProvider = {
        contacts: contactList,
        state,
        reload: () => void (reloads += 1),
        open: async (id) => {
            opens.push(id);
            return answer(id);
        },
        seen: ({ownerId}, seq) => void seen.push([ownerId, seq]),
    };
    const providers = shallowRef([{plugin: "nbook.bots", provider: gatedProvider({published: true, implementation: () => raw})}]);
    const activity = shallowRef<readonly ActivityItem[]>([]);
    const hasModel = ref<boolean | null>(options.hasModel === undefined ? true : options.hasModel);
    const sessionId = ref<string | null>(null);
    const owner = ref<SessionOwner | null | undefined>(null);
    const shownSeq = ref(0);
    const openedCount = ref(0);
    const host = {
        sessionId, owner, shownSeq, opened: openedCount,
        open: async (id: string) => {
            openedCount.value += 1;
            sessionId.value = id;
            owner.value = id.startsWith("bot-") ? {plugin: "nbook.bots", id: id.slice(4)} : null;
        },
        detach: () => {
            sessionId.value = null;
            owner.value = null;
        },
        act: () => undefined,
    };
    const opener = createContactOpener({host, providers: () => providers.value, activity: () => activity.value, hasModel: () => hasModel.value});
    const mode: Ref<Mode> = ref(options.mode ?? "float");
    const modes: string[] = [];
    /** 收起前的形态（工作台记的）。 */
    let restore: Mode = "float";
    const reveals: number[] = [];
    let modelSettings = 0;
    const companion = ref<InstanceType<typeof WritingCompanion> | null>(null);
    const position = ref<{x: number; y: number} | null>(null);
    const size = ref<{width: number; height: number} | null>(null);
    const place = ref<{anchor: {right: number; bottom: number} | null; dockable: boolean}>({anchor: null, dockable: true});
    const orbStorage = options.orbStorage === undefined ? memoryOrbStorage() : options.orbStorage;
    const Host = defineComponent({
        setup() {
            return () => h(WritingCompanion, {
                ref: companion,
                externalUnread: options.externalUnread,
                conversation: {} as never,
                conversationView: Conversation,
                host: host as never,
                opener,
                providers: providers.value,
                hasModel: hasModel.value,
                modelConnect: {panelAt: () => null, position: () => null, open: () => void (modelSettings += 1), finish: () => undefined, leave: () => undefined},
                reveal: async () => {
                    reveals.push(1);
                    return true;
                },
                report: () => undefined,
                notify: () => undefined,
                mode: mode.value,
                position: position.value,
                size: size.value,
                ...place.value,
                "onUpdate:position": (next: {x: number; y: number}) => {
                    position.value = next;
                },
                "onUpdate:size": (next: {width: number; height: number}) => {
                    size.value = next;
                },
                topInset: 40,
                bottomInset: options.bottomInset ?? 0,
                orbLeftInset: options.orbLeftInset ?? 0,
                orbRightInset: options.orbRightInset ?? 0,
                orbTopInset: options.orbTopInset,
                orbStorage,
                // 同工作台：收到 `update:mode` 就改模式（v-model）。
                "onUpdate:mode": (next: Mode) => {
                    if (next !== "collapsed") restore = next;
                    modes.push(next);
                    mode.value = next;
                },
                // 同工作台：点胶囊回到收起前的形态。
                onExpand: () => {
                    mode.value = restore;
                },
            });
        },
    });
    const wrapper = mount(Host, {global: textOf(options.locale ?? "zh-CN"), attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, companion, contactList, state, providers, activity, hasModel, host, mode, position, size, place, modes, opens, seen, reveals, orbStorage, reloads: () => reloads, modelSettings: () => modelSettings, answer: (next: typeof answer) => {
        answer = next;
    }};
}

const shell = (): HTMLElement | null => document.querySelector("[data-floating-shell]");
const chips = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>("[role=tab]")];
const chip = (id: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(`[data-companion-contact="nbook.bots/${id}"]`)!;
const capsule = (): HTMLButtonElement | null => document.querySelector("[data-companion-capsule]");
const dockButton = (): HTMLButtonElement => document.querySelector("[data-companion-dock]")!;
const collapseButton = (): HTMLButtonElement => document.querySelector("[data-companion-collapse]")!;
const badgeOf = (element: Element | null): string | null => element?.querySelector("[data-companion-badge]")?.textContent?.trim() ?? null;

describe("写作搭子", () => {
    it("四边四角缩放：拖动中只改外壳样式、对话不重画，松手记下大小；右下角没动时不记位置；键盘从左上角缩放", async () => {
        const {size, position, mode} = setup();
        await flushPromises();
        const element = shell()!;
        // happy-dom 没有布局与指针捕获：给出此刻的矩形。
        element.getBoundingClientRect = () => ({left: 600, top: 100, width: 400, height: 600}) as DOMRect;
        const left = document.querySelector<HTMLElement>("[data-float-handle=left]")!;
        left.setPointerCapture = () => undefined;
        const pointer = (type: string, x: number) => left.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: 300}));
        left.dispatchEvent(new PointerEvent("pointerover", {bubbles: true}));
        await flushPromises();
        const renders = conversationRenders;
        pointer("pointerdown", 600);
        pointer("pointermove", 500);
        expect([element.style.left, element.style.width, element.dataset.dragging]).toEqual(["500px", "500px", "true"]);
        expect(size.value).toBeNull();
        await flushPromises();
        expect(conversationRenders).toBe(renders);
        pointer("pointerup", 500);
        await flushPromises();
        expect(size.value).toEqual({width: 500, height: 600});
        expect(position.value).toBeNull();
        expect(element.dataset.dragging).toBe("false");

        // Esc 取消：样式还原、什么都不记。
        const width = element.style.width;
        pointer("pointerdown", 600);
        pointer("pointermove", 400);
        left.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        expect(element.style.width).toBe(width);
        expect(size.value).toEqual({width: 500, height: 600});

        const corner = document.querySelector<HTMLButtonElement>("button[data-float-handle]")!;
        expect(corner.dataset.floatHandle).toBe("top-left");
        corner.dispatchEvent(new FocusEvent("focusin", {bubbles: true}));
        await flushPromises();
        corner.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowLeft", bubbles: true}));
        await flushPromises();
        expect(size.value).toEqual({width: 410, height: 600});

        mode.value = "dock";
        await flushPromises();
        expect(document.querySelector("[data-float-handle]")).toBeNull();
    });

    it("缩放：拖出去又拖回原大小，外壳仍贴右下角；手柄没被指针移上来过就直接按下，也从此刻的矩形算起", async () => {
        const {size, position} = setup();
        await flushPromises();
        const element = shell()!;
        element.getBoundingClientRect = () => ({left: 600, top: 100, width: 400, height: 600}) as DOMRect;
        const left = document.querySelector<HTMLElement>("[data-float-handle=left]")!;
        left.setPointerCapture = () => undefined;
        const pointer = (type: string, x: number) => left.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: 300}));
        // 触屏直按：之前没有任何 pointerover 与 focusin。
        pointer("pointerdown", 600);
        pointer("pointermove", 500);
        expect([element.style.left, element.style.width]).toEqual(["500px", "500px"]);
        pointer("pointermove", 600);
        pointer("pointerup", 600);
        await flushPromises();
        expect(size.value).toEqual({width: 400, height: 600});
        size.value = {width: 400, height: 600};
        await flushPromises();
        const anchored = element.style.cssText;
        pointer("pointerdown", 600);
        pointer("pointermove", 500);
        pointer("pointermove", 600);
        pointer("pointerup", 600);
        await flushPromises();
        expect(element.style.cssText).toBe(anchored);
        expect(position.value).toBeNull();
    });

    it("float 与 dock 画外壳、bot 切换条与对话；读屏名是第一个 bot；收起时外壳 inert、胶囊代表第一个 bot", async () => {
        const {mode} = setup();
        await flushPromises();
        expect(shell()?.getAttribute("data-mode")).toBe("float");
        expect(shell()?.getAttribute("aria-label")).toBe("星璃");
        expect(document.querySelector("[role=tablist]")?.getAttribute("aria-label")).toBe("切换 bot");
        expect(chips().map((tab) => tab.getAttribute("aria-label"))).toEqual(["星璃", "织女"]);
        expect(document.querySelector("[data-fake-conversation]")).not.toBeNull();
        expect(capsule()).toBeNull();

        mode.value = "dock";
        await flushPromises();
        expect(shell()?.getAttribute("data-mode")).toBe("dock");

        mode.value = "collapsed";
        await flushPromises();
        expect(shell()?.hasAttribute("inert")).toBe(true);
        expect(capsule()?.getAttribute("aria-label")).toBe("展开星璃");
        // 对话组件不随收起卸载：保留输入框与滚动位置。
        expect(document.querySelector("[data-fake-conversation]")).not.toBeNull();
    });

    it("点 chip：打开这个联系人的主对话、选中跟着移到它、揭示搭子并把焦点放进输入框", async () => {
        const {opens, reveals, host} = setup();
        await flushPromises();
        expect(chips().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "false"]);

        chip("vega").click();
        await flushPromises();
        expect(opens).toEqual(["vega"]);
        expect(host.sessionId.value).toBe("bot-vega");
        expect(chips().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
        expect(reveals.length).toBeGreaterThan(0);
        expect(document.body.dataset.composerFocused).toBe("yes");
        expect(document.querySelector("[role=tabpanel]")?.getAttribute("aria-labelledby")).toBe(chip("vega").id);
    });

    it("命令要焦点（`revealAndFocus`）：本来就展开着也给；盖着时等盖层撤掉", async () => {
        const {companion, reveals, host, answer} = setup();
        await flushPromises();
        host.sessionId.value = "plain";
        expect(document.body.dataset.composerFocused).toBeUndefined();
        companion.value!.revealAndFocus();
        await flushPromises();
        expect(reveals).toHaveLength(1);
        expect(document.body.dataset.composerFocused).toBe("yes");

        delete document.body.dataset.composerFocused;
        let opened: (() => void) | null = null;
        answer(() => new Promise((resolve) => {
            opened = () => resolve({ok: true, sessionId: "bot-vega"});
        }) as never);
        chip("vega").click();
        companion.value!.revealAndFocus();
        await flushPromises();
        expect(document.body.dataset.composerFocused).toBeUndefined();
        opened!();
        await flushPromises();
        expect(document.body.dataset.composerFocused).toBe("yes");
    });

    it("别处（focus-session、命令）换了宿主的会话：选中的 chip 跟着变，不用点", async () => {
        const {host} = setup();
        await flushPromises();
        await host.open("bot-lyra");
        await flushPromises();
        expect(chips().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false"]);
        await host.open("bot-vega");
        await flushPromises();
        expect(chips().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    });

    it("tablist：roving tabindex 落在选中的 chip，方向键与 Home、End 移焦点，不切换", async () => {
        const {host, opens} = setup();
        await flushPromises();
        await host.open("bot-vega");
        await flushPromises();
        expect(chips().map((tab) => tab.tabIndex)).toEqual([-1, 0]);

        chip("vega").focus();
        chip("vega").dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true, cancelable: true}));
        expect(document.activeElement).toBe(chip("lyra"));
        chip("lyra").dispatchEvent(new KeyboardEvent("keydown", {key: "End", bubbles: true, cancelable: true}));
        expect(document.activeElement).toBe(chip("vega"));
        chip("vega").dispatchEvent(new KeyboardEvent("keydown", {key: "Home", bubbles: true, cancelable: true}));
        expect(document.activeElement).toBe(chip("lyra"));
        expect(opens).toEqual([]);
    });

    it("未读写在头像上的小圆点里（超过 99 写 99+），等你处理换“!”；胶囊上汇总各 bot：有人在等是“!”，否则是未读之和", async () => {
        const {contactList, activity, mode} = setup({contacts: [LYRA, VEGA]});
        await flushPromises();
        expect(badgeOf(chip("lyra"))).toBeNull();

        contactList.value = [{...LYRA, unread: 3}, {...VEGA, unread: 120}];
        await flushPromises();
        expect(badgeOf(chip("lyra"))).toBe("3");
        expect(badgeOf(chip("vega"))).toBe("99+");
        expect(chip("lyra").getAttribute("aria-label")).toBe("星璃，3 条未读");

        mode.value = "collapsed";
        await flushPromises();
        expect(badgeOf(capsule())).toBe("99+");

        // 子代理在等也算这个 bot 在等（按会话树的根）。
        activity.value = [{id: "child-1", state: "waiting", root: "bot-vega"}];
        await flushPromises();
        expect(badgeOf(capsule())).toBe("!");
        expect(chip("vega").getAttribute("aria-label")).toBe("织女，等你处理");
        expect(badgeOf(chip("vega"))).toBe("!");
    });

    it("Bot 主对话在外部模型上的未读也算：chip 与胶囊各加一条", async () => {
        const {mode} = setup({contacts: [{...LYRA, unread: 2}, VEGA], externalUnread: (id) => id === "bot-lyra" || id === "bot-vega"});
        await flushPromises();
        expect([badgeOf(chip("lyra")), badgeOf(chip("vega"))]).toEqual(["3", "1"]);
        mode.value = "collapsed";
        await flushPromises();
        expect(badgeOf(capsule())).toBe("4");
    });

    it("停靠按钮在 float 与 dock 之间切换、收起按钮发 collapsed；对话自己头里的“关闭”也是收起；胶囊点一下回到收起前的形态", async () => {
        const {modes, mode} = setup();
        await flushPromises();
        expect(dockButton().getAttribute("aria-label")).toBe("停靠到右侧");
        expect(collapseButton().getAttribute("aria-label")).toBe("收起");

        dockButton().click();
        await flushPromises();
        expect(modes).toEqual(["dock"]);
        expect(dockButton().getAttribute("aria-label")).toBe("浮动显示");
        dockButton().click();
        await flushPromises();
        expect(mode.value).toBe("float");

        collapseButton().click();
        await flushPromises();
        expect(mode.value).toBe("collapsed");
        expect(capsule()).not.toBeNull();
        capsule()!.click();
        await flushPromises();
        expect(mode.value).toBe("float");
        expect(capsule()).toBeNull();
        // 从收起展开：焦点交给输入框。
        expect(document.body.dataset.composerFocused).toBe("yes");

        // 收起只有头里的“收起”一个按钮：对话头不另画“关闭”，输入框里的 Esc 同样收起。
        expect(document.querySelector("[data-fake-close]")).toBeNull();
        (document.querySelector("[data-fake-escape]") as HTMLButtonElement).click();
        await flushPromises();
        expect(mode.value).toBe("collapsed");
        // 胶囊只发 `expand`，不替宿主定形态：停靠后收起，点胶囊回到停靠。
        expect(modes).toEqual(["dock", "float", "collapsed", "collapsed"]);
        capsule()!.click();
        await flushPromises();
        dockButton().click();
        collapseButton().click();
        await flushPromises();
        capsule()!.click();
        await flushPromises();
        expect(mode.value).toBe("dock");
    });

    it("宿主给了停的地方：没拖动过时停在那里、不当成作者摆的；停靠不了时那一枚按不动、写着原因，画成停靠时照样能换回来", async () => {
        const world = setup();
        await flushPromises();
        world.place.value = {anchor: {right: 402, bottom: 220}, dockable: false};
        await flushPromises();
        expect([shell()!.style.right, shell()!.style.bottom]).toEqual(["402px", "220px"]);
        expect(world.position.value).toBeNull();
        expect(dockButton().disabled).toBe(true);
        expect(dockButton().title).not.toBe("");
        world.mode.value = "dock";
        await flushPromises();
        expect(dockButton().disabled).toBe(false);
    });

    it("页面一加载就是展开的浮窗：不抢焦点；一开始就收起的：不画外壳的默认胶囊，只有自己的", async () => {
        setup();
        await flushPromises();
        expect(document.body.dataset.composerFocused).toBeUndefined();
        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = "";

        setup({mode: "collapsed"});
        await flushPromises();
        expect(document.querySelector("[data-floating-shell-expand]")).toBeNull();
        expect(capsule()).not.toBeNull();
    });

    it("没有联系人：收起态没有胶囊（也不退回外壳的默认胶囊）；可以直接新开会话时对话照常画", async () => {
        const {mode} = setup({contacts: []});
        await flushPromises();
        expect(chips()).toEqual([]);
        expect(document.querySelector("[data-fake-conversation]")).not.toBeNull();
        mode.value = "collapsed";
        await flushPromises();
        expect(capsule()).toBeNull();
        expect(document.querySelector("[data-floating-shell-expand]")).toBeNull();
    });

    it("没有模型：盖第一屏，“接上模型”打开面板；联系人读不到：写原因与“重试”", async () => {
        const noModel = setup({contacts: [], hasModel: false});
        await flushPromises();
        expect(document.querySelector("[data-model-door]")).not.toBeNull();
        (document.querySelector("[data-model-door-connect]") as HTMLButtonElement).click();
        expect(noModel.modelSettings()).toBe(1);
        // 有了模型：第一屏撤掉，对话可用。
        noModel.hasModel.value = true;
        await flushPromises();
        expect(document.querySelector("[data-model-door]")).toBeNull();
        expect(document.querySelector("[data-fake-conversation]")).not.toBeNull();
        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = "";

        const failed = setup({contacts: [], hasModel: true});
        await flushPromises();
        failed.state.value = {kind: "failed", code: "disconnected"};
        await flushPromises();
        expect(document.querySelector("[data-companion-failed]")?.textContent?.trim()).toBe("读不到联系人（disconnected）。");
        expect(document.querySelector("[data-model-door]")).toBeNull();
        (document.querySelector("[data-companion-retry]") as HTMLButtonElement).click();
        expect(failed.reloads()).toBe(1);
    });

    it("盖层：联系人不能用时盖原因与“重试”，对话 inert；选了别的 bot 后盖层撤掉", async () => {
        const reason = "找不到岗位 Profile user.helper";
        const {answer, opens} = setup({contacts: [LYRA, VEGA]});
        await flushPromises();
        answer(() => ({ok: false, code: "bot-unavailable", unavailable: reason}));
        chip("lyra").click();
        await flushPromises();
        expect(document.querySelector("[data-messages-unavailable]")?.textContent?.trim()).toBe(reason);
        expect(document.querySelector(".wc-conversation")?.hasAttribute("inert")).toBe(true);
        expect(document.querySelector(".wc-conversation")?.classList.contains("wc-conversation--covered")).toBe(true);
        expect(opens).toEqual(["lyra"]);

        answer((id) => ({ok: true, sessionId: `bot-${id}`}));
        chip("vega").click();
        await flushPromises();
        expect(document.querySelector("[data-messages-cover]")).toBeNull();
        expect(document.querySelector(".wc-conversation")?.hasAttribute("inert")).toBe(false);
        expect(document.querySelector(".wc-conversation")?.classList.contains("wc-conversation--covered")).toBe(false);
    });

    it("“看到”：收起时不交 seq，展开且窗口有焦点时交", async () => {
        const {host, seen, mode} = setup({mode: "collapsed"});
        window.dispatchEvent(new Event("focus"));
        await flushPromises();
        await host.open("bot-lyra");
        host.shownSeq.value = 7;
        await flushPromises();
        expect(seen).toEqual([]);

        mode.value = "float";
        await flushPromises();
        expect(seen.at(-1)).toEqual(["lyra", 7]);

        seen.length = 0;
        mode.value = "collapsed";
        host.shownSeq.value = 9;
        await flushPromises();
        expect(seen).toEqual([]);
    });

    it("头像有图用图、读不出来退回名字首字；英文长名字的 chip 带完整名字作提示", async () => {
        setup({contacts: [{...LYRA, name: "Lyra the Long-Named Assistant", avatar: "/avatars/lyra.png"}, {...VEGA, name: "vega"}], locale: "en-US"});
        await flushPromises();
        const lyra = chip("lyra");
        expect(lyra.title).toBe("Lyra the Long-Named Assistant");
        const image = lyra.querySelector("img")!;
        expect(image.getAttribute("src")).toBe("/avatars/lyra.png");
        image.dispatchEvent(new Event("error"));
        await flushPromises();
        expect(lyra.querySelector("img")).toBeNull();
        expect(lyra.querySelector(".wc-avatar")?.textContent?.trim()).toBe("L");
        expect(chip("vega").querySelector(".wc-avatar")?.textContent?.trim()).toBe("V");
        expect(dockButton().getAttribute("aria-label")).toBe("Dock to the right");
    });

    it("单层合并头：对话的聊天/委托单与更多菜单并进搭子头，选中 bot 时隐藏对话自己的标题槽位不留重复头像名字", async () => {
        const {host} = setup();
        await flushPromises();
        const head = document.querySelector("[data-companion-head]")!;
        expect(head.querySelector("[data-companion-head-after] [data-fake-delegates-switch]")).not.toBeNull();
        expect(head.querySelector("[data-companion-head-end] [data-fake-more]")).not.toBeNull();
        expect(head.querySelector("[data-companion-dock]")).not.toBeNull();
        expect(head.querySelector("[data-companion-collapse]")).not.toBeNull();

        await host.open("bot-lyra");
        await flushPromises();
        const titleSlot = head.querySelector<HTMLElement>("[data-companion-head-title]")!;
        expect(titleSlot.style.display).toBe("none");
        // 打开普通非 bot 会话（没有选中任何 bot 芯片，也不盖层）时，标题兜底槽位可见。
        await host.open("plain-1");
        await flushPromises();
        expect(titleSlot.style.display).not.toBe("none");
    });

    it("悬浮球：轻点（< 5px）正常展开不误拖；拖拽（>= 5px）用 translate3d 跟手、不触发点击，松手贴边吸附并持久化", async () => {
        const storage = memoryOrbStorage();
        const {mode} = setup({mode: "collapsed", orbStorage: storage});
        await flushPromises();

        const orbWrap = (): HTMLElement => document.querySelector<HTMLElement>("[data-companion-orb]")!;
        const button = (): HTMLButtonElement => capsule()!;
        expect(orbWrap().dataset.orbSide).toBe("right");
        expect(orbWrap().style.transform).toBe("translate3d(0px, 0px, 0)");

        // 1. 微小抖动（3px < 5px）后抬起 + click：不进入拖拽态，正常展开
        button().dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerId: 1, button: 0, isPrimary: true, clientX: 980, clientY: 720}));
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 1, button: 0, isPrimary: true, clientX: 977, clientY: 720}));
        expect(orbWrap().dataset.orbDragging).toBe("false");
        window.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, pointerId: 1, button: 0, isPrimary: true, clientX: 977, clientY: 720}));
        button().click();
        await flushPromises();
        expect(mode.value).toBe("float");

        // 收回继续测真正拖拽
        mode.value = "collapsed";
        await flushPromises();

        // 2. 拖向左半屏（>= 5px）：实时跟手、设置 dragging 态，松手吸附左缘且吞掉紧随的 click
        const btn = button();
        btn.setPointerCapture = () => undefined;
        btn.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerId: 2, button: 0, isPrimary: true, clientX: 960, clientY: 700}));
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 2, button: 0, isPrimary: true, clientX: 120, clientY: 360}));
        await flushPromises();
        expect(orbWrap().dataset.orbDragging).toBe("true");
        expect(orbWrap().style.transform).toContain("translate3d(");
        window.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, pointerId: 2, button: 0, isPrimary: true, clientX: 120, clientY: 360}));
        // 紧随 pointerup 的合成 click 不应误展开
        btn.click();
        await flushPromises();
        expect(mode.value).toBe("collapsed");
        expect(orbWrap().dataset.orbDragging).toBe("false");
        expect(orbWrap().dataset.orbSide).toBe("left");
        const saved = JSON.parse(storage.map.get(ORB_STORAGE_KEY)!) as {side: string; yRatio: number};
        expect(saved.side).toBe("left");
        expect(saved.yRatio).toBeGreaterThanOrEqual(0);
        expect(saved.yRatio).toBeLessThanOrEqual(1);

        // 3. 重新挂载：从持久化恢复到左侧边缘
        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = "";
        setup({mode: "collapsed", orbStorage: storage});
        await flushPromises();
        expect(orbWrap().dataset.orbSide).toBe("left");
    });

    it("悬浮球自动让位：底部轻舱重叠时平滑上移到顶缘上方 14px，轻舱收起回原位；若让位期间用户手动拖到新位则尊重用户落位", async () => {
        const storage = memoryOrbStorage();
        setup({mode: "collapsed", orbLeftInset: 200, orbRightInset: 100, orbTopInset: 80, bottomInset: 28, orbStorage: storage});
        await flushPromises();

        const orbWrap = (): HTMLElement => document.querySelector<HTMLElement>("[data-companion-orb]")!;
        const parseTranslateY = (): number => {
            const match = /translate3d\((-?\d+)px,\s*(-?\d+)px,\s*0\)/u.exec(orbWrap().style.transform);
            return match === null ? Number.NaN : Number(match[2]);
        };

        const vpW = window.innerWidth;
        const vpH = window.innerHeight;
        const restAnchorY = vpH - 28 - ORB_EDGE - ORB_FALLBACK_SIZE;
        expect(orbWrap().dataset.orbYielded).toBe("false");
        expect(parseTranslateY()).toBe(0);

        // 发布与右下角悬浮球重叠的轻舱矩形
        const cabinTop = restAnchorY - 120;
        setAvoidZone("test-cabin", {left: 214, top: cabinTop, width: Math.max(300, vpW - 328), height: 150});
        await flushPromises();
        expect(orbWrap().dataset.orbYielded).toBe("true");
        // 上移到轻舱顶缘上方 14px：dy = (cabinTop - 14 - ORB_FALLBACK_SIZE) - restAnchorY
        expect(parseTranslateY()).toBe(cabinTop - 14 - ORB_FALLBACK_SIZE - restAnchorY);

        // 轻舱收起（清空避让区）：平滑回到右下角原位
        setAvoidZone("test-cabin", null);
        await flushPromises();
        expect(orbWrap().dataset.orbYielded).toBe("false");
        expect(parseTranslateY()).toBe(0);

        // 再次展开轻舱，用户在让位期间手动拖到左侧中段 -> 轻舱收起后仍留在左侧，不弹回右下角
        setAvoidZone("test-cabin", {left: 214, top: cabinTop, width: Math.max(300, vpW - 328), height: 150});
        await flushPromises();
        expect(orbWrap().dataset.orbYielded).toBe("true");

        const btn = capsule()!;
        btn.setPointerCapture = () => undefined;
        btn.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerId: 9, button: 0, isPrimary: true, clientX: vpW - 140, clientY: cabinTop - 40}));
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 9, button: 0, isPrimary: true, clientX: 230, clientY: 220}));
        window.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, pointerId: 9, button: 0, isPrimary: true, clientX: 230, clientY: 220}));
        await flushPromises();
        expect(orbWrap().dataset.orbSide).toBe("left");

        setAvoidZone("test-cabin", null);
        await flushPromises();
        expect(orbWrap().dataset.orbSide).toBe("left");
        expect(orbWrap().dataset.orbYielded).toBe("false");
    });

    it("悬浮球拖拽中断收尾：拖拽中触发 window blur 或 lostpointercapture 立刻退出拖拽态并恢复选字，副指按下不打断", async () => {
        const storage = memoryOrbStorage();
        setup({mode: "collapsed", orbStorage: storage});
        await flushPromises();

        const orbWrap = (): HTMLElement => document.querySelector<HTMLElement>("[data-companion-orb]")!;
        const btn = capsule()!;
        btn.setPointerCapture = () => undefined;

        // 副指（isPrimary: false）按下不启动拖拽
        btn.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerId: 20, button: 0, isPrimary: false, clientX: 960, clientY: 700}));
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 20, button: 0, isPrimary: false, clientX: 200, clientY: 300}));
        await flushPromises();
        expect(orbWrap().dataset.orbDragging).toBe("false");

        // 主指开始拖拽：选字被临时阻止
        btn.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerId: 21, button: 0, isPrimary: true, clientX: 960, clientY: 700}));
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 21, button: 0, isPrimary: true, clientX: 400, clientY: 320}));
        await flushPromises();
        expect(orbWrap().dataset.orbDragging).toBe("true");
        const blockedSelect = new Event("selectstart", {cancelable: true});
        document.dispatchEvent(blockedSelect);
        expect(blockedSelect.defaultPrevented).toBe(true);

        // 拖拽中窗口失焦（如 Alt+Tab / 切入禅模式）：立刻清理拖拽态、不保存半空坐标、恢复全局选字
        window.dispatchEvent(new Event("blur"));
        await flushPromises();
        expect(orbWrap().dataset.orbDragging).toBe("false");
        expect(orbWrap().dataset.orbSide).toBe("right");
        expect(orbWrap().style.transform).toBe("translate3d(0px, 0px, 0)");
        expect(storage.map.has(ORB_STORAGE_KEY)).toBe(false);
        const restoredSelect = new Event("selectstart", {cancelable: true});
        document.dispatchEvent(restoredSelect);
        expect(restoredSelect.defaultPrevented).toBe(false);

        // 再次拖拽并触发 lostpointercapture（匹配 pointerId）也干净收尾
        btn.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, pointerId: 22, button: 0, isPrimary: true, clientX: 960, clientY: 700}));
        window.dispatchEvent(new PointerEvent("pointermove", {bubbles: true, pointerId: 22, button: 0, isPrimary: true, clientX: 300, clientY: 280}));
        await flushPromises();
        expect(orbWrap().dataset.orbDragging).toBe("true");
        btn.dispatchEvent(new PointerEvent("lostpointercapture", {bubbles: true, pointerId: 22, isPrimary: true}));
        await flushPromises();
        expect(orbWrap().dataset.orbDragging).toBe("false");
        expect(orbWrap().style.transform).toBe("translate3d(0px, 0px, 0)");
    });
});
