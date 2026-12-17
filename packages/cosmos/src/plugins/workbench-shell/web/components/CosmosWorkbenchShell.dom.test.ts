/**
 * 工作台外壳的行为：真实的工作台状态、真实的组件与后端生成的示例数据；只有数据加载、记忆仓库与时钟是测试给的。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, markRaw, ref} from "vue";

import {createNotificationQueue} from "@notnotype/nb-ui/notifications";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";

import {safeHtmlService} from "cosmos/plugins/safe-html/backend/plugin";
import {buildSamplePayload} from "cosmos/plugins/workbench-shell/backend/seed";
import type {FeedLayoutRegistration} from "cosmos/plugins/workbench-shell/shared/contracts";
import type {SampleMode} from "cosmos/plugins/workbench-shell/shared/dto";

import {createCosmosServices} from "../api/services";
import {createApiRequest} from "../api/http";
import type {MemoryPort} from "../data/memory";
import {createSampleSource} from "../data/source";
import type {CosmosDataSource} from "../data/source";
import {createWorkbench, MUTE_UNDO_MS} from "../state/workbench";
import CosmosShellHost from "./CosmosShellHost.vue";
import MagazineFeedLayout from "./feed/MagazineFeedLayout.vue";

const LAYOUT: FeedLayoutRegistration = {id: "cosmos.feed-layout.magazine", label: "期刊版面", description: "", order: 0, component: markRaw(MagazineFeedLayout)};

const mounted: Array<() => void> = [];

afterEach(() => {
    while (mounted.length > 0) mounted.pop()!();
    document.body.innerHTML = "";
});

function memoryFolder(): MemoryPort & {readonly files: Map<string, string>} {
    const files = new Map<string, string>();
    return {
        files,
        async read(path) {
            const content = files.get(path);
            return content === undefined ? null : {content, hash: content};
        },
        async write(path, content, expectedHash) {
            if (expectedHash !== undefined && files.get(path) !== expectedHash) return {status: "conflict"};
            files.set(path, content);
            return {status: "ok", hash: content};
        },
    };
}

function mountShell(options: {readonly mode?: SampleMode; readonly loadSource?: () => Promise<CosmosDataSource>} = {}) {
    const clock = new ManualClock();
    const memory = memoryFolder();
    const workbench = createWorkbench({
        loadSource: options.loadSource ?? (async () => createSampleSource(
            async () => buildSamplePayload(options.mode ?? "sample", safeHtmlService, new Date().toISOString()),
            memory,
            () => Date.now(),
        )),
        // 开箱与研究 Bot 的后端没装：请求一律按接口不存在回
        services: createCosmosServices(createApiRequest(async () => new Response("404 Not Found", {status: 404}))),
        memory,
        clock,
        notifications: createNotificationQueue(),
        applyAppearance: () => undefined,
        copyText: async () => undefined,
        connection: {state: () => "online", onChange: () => () => undefined},
    });
    const layouts = ref<ReadonlyArray<FeedLayoutRegistration>>([LAYOUT]);
    const Root = defineComponent({setup: () => () => h(CosmosShellHost, {workbench, layouts, locale: "zh-CN"})});
    const wrapper = mount(Root, {attachTo: document.body});
    mounted.push(() => {
        wrapper.unmount();
        workbench.dispose();
    });
    return {wrapper, workbench, clock, memory};
}

// 弹层、侧滑面板与通知传送到 body
const inBody = (selector: string): HTMLElement | null => document.body.querySelector<HTMLElement>(selector);
const click = async (selector: string): Promise<void> => {
    const target = inBody(selector);
    expect(target, selector).not.toBeNull();
    target!.click();
    await flushPromises();
};
const cardKeys = (): string[] => [...document.body.querySelectorAll("[data-cosmos-layout] [data-cosmos-card]:not([data-cosmos-pulse-entry])")].map((card) => card.getAttribute("data-cosmos-card")!);

async function mountReady(options: Parameters<typeof mountShell>[0] = {}) {
    const shell = mountShell(options);
    await vi.waitFor(() => expect(shell.workbench.phase.value).toBe("ready"));
    await flushPromises();
    return shell;
}

describe("CosmosWorkbenchShell", () => {
    it("首页排出四类内容与头版，切频道只留这一类，左栏默认收起", async () => {
        await mountReady();

        expect(inBody("[data-cosmos-hero]")).not.toBeNull();
        const kinds = new Set(cardKeys().map((key) => key.split(":")[0]));
        expect(kinds).toEqual(new Set(["article", "brief", "topic", "vocab"]));
        // 主看板只有情报内容，没有召唤 Bot、定制板块之类的占位卡；列表页不挂沙箱
        expect(cardKeys().every((key) => /^(article|brief|topic):|^vocab$/u.test(key))).toBe(true);
        expect(inBody("iframe")).toBeNull();

        expect(inBody("[data-cosmos-rail-toggle]")!.getAttribute("aria-expanded")).toBe("false");
        await click("[data-cosmos-rail-toggle]");
        expect(inBody("[data-cosmos-rail-toggle]")!.getAttribute("aria-expanded")).toBe("true");

        await click('[data-cosmos-nav="qq_topic"]');
        expect(new Set(cardKeys().map((key) => key.split(":")[0]))).toEqual(new Set(["topic"]));
        expect(inBody("[data-cosmos-hero]")).toBeNull();
    });

    it("少看把卡片收起并给撤销；撤销后卡片回来，过了撤销时间就不再能撤", async () => {
        const {clock} = await mountReady();
        const hero = inBody("[data-cosmos-hero]")!.getAttribute("data-cosmos-card")!;

        await click("[data-cosmos-hero] [data-cosmos-mute]");
        expect(cardKeys()).not.toContain(hero);
        const undo = (): HTMLButtonElement | undefined => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "撤销");
        undo()!.click();
        await flushPromises();
        expect(cardKeys()).toContain(hero);

        await click("[data-cosmos-hero] [data-cosmos-mute]");
        clock.advance(MUTE_UNDO_MS);
        undo()?.click();
        await flushPromises();
        expect(cardKeys()).not.toContain(hero);
    });

    it("点头版打开精读弹层：导读与原文、没有评论区；摘录写进 notes.md；关闭后收起", async () => {
        const {memory} = await mountReady();

        await click("[data-cosmos-hero] [data-cosmos-open]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-guide]")).not.toBeNull());
        const sheet = inBody("[data-cosmos-sheet]")!;
        expect(sheet.getAttribute("data-cosmos-sheet")).toBe("deep_article");
        expect(sheet.textContent).not.toContain("评论");

        await click("[data-cosmos-capsule-excerpt]");
        await vi.waitFor(() => expect(memory.files.get("notes.md")).toContain(">"));

        await click("[data-cosmos-sheet-close]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-sheet]")).toBeNull());
    });

    it("简报在隔离沙箱里打开", async () => {
        await mountReady();

        await click('[data-cosmos-nav="interactive_brief"]');
        await click("[data-cosmos-layout] [data-cosmos-open]");
        await vi.waitFor(() => expect(inBody("[data-cosmos-sheet] iframe")?.getAttribute("sandbox")).toBe("allow-scripts"));
    });

    it("通道异常时给重连，探通后值守胶囊离开异常态", async () => {
        const {workbench} = await mountReady({mode: "degraded"});

        expect(inBody("[data-cosmos-watchdog]")!.getAttribute("data-cosmos-watchdog")).toBe("degraded");
        await click("[data-cosmos-reconnect]");
        await vi.waitFor(() => expect(workbench.recovery.value).toBe("recovered"));
        await flushPromises();
        expect(inBody("[data-cosmos-watchdog]")!.getAttribute("data-cosmos-watchdog")).not.toBe("degraded");
    });

    it("没有内容时给空态和去处，加载失败时能重试", async () => {
        await mountReady({mode: "empty"});
        expect(inBody('[data-cosmos-notice="empty"]')).not.toBeNull();

        let attempts = 0;
        const failing = mountShell({loadSource: async () => {
            attempts += 1;
            throw new Error("连不上本地服务");
        }});
        await vi.waitFor(() => expect(failing.wrapper.find('[data-cosmos-notice="failed"]').exists()).toBe(true));
        expect(failing.wrapper.text()).toContain("连不上本地服务");
        await failing.wrapper.get("[data-cosmos-retry]").trigger("click");
        await vi.waitFor(() => expect(attempts).toBe(2));
    });

    it("开箱弹窗在后端没装时说明缺什么，不提供保存", async () => {
        const {workbench} = await mountReady();

        workbench.onboardingOpen.value = true;
        await vi.waitFor(() => expect(inBody("[data-cosmos-onboarding-unavailable]")).not.toBeNull());
        expect(inBody("[data-cosmos-onboarding-next]")).toBeNull();
    });
});
