/**
 * OnboardingWizard（同名 .md）：五步各自的内容、按钮与事件，Esc 当作跳过、点遮罩不关；前进按钮的文字随步与登录、连 AI 的状态变；
 * 换步后焦点仍在前进按钮；卡片组的键盘（外框尺寸全程不变要真实布局才量得出，在 e2e）；连接 AI 的三种状态与纯手搓的收起态；
 * 收尾步的桌面几行与遥测插槽。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {h} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import AccountPanel from "nbook/plugins/account/web/components/AccountPanel.vue";
import type {AccountView} from "nbook/plugins/account/shared/contracts";
import {accountCatalogs} from "nbook/plugins/account/web/text";

import type {ConnectView} from "../connect-ai";
import {ONBOARDING_STEPS} from "../onboarding";
import {onboardingCatalogs} from "../text";
import OnboardingWizard from "./OnboardingWizard.vue";

const global = {provide: provideText(testTextPort("zh-CN", {"nbook.onboarding": onboardingCatalogs, "nbook.account": accountCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

type Props = InstanceType<typeof OnboardingWizard>["$props"];
type View = Props["view"];

const CHOOSE: ConnectView = {mode: "choose", provider: null, secret: "", name: "", address: "", phase: "idle", failure: null, connected: null};
const FORM: ConnectView = {...CHOOSE, mode: "form", provider: "deepseek"};

const VIEW: View = {
    open: true,
    step: 1,
    steps: ONBOARDING_STEPS,
    themes: [
        {id: "nbook", name: "NeuroBook", thumbnails: {light: "nbook-light.webp", dark: "nbook-dark.webp"}},
        {id: "macos", name: "macOS", thumbnails: {light: "macos-light.webp", dark: "macos-dark.webp"}},
        {id: "acme.paper", name: "Paper", thumbnails: null},
    ],
    theme: "nbook",
    appearance: "system",
    dark: false,
    locales: [{value: "zh-CN", label: "简体中文"}, {value: "en-US", label: "English"}],
    locale: "zh-CN",
    defaultMode: "scene",
    aiAssist: "light",
    aiRevealed: false,
    ai: CHOOSE,
    aiConnected: false,
    account: {available: true, phase: "signed-out", name: null},
    desktop: null,
    hasTelemetry: false,
    busy: false,
};

const SIGNED_OUT: AccountView = {status: {phase: "signed-out", configured: true, skipped: false, account: null, expiresAt: null, lastError: null, quota: null}, unavailable: false, starting: false, loginUrl: null, blocked: false, startError: null};

function open(patch: Partial<View> = {}, props: Partial<Omit<Props, "view">> = {}, slots: Record<string, () => unknown> = {}) {
    const wrapper = mount(OnboardingWizard, {global, props: {view: {...VIEW, ...patch}, error: null, accountSlot: true, ...props}, slots, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

const query = <T extends Element = HTMLElement>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const all = (selector: string): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>(selector)];
const textOf = (selector: string): string => (document.body.querySelector(selector)?.textContent ?? "").replace(/\s+/g, "");
const key = (target: Element, name: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true}));
};

describe("OnboardingWizard", () => {
    it("第一步：焦点在“下一步”，它发 next、左边“跳过引导”发 skip；进度读作第 1 步，共 5 步", async () => {
        const wrapper = open();
        await flushPromises();
        expect(document.activeElement).toBe(query("[data-first-run-primary]"));
        expect(query("[data-first-run-wizard]").getAttribute("data-step")).toBe("1");
        expect(query("[data-first-run-wizard]").getAttribute("data-step-key")).toBe("appearance");
        expect(textOf("[data-first-run-progress]")).toBe("第1步，共5步：外观与语言");
        expect(textOf("[data-first-run-secondary]")).toBe("跳过引导");
        expect(textOf("[data-first-run-primary]")).toBe("下一步");
        query("[data-first-run-primary]").click();
        query("[data-first-run-secondary]").click();
        expect(wrapper.emitted("next")).toHaveLength(1);
        expect(wrapper.emitted("skip")).toHaveLength(1);
    });

    it("中间几步左按钮是“上一步”发 back；Esc 发 postpone（先收起，不算跳过），点遮罩不关", async () => {
        const wrapper = open({step: 3});
        await flushPromises();
        expect(textOf("[data-first-run-secondary]")).toBe("上一步");
        query("[data-first-run-secondary]").click();
        expect(wrapper.emitted("back")).toHaveLength(1);
        expect(wrapper.emitted("skip")).toBeUndefined();
        key(query("[data-first-run-wizard]"), "Escape");
        await flushPromises();
        expect(wrapper.emitted("postpone")).toHaveLength(1);
        const overlay = document.body.querySelector("[data-overlay], .nb-ui-overlay");
        overlay?.dispatchEvent(new MouseEvent("mousedown", {bubbles: true}));
        overlay?.dispatchEvent(new MouseEvent("mouseup", {bubbles: true}));
        overlay?.dispatchEvent(new MouseEvent("click", {bubbles: true}));
        await flushPromises();
        expect(wrapper.emitted("postpone")).toHaveLength(1);
        expect(wrapper.emitted("skip")).toBeUndefined();
    });

    it("前进按钮的文字：登录一步没登录是“跳过此步”、登录了是“下一步”；连 AI 一步没连好是“先跳过，以后在设置里配”、连好了是“已连好，继续”；最后一步“开始写作”发 finish", async () => {
        const out = open({step: 2});
        await flushPromises();
        expect(textOf("[data-first-run-primary]")).toBe("跳过此步");
        out.unmount();
        const signedIn = open({step: 2, account: {available: true, phase: "signed-in", name: "林夕"}});
        await flushPromises();
        expect(textOf("[data-first-run-primary]")).toBe("下一步");
        signedIn.unmount();

        const ai = open({step: 4});
        await flushPromises();
        expect(textOf("[data-first-run-primary]")).toBe("先跳过，以后在设置里配");
        ai.unmount();
        const connected = open({step: 4, aiConnected: true});
        await flushPromises();
        expect(textOf("[data-first-run-primary]")).toBe("已连好，继续");
        connected.unmount();

        const last = open({step: 5});
        await flushPromises();
        expect(textOf("[data-first-run-primary]")).toBe("开始写作");
        query("[data-first-run-primary]").click();
        expect(last.emitted("finish")).toHaveLength(1);
        expect(last.emitted("next")).toBeUndefined();
    });

    it("宿主写入中：前进按钮是加载态、左按钮停用；结束时焦点回到前进按钮", async () => {
        const wrapper = open({step: 5});
        await flushPromises();
        const primary = query<HTMLButtonElement>("[data-first-run-primary]");
        primary.focus();
        await wrapper.setProps({view: {...VIEW, step: 5, busy: true}});
        await flushPromises();
        expect(query<HTMLButtonElement>("[data-first-run-primary]").disabled).toBe(true);
        expect(query<HTMLButtonElement>("[data-first-run-secondary]").disabled).toBe(true);
        await wrapper.setProps({view: {...VIEW, step: 5, busy: false}});
        await flushPromises();
        expect(document.activeElement).toBe(query("[data-first-run-primary]"));
    });

    it("状态行常驻：没有错误时也在，有错误时显示 error；连 AI 失败的原因显示在状态行里", async () => {
        const wrapper = open({step: 2});
        await flushPromises();
        expect(query("[data-onboarding-status]").textContent?.trim()).toBe("");
        await wrapper.setProps({error: "主题没有保存，回到了原来的值。"});
        expect(textOf("[data-onboarding-status]")).toBe("主题没有保存，回到了原来的值。");
        await wrapper.setProps({view: {...VIEW, step: 4, ai: {...FORM, phase: "failed", failure: "auth"}}, error: null});
        expect(textOf("[data-onboarding-status]")).toContain("密钥不对");
    });
});

describe("第一步：外观与语言", () => {
    /** 六个主题：前四个是主推，后两个收在“更多主题”里。 */
    const SIX: View["themes"] = ["nbook", "xiang", "study", "macos", "moon-gray", "acme.paper"].map((id) => ({id, name: id, thumbnails: id === "acme.paper" ? null : {light: `${id}-light.webp`, dark: `${id}-dark.webp`}}));
    const cards = (): Array<string | null> => all("[data-theme-card]").map((item) => item.getAttribute("data-theme-card"));

    it("主题卡片是单选组，点选发 change；方向键移动并选中下一张，Tab 只停在选中的那张", async () => {
        const wrapper = open();
        await flushPromises();
        const themes = all("[data-theme-card]");
        expect(themes.map((item) => item.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
        expect(themes.map((item) => item.tabIndex)).toEqual([0, -1, -1]);
        themes[1]!.click();
        expect(wrapper.emitted("change")?.[0]).toEqual([{key: "theme", value: "macos"}]);
        key(themes[0]!, "ArrowRight");
        expect(wrapper.emitted("change")?.[1]).toEqual([{key: "theme", value: "macos"}]);
        await flushPromises();
        expect(document.activeElement).toBe(themes[1]);
        // 不多于四个主题时没有“更多主题”。
        expect(document.body.querySelector("[data-more-themes]")).toBeNull();
    });

    it("主推四张之外收在“更多主题”里：收起时方向键只在画出来的几张里转；展开后连成一圈，插件的主题没有预览图也在", async () => {
        const wrapper = open({themes: SIX, theme: "macos"});
        await flushPromises();
        expect(cards()).toEqual(["nbook", "xiang", "study", "macos"]);
        const more = query("[data-more-themes]");
        expect(more.getAttribute("aria-expanded")).toBe("false");
        expect(textOf("[data-more-themes]")).toBe("更多主题");
        key(query("[data-theme-card='macos']"), "ArrowRight");
        expect(wrapper.emitted("change")?.at(-1)).toEqual([{key: "theme", value: "nbook"}]);

        more.click();
        await flushPromises();
        expect(more.getAttribute("aria-expanded")).toBe("true");
        expect(document.getElementById(more.getAttribute("aria-controls") ?? "")?.querySelector("[data-theme-card='moon-gray']")).not.toBeNull();
        expect(cards()).toEqual(SIX.map((item) => item.id));
        expect(query("[data-theme-card='acme.paper']").querySelector("img")).toBeNull();
        key(query("[data-theme-card='macos']"), "ArrowRight");
        expect(wrapper.emitted("change")?.at(-1)).toEqual([{key: "theme", value: "moon-gray"}]);
        await flushPromises();
        expect(document.activeElement).toBe(query("[data-theme-card='moon-gray']"));
        key(query("[data-theme-card='macos']"), "End");
        expect(wrapper.emitted("change")?.at(-1)).toEqual([{key: "theme", value: "acme.paper"}]);
    });

    it("选中的在“更多主题”里时直接展开、不给收起；改选主推的一张后仍开着，可以收起", async () => {
        const wrapper = open({themes: SIX, theme: "moon-gray"});
        await flushPromises();
        expect(query("[data-theme-card='moon-gray']").getAttribute("aria-checked")).toBe("true");
        expect(query("[data-theme-card='moon-gray']").tabIndex).toBe(0);
        expect(getComputedStyle(query("[data-more-themes]")).visibility).toBe("hidden");
        await wrapper.setProps({view: {...VIEW, themes: SIX, theme: "nbook"}});
        await flushPromises();
        expect(cards()).toHaveLength(6);
        expect(getComputedStyle(query("[data-more-themes]")).visibility).not.toBe("hidden");
        query("[data-more-themes]").click();
        await flushPromises();
        expect(query("[data-more-themes]").getAttribute("aria-expanded")).toBe("false");
    });

    it("明暗与语言是两个分段控件，当前值选中，点选发 change", async () => {
        const wrapper = open();
        await flushPromises();
        const segment = (group: string, value: string): HTMLElement => query(`[data-first-run-${group}] [data-value='${value}']`);
        expect(all("[data-first-run-scheme] [role=radio]").map((item) => item.textContent?.trim())).toEqual(["亮色", "暗色", "跟随系统"]);
        expect(segment("scheme", "system").getAttribute("aria-checked")).toBe("true");
        segment("scheme", "dark").click();
        expect(wrapper.emitted("change")?.at(-1)).toEqual([{key: "appearance", value: "dark"}]);
        segment("locale", "en-US").click();
        expect(wrapper.emitted("change")?.at(-1)).toEqual([{key: "locale", value: "en-US"}]);
    });

    it("主题卡片的预览随明暗换：暗色那张只在暗色时露出", async () => {
        const wrapper = open({themes: SIX.slice(0, 4)});
        await flushPromises();
        const opacity = (): string[] => all("[data-theme-preview='dark']").map((image) => getComputedStyle(image).opacity);
        expect(all("[data-theme-card='xiang'] img").map((image) => image.getAttribute("src"))).toEqual(["xiang-light.webp", "xiang-dark.webp"]);
        expect(opacity()).toEqual(["0", "0", "0", "0"]);
        await wrapper.setProps({view: {...VIEW, themes: SIX.slice(0, 4), appearance: "dark", dark: true}});
        expect(opacity()).toEqual(["1", "1", "1", "1"]);
    });
});

describe("第二步：登录", () => {
    it("面板在 account 插槽里；没有账号插件时是“这个版本没有开放账号登录”", async () => {
        const slotted = open({step: 2}, {}, {account: () => h(AccountPanel, {view: SIGNED_OUT, variant: "step"})});
        await flushPromises();
        expect(document.body.querySelector("[data-account-phase='signed-out']")).not.toBeNull();
        slotted.unmount();
        open({step: 2, account: {available: false, phase: null, name: null}}, {accountSlot: false});
        await flushPromises();
        expect(textOf("[data-onboarding-account]")).toBe("这个版本没有开放账号登录，可以直接跳过。");
    });
});

describe("第三步：工作台与 AI 协作", () => {
    it("两组单选，点选发 change；AI 辅助程度的说明随选项换", async () => {
        const wrapper = open({step: 3});
        await flushPromises();
        expect(query("[data-default-mode='scene']").getAttribute("aria-checked")).toBe("true");
        expect(textOf("[data-ai-assist-note]")).toContain("轻量协作");
        query("[data-default-mode='ide']").click();
        query("[data-ai-assist='manual']").click();
        expect(wrapper.emitted("change")?.map((item) => item[0])).toEqual([{key: "defaultMode", value: "ide"}, {key: "aiAssist", value: "manual"}]);
        await wrapper.setProps({view: {...VIEW, step: 3, aiAssist: "manual"}});
        expect(textOf("[data-ai-assist-note]")).toContain("纯手搓");
    });
});

describe("第四步：连接 AI", () => {
    it("三张卡片：只有“填写我自己的 AI 密钥”可点，其余两张是状态说明；“什么是 AI 密钥？”打开说明，说明里没有技术词", async () => {
        const wrapper = open({step: 4});
        await flushPromises();
        expect(all("[data-ai-card]").map((card) => card.tagName)).toEqual(["DIV", "BUTTON", "DIV"]);
        expect(textOf("[data-ai-card='free']")).toContain("即将开放");
        expect(textOf("[data-ai-card='local']")).toContain("敬请期待");
        query("[data-ai-card='key']").click();
        expect(wrapper.emitted("ai-enter")).toHaveLength(1);
        query("[data-ai-what-is-key]").click();
        await flushPromises();
        expect(document.body.textContent).toContain("3 分钟拿到你的第一个 AI 密钥");
        expect(document.body.textContent).not.toMatch(/stdio|MCP|兼容中转站|协议/u);
    });

    it("六格：点选发 ai-choose、方向键移动；本机 Ollama 没有密钥框、自定义有名称与地址；输入发 ai-set；测试连接发 ai-connect", async () => {
        const wrapper = open({step: 4, ai: FORM});
        await flushPromises();
        const tiles = all("[data-ai-provider]");
        expect(tiles.map((tile) => tile.getAttribute("data-ai-provider"))).toEqual(["deepseek", "openai", "anthropic", "google", "ollama", "custom"]);
        expect(tiles.map((tile) => tile.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
        expect(document.body.querySelector("[data-ai-secret]")).not.toBeNull();
        tiles[1]!.click();
        expect(wrapper.emitted("ai-choose")?.[0]).toEqual(["openai"]);
        key(query("[role=radiogroup]"), "ArrowRight");
        expect(wrapper.emitted("ai-choose")?.[1]).toEqual(["openai"]);

        const secret = query<HTMLInputElement>("[data-ai-secret] input, input[data-ai-secret]");
        secret.value = "sk-x";
        secret.dispatchEvent(new Event("input", {bubbles: true}));
        expect(wrapper.emitted("ai-set")?.at(-1)).toEqual(["secret", "sk-x"]);
        query("[data-ai-test]").click();
        expect(wrapper.emitted("ai-connect")).toHaveLength(1);

        await wrapper.setProps({view: {...VIEW, step: 4, ai: {...FORM, provider: "ollama", address: "http://localhost:11434/v1"}}});
        expect(document.body.querySelector("[data-ai-secret]")).toBeNull();
        expect(document.body.querySelector("[data-ai-address]")).not.toBeNull();
        await wrapper.setProps({view: {...VIEW, step: 4, ai: {...FORM, provider: "custom"}}});
        expect(document.body.querySelector("[data-ai-name]")).not.toBeNull();
        expect(document.body.querySelector("[data-ai-address]")).not.toBeNull();
        expect(document.body.querySelector("[data-ai-secret]")).not.toBeNull();
    });

    it("连通后显示毫秒数与“已设为默认写作帮手”；没换默认时给“设为默认写作帮手”按钮", async () => {
        const connected: ConnectView = {...FORM, phase: "connected", connected: {ms: 612, providerName: "DeepSeek", reference: "p/m", bound: true, keptMain: false}};
        const wrapper = open({step: 4, ai: connected, aiConnected: true});
        await flushPromises();
        expect(textOf("[data-ai-result]")).toContain("已连通（612毫秒）");
        expect(textOf("[data-ai-result]")).toContain("DeepSeek已设为默认写作帮手");
        expect(document.body.querySelector("[data-ai-bind-main]")).toBeNull();
        await wrapper.setProps({view: {...VIEW, step: 4, aiConnected: true, ai: {...connected, connected: {...connected.connected!, bound: false, keptMain: true}}}});
        expect(textOf("[data-ai-result]")).toContain("原来的默认写作帮手没有换");
        query("[data-ai-bind-main]").click();
        expect(wrapper.emitted("ai-bind-main")).toHaveLength(1);
    });

    it("纯手搓时先收起，只有笔徽与“看看 AI 连接方式”；按了发 reveal-ai，展开后回到三张卡片", async () => {
        const wrapper = open({step: 4, aiAssist: "manual"});
        await flushPromises();
        expect(document.body.querySelector("[data-ai-manual]")).not.toBeNull();
        expect(document.body.querySelector("[data-ai-card]")).toBeNull();
        query("[data-ai-reveal]").click();
        expect(wrapper.emitted("reveal-ai")).toHaveLength(1);
        await wrapper.setProps({view: {...VIEW, step: 4, aiAssist: "manual", aiRevealed: true}});
        expect(document.body.querySelector("[data-ai-manual]")).toBeNull();
        expect(all("[data-ai-card]")).toHaveLength(3);
    });

    it("连不上模型服务（ai 为 null）：一句说明，不报错", async () => {
        open({step: 4, ai: null});
        await flushPromises();
        expect(document.body.querySelector("[data-ai-unavailable]")).not.toBeNull();
    });
});

describe("最后一步", () => {
    it("浏览器里只有概况：账号、AI、工作台三行，没有桌面几行与目录", async () => {
        open({step: 5, aiConnected: true, account: {available: true, phase: "signed-in", name: "林夕"}, defaultMode: "ide"});
        await flushPromises();
        expect(textOf("[data-summary='account']")).toContain("已登录林夕");
        expect(textOf("[data-summary='ai']")).toContain("已设好默认写作帮手");
        expect(textOf("[data-summary='mode']")).toContain("IDE模式");
        expect(document.body.querySelector("[data-desktop-option]")).toBeNull();
        expect(document.body.querySelector("[data-place]")).toBeNull();
    });

    it("桌面里：几行按 shownOptions，开关发 change，“打开”发 open-place；作品目录没建时有中性提示；遥测插槽放在最后", async () => {
        const desktop = {options: {desktopShortcut: true, terminalCommand: true, openAtLogin: false, tray: false}, shownOptions: ["desktopShortcut", "tray"] as Array<"desktopShortcut" | "tray">, places: {stateRoot: "/state", library: "/lib"}, libraryMissing: true, message: null};
        const wrapper = open({step: 5, desktop, hasTelemetry: true}, {}, {telemetry: () => h("div", {"data-telemetry-slot": ""}, "发送哪些数据")});
        await flushPromises();
        expect(all("[data-desktop-option]").map((row) => row.getAttribute("data-desktop-option"))).toEqual(["desktopShortcut", "tray"]);
        query("[data-desktop-option='tray'] [role='switch']").click();
        expect(wrapper.emitted("change")?.at(-1)).toEqual([{key: "tray", value: true}]);
        query("[data-place='library'] button").click();
        expect(wrapper.emitted("open-place")?.at(-1)).toEqual(["library"]);
        expect(document.body.querySelector("[data-library-missing]")).not.toBeNull();
        expect(textOf("[data-finish-telemetry]")).toBe("发送哪些数据");
    });
});
