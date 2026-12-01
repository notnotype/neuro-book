/**
 * 设置里的“Bot”页（docs/specs/bots/bots.md 输出 14–17）的界面一层：页面挂真实的页面模型，依赖是脚本化的替身（形状同 `BotsStore`、
 * `botsContract` 与头像路由）；审批模式控件换成一个只显示会话 id 的替身，真实控件在 agent 的 `approval-mode-control.dom.test.ts` 里测。
 * 模型自己的规则（名字什么时候提交、失败行跟谁走、旧结果不盖新的）在 `settings-page.test.ts` 里测，这里只看页面摆得对、事件接得上。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, shallowRef} from "vue";
import type {Component} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {BotItem} from "../shared/contracts";
import BotSettingsPage from "./components/BotSettingsPage.vue";
import {createBotSettingsModel} from "./settings-page";
import type {AvatarWriteResult, RenameOutcome} from "./settings-page";
import type {EnsureResult, ListState} from "./store";
import {botsCatalogs} from "./text";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const bot = (id: string, name: string, extra: Partial<BotItem> = {}): BotItem => ({
    id, name, main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: "v1", custom: false}, profile: "nbook.bots.companion", ...extra,
});

/** 嵌进来的审批模式控件的替身：画出拿到的会话 id，点一下按 report 报一次写入失败。 */
const FakeControl: Component = defineComponent({
    props: {sessionId: {type: String, required: true}, report: {type: Function, required: true}},
    setup: (props) => () => h("button", {"data-fake-control": props.sessionId, onClick: () => (props.report as (subject: string, failure: {reason: string}) => void)("审批模式", {reason: "写不进去"})}, props.sessionId),
});

interface Options {
    readonly items?: readonly BotItem[];
    readonly list?: ListState;
    readonly ensure?: (botId: string) => Promise<EnsureResult>;
    readonly control?: Component | null;
    readonly rename?: () => Promise<RenameOutcome>;
    readonly write?: () => Promise<AvatarWriteResult>;
}

function show(options: Options = {}) {
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
    const items = shallowRef<readonly BotItem[]>(options.items ?? [bot("lyra", "星璃", {avatar: {version: "v2", custom: true}}), bot("nova", "诺娃", {profile: "user.night-shift"})]);
    const listState = shallowRef<ListState>(options.list ?? {kind: "ready"});
    const calls = {reloads: 0, ensured: [] as string[], renames: [] as Array<[string, string]>, resets: [] as string[], reports: [] as Array<[string, {reason: string}]>};
    const model = createBotSettingsModel({
        items,
        listState,
        reload: () => {
            calls.reloads += 1;
        },
        ensureMain: async (botId) => {
            calls.ensured.push(botId);
            return options.ensure?.(botId) ?? {ok: true, sessionId: `bot-${botId}`};
        },
        rename: async (botId, name) => {
            calls.renames.push([botId, name]);
            return options.rename?.() ?? {ok: true, name};
        },
        uploadAvatar: async () => options.write?.() ?? {ok: true},
        resetAvatar: async (botId) => {
            calls.resets.push(botId);
            return options.write?.() ?? {ok: true};
        },
        profileNames: async () => new Map([["nbook.bots.companion", "常驻助手"]]),
        approvalControl: async () => (options.control === undefined ? FakeControl : options.control),
    });
    const wrapper = mount(BotSettingsPage, {
        props: {
            model,
            avatarSource: (item: BotItem) => `/api/nbook.bots/avatar/${item.id}?v=${item.avatar.version}`,
            reportWriteFailure: (subject: string, failure: {reason: string}) => void calls.reports.push([subject, failure]),
        },
        attachTo: document.body,
        global: {provide: provideText(text.port)},
    });
    cleanup.push(() => {
        wrapper.unmount();
        model.dispose();
    });
    return {wrapper, root: wrapper.element as HTMLElement, model, items, listState, calls};
}

const q = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const nameInput = () => q<HTMLInputElement>("[data-bot-name]")!;
const errorLine = () => q("[data-bot-identity-error]")?.textContent?.trim() ?? "";
const key = (target: Element, name: string): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true});
    target.dispatchEvent(event);
    return event;
};

/** 像用户那样打开头像菜单（焦点在按钮上按↓），交回各项（菜单画在 body 下）。 */
async function openAvatarMenu(): Promise<HTMLElement[]> {
    const button = q("[data-bot-avatar]")!;
    button.focus();
    key(button, "ArrowDown");
    for (let index = 0; index < 8; index += 1) await nextTick();
    return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
}

describe("页面状态（输出 14）", () => {
    it("读取中、读失败（带码与重试）、没有 bot、有 bot 四种", async () => {
        const page = show({list: {kind: "loading"}, items: []});
        expect(page.root.dataset.state).toBe("loading");
        expect(page.root.querySelector("[role=status]")?.textContent).toContain("正在读取 bot");

        page.listState.value = {kind: "failed", code: "unavailable"};
        await nextTick();
        expect(page.root.dataset.state).toBe("failed");
        expect(page.root.querySelector("[role=alert]")?.textContent).toContain("读不到 bot（unavailable）");
        q<HTMLButtonElement>("[data-bot-settings-retry]")!.click();
        expect(page.calls.reloads).toBe(1);

        page.listState.value = {kind: "ready"};
        await nextTick();
        expect(page.root.dataset.state).toBe("empty");
        expect(page.root.textContent).toContain("还没有 bot");
        expect(q("[data-bot-rail]")).toBeNull();

        page.items.value = [bot("lyra", "星璃")];
        await nextTick();
        expect(page.root.dataset.state).toBe("ready");
        expect(q("[data-bot-rail]")).not.toBeNull();
        expect(nameInput().value).toBe("星璃");
    });

    it("左列：头像与名字，当前项 aria-current 且只有它在 Tab 序里；点一项换成它", async () => {
        const page = show();
        const rail = (id: string) => q(`[data-bot-rail-item='${id}']`)!;
        expect(rail("lyra").getAttribute("aria-current")).toBe("page");
        expect(rail("lyra").getAttribute("tabindex")).toBe("0");
        expect(rail("nova").getAttribute("tabindex")).toBe("-1");
        expect(rail("lyra").querySelector("img")?.getAttribute("src")).toBe("/api/nbook.bots/avatar/lyra?v=v2");
        rail("nova").click();
        await nextTick();
        expect(rail("nova").getAttribute("aria-current")).toBe("page");
        expect(nameInput().value).toBe("诺娃");
        expect(page.model.current.value?.id).toBe("nova");
    });

    it("左列的方向键、Home、End 移动选中，焦点跟到选中的那项", async () => {
        show({items: [bot("a", "甲"), bot("b", "乙"), bot("c", "丙")]});
        const rail = (id: string) => q(`[data-bot-rail-item='${id}']`)!;
        rail("a").focus();
        expect(key(rail("a"), "ArrowDown").defaultPrevented).toBe(true);
        await waitUntil("选中乙并聚焦", () => document.activeElement === rail("b"));
        expect(rail("b").getAttribute("aria-current")).toBe("page");
        key(rail("b"), "End");
        await waitUntil("选中丙", () => document.activeElement === rail("c"));
        key(rail("c"), "ArrowDown");
        await nextTick();
        expect(rail("c").getAttribute("aria-current")).toBe("page");
        key(rail("c"), "Home");
        await waitUntil("回到甲", () => document.activeElement === rail("a"));
        key(rail("a"), "ArrowUp");
        await nextTick();
        expect(rail("a").getAttribute("aria-current")).toBe("page");
    });
});

describe("头像（输出 15、16）", () => {
    it("头像按钮显示带版本的图；换过时菜单两项都可用，选“恢复预设头像”发恢复", async () => {
        const page = show();
        expect(q("[data-bot-avatar]")?.dataset.botAvatarState).toBe("custom");
        expect(q("[data-bot-avatar] img")?.getAttribute("src")).toBe("/api/nbook.bots/avatar/lyra?v=v2");
        const items = await openAvatarMenu();
        expect(items.map((item) => item.textContent?.trim())).toEqual(["上传图片…", "恢复预设头像"]);
        const reset = items.find((item) => item.querySelector("[data-bot-avatar-reset]") !== null)!;
        expect(reset.getAttribute("aria-disabled")).not.toBe("true");
        reset.click();
        await waitUntil("发出恢复", () => page.calls.resets.length === 1);
        expect(page.calls.resets).toEqual(["lyra"]);
    });

    it("用的是预设头像：恢复一项停用并说明原因", async () => {
        show({items: [bot("nova", "诺娃")]});
        expect(q("[data-bot-avatar]")?.dataset.botAvatarState).toBe("preset");
        const items = await openAvatarMenu();
        const reset = items.find((item) => item.querySelector("[data-bot-avatar-reset]") !== null)!;
        expect(reset.getAttribute("aria-disabled")).toBe("true");
        expect(reset.getAttribute("title")).toBe("用的就是预设头像");
    });

    it("写入中：按钮 aria-busy、状态 uploading，菜单打不开；失败后原因写在名字下面一行", async () => {
        let answer!: (result: AvatarWriteResult) => void;
        const page = show({write: () => new Promise((resolve) => (answer = resolve))});
        (await openAvatarMenu()).find((item) => item.querySelector("[data-bot-avatar-reset]") !== null)!.click();
        await waitUntil("写入中", () => q("[data-bot-avatar]")?.dataset.botAvatarState === "uploading");
        expect(q("[data-bot-avatar]")?.getAttribute("aria-busy")).toBe("true");
        expect(await openAvatarMenu()).toEqual([]);
        answer({ok: false, failure: {code: "write-failed"}});
        await waitUntil("失败行", () => errorLine() !== "");
        expect(errorLine()).toBe("没有恢复预设头像：写不进去");
        expect(q("[data-bot-avatar]")?.dataset.botAvatarState).toBe("custom");
        expect(page.calls.resets).toEqual(["lyra"]);
    });
});

describe("名字（输出 15）", () => {
    const type = async (value: string): Promise<void> => {
        nameInput().focus();
        nameInput().dispatchEvent(new FocusEvent("focus"));
        nameInput().value = value;
        nameInput().dispatchEvent(new Event("input"));
        await nextTick();
    };

    it("回车提交去掉首尾空白的名字，焦点留在框里", async () => {
        const page = show();
        await type("  晨星 ");
        key(nameInput(), "Enter");
        await waitUntil("发出改名", () => page.calls.renames.length === 1);
        expect(page.calls.renames).toEqual([["lyra", "晨星"]]);
        expect(document.activeElement).toBe(nameInput());
    });

    it("Esc 还原成存着的名字、不发请求，事件标成已处理（设置窗口不关）", async () => {
        const page = show();
        await type("晨星");
        const event = key(nameInput(), "Escape");
        expect(event.defaultPrevented).toBe(true);
        await nextTick();
        expect(nameInput().value).toBe("星璃");
        nameInput().dispatchEvent(new FocusEvent("blur"));
        await flushPromises();
        expect(page.calls.renames).toEqual([]);
    });

    it("失去焦点时提交；失败时框里回到原名，原因写在下面一行", async () => {
        const page = show({rename: async () => ({ok: false, failure: {code: "storage-failed"}})});
        await type("晨星");
        nameInput().dispatchEvent(new FocusEvent("blur"));
        await waitUntil("失败行", () => errorLine() !== "");
        expect(errorLine()).toBe("名字没有保存：bot 记录写不进去");
        expect(nameInput().value).toBe("星璃");
        expect(page.calls.renames).toEqual([["lyra", "晨星"]]);
    });

    it("含控制字符：不发请求，原因写“不能有换行、制表这类控制字符”", async () => {
        const page = show();
        await type("晨\t星");
        key(nameInput(), "Enter");
        await waitUntil("失败行", () => errorLine() !== "");
        expect(errorLine()).toBe("名字没有保存：不能有换行、制表这类控制字符");
        expect(page.calls.renames).toEqual([]);
    });
});

describe("主对话（输出 17）", () => {
    it("岗位写 Profile 的名字，按钮按岗位的 key 打开 Profile 页", async () => {
        const page = show();
        await waitUntil("岗位名", () => q("[data-bot-profile]")?.textContent?.includes("常驻助手") === true);
        q<HTMLButtonElement>("[data-bot-profile-open]")!.click();
        expect(page.wrapper.emitted("open-profile")).toEqual([["nbook.bots.companion"]]);
        q<HTMLElement>("[data-bot-rail-item='nova']")!.click();
        await waitUntil("解析不到时写 key", () => q("[data-bot-profile]")?.textContent?.includes("user.night-shift") === true);
    });

    it("取到主对话后嵌审批模式控件；控件报的写入失败以“主对话的审批模式”交给设置窗口", async () => {
        const page = show();
        await waitUntil("控件", () => q("[data-bot-approval] [data-fake-control]") !== null);
        expect(q("[data-bot-main]")?.dataset.botMainState).toBe("ready");
        expect(q("[data-fake-control]")?.dataset.fakeControl).toBe("bot-lyra");
        q<HTMLButtonElement>("[data-fake-control]")!.click();
        expect(page.calls.reports).toEqual([["主对话的审批模式", {reason: "写不进去"}]]);
    });

    it("打不开主对话：原因带码与重试，重试再取一次", async () => {
        let fail = true;
        const page = show({ensure: async (botId) => (fail ? {ok: false, code: "session-busy"} : {ok: true, sessionId: `bot-${botId}`})});
        await waitUntil("失败", () => q("[data-bot-main]")?.dataset.botMainState === "failed");
        expect(q("[data-bot-approval]")?.textContent).toContain("打不开主对话（session-busy）");
        fail = false;
        q<HTMLButtonElement>("[data-bot-main-retry]")!.click();
        await waitUntil("取到", () => q("[data-fake-control]") !== null);
        expect(page.calls.ensured).toEqual(["lyra", "lyra"]);
    });

    it("审批模式控件取不到：写“审批模式现在用不了”", async () => {
        show({control: null});
        await waitUntil("失败", () => q("[data-bot-main]")?.dataset.botMainState === "failed");
        expect(q("[data-bot-approval]")?.textContent).toContain("审批模式现在用不了");
    });
});
