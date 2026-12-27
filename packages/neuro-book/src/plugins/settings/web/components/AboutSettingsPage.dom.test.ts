/**
 * AboutSettingsPage（同名 .md；docs/specs/settings/settings-window.md）：
 * 验证真实产品版本号与通道展示、首要显眼 GitHub 入口与配套外链（含桌面端 preload 捕获拦截避重）、桌面更新检查与下载动作、
 * Web/CLI 模式下的无报错优雅展示、一键复制环境诊断信息（无焦点丢失、剪贴板受拒回退）、中英双语切换，以及设置窗口左栏底部的版本号提示。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick, readonly, shallowRef} from "vue";

import {createSettingsScene} from "nbook/plugins/settings/web/lab/scene-data";
import type {ManualUpdateCheckResult, UpdateChoice} from "nbook/shared/desktop-bridge";
import type {DesktopActiveUpdateHint} from "nbook/shared/host";
import {PRODUCT_LICENSE, PRODUCT_LINKS, PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {workbenchCatalogs} from "nbook/plugins/workbench/web/text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {formatAboutDiagnostics, readAboutEnvironment} from "../about-environment";
import type {AboutEnvironment, AboutUpdater} from "../about-environment";
import {settingsCatalogs} from "../text";
import AboutSettingsPage from "./AboutSettingsPage.vue";
import SettingsWindow from "./SettingsWindow.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

function createEngine(locale: "zh-CN" | "en-US" = "zh-CN") {
    const engine = createHostTextEngine({locale, strict: true});
    engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
    return engine;
}

function mountAbout(options: {
    environment?: Partial<AboutEnvironment>;
    updater?: AboutUpdater | null;
    openExternal?: (url: string) => void;
    copyText?: (text: string) => Promise<void>;
    locale?: "zh-CN" | "en-US";
} = {}) {
    const engine = createEngine(options.locale ?? "zh-CN");
    const environment: AboutEnvironment = {
        ...readAboutEnvironment({
            desktop: options.updater !== null && options.updater !== undefined,
            locale: options.locale ?? "zh-CN",
            navigator: {platform: "Linux x86_64"},
        }),
        ...options.environment,
    };
    const wrapper = mount(AboutSettingsPage, {
        props: {
            environment,
            updater: options.updater ?? null,
            ...(options.openExternal === undefined ? {} : {openExternal: options.openExternal}),
            ...(options.copyText === undefined ? {} : {copyText: options.copyText}),
            copiedResetMs: 5000,
        },
        global: {provide: provideText(engine.port)},
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    return {wrapper, engine, environment};
}

describe("AboutSettingsPage", () => {
    it("展示真实运行态版本号、通道标记与一句话定位，并随 zh-CN / en-US 切换全部界面词条", async () => {
        const {wrapper, engine} = mountAbout();
        expect(wrapper.get("[data-about-version]").text()).toBe(`v${PRODUCT_VERSION}`);
        expect(wrapper.get("[data-about-stage]").text()).toContain("Canary");
        expect(wrapper.text()).toContain("本地优先的长篇小说与世界观创作工作区");
        expect(wrapper.text()).toContain("访问 GitHub 仓库");
        expect(wrapper.text()).toContain("开源与文档");

        engine.setLocale("en-US");
        await nextTick();
        expect(wrapper.get("[data-about-version]").text()).toBe(`v${PRODUCT_VERSION}`);
        expect(wrapper.text()).toContain("Local-first workspace for long-form fiction and worldbuilding");
        expect(wrapper.text()).toContain("Open on GitHub");
        expect(wrapper.text()).toContain("Open Source & Docs");
        expect(wrapper.text()).not.toContain("访问 GitHub 仓库");
    });

    it("首要显眼 GitHub 入口与四个配套外链、BRAND.md 链接地址及安全属性齐全，且兼容桌面端 preload 捕获拦截不双开", async () => {
        const opened: string[] = [];
        const {wrapper} = mountAbout({openExternal: (url) => opened.push(url)});

        const githubPrimary = wrapper.get<HTMLAnchorElement>("[data-about-github-primary]");
        expect(githubPrimary.attributes("href")).toBe(PRODUCT_LINKS.github);
        expect(githubPrimary.attributes("target")).toBe("_blank");
        expect(githubPrimary.attributes("rel")).toBe("noopener noreferrer");

        const expectedLinks: ReadonlyArray<readonly [string, string]> = [
            ["releases", PRODUCT_LINKS.releases],
            ["issues", PRODUCT_LINKS.issues],
            ["docs", PRODUCT_LINKS.docs],
            ["license", PRODUCT_LINKS.license],
            ["brand", PRODUCT_LINKS.brand],
        ];
        for (const [id, href] of expectedLinks) {
            const anchor = wrapper.get<HTMLAnchorElement>(`[data-about-link="${id}"]`);
            expect(anchor.attributes("href")).toBe(href);
            expect(anchor.attributes("target")).toBe("_blank");
            expect(anchor.attributes("rel")).toBe("noopener noreferrer");
        }
        expect(wrapper.get('[data-about-link="license"]').text()).toContain(PRODUCT_LICENSE);

        await githubPrimary.trigger("click");
        expect(opened).toEqual([PRODUCT_LINKS.github]);

        // 模拟桌面端 preload.ts 在 document 捕获阶段拦截并 preventDefault()：组件不得再次调用 openExternal。
        const intercept = (event: Event) => event.preventDefault();
        document.addEventListener("click", intercept, true);
        try {
            await wrapper.get('[data-about-link="issues"]').trigger("click");
            expect(opened).toEqual([PRODUCT_LINKS.github]);
        } finally {
            document.removeEventListener("click", intercept, true);
        }
    });

    it("Web / CLI 模式下不调用桌面更新桥、不报错，优雅展示发行页指引与外链", () => {
        const {wrapper} = mountAbout({updater: null});
        expect(wrapper.find("[data-about-update-check]").exists()).toBe(false);
        const fallback = wrapper.get<HTMLAnchorElement>("[data-about-releases-fallback]");
        expect(fallback.attributes("href")).toBe(PRODUCT_LINKS.releases);
        expect(fallback.text()).toContain("查看发行版");
        expect(wrapper.get("[data-about-update-row]").text()).toContain("网页或命令行模式下");
    });

    it("桌面模式下支持检查更新、展示最新状态、响应可用更新与下载/重试动作，且一次性启动通知不遮蔽手动检查、下载中不重入检查", async () => {
        const hint = shallowRef<DesktopActiveUpdateHint | null>({
            id: 1,
            hint: {kind: "update-failed", version: "0.22.0", outcomeId: "o1"},
            tray: false,
        });
        let checkCalls = 0;
        let resolveCheck: ((result: ManualUpdateCheckResult) => void) | null = null;
        const choices: Array<{id: number; choice: UpdateChoice}> = [];
        const updater: AboutUpdater = {
            hint: readonly(hint),
            check: () => {
                checkCalls += 1;
                return new Promise<ManualUpdateCheckResult>((resolve) => {
                    resolveCheck = resolve;
                });
            },
            choose: (id, choice) => choices.push({id, choice}),
        };

        const {wrapper} = mountAbout({updater, environment: {runtimeMode: "desktop", os: "windows"}});
        // 首次打开尚未手动检查时，展示启动带来的一次性升级结果说明
        expect(wrapper.get("[data-about-update-row]").text()).toContain("v0.22.0 安装未完成");

        const checkButton = wrapper.get<HTMLButtonElement>("[data-about-update-check]");
        checkButton.element.focus();
        await checkButton.trigger("click");

        // 检查进行中标 aria-busy 且不丢掉按钮焦点
        expect(checkCalls).toBe(1);
        expect(checkButton.attributes("aria-busy")).toBe("true");
        expect(document.activeElement).toBe(checkButton.element);
        expect(wrapper.get("[data-about-update-row]").text()).toContain("正在连接更新源");

        // 手动检查结算后，即使外部 hint 引用仍指向旧的 update-failed，也展示最新的检查结论
        resolveCheck!({status: "up-to-date", version: PRODUCT_VERSION});
        await flushPromises();
        expect(checkButton.attributes("aria-busy")).toBeUndefined();
        expect(wrapper.get("[data-about-update-row]").text()).toContain(`当前已是最新版本（v${PRODUCT_VERSION}）`);
        expect(wrapper.get("[data-about-update-row]").text()).not.toContain("安装未完成");

        // 桌面壳推送可用新版本：出现“下载更新”动作按钮
        hint.value = {id: 9, hint: {kind: "available", version: "0.22.0"}, tray: false};
        await nextTick();
        expect(wrapper.get("[data-about-update-row]").text()).toContain("v0.22.0");
        const choiceButton = wrapper.get("[data-about-update-choice]");
        expect(choiceButton.text()).toBe("下载更新");
        await choiceButton.trigger("click");
        expect(choices).toEqual([{id: 9, choice: "download"}]);

        // 正在下载（isDownloading）时聚焦态键盘激活 click 不会重入触发 updater.check()
        hint.value = {id: 10, hint: {kind: "downloading", version: "0.22.0"}, tray: false};
        await nextTick();
        expect(checkButton.attributes("aria-disabled")).toBe("true");
        await checkButton.trigger("click");
        expect(checkCalls).toBe(1);
        expect(wrapper.get("[data-about-update-row]").text()).toContain("正在后台下载 v0.22.0");

        // 下载失败时切换为“重试下载”
        hint.value = {id: 11, hint: {kind: "download-failed", version: "0.22.0"}, tray: false};
        await nextTick();
        expect(wrapper.get("[data-about-update-choice]").text()).toBe("重试下载");
        await wrapper.get("[data-about-update-choice]").trigger("click");
        expect(choices.at(-1)).toEqual({id: 11, choice: "retry"});
    });

    it("一键复制版本与环境诊断信息：不含本机隐私路径、播报已复制且焦点不变；剪贴板受拒时展示可选纯文本回退", async () => {
        const copiedTexts: string[] = [];
        let shouldFail = false;
        const {wrapper, environment} = mountAbout({
            environment: {runtimeMode: "desktop", os: "macos", locale: "zh-CN"},
            copyText: async (value) => {
                if (shouldFail) throw new Error("NotAllowedError");
                copiedTexts.push(value);
            },
        });

        const copyButton = wrapper.get<HTMLButtonElement>("[data-about-copy]");
        copyButton.element.focus();
        await copyButton.trigger("click");
        await flushPromises();

        expect(copiedTexts).toEqual([formatAboutDiagnostics(environment)]);
        expect(copiedTexts[0]).toContain(`NeuroBook: v${PRODUCT_VERSION} (${PRODUCT_STAGE})`);
        expect(copiedTexts[0]).toContain("Mode: Desktop");
        expect(copiedTexts[0]).toContain("OS: macOS");
        expect(copiedTexts[0]).toContain("Locale: zh-CN");
        expect(copiedTexts[0]).not.toContain("/home/");

        expect(copyButton.attributes("data-copied")).toBe("");
        expect(wrapper.get('[role="status"][data-about-copy-status]').text()).toContain("已复制版本与环境信息");
        expect(document.activeElement).toBe(copyButton.element);
        expect(wrapper.find("[data-about-copy-fallback]").exists()).toBe(false);

        // 剪贴板写入失败：出现 role="alert" 回退纯文本块，不抛未捕获错误
        shouldFail = true;
        await copyButton.trigger("click");
        await flushPromises();
        const fallback = wrapper.get('[role="alert"][data-about-copy-fallback]');
        expect(fallback.text()).toContain(`NeuroBook: v${PRODUCT_VERSION}`);
    });

    it("在设置窗口中：左栏最底部为“关于”且行尾显示当前版本号，看单本书时标题区不加“只改《书名》”", async () => {
        const created = createSettingsScene("about", () => undefined, () => undefined);
        cleanup.push(() => created.host.dispose());
        created.open();
        const port = testTextPort("zh-CN", {"nbook.settings": settingsCatalogs, "nbook.workbench": workbenchCatalogs});
        const wrapper = mount(SettingsWindow, {
            props: {window: created.host.window},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => wrapper.unmount());
        await flushPromises();

        const navItems = [...document.body.querySelectorAll<HTMLElement>("[data-settings-nav]")];
        expect(navItems.at(-1)?.dataset.settingsNav).toBe("about");
        expect(navItems.at(-1)?.querySelector("[data-settings-nav-version]")?.textContent).toBe(`v${PRODUCT_VERSION}`);
        expect(document.body.querySelector("[data-about-page]")).not.toBeNull();

        // 切换到本作品层时，关于页既不弹“所有作品共用”横幅，也不在标题后挂“只改《雾港》”
        created.host.window.setLayer("project");
        await nextTick();
        expect(document.body.querySelector("[data-settings-place-notice]")).toBeNull();
        expect(document.body.textContent).not.toContain("只改《雾港》");
    });
});
