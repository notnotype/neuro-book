/** WorkbenchStatusBar（同名 .md）：项目名、问题提示的优先与可读原因、重试与放弃、面板按钮的文字与落点、界面语言、通知铃铛。 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText} from "nbook/shared/testing/text-port";

import {workbenchTestText} from "../../testing/text";

import WorkbenchStatusBar from "./WorkbenchStatusBar.vue";

describe("WorkbenchStatusBar", () => {
    const mounted: Array<{unmount(): void}> = [];
    afterEach(() => {
        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = "";
    });
    it("铃铛一直在：没有没看过的时名称“通知”、不带点；有时带点、名称写条数；点了发 open-notifications（notifications.md 输出 17）", async () => {
        const wrapper = mount(WorkbenchStatusBar, {props: {project: "雾港", panelHidden: true}, global: {provide: provideText(workbenchTestText("zh-CN"))}});
        const bell = wrapper.get("[data-status-notifications]");
        expect(bell.attributes("aria-label")).toBe("通知");
        expect(bell.find("[data-status-notifications-dot]").exists()).toBe(false);
        await wrapper.setProps({unreadNotifications: 2});
        expect(bell.attributes("aria-label")).toBe("通知：2 条没看过");
        expect(bell.attributes("title")).toBe("通知：2 条没看过");
        expect(bell.find("[data-status-notifications-dot]").exists()).toBe(true);
        await bell.trigger("click");
        expect(wrapper.emitted("open-notifications")).toHaveLength(1);
        // 铃铛在“显示面板”左边。
        const buttons = wrapper.findAll(".workbench-status-bar__right button");
        expect(buttons.map((button) => button.attributes("data-status-notifications") !== undefined)).toEqual([true, false]);
    });

    it("没有项目时显示“未打开项目”；面板按钮按隐藏与否换文字、带焦点落点，点了发 toggle-panel；不可用时禁用", async () => {
        const wrapper = mount(WorkbenchStatusBar, {props: {project: null, panelHidden: false}, global: {provide: provideText(workbenchTestText("zh-CN"))}});
        expect(wrapper.get("[data-status-project]").text()).toBe("未打开项目");
        const toggle = wrapper.get("[data-shell-focus-target=\"panel-toggle\"]");
        expect(toggle.text()).toBe("隐藏面板");
        await toggle.trigger("click");
        expect(wrapper.emitted("toggle-panel")).toHaveLength(1);
        await wrapper.setProps({panelHidden: true, panelToggleDisabled: true, project: "雾港"});
        expect(toggle.text()).toBe("显示面板");
        expect(toggle.attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-status-project]").text()).toBe("雾港");
        expect(wrapper.find("[data-status-problem]").exists()).toBe(false);
    });

    it("没保存上的优先于读不到；原因换成可读文字，不认识的码原样；重试与放弃带回记录名；读不到时没有按钮", async () => {
        const wrapper = mount(WorkbenchStatusBar, {props: {project: null, panelHidden: false, problems: [
            {record: "side", kind: "unread", code: "corrupt"},
            {record: "customizations", kind: "unsaved", code: "unavailable"},
        ]}, global: {provide: provideText(workbenchTestText("zh-CN"))}});
        const problem = wrapper.get("[data-status-problem]");
        expect(problem.text()).toBe("布局未保存：存储暂时不可用");
        expect(problem.attributes("role")).toBe("status");
        const buttons = wrapper.findAll("button").filter((button) => ["重试", "放弃"].includes(button.text()));
        await buttons[0]!.trigger("click");
        await buttons[1]!.trigger("click");
        expect(wrapper.emitted("retry")).toEqual([["customizations"]]);
        expect(wrapper.emitted("discard")).toEqual([["customizations"]]);

        await wrapper.setProps({problems: [{record: "side", kind: "unread", code: "weird-code"}]});
        expect(wrapper.get("[data-status-problem]").text()).toBe("布局未读取，正在用默认布局：收到了无法识别的结果（weird-code）");
        // 读不到时没有重试与放弃：除了铃铛只剩面板按钮。
        expect(wrapper.findAll("button").filter((button) => button.attributes("data-status-notifications") === undefined).map((button) => button.text())).toEqual(["隐藏面板"]);
    });

    it("英文界面", () => {
        const wrapper = mount(WorkbenchStatusBar, {props: {project: null, panelHidden: true, problems: [{record: "side", kind: "unsaved", code: "conflict"}]}, global: {provide: provideText(workbenchTestText("en-US"))}});
        expect(wrapper.text()).toContain("No project open");
        expect(wrapper.text()).toContain("Layout not saved: conflicts with another window");
        expect(wrapper.text()).toContain("Show Panel");
    });

    it("按需本地服务胶囊：localService 为 null 时零渲染；非空时点开 AnchoredPopover 快捷操作，按 Escape 关闭并归还焦点", async () => {
        const wrapper = mount(WorkbenchStatusBar, {
            attachTo: document.body,
            props: {project: "雾港", panelHidden: false, localService: null},
            global: {provide: provideText(workbenchTestText("zh-CN"))},
        });
        mounted.push(wrapper);
        expect(wrapper.find("[data-status-local-service]").exists()).toBe(false);

        await wrapper.setProps({
            localService: {
                kind: "external-cli",
                label: "命令行服务 :4217",
                title: "当前连接着命令行启动的服务",
                summary: "地址 127.0.0.1:4217 · PID 26104。",
                canAdopt: true,
            },
        });
        await flushPromises();

        const trigger = wrapper.get("[data-status-local-service]");
        expect(trigger.text()).toContain("命令行服务 :4217");
        expect(trigger.attributes("aria-expanded")).toBe("false");

        await trigger.trigger("click");
        await flushPromises();
        expect(trigger.attributes("aria-expanded")).toBe("true");
        const popover = document.querySelector("[data-status-local-service-popover]");
        expect(popover?.textContent).toContain("当前连接着命令行启动的服务");

        document.querySelector<HTMLButtonElement>("[data-status-adopt-service]")!.click();
        await flushPromises();
        expect(wrapper.emitted("adopt-local-service")).toHaveLength(1);

        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        expect(trigger.attributes("aria-expanded")).toBe("false");
        expect(document.activeElement).toBe(trigger.element);

        await trigger.trigger("click");
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-status-open-service-settings]")!.click();
        await flushPromises();
        expect(wrapper.emitted("open-local-service-settings")).toHaveLength(1);
        expect(trigger.attributes("aria-expanded")).toBe("false");
    });

    it("按需外部 Agent 额度胶囊与固定外框双家弹层：null 时零渲染；非空时排在本地服务之前，点开即按需刷新并展示双家真实分组，Esc 归还焦点", async () => {
        const wrapper = mount(WorkbenchStatusBar, {
            attachTo: document.body,
            props: {
                project: "星瑕",
                panelHidden: false,
                externalQuota: null,
                localService: {
                    kind: "multi-instance",
                    label: "2 个服务运行中",
                    title: "本机有 2 个 NeuroBook 服务运行中",
                    summary: "当前连接 127.0.0.1:4317。",
                },
            },
            global: {provide: provideText(workbenchTestText("zh-CN"))},
        });
        mounted.push(wrapper);
        expect(wrapper.find("[data-status-external-quota]").exists()).toBe(false);

        const quotaSample = {
            primary: {
                runtime: "codex" as const,
                iconId: "openai-codex" as const,
                name: "Codex",
                usedPercent: 86,
                tone: "warning" as const,
                valueLabel: "86%",
                title: "Codex · 已用 86%",
            },
            providers: [
                {
                    runtime: "codex" as const,
                    iconId: "openai-codex" as const,
                    name: "Codex",
                    enabled: true,
                    loggedIn: true,
                    plan: "ChatGPT Plus",
                    state: "ready" as const,
                    stateNote: null,
                    groups: [{name: null, windows: [{label: "5 小时", usedPercent: 42, resetText: "2 小时后重置"}, {label: "每周", usedPercent: 86, resetText: "3 天后重置"}]}],
                },
                {
                    runtime: "antigravity" as const,
                    iconId: "google-antigravity" as const,
                    name: "Antigravity",
                    enabled: true,
                    loggedIn: true,
                    plan: "Google AI Ultra",
                    state: "ready" as const,
                    stateNote: null,
                    groups: [
                        {name: "Gemini Models", windows: [{label: "5 小时", usedPercent: 31, resetText: "2 小时后重置"}]},
                        {name: "Claude and GPT models", windows: [{label: "每周", usedPercent: 40, resetText: "5 天后重置"}]},
                    ],
                },
            ],
            loading: false,
            updatedLabel: "12/24 14:30 更新",
        };

        await wrapper.setProps({externalQuota: quotaSample});
        await flushPromises();

        // 排在 localService 胶囊与通知铃铛之前
        const rightButtons = wrapper.findAll(".workbench-status-bar__right button");
        expect(rightButtons[0]!.attributes("data-status-external-quota")).toBeDefined();
        expect(rightButtons[1]!.attributes("data-status-local-service")).toBeDefined();
        expect(rightButtons[2]!.attributes("data-status-notifications")).toBeDefined();

        const trigger = wrapper.get("[data-status-external-quota]");
        expect(trigger.text()).toContain("Codex");
        expect(trigger.text()).toContain("86%");
        expect(trigger.classes()).toContain("workbench-status-bar__quota-btn--warning");

        // 点击展开即发出一次按需刷新，同时展示两家各模型组
        await trigger.trigger("click");
        await flushPromises();
        expect(trigger.attributes("aria-expanded")).toBe("true");
        expect(wrapper.emitted("refresh-external-quota")).toHaveLength(1);

        const popover = document.querySelector("[data-status-external-quota-popover]");
        expect(popover?.textContent).toContain("外部 Agent 额度");
        expect(popover?.textContent).toContain("ChatGPT Plus");
        expect(popover?.textContent).toContain("Google AI Ultra");
        expect(popover?.textContent).toContain("Gemini Models");
        expect(popover?.textContent).toContain("Claude and GPT models");
        expect(popover?.querySelectorAll("[data-status-quota-window]")).toHaveLength(4);

        // 手动点刷新再发一次；loading=true 时点击不重复发
        document.querySelector<HTMLButtonElement>("[data-status-refresh-external-quota]")!.click();
        await flushPromises();
        expect(wrapper.emitted("refresh-external-quota")).toHaveLength(2);
        await wrapper.setProps({externalQuota: {...quotaSample, loading: true}});
        document.querySelector<HTMLButtonElement>("[data-status-refresh-external-quota]")!.click();
        await flushPromises();
        expect(wrapper.emitted("refresh-external-quota")).toHaveLength(2);

        // Escape 关闭并归还焦点到胶囊按钮
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        expect(trigger.attributes("aria-expanded")).toBe("false");
        expect(document.activeElement).toBe(trigger.element);

        // 点“去外部 Agent 管理…”关闭弹层并发出 open-external-quota-settings
        await trigger.trigger("click");
        await flushPromises();
        document.querySelector<HTMLButtonElement>("[data-status-open-external-quota-settings]")!.click();
        await flushPromises();
        expect(wrapper.emitted("open-external-quota-settings")).toHaveLength(1);
        expect(trigger.attributes("aria-expanded")).toBe("false");
    });
});
