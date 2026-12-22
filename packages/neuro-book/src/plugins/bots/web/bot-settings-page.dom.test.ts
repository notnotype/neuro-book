/**
 * 设置里的“Bot”页（docs/specs/bots/bots.md 输出 14–18、26）的界面一层：页面挂真实的页面模型，依赖是脚本化的替身（形状同 `BotsStore`、
 * `botsContract` 与头像路由；解码与画布同 `avatar-image.ts`，真实浏览器里的那一层在 e2e 里测）；审批模式控件换成一个只显示会话 id
 * 的替身，真实控件在 agent 的 `approval-mode-control.dom.test.ts` 里测。“人设与记忆”一组用真实的命令表与工作台通知，编辑器与资源管理器
 * 的两条命令登记成只记下参数的实现（参数按真实命令的 schema 校验），真的打开与定位在 e2e 里测。
 * 模型自己的规则（名字什么时候提交、失败行跟谁走、旧结果不盖新的）在 `settings-page.test.ts` 里测，这里只看页面摆得对、事件接得上。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {Select} from "@notnotype/nb-ui/components";
import {Type} from "typebox";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, shallowRef} from "vue";
import type {Component} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {contextTable} from "nbook/plugins/commands/shared/context-keys";
import type {CommandResult} from "nbook/plugins/commands/shared/contracts";
import {createCommandRegistry} from "nbook/plugins/commands/shared/registry";
import {createNotifications} from "nbook/plugins/workbench/web/notifications";

import type {BotItem} from "../shared/contracts";
import type {AvatarSource, SourceSquare} from "./avatar-crop";
import BotSettingsPage from "./components/BotSettingsPage.vue";
import {createBotMemoryActions} from "./memory-actions";
import type {BotMemoryActions} from "./memory-actions";
import {botsPage} from "./page-host";
import {createBotSettingsModel} from "./settings-page";
import type {AvatarWriteResult, CreateResult, FailureLine, PresetsResult, RemoveResult, RenameOutcome} from "./settings-page";
import type {BotsStore, EnsureResult, ListState} from "./store";
import {botsCatalogs} from "./text";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

const bot = (id: string, name: string, extra: Partial<BotItem> = {}): BotItem => ({
    id, name, main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: "v1", custom: false}, profile: "nbook.bots.companion", pinnedAt: null, health: {personaChanged: false, memory: []}, chats: {count: 0, unreadOthers: 0, waiting: 0, dispatched: {running: 0, waiting: 0}}, ...extra,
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
    readonly loadImage?: (file: Blob) => Promise<AvatarSource | null>;
    /** 界面语言；缺省中文。 */
    readonly locale?: "zh-CN" | "en-US";
    /** “人设与记忆”一组的动作；缺省不传（没有绑定作品的窗口）。 */
    readonly memory?: (text: ReturnType<typeof createHostTextEngine>) => BotMemoryActions;
    /** 远程 `presets()`、`create`、`remove` 的回答；缺省一个预设、建成 `lyra-2`、删成（列表由测试推）。 */
    readonly presets?: () => Promise<PresetsResult>;
    readonly create?: (preset: string, name: string) => Promise<CreateResult>;
    readonly remove?: (botId: string) => Promise<RemoveResult>;
}

function show(options: Options = {}) {
    const text = createHostTextEngine({locale: options.locale ?? "zh-CN", strict: true});
    text.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
    const items = shallowRef<readonly BotItem[]>(options.items ?? [bot("lyra", "星璃", {avatar: {version: "v2", custom: true}}), bot("nova", "诺娃", {profile: "user.night-shift"})]);
    const listState = shallowRef<ListState>(options.list ?? {kind: "ready"});
    const calls = {reloads: 0, ensured: [] as string[], renames: [] as Array<[string, string]>, resets: [] as string[], uploads: [] as Blob[], uploadTargets: [] as string[], reports: [] as Array<[string, {reason: string}]>, presets: 0, creates: [] as Array<[string, string]>, removes: [] as string[], notices: [] as Array<[string, FailureLine]>};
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
        uploadAvatar: async (botId, image) => {
            calls.uploads.push(image);
            calls.uploadTargets.push(botId);
            return options.write?.() ?? {ok: true, avatar: {version: "v9", custom: true}};
        },
        resetAvatar: async (botId) => {
            calls.resets.push(botId);
            return options.write?.() ?? {ok: true, avatar: {version: "v1", custom: false}};
        },
        profileNames: async () => new Map([["nbook.bots.companion", "星璃"]]),
        approvalControl: async () => (options.control === undefined ? FakeControl : options.control),
        report: () => undefined,
        presets: async () => {
            calls.presets += 1;
            return options.presets?.() ?? {ok: true, presets: [{id: "nbook.bots.lyra", name: "星璃", plugin: "nbook.bots"}]};
        },
        create: async (preset, name) => {
            calls.creates.push([preset, name]);
            return options.create?.(preset, name) ?? {ok: true, botId: "lyra-2"};
        },
        remove: async (botId) => {
            calls.removes.push(botId);
            return options.remove?.(botId) ?? {ok: true};
        },
        notifyFailure: (botId, line) => void calls.notices.push([botId, line]),
    });
    const wrapper = mount(BotSettingsPage, {
        props: {
            model,
            avatarSource: (item: BotItem) => `/api/nbook.bots/avatar/${item.id}?v=${item.avatar.version}`,
            reportWriteFailure: (subject: string, failure: {reason: string}) => void calls.reports.push([subject, failure]),
            loadImage: options.loadImage ?? (async () => null),
            presetAvatar: (presetId: string) => `/api/nbook.bots/preset-avatar/${presetId}`,
            ...(options.memory === undefined ? {} : {memory: options.memory(text)}),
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
const key = (target: Element, name: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true, ...init});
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
        expect(page.root.querySelector("[role=alert]")?.textContent).toContain("读不到 bot：连不上服务");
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

    it("窄布局的下拉：选另一个 bot 换成它", async () => {
        const page = show();
        page.wrapper.findComponent(Select).vm.$emit("update:modelValue", "nova");
        await nextTick();
        expect(page.model.current.value?.id).toBe("nova");
        expect(nameInput().value).toBe("诺娃");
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

describe("头像按钮的可访问性与取不到图（输出 15、16）", () => {
    it("按钮名称是“更换头像”；写入中用 aria-disabled 而不是 disabled，焦点仍能回到按钮上", async () => {
        let answer!: (result: AvatarWriteResult) => void;
        show({write: () => new Promise((resolve) => (answer = resolve))});
        const button = q<HTMLButtonElement>("[data-bot-avatar]")!;
        expect(button.getAttribute("aria-label")).toBe("更换头像");
        expect(button.getAttribute("aria-disabled")).toBeNull();

        (await openAvatarMenu()).find((item) => item.querySelector("[data-bot-avatar-reset]") !== null)!.click();
        await waitUntil("写入中", () => q("[data-bot-avatar]")?.dataset.botAvatarState === "uploading");
        expect(button.getAttribute("aria-disabled")).toBe("true");
        expect(button.disabled).toBe(false);
        // 焦点先挪走再回到按钮：停用的按钮（disabled）接不住焦点，aria-disabled 的按钮可以。
        nameInput().focus();
        expect(document.activeElement).toBe(nameInput());
        button.focus();
        expect(document.activeElement).toBe(button);

        answer({ok: true, avatar: {version: "v1", custom: false}});
        await waitUntil("写入结束", () => q("[data-bot-avatar]")?.dataset.botAvatarState === "preset");
        expect(button.getAttribute("aria-disabled")).toBeNull();
    });

    it("头像按钮上常驻相机角标：没悬停、没聚焦时就在按钮里", () => {
        show();
        expect(document.activeElement).not.toBe(q("[data-bot-avatar]"));
        expect(q("[data-bot-avatar] .i-lucide-camera")).not.toBeNull();
    });

    it("图取不到（img 报错）时画名字的第一个字，不留破图", async () => {
        show();
        const image = q("[data-bot-avatar] img")!;
        expect(image).not.toBeNull();
        image.dispatchEvent(new Event("error"));
        await nextTick();
        expect(q("[data-bot-avatar] img")).toBeNull();
        expect(q("[data-bot-avatar] [data-bot-avatar-image]")?.textContent?.trim()).toBe("星");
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

    it("输入法组字中的回车不提交，组字结束后的回车才提交", async () => {
        const page = show();
        await type("晨星");
        key(nameInput(), "Enter", {isComposing: true});
        await flushPromises();
        expect(page.calls.renames).toEqual([]);
        key(nameInput(), "Enter");
        await waitUntil("发出改名", () => page.calls.renames.length === 1);
        expect(page.calls.renames).toEqual([["lyra", "晨星"]]);
    });

    it("Esc 不再往外传：设置窗口在 document 上的 Esc 监听收不到", async () => {
        show();
        await type("晨星");
        const outside: string[] = [];
        const listener = (event: KeyboardEvent): void => void outside.push(event.key);
        document.addEventListener("keydown", listener);
        cleanup.push(() => document.removeEventListener("keydown", listener));
        key(nameInput(), "Escape");
        key(nameInput(), "a");
        expect(outside).toEqual(["a"]);
    });

    it("超过 40 个字符：框里照收（浏览器不截断），提交时写“超过 40 个字符”、回到原名、不发请求", async () => {
        const page = show();
        // 原生 maxlength 按 UTF-16 计、比合同的 40 个码点严，还会静默截断粘贴；名字框不设它，由页面模型按码点核。
        expect(nameInput().hasAttribute("maxlength")).toBe(false);
        await type("长".repeat(41));
        key(nameInput(), "Enter");
        await waitUntil("失败行", () => errorLine() !== "");
        expect(errorLine()).toBe("名字没有保存：超过 40 个字符");
        expect(nameInput().value).toBe("星璃");
        expect(page.calls.renames).toEqual([]);
    });

    it("失去焦点时提交；失败时框里回到原名，原因写在下面一行", async () => {
        const page = show({rename: async () => ({ok: false, failure: {code: "storage-failed"}})});
        await type("晨星");
        nameInput().dispatchEvent(new FocusEvent("blur"));
        await waitUntil("失败行", () => errorLine() !== "");
        expect(errorLine()).toBe("名字没有保存：写入失败，稍后再试");
        expect(nameInput().value).toBe("星璃");
        expect(page.calls.renames).toEqual([["lyra", "晨星"]]);
    });

    it("失败原因一行是 role=status（读屏念出），失败出现时焦点不动", async () => {
        let answer!: (result: RenameOutcome) => void;
        const page = show({rename: () => new Promise((resolve) => (answer = resolve))});
        const line = q("[data-bot-identity-error]")!;
        expect(line.getAttribute("role")).toBe("status");
        expect(errorLine()).toBe("");
        await type("晨星");
        key(nameInput(), "Enter");
        await waitUntil("发出改名", () => page.calls.renames.length === 1);
        answer({ok: false, failure: {code: "storage-failed"}});
        await waitUntil("失败行", () => errorLine() !== "");
        // 同一个节点原地换字（读屏念的是这个 live 区的变化），焦点仍在名字框。
        expect(q("[data-bot-identity-error]")).toBe(line);
        expect(errorLine()).toBe("名字没有保存：写入失败，稍后再试");
        expect(document.activeElement).toBe(nameInput());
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
    /** 打不开、不能用的原因：写在“审批模式”一行下的状态行（整行宽，控件列里只有“重试”）。 */
    const reason = () => q("[data-bot-approval-row] [data-settings-action-status]")?.textContent?.trim();

    it("岗位写 Profile 的名字，按钮按岗位的 key 打开 Profile 页", async () => {
        const page = show();
        await waitUntil("岗位名", () => q("[data-bot-profile]")?.textContent?.includes("星璃") === true);
        q<HTMLButtonElement>("[data-bot-profile-open]")!.click();
        expect(page.wrapper.emitted("open-profile")).toEqual([["nbook.bots.companion"]]);
        q<HTMLElement>("[data-bot-rail-item='nova']")!.click();
        await waitUntil("解析不到时写 key", () => q("[data-bot-profile]")?.textContent?.includes("user.night-shift") === true);
    });

    it("取主对话的过程中：审批模式一行是占位（role=status、aria-busy），里面没有任何可操作的控件；取到后换成控件", async () => {
        let answer!: (result: EnsureResult) => void;
        const page = show({ensure: () => new Promise((resolve) => (answer = resolve))});
        await waitUntil("发出 ensureMain", () => page.calls.ensured.length === 1);
        const row = q("[data-bot-approval]")!;
        expect(q("[data-bot-main]")?.dataset.botMainState).toBe("loading");
        const placeholder = row.querySelector("[role=status]");
        expect(placeholder?.getAttribute("aria-busy")).toBe("true");
        expect(placeholder?.textContent?.trim()).not.toBe("");
        expect(row.querySelectorAll("button, input, select, textarea, a[href], [tabindex], [role=button], [role=combobox], [role=menuitem]")).toHaveLength(0);
        expect(q("[data-fake-control]")).toBeNull();

        answer({ok: true, sessionId: "bot-lyra"});
        await waitUntil("控件", () => q("[data-bot-approval] [data-fake-control]") !== null);
        expect(row.querySelector("[role=status]")).toBeNull();
    });

    it("取到主对话后嵌审批模式控件；控件报的写入失败以“主对话的审批模式”交给设置窗口", async () => {
        const page = show();
        await waitUntil("控件", () => q("[data-bot-approval] [data-fake-control]") !== null);
        expect(q("[data-bot-main]")?.dataset.botMainState).toBe("ready");
        expect(q("[data-fake-control]")?.dataset.fakeControl).toBe("bot-lyra");
        q<HTMLButtonElement>("[data-fake-control]")!.click();
        expect(page.calls.reports).toEqual([["主对话的审批模式", {reason: "写不进去"}]]);
    });

    it("打不开主对话：认得的码写原因，认不出的带码；重试再取一次", async () => {
        let code = "session-busy";
        const page = show({ensure: async (botId) => (code !== "" ? {ok: false, code} : {ok: true, sessionId: `bot-${botId}`})});
        await waitUntil("失败", () => q("[data-bot-main]")?.dataset.botMainState === "failed");
        expect(reason()).toContain("打不开主对话：会话正被另一个进程打开");
        code = "dependency-cycle";
        q<HTMLButtonElement>("[data-bot-main-retry]")!.click();
        await waitUntil("认不出的码", () => reason()?.includes("打不开主对话（dependency-cycle）") === true);
        code = "";
        q<HTMLButtonElement>("[data-bot-main-retry]")!.click();
        await waitUntil("取到", () => q("[data-fake-control]") !== null);
        expect(page.calls.ensured).toEqual(["lyra", "lyra", "lyra"]);
    });

    it("审批模式控件取不到：写“审批模式现在用不了”", async () => {
        show({control: null});
        await waitUntil("失败", () => q("[data-bot-main]")?.dataset.botMainState === "failed");
        expect(reason()).toContain("审批模式现在用不了");
    });

    it("得 bot-unavailable：这一行写不能用的原因（缺的工具按 id 列出）与“重试”，没有控件；重试再取", async () => {
        let unavailable = true;
        const page = show({ensure: async (botId) => (unavailable ? {ok: false, code: "bot-unavailable", unavailable: {code: "profile-unavailable", profile: "user.writer", problem: {code: "tools-missing", tools: ["read_file", "web_search"]}}} : {ok: true, sessionId: `bot-${botId}`})});
        await waitUntil("不能用", () => q("[data-bot-main]")?.dataset.botMainState === "unavailable");
        expect(reason()).toBe("岗位 Profile user.writer 不可用：缺少工具 read_file、web_search");
        expect(q("[data-bot-main-retry]")?.textContent?.trim()).toBe("重试");
        expect(q("[data-fake-control]")).toBeNull();
        unavailable = false;
        q<HTMLButtonElement>("[data-bot-main-retry]")!.click();
        await waitUntil("取到", () => q("[data-fake-control]") !== null);
        expect(page.calls.ensured).toEqual(["lyra", "lyra"]);
    });

    it("英文界面：不能用的原因按英文写全（缺的工具按 id 列出），按钮是“Retry”", async () => {
        show({locale: "en-US", ensure: async () => ({ok: false, code: "bot-unavailable", unavailable: {code: "profile-unavailable", profile: "user.writer", problem: {code: "tools-missing", tools: ["read_file", "web_search"]}}})});
        await waitUntil("不能用", () => q("[data-bot-main]")?.dataset.botMainState === "unavailable");
        expect(reason()).toBe("The role Profile user.writer isn't usable: missing tools read_file, web_search");
        expect(q("[data-bot-main-retry]")?.textContent?.trim()).toBe("Retry");
    });

    it("页面开着时推来主对话 unavailable：卸下控件、写原因；推来 opening 不动，推来 held 自己重新取、控件回来", async () => {
        const page = show();
        await waitUntil("控件", () => q("[data-fake-control]") !== null);
        const set = (main: BotItem["main"]) => {
            page.items.value = page.items.value.map((item) => (item.id === "lyra" ? {...item, main} : item));
        };
        set({state: "unavailable", code: "unknown-profile", profile: "user.writer"});
        await flushPromises();
        expect(q("[data-bot-main]")?.dataset.botMainState).toBe("unavailable");
        expect(q("[data-fake-control]")).toBeNull();
        expect(reason()).toContain("找不到岗位 Profile user.writer");
        set({state: "opening"});
        await flushPromises();
        expect(q("[data-bot-main]")?.dataset.botMainState).toBe("unavailable");
        expect(page.calls.ensured).toEqual(["lyra"]);
        set({state: "held"});
        await waitUntil("控件回来", () => q("[data-fake-control]") !== null);
        expect(page.calls.ensured).toEqual(["lyra", "lyra"]);
    });
});

describe("换头像：选文件与“调整头像”（输出 16）", () => {
    const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

    /** 解出来的图的替身：记下画了哪一块、放掉了几次；画布按要的类型交回。 */
    function fakeSource(encodes = true) {
        const log = {drawn: [] as unknown[], released: 0};
        const source: AvatarSource = {
            width: 1200, height: 800, url: PNG,
            draw: (square, size) => {
                log.drawn.push([square, size]);
                return {toBlob: async (type) => (encodes ? new Blob(["avatar"], {type}) : null)};
            },
            release: () => void (log.released += 1),
        };
        return {source, log};
    }

    /** 像系统选文件框交回一个文件那样：把文件放进 input 再发 change。 */
    async function choose(file: {readonly size: number; readonly type: string}): Promise<void> {
        const input = q<HTMLInputElement>("[data-bot-avatar-file]")!;
        Object.defineProperty(input, "files", {value: [file], configurable: true});
        input.dispatchEvent(new Event("change"));
        await flushPromises();
    }

    const dialog = () => q("[data-avatar-crop]");
    const avatarButton = () => q("[data-bot-avatar]")!;
    const footerButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((button) => button.textContent?.trim() === label)!;

    it("“上传图片…”打开只列 PNG、JPEG、WebP 的选文件框", async () => {
        show();
        const input = q<HTMLInputElement>("[data-bot-avatar-file]")!;
        expect(input.type).toBe("file");
        expect(input.accept.split(",")).toEqual(["image/png", "image/jpeg", "image/webp"]);
        let clicked = 0;
        input.addEventListener("click", (event) => {
            clicked += 1;
            event.preventDefault();
        });
        (await openAvatarMenu()).find((item) => item.querySelector("[data-bot-avatar-upload]") !== null)!.click();
        await waitUntil("点开选文件框", () => clicked === 1);
    });

    it("超过 20 MiB、类型不对、解不出时不开“调整头像”，失败原因一行写明是哪一种", async () => {
        let loads = 0;
        let answer: AvatarSource | null = null;
        show({loadImage: async () => {
            loads += 1;
            return answer;
        }});
        await choose({size: 30 * 1024 * 1024, type: "image/png"});
        expect(errorLine()).toBe("头像没有换上：图片超过 20 MiB");
        await choose({size: 1024, type: "image/gif"});
        expect(errorLine()).toBe("头像没有换上：只能用 PNG、JPEG 或 WebP");
        expect(loads).toBe(0);
        answer = null;
        await choose({size: 1024, type: "image/png"});
        await waitUntil("解不出", () => errorLine() === "头像没有换上：浏览器解不出这张图");
        expect(dialog()).toBeNull();
    });

    it("解得出就开“调整头像”，焦点在取景区，方向键移动图片；Esc 关掉、不上传，焦点回到头像按钮", async () => {
        const {source, log} = fakeSource();
        const page = show({loadImage: async () => source});
        await choose({size: 1024, type: "image/png"});
        await waitUntil("对话框", () => dialog() !== null);
        const stage = q("[data-avatar-crop-stage]")!;
        await waitUntil("焦点在取景区", () => document.activeElement === stage);
        const image = () => q("[data-avatar-crop-image]")!.style.transform;
        // 1200×800 在 240px 的取景框里显示为 360×240，居中在 280px 的取景区里。
        expect(image()).toBe("translate(-40px, 20px)");
        expect(key(stage, "ArrowRight").defaultPrevented).toBe(true);
        await nextTick();
        expect(image()).toBe("translate(-32px, 20px)");
        key(stage, "Escape");
        await waitUntil("焦点回到头像按钮", () => document.activeElement === avatarButton());
        expect(dialog()).toBeNull();
        expect(page.calls.uploads).toEqual([]);
        expect(log.released).toBe(1);
    });

    /** 在取景区里按指针：clientX、clientY 是屏幕坐标，只用到差值。 */
    const pointer = (type: string, x: number, y = 100): void => {
        q("[data-avatar-crop-stage]")!.dispatchEvent(new PointerEvent(type, {pointerId: 1, button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true}));
    };
    const imageTransform = () => q("[data-avatar-crop-image]")!.style.transform;

    async function openCrop(source: AvatarSource): Promise<void> {
        await choose({size: 1024, type: "image/png"});
        await waitUntil("对话框", () => dialog() !== null);
        await waitUntil("焦点在取景区", () => document.activeElement === q("[data-avatar-crop-stage]"));
        expect(source.width).toBe(1200);
    }

    it("拖动：图片跟着指针走，夹紧后拖不出空白；拖过界再往回拖，图片仍对着按下的那一点", async () => {
        const {source} = fakeSource();
        show({loadImage: async () => source});
        await openCrop(source);
        // 1200×800 显示为 360×240：横向平移上限 60px，起点 translate(-40px, 20px)。
        pointer("pointerdown", 100);
        pointer("pointermove", 70);
        await nextTick();
        expect(imageTransform()).toBe("translate(-70px, 20px)");
        pointer("pointermove", 40);
        await nextTick();
        expect(imageTransform()).toBe("translate(-100px, 20px)");
        pointer("pointermove", -100);
        await nextTick();
        expect(imageTransform()).toBe("translate(-100px, 20px)");
        // 指针离按下处还差 100px（仍超过上限）：图片停在边上，不往回走。
        pointer("pointermove", 0);
        await nextTick();
        expect(imageTransform()).toBe("translate(-100px, 20px)");
        pointer("pointermove", 130);
        await nextTick();
        expect(imageTransform()).toBe("translate(-10px, 20px)");
        // 纵向是短边：拖不动。
        pointer("pointermove", 130, 300);
        await nextTick();
        expect(imageTransform()).toBe("translate(-10px, 20px)");
        pointer("pointerup", 130);
        pointer("pointermove", 0);
        await nextTick();
        expect(imageTransform()).toBe("translate(-10px, 20px)");
    });

    it("滑块缩放：以取景框中心为准放大", async () => {
        const {source} = fakeSource();
        show({loadImage: async () => source});
        await openCrop(source);
        const thumb = q("[data-avatar-crop-zoom] [role=slider]")!;
        thumb.focus();
        key(thumb, "ArrowRight");
        await waitUntil("放大一步", () => q("[data-avatar-crop-image]")!.style.width === "378px");
        // 1.05 倍：378×252，仍居中在 280px 的取景区里。
        expect(q("[data-avatar-crop-image]")!.style.height).toBe("252px");
        expect(imageTransform()).toBe("translate(-49px, 14px)");
    });

    it("方向键按住 Shift 一次移 32px", async () => {
        const {source} = fakeSource();
        show({loadImage: async () => source});
        await openCrop(source);
        expect(key(q("[data-avatar-crop-stage]")!, "ArrowLeft", {shiftKey: true}).defaultPrevented).toBe(true);
        await nextTick();
        expect(imageTransform()).toBe("translate(-72px, 20px)");
    });

    it("取景区告诉读屏它是可操作的一块、怎么操作", async () => {
        const {source} = fakeSource();
        show({loadImage: async () => source});
        await openCrop(source);
        const stage = q("[data-avatar-crop-stage]")!;
        expect(stage.getAttribute("role")).toBe("group");
        expect(stage.getAttribute("aria-roledescription")).toBe("取景区");
        expect(stage.getAttribute("aria-label")).toBe("头像取景：方向键移动图片，按住 Shift 一次移得更多");
    });

    it("选完文件清掉选择：再选同一个文件也会发 change", async () => {
        show();
        const input = q<HTMLInputElement>("[data-bot-avatar-file]")!;
        let cleared = 0;
        // 浏览器里只有清空（赋空串）才能改文件框的 value；记下页面清了没有。
        const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
        Object.defineProperty(input, "value", {configurable: true, get: () => own.get!.call(input), set: (value: string) => {
            if (value === "") cleared += 1;
            own.set!.call(input, value);
        }});
        await choose({size: 30 * 1024 * 1024, type: "image/png"});
        await choose({size: 30 * 1024 * 1024, type: "image/png"});
        expect(cleared).toBe(2);
    });

    it("编不出图：不上传，失败原因一行写“生成不了头像图片”", async () => {
        const {source} = fakeSource(false);
        const page = show({loadImage: async () => source});
        await openCrop(source);
        footerButton("使用").click();
        await waitUntil("失败行", () => errorLine() !== "");
        expect(errorLine()).toBe("头像没有换上：生成不了头像图片");
        expect(page.calls.uploads).toEqual([]);
    });

    it("解码期间换了选中的 bot：头像仍传给选文件时的那个 bot", async () => {
        const {source} = fakeSource();
        let decoded!: (value: AvatarSource) => void;
        const page = show({loadImage: () => new Promise((resolve) => (decoded = resolve))});
        await choose({size: 1024, type: "image/png"});
        q<HTMLElement>("[data-bot-rail-item='nova']")!.click();
        await nextTick();
        decoded(source);
        await waitUntil("对话框", () => dialog() !== null);
        footerButton("使用").click();
        await waitUntil("上传", () => page.calls.uploads.length === 1);
        expect(page.calls.uploadTargets).toEqual(["lyra"]);
    });

    it("“取消”同 Esc", async () => {
        const {source, log} = fakeSource();
        const page = show({loadImage: async () => source});
        await choose({size: 1024, type: "image/png"});
        await waitUntil("对话框", () => dialog() !== null);
        footerButton("取消").click();
        await waitUntil("焦点回到头像按钮", () => document.activeElement === avatarButton());
        expect(page.calls.uploads).toEqual([]);
        expect(log.released).toBe(1);
    });

    it("“使用”把取景框那一块画成 256×256 上传，关掉对话框，焦点回到头像按钮", async () => {
        const {source, log} = fakeSource();
        const page = show({loadImage: async () => source});
        await choose({size: 1024, type: "image/png"});
        await waitUntil("对话框", () => dialog() !== null);
        key(q("[data-avatar-crop-stage]")!, "ArrowLeft");
        await nextTick();
        footerButton("使用").click();
        await waitUntil("上传", () => page.calls.uploads.length === 1);
        // 图片左移 8px：取景框对着的原图往右 8 × 800 / 240 像素。
        const [square, size] = log.drawn[0] as [SourceSquare, number];
        expect([square.x, square.y, square.size, size]).toEqual([expect.closeTo(200 + 80 / 3), 0, 800, 256]);
        expect(log.drawn).toHaveLength(1);
        expect(page.calls.uploads[0]?.type).toBe("image/webp");
        await waitUntil("焦点回到头像按钮", () => document.activeElement === avatarButton());
        expect(dialog()).toBeNull();
        expect(log.released).toBe(1);
    });
});

describe("人设与记忆（输出 18）", () => {
    type Scripted = CommandResult<unknown> | "missing" | "throw";

    /**
     * 窗口同款的命令表与通知：编辑器与资源管理器的两条命令登记成只记下参数的实现，参数 schema 照真实命令写（关闭额外属性，参数不合时命令表
     * 交回 `invalid-args`、实现不运行）。`fail` 给了就按它交回结果或抛错；给 `missing` 的命令不登记（资源管理器没加载时就是这样）。
     */
    function memoryWorld(fail: {open?: Scripted; reveal?: Scripted} = {}) {
        const calls: Array<[string, unknown]> = [];
        const commands = createCommandRegistry({contextKeys: contextTable({}, () => ({})), report: () => undefined});
        const register = (id: string, args: ReturnType<typeof Type.Object>, result: Scripted | undefined): void => {
            if (result === "missing") return;
            const registered = commands.register({
                id,
                source: "nbook.test",
                declaration: {title: {"zh-CN": id, "en-US": id}, description: "test", args, effect: "read"},
                run: (input) => {
                    calls.push([id, input]);
                    if (result === "throw") throw new Error("树还没建好");
                    return result ?? {ok: true, value: null};
                },
            });
            if (!registered.ok) throw new Error(registered.reason);
        };
        register("nbook.editor.open", Type.Object({address: Type.String(), mode: Type.Union([Type.Literal("preview"), Type.Literal("permanent")])}, {additionalProperties: false}), fail.open);
        register("nbook.files.reveal", Type.Object({address: Type.String(), expand: Type.Optional(Type.Boolean())}, {additionalProperties: false}), fail.reveal);
        const diagnostics: string[] = [];
        let notifications: ReturnType<typeof createNotifications> | null = null;
        const actions = (text: ReturnType<typeof createHostTextEngine>): BotMemoryActions => {
            notifications = createNotifications(() => undefined, text.port);
            cleanup.push(() => notifications?.dispose());
            const center = notifications;
            return createBotMemoryActions({
                execute: (id, args) => commands.execute(id, args, {source: "user"}),
                notify: (input) => void center.notify(input),
                report: (code, message) => void diagnostics.push(`${code}: ${message}`),
            });
        };
        /** 通知中心里的通知（新的在前），文字按页面的语言翻好。 */
        const notices = (text: ReturnType<typeof createHostTextEngine>) => (notifications?.center.entries.value ?? []).map((entry) => ({
            tone: entry.tone,
            title: entry.title === undefined ? undefined : text.port.t(entry.title),
            message: text.port.t(entry.message),
            ...(entry.detail === undefined ? {} : {detail: entry.detail}),
        }));
        return {calls, actions, notices, diagnostics};
    }

    const group = () => q("[data-bot-memory-group]");

    it("没有绑定作品的窗口：页面画全之后没有这一组，身份与主对话照常", async () => {
        show();
        await waitUntil("主对话就绪", () => q("[data-bot-main]")?.dataset.botMainState === "ready");
        expect(q("[data-bot-name]")).not.toBeNull();
        expect(q("[data-bot-profile-open]")).not.toBeNull();
        expect(group()).toBeNull();
        expect(q("[data-bot-open-persona], [data-bot-reveal-memory]")).toBeNull();
        expect(document.body.textContent).not.toContain("人设与记忆");
    });

    it("“打开”执行 nbook.editor.open 以正式标签打开 bots://<id>/persona.md；“在资源管理器中显示”执行 nbook.files.reveal 定位并展开 bots://<id>；换选中后对着新的 bot", async () => {
        const world = memoryWorld();
        show({memory: world.actions});
        await waitUntil("这一组", () => group() !== null);
        expect(group()?.textContent).toContain("人设与记忆");
        const openButton = q<HTMLButtonElement>("[data-bot-open-persona]")!;
        const revealButton = q<HTMLButtonElement>("[data-bot-reveal-memory]")!;
        expect(openButton.textContent?.trim()).toBe("打开");
        expect(revealButton.textContent?.trim()).toBe("在资源管理器中显示");
        // 按钮的说明指向自己那一行的标题：读屏念“人设”“记忆”。
        const titleOf = (button: HTMLElement) => button.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)?.textContent?.trim()).join(" ");
        expect(titleOf(openButton)).toContain("人设");
        expect(titleOf(revealButton)).toContain("记忆");

        openButton.click();
        await waitUntil("打开人设", () => world.calls.length === 1);
        expect(world.calls[0]).toEqual(["nbook.editor.open", {address: "bots://lyra/persona.md", mode: "permanent"}]);
        revealButton.click();
        await waitUntil("显示记忆", () => world.calls.length === 2);
        expect(world.calls[1]).toEqual(["nbook.files.reveal", {address: "bots://lyra", expand: true}]);

        q<HTMLElement>("[data-bot-rail-item='nova']")!.click();
        await nextTick();
        q<HTMLButtonElement>("[data-bot-open-persona]")!.click();
        q<HTMLButtonElement>("[data-bot-reveal-memory]")!.click();
        await waitUntil("对着诺娃", () => world.calls.length === 4);
        expect(world.calls.slice(2)).toEqual([
            ["nbook.editor.open", {address: "bots://nova/persona.md", mode: "permanent"}],
            ["nbook.files.reveal", {address: "bots://nova", expand: true}],
        ]);
        // 成功不发通知。
        expect(world.notices(createHostTextEngine({locale: "zh-CN"}))).toEqual([]);
    });

    it("命令失败：发工作台通知，标题说哪一步没成、正文是命令交回的原因，同时记诊断；名字下的失败行不动", async () => {
        const world = memoryWorld({open: {ok: false, code: "unavailable", reason: "编辑器还没准备好"}, reveal: "missing"});
        const page = show({memory: world.actions});
        const text = createHostTextEngine({locale: "zh-CN"});
        text.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
        await waitUntil("这一组", () => group() !== null);

        q<HTMLButtonElement>("[data-bot-open-persona]")!.click();
        await waitUntil("打开失败的通知", () => world.notices(text).length === 1);
        expect(world.notices(text)[0]).toEqual({tone: "warning", title: "人设没有打开", message: "编辑器还没准备好"});

        // 资源管理器没加载（命令不在）：命令表交回的原因照写。
        q<HTMLButtonElement>("[data-bot-reveal-memory]")!.click();
        await waitUntil("显示失败的通知", () => world.notices(text).length === 2);
        const revealNotice = world.notices(text)[0]!;
        expect(revealNotice.title).toBe("记忆没有在资源管理器中显示");
        expect(revealNotice.message).toBe("未登记的命令：nbook.files.reveal");
        expect(world.calls).toEqual([["nbook.editor.open", {address: "bots://lyra/persona.md", mode: "permanent"}]]);
        expect(world.diagnostics).toEqual([
            expect.stringContaining("nbook.editor.open"),
            expect.stringContaining("nbook.files.reveal"),
        ]);
        expect(errorLine()).toBe("");
        expect(page.root.dataset.state).toBe("ready");
    });

    it("命令抛错：通知带诊断原文作详情", async () => {
        const world = memoryWorld({reveal: "throw"});
        show({memory: world.actions});
        const text = createHostTextEngine({locale: "zh-CN"});
        text.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
        await waitUntil("这一组", () => group() !== null);
        q<HTMLButtonElement>("[data-bot-reveal-memory]")!.click();
        await waitUntil("显示失败的通知", () => world.notices(text).length === 1);
        const notice = world.notices(text)[0]!;
        expect(notice.title).toBe("记忆没有在资源管理器中显示");
        expect(notice.detail).toContain("树还没建好");
    });

    it("英文界面：组标题、行名与按钮写英文", async () => {
        const world = memoryWorld();
        show({memory: world.actions, locale: "en-US"});
        await waitUntil("这一组", () => group() !== null);
        expect(group()?.querySelector("h3")?.textContent?.trim()).toBe("Persona and memory");
        expect(q("[data-bot-open-persona]")?.textContent?.trim()).toBe("Open");
        expect(q("[data-bot-reveal-memory]")?.textContent?.trim()).toBe("Reveal in Explorer");
        expect(group()?.textContent).toContain("Persona");
        expect(group()?.textContent).toContain("Memory");
    });
});

/** 设置窗口交给页面包装的几样依赖：商店是两个 ref；改名记下参数。 */
function mountHost(items: readonly BotItem[], extra: {readonly remove?: (botId: string) => Promise<RemoveResult>; readonly notify?: Parameters<typeof botsPage>[1]["notify"]; readonly reports?: string[]} = {}) {
    const renames: Array<[string, string]> = [];
    const store: BotsStore = {
        items: shallowRef(items),
        listState: shallowRef<ListState>({kind: "ready"}),
        reload: () => undefined,
        ensureMain: async (botId) => ({ok: true, sessionId: `bot-${botId}`}),
        markSeen: () => undefined,
    };
    const component = botsPage(BotSettingsPage, {
        store,
        rename: async (botId, name) => {
            renames.push([botId, name]);
            return {ok: true, name};
        },
        http: {upload: async () => ({ok: true, avatar: null}), reset: async () => ({ok: true, avatar: null})},
        profileNames: async () => new Map([["nbook.bots.companion", "星璃"]]),
        approvalControl: async () => FakeControl,
        openProfile: () => undefined,
        report: (code) => void extra.reports?.push(code),
        memory: null,
        presets: async () => ({ok: true, presets: []}),
        create: async () => ({ok: false, failure: {code: "create-failed"}}),
        remove: extra.remove ?? (async () => ({ok: true})),
        notify: extra.notify ?? null,
    });
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
    const wrapper = mount(component, {
        props: {context: {reportWriteFailure: () => undefined}},
        attachTo: document.body,
        global: {provide: provideText(text.port)},
    });
    cleanup.push(() => wrapper.unmount());
    return {wrapper, renames, text};
}

describe("页面包装（page-host，输出 14–15）", () => {
    it("页面卸载时框里还有没提交的名字：按失去焦点提交，发一次改名", async () => {
        const {wrapper, renames} = mountHost([bot("lyra", "星璃")]);
        await flushPromises();
        nameInput().focus();
        nameInput().dispatchEvent(new FocusEvent("focus"));
        nameInput().value = "小璃";
        nameInput().dispatchEvent(new Event("input"));
        await nextTick();
        expect(renames).toEqual([]);

        wrapper.unmount();
        await waitUntil("卸载时发出改名", () => renames.length === 1);
        expect(renames).toEqual([["lyra", "小璃"]]);
    });

    it("没有改过名字就卸载：不发请求", async () => {
        const {wrapper, renames} = mountHost([bot("lyra", "星璃")]);
        await flushPromises();
        nameInput().focus();
        nameInput().dispatchEvent(new FocusEvent("focus"));
        wrapper.unmount();
        await flushPromises();
        expect(renames).toEqual([]);
    });

    it("头像路由给不出图（版本为 null）：不画 img，画名字的第一个字；有版本时图的地址带版本", async () => {
        mountHost([bot("lyra", "星璃", {avatar: {version: null, custom: false}}), bot("nova", "诺娃", {avatar: {version: "v7", custom: true}})]);
        await flushPromises();
        expect(q("[data-bot-avatar] img")).toBeNull();
        expect(q("[data-bot-avatar] [data-bot-avatar-image]")?.textContent?.trim()).toBe("星");
        q<HTMLElement>("[data-bot-rail-item='nova']")?.click();
        await waitUntil("换到诺娃", () => q("[data-bot-avatar] img") !== null);
        expect(q("[data-bot-avatar] img")?.getAttribute("src")).toBe("/api/nbook.bots/avatar/nova?v=v7");
    });
});

/** 一个之后由测试 resolve 的 Promise。 */
function later<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return {promise, resolve};
}

const buttonIn = (root: Element, label: string): HTMLButtonElement => [...root.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLButtonElement;
const dialog = () => q("[data-new-bot-dialog]");
const dialogName = () => q<HTMLInputElement>("[data-new-bot-name]");
const dialogStatus = () => dialog()?.querySelector("[data-dialog-status]")?.textContent?.trim() ?? "";
const confirmCreate = () => q<HTMLButtonElement>("[data-new-bot-confirm]")!;
const alert = () => q("[role='alertdialog']");
const row = (id: string) => q<HTMLElement>(`[data-bot-rail-item='${id}']`)!;
const current = () => q("[data-bot-rail-item][aria-current='page']")?.getAttribute("data-bot-rail-item") ?? null;
const removeButton = () => q<HTMLButtonElement>("[data-bot-remove]")!;
const menuItem = (label: string) => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((element) => element.textContent?.includes(label)) ?? null;
const describedBy = (element: Element): string => (element.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent?.trim() ?? "").join(" ").trim();
const three = () => [bot("lyra", "星璃"), bot("nova", "诺娃"), bot("vega", "织女")];

describe("新建（输出 26）", () => {
    it("左列底部的“新建 bot”不在左列的方向键序列里；点开对话框取一次预设：单个预设不画单选，头像与名字框成对，名字预填、全选并得到焦点", async () => {
        const page = show();
        await flushPromises();
        const create = q<HTMLButtonElement>("[data-bot-create='rail']")!;
        expect(create.textContent?.trim()).toBe("新建 bot");
        create.focus();
        const arrow = key(create, "ArrowDown");
        expect(arrow.defaultPrevented).toBe(false);
        expect(current()).toBe("lyra");

        create.click();
        await waitUntil("名字框", () => dialogName() !== null);
        expect(page.calls.presets).toBe(1);
        expect(dialog()?.querySelector("[role='radio']")).toBeNull();
        expect(dialog()?.querySelector("[data-bot-avatar-image] img")?.getAttribute("src")).toBe("/api/nbook.bots/preset-avatar/nbook.bots.lyra");
        const input = dialogName()!;
        expect(input.value).toBe("星璃");
        await waitUntil("名字框得到焦点", () => document.activeElement === input);
        expect([input.selectionStart, input.selectionEnd]).toEqual([0, 2]);
    });

    it("建成后关对话框；回执先于推送到时等列表里出现新 bot，再选中它、焦点到它那一行", async () => {
        const page = show();
        await flushPromises();
        q<HTMLButtonElement>("[data-bot-create='rail']")!.click();
        await waitUntil("名字框", () => dialogName() !== null);
        confirmCreate().click();
        await waitUntil("对话框关上", () => dialog() === null);
        expect(page.calls.creates).toEqual([["nbook.bots.lyra", "星璃"]]);
        await flushPromises();
        expect(current()).toBe("lyra");

        page.items.value = [...page.items.value, bot("lyra-2", "星璃")];
        await waitUntil("选中新 bot", () => current() === "lyra-2");
        await waitUntil("焦点到新的那一行", () => document.activeElement === row("lyra-2"));
        expect(nameInput().value).toBe("星璃");
    });

    it("名字不合规则：不发请求，原因写在状态行、焦点回到名字框、对话框不关；create 的别的失败按码写原因；改了名字状态行清掉", async () => {
        const page = show({create: async () => ({ok: false, failure: {code: "create-failed"}})});
        await flushPromises();
        q<HTMLButtonElement>("[data-bot-create='rail']")!.click();
        await waitUntil("名字框", () => dialogName() !== null);
        const input = dialogName()!;
        input.value = "   ";
        input.dispatchEvent(new Event("input"));
        confirmCreate().click();
        await waitUntil("状态行", () => dialogStatus() === "名字不能是空的");
        expect(page.calls.creates).toEqual([]);
        await waitUntil("焦点回到名字框", () => document.activeElement === input);

        input.value = "小璃";
        input.dispatchEvent(new Event("input"));
        await nextTick();
        expect(dialogStatus()).toBe("");
        key(input, "Enter");
        await waitUntil("别的失败", () => dialogStatus() === "bot 的文件没有建成");
        expect(page.calls.creates).toEqual([["nbook.bots.lyra", "小璃"]]);
        expect(dialog()).not.toBeNull();
    });

    it("等回执时“新建”转圈、不再发", async () => {
        const answer = later<CreateResult>();
        const page = show({create: () => answer.promise});
        await flushPromises();
        q<HTMLButtonElement>("[data-bot-create='rail']")!.click();
        await waitUntil("名字框", () => dialogName() !== null);
        confirmCreate().click();
        await waitUntil("转圈", () => confirmCreate().getAttribute("aria-busy") === "true");
        confirmCreate().click();
        key(dialogName()!, "Enter");
        await flushPromises();
        expect(page.calls.creates).toHaveLength(1);
        answer.resolve({ok: false, failure: {code: "storage-failed"}});
        await waitUntil("失败原因", () => dialogStatus() === "写入失败，稍后再试");
    });

    it("取的过程中写“正在读取预设…”、“新建”停用并说得出原因；取失败写原因与重试；没有可用的预设时停用并写原因", async () => {
        let answer = later<PresetsResult>();
        const page = show({presets: () => answer.promise});
        await flushPromises();
        q<HTMLButtonElement>("[data-bot-create='rail']")!.click();
        await waitUntil("对话框", () => dialog() !== null);
        expect(dialog()?.textContent).toContain("正在读取预设…");
        expect(confirmCreate().disabled).toBe(true);
        expect(describedBy(confirmCreate())).toBe("正在读取预设…");

        answer.resolve({ok: false, code: "timeout"});
        await waitUntil("失败", () => dialog()?.textContent?.includes("读不到预设：连不上服务") === true);
        expect(describedBy(confirmCreate())).toBe("读不到预设：连不上服务");
        answer = later<PresetsResult>();
        q<HTMLButtonElement>("[data-new-bot-retry]")!.click();
        await waitUntil("重取", () => page.calls.presets === 2);
        answer.resolve({ok: true, presets: []});
        await waitUntil("没有预设", () => dialog()?.textContent?.includes("没有可用的预设") === true);
        expect(confirmCreate().disabled).toBe(true);
        expect(describedBy(confirmCreate())).toBe("没有可用的预设");
    });

    it("多个预设：每个一个单选项，有同名的另写来源插件；换预设时没改过的名字跟着换并全选，改过之后不覆盖", async () => {
        show({presets: async () => ({ok: true, presets: [
            {id: "nbook.bots.lyra", name: "星璃", plugin: "nbook.bots"},
            {id: "acme.bots.lyra", name: "星璃", plugin: "acme.bots"},
            {id: "acme.bots.vega", name: "织女", plugin: "acme.bots"},
        ]})});
        await flushPromises();
        q<HTMLButtonElement>("[data-bot-create='rail']")!.click();
        await waitUntil("单选", () => dialog()?.querySelectorAll("[role='radio']").length === 3);
        const radios = [...dialog()!.querySelectorAll<HTMLElement>("[role='radio']")];
        expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
        const options = [...dialog()!.querySelectorAll("[data-new-bot-presets] label")].map((label) => label.textContent?.trim());
        expect(options).toEqual(["星璃来自 nbook.bots", "星璃来自 acme.bots", "织女"]);

        radios[2]!.click();
        await waitUntil("名字换成织女", () => dialogName()?.value === "织女");
        expect(dialog()?.querySelector("[data-bot-avatar-image] img")?.getAttribute("src")).toBe("/api/nbook.bots/preset-avatar/acme.bots.vega");
        await nextTick();
        expect([dialogName()!.selectionStart, dialogName()!.selectionEnd]).toEqual([0, 2]);

        dialogName()!.value = "小织";
        dialogName()!.dispatchEvent(new Event("input"));
        radios[0]!.click();
        await waitUntil("选中第一个", () => radios[0]!.getAttribute("aria-checked") === "true");
        expect(dialogName()!.value).toBe("小织");
    });

    it("一个 bot 都没有：“还没有 bot”下面有主按钮“新建 bot”，打开对话框", async () => {
        show({items: []});
        await flushPromises();
        const create = q<HTMLButtonElement>("[data-bot-create='empty']")!;
        expect(create.textContent?.trim()).toBe("新建 bot");
        create.click();
        await waitUntil("对话框", () => dialog() !== null);
    });

    it("窄布局下拉旁的按钮写短文案“新建”，可访问名称仍是“新建 bot”", async () => {
        show();
        await flushPromises();
        const create = q<HTMLButtonElement>("[data-bot-create='picker']")!;
        expect(create.textContent?.trim()).toBe("新建");
        expect(create.getAttribute("aria-label")).toBe("新建 bot");
    });
});

describe("删除（输出 26）", () => {
    it("详情头的删除按钮：确认框写要删的名字与说明；确认后进行中按钮标忙、点了不再开确认框、详情不能编辑；回执与列表跟上后选中第一个、焦点到它", async () => {
        const answer = later<RemoveResult>();
        const page = show({items: three(), remove: () => answer.promise});
        await flushPromises();
        expect(removeButton().getAttribute("aria-label")).toBe("删除");
        removeButton().click();
        await waitUntil("确认框", () => alert() !== null);
        expect(alert()!.textContent).toContain("删除“星璃”？");
        expect(alert()!.textContent).toContain("对话与记忆会从 NeuroBook 中移除，无法在应用内恢复。如果正在回复或等你处理，会先停下。");
        buttonIn(alert()!, "删除").click();
        await waitUntil("确认框关上", () => alert() === null);
        expect(page.calls.removes).toEqual(["lyra"]);

        expect(removeButton().getAttribute("aria-busy")).toBe("true");
        expect(removeButton().getAttribute("aria-disabled")).toBe("true");
        expect(nameInput().readOnly).toBe(true);
        expect(q("[data-bot-groups]")!.hasAttribute("inert")).toBe(true);
        expect(q("[data-bot-avatar]")!.getAttribute("aria-disabled")).toBe("true");
        removeButton().click();
        await flushPromises();
        expect(alert()).toBeNull();

        answer.resolve({ok: true});
        await flushPromises();
        expect(current()).toBe("lyra");
        page.items.value = page.items.value.filter((item) => item.id !== "lyra");
        await waitUntil("选中第一个", () => current() === "nova");
        await waitUntil("焦点到它", () => document.activeElement === row("nova"));
        expect(removeButton().getAttribute("aria-busy")).toBeNull();
        expect(q("[data-bot-groups]")!.hasAttribute("inert")).toBe(false);
    });

    it("左列右键删别的行：菜单只有“删除 bot…”，确认框写被右键的那一行；删完选中不变，焦点到下一行", async () => {
        const page = show({items: three()});
        await flushPromises();
        row("nova").dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 40, clientY: 80}));
        await waitUntil("菜单", () => menuItem("删除 bot…") !== null);
        expect(document.body.querySelectorAll("[role='menuitem']")).toHaveLength(1);
        menuItem("删除 bot…")!.click();
        await waitUntil("确认框", () => alert() !== null);
        expect(alert()!.textContent).toContain("删除“诺娃”？");
        buttonIn(alert()!, "删除").click();
        await waitUntil("发出删除", () => page.calls.removes.length === 1);
        expect(page.calls.removes).toEqual(["nova"]);
        page.items.value = page.items.value.filter((item) => item.id !== "nova");
        await waitUntil("焦点到下一行", () => document.activeElement === row("vega"));
        expect(current()).toBe("lyra");
    });

    it("Shift+F10 在行上开菜单；Esc 关菜单时焦点回到那一行；取消确认框时焦点也回到那一行", async () => {
        show({items: three()});
        await flushPromises();
        row("vega").focus();
        key(row("vega"), "F10", {shiftKey: true});
        await waitUntil("菜单", () => menuItem("删除 bot…") !== null);
        key(document.activeElement ?? document.body, "Escape");
        await waitUntil("焦点回到那一行", () => document.activeElement === row("vega"));

        key(row("vega"), "ContextMenu");
        await waitUntil("菜单", () => menuItem("删除 bot…") !== null);
        menuItem("删除 bot…")!.click();
        await waitUntil("确认框", () => alert() !== null);
        buttonIn(alert()!, "取消").click();
        await waitUntil("确认框关上", () => alert() === null);
        await waitUntil("焦点回到那一行", () => document.activeElement === row("vega"));
        expect(current()).toBe("lyra");
    });

    it("在菜单项上按 Tab 关菜单时焦点回到那一行，不开确认框", async () => {
        const page = show({items: three()});
        await flushPromises();
        row("vega").focus();
        key(row("vega"), "F10", {shiftKey: true});
        await waitUntil("焦点进了菜单", () => document.activeElement === menuItem("删除 bot…"));
        key(document.activeElement!, "Tab");
        await waitUntil("菜单关上", () => menuItem("删除 bot…") === null);
        await waitUntil("焦点回到那一行", () => document.activeElement === row("vega"));
        expect(alert()).toBeNull();
        expect(page.calls.removes).toEqual([]);
    });

    it("删除按钮的悬停提示：平时写“删除”，只剩一个时写“至少保留一个 bot”", async () => {
        // 提示的浮层里另有一份给读屏的 role=tooltip，只读它，免得把看得见的那份一起算进来。
        const tip = () => q(".nb-ui-tooltip-surface [role='tooltip']")?.textContent?.trim() ?? null;
        const page = show({items: three()});
        await flushPromises();
        removeButton().focus();
        await waitUntil("提示出来", () => tip() !== null);
        expect(tip()).toBe("删除");
        removeButton().blur();
        await waitUntil("提示收起", () => tip() === null);

        page.items.value = [bot("lyra", "星璃")];
        await flushPromises();
        removeButton().focus();
        await waitUntil("提示出来", () => tip() !== null);
        expect(tip()).toBe("至少保留一个 bot");
    });

    it("只剩一个 bot：删除按钮聚焦得到、点了不开确认框，提示与说明写“至少保留一个 bot”；右键菜单项停用并提示同一句", async () => {
        const page = show({items: [bot("lyra", "星璃")]});
        await flushPromises();
        const button = removeButton();
        expect(button.disabled).toBe(false);
        expect(button.getAttribute("aria-disabled")).toBe("true");
        expect(describedBy(button)).toBe("至少保留一个 bot");
        button.focus();
        expect(document.activeElement).toBe(button);
        button.click();
        await flushPromises();
        expect(alert()).toBeNull();

        row("lyra").dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 40, clientY: 80}));
        await waitUntil("菜单", () => menuItem("删除 bot…") !== null);
        const entry = menuItem("删除 bot…")!;
        expect(entry.hasAttribute("disabled")).toBe(true);
        expect(entry.getAttribute("title")).toBe("至少保留一个 bot");
        expect(page.calls.removes).toEqual([]);
    });

    it("删选中的 bot 失败：名字下面一行写“删除失败：<原因>”，焦点回到删除按钮，不发通知", async () => {
        const page = show({items: three(), remove: async () => ({ok: false, failure: {code: "remove-failed", step: "abort"}})});
        await flushPromises();
        removeButton().click();
        await waitUntil("确认框", () => alert() !== null);
        buttonIn(alert()!, "删除").click();
        await waitUntil("失败原因", () => errorLine() === "删除失败：停不下正在进行的这一轮");
        await waitUntil("焦点回到删除按钮", () => document.activeElement === removeButton());
        expect(page.calls.notices).toEqual([]);
        expect(removeButton().getAttribute("aria-busy")).toBeNull();
    });

    it("右键删别的行失败：发通知，选中的 bot 的失败行不写", async () => {
        const page = show({items: three(), remove: async () => ({ok: false, failure: {code: "storage-failed"}})});
        await flushPromises();
        row("nova").dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 40, clientY: 80}));
        await waitUntil("菜单", () => menuItem("删除 bot…") !== null);
        menuItem("删除 bot…")!.click();
        await waitUntil("确认框", () => alert() !== null);
        buttonIn(alert()!, "删除").click();
        await waitUntil("通知", () => page.calls.notices.length === 1);
        expect(page.calls.notices).toEqual([["nova", {action: "remove", reason: {code: "storage-failed"}}]]);
        expect(errorLine()).toBe("");
        expect(current()).toBe("lyra");
    });

    it("英文界面：按钮、确认框与只剩一个的提示写英文", async () => {
        show({items: three(), locale: "en-US"});
        await flushPromises();
        expect(q("[data-bot-create='rail']")?.textContent?.trim()).toBe("New bot");
        expect(removeButton().getAttribute("aria-label")).toBe("Delete");
        removeButton().click();
        await waitUntil("确认框", () => alert() !== null);
        expect(alert()!.textContent).toContain("Delete \"星璃\"?");
        expect(alert()!.textContent).toContain("If it's replying or waiting for you, that turn will stop first.");
    });
});

describe("页面包装：删别的行失败的通知（page-host，输出 26）", () => {
    it("书房窗口（没有人设与记忆一组）里同样发工作台通知：标题是 bot 的名字，正文是“删除失败：<原因>”", async () => {
        const text = createHostTextEngine({locale: "zh-CN", strict: true});
        text.register("nbook.bots", botsCatalogs.catalogs, botsCatalogs.source);
        const notifications = createNotifications(() => undefined, text.port);
        cleanup.push(() => notifications.dispose());
        mountHost(three(), {remove: async () => ({ok: false, failure: {code: "remove-failed", step: "mark"}}), notify: (input) => void notifications.notify(input)});
        await flushPromises();
        row("vega").dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 40, clientY: 80}));
        await waitUntil("菜单", () => menuItem("删除 bot…") !== null);
        menuItem("删除 bot…")!.click();
        await waitUntil("确认框", () => alert() !== null);
        buttonIn(alert()!, "删除").click();
        await waitUntil("通知", () => notifications.center.entries.value.length === 1);
        const entry = notifications.center.entries.value[0]!;
        expect({tone: entry.tone, title: entry.title === undefined ? undefined : text.port.t(entry.title), message: text.port.t(entry.message)})
            .toEqual({tone: "warning", title: "织女", message: "删除失败：写入失败，稍后再试"});
    });

    it("这个窗口取不到通知服务：只写一条诊断", async () => {
        const reports: string[] = [];
        mountHost(three(), {remove: async () => ({ok: false, failure: {code: "storage-failed"}}), reports});
        await flushPromises();
        row("vega").dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: 40, clientY: 80}));
        await waitUntil("菜单", () => menuItem("删除 bot…") !== null);
        menuItem("删除 bot…")!.click();
        await waitUntil("确认框", () => alert() !== null);
        buttonIn(alert()!, "删除").click();
        await waitUntil("诊断", () => reports.length === 1);
        expect(reports).toEqual(["remove-notify-unavailable"]);
    });
});
