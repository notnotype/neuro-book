import {ensureVueTestLoader, useDomEnv, vue, vueRouter} from "./web-vue-mount.js";
import {describe, expect, test} from "bun:test";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {App} from "vue";
import type {LiveAgent, NowData} from "../src/web/host/types.js";
import {gate} from "./web-env.js";

const {createApp, nextTick} = vue;
const {createMemoryHistory, createRouter} = vueRouter;
const {stopPanelData} = await import("../src/web/host/panel-data.js");

/**
 * 此刻页（`/now`）：
 * - 默认渲染左→右活态蜂群图谱与无遮罩右侧 L2 实况监视窗；
 * - 读不到 Orca 时显示离线快照横条且不谎报“0 代理在动”；
 * - 无遮罩连续点击切换两个代理节点时，慢回包不会污染后选中的节点尾巴；
 * - 一键切换至“清单视图”后，P0 四段平铺清单与行内展开照常工作。
 */
ensureVueTestLoader();
const NowPage = (await import("../src/web/pages/NowPage.vue")).default;
const mounted: App[] = [];
const ctx = useDomEnv(() => {
    for (const app of mounted.splice(0)) app.unmount();
    stopPanelData();
});

const agent = (sessionId: string): LiveAgent => ({
    sessionId,
    agentType: "claude",
    title: `会话 ${sessionId}`,
    state: "working",
    action: "在跑命令",
    startedAt: null,
    updatedAt: null,
    checkoutRoot: "/r",
    branch: "b",
    quietMinutes: 0,
    runningMinutes: 3,
    rule: "unassigned",
    workId: null,
    taskId: null,
    swarmWorkId: null,
    nodeId: null,
    checkoutKey: null,
});
const source = {available: true, error: null, fetchedAt: "2026-12-29T00:00:00.000Z"};
const nowData = (patch: Partial<NowData>): NowData => ({
    waitingForOwner: [],
    workingNow: [],
    recentDelivered: [],
    deliveredTotal: 0,
    swarms: [],
    sources: {orca: source, git: source, records: {fetchedAt: null}},
    ...patch,
});

async function mountNow(
    data: NowData,
    tail: (id: string) => {data: unknown; wait?: Promise<unknown>} = () => ({data: null}),
    initialPath = "/now",
): Promise<HTMLElement> {
    ctx.env.respond((call) => {
        if (call.url === "/api/now") return {data};
        const id = /^\/api\/now\/agents\/([^/]+)\/tail$/u.exec(call.url)?.[1];
        return id === undefined ? undefined : tail(id);
    });
    const router = createRouter({history: createMemoryHistory(), routes: [{path: "/:rest(.*)*", component: NowPage}]});
    await router.push(initialPath);
    const host = document.createElement("div");
    ctx.env.root.appendChild(host);
    const app = createApp(NowPage);
    app.use(router);
    app.mount(host);
    mounted.push(app);
    await waitUntil(
        "此刻页读到数据",
        () =>
            host.querySelector('[data-testid="swarm-live-graph"]') !== null
            || host.querySelector('[data-now-section="working"]') !== null,
        {timeoutMs: 3_000},
    );
    return host;
}

describe("此刻页（默认活态图谱 + 无遮罩 L2 监视窗 + 清单视图切换）", () => {
    test("默认活态图谱：Orca 断开时显示快照横条、不谎报 0 代理在动；切到清单视图同样写出断开原因", async () => {
        const broken = await mountNow(
            nowData({sources: {orca: {available: false, error: "orca 超时", fetchedAt: null}, git: source, records: {fetchedAt: null}}}),
        );
        const offlineBanner = broken.querySelector('[data-testid="swarm-orca-offline-banner"]');
        expect(offlineBanner).not.toBeNull();
        expect(offlineBanner?.textContent).toContain("未连上 Orca");
        expect(broken.querySelector('[data-node-id="chief"]')?.textContent).not.toContain("0 代理在动");

        // 无灰底槽 ViewSwitch 0ms 切换到清单视图
        broken.querySelector<HTMLButtonElement>('[data-testid="now-view-list"]')!.click();
        await nextTick();
        expect(broken.querySelector('[data-now-source-error="Orca"]')?.textContent).toContain("orca 超时");
        const section = broken.querySelector('[data-now-section="working"]')!;
        expect(section.querySelector("h2")?.textContent?.trim()).toBe("正在干活");
        expect(section.textContent).toContain("不知道有没有代理在动");
    });

    test("Orca 正常而没有会话时：活态图谱与清单视图均诚实显示 0 代理在动 / 没有代理在动", async () => {
        const host = await mountNow(nowData({}));
        expect(host.querySelector("[data-testid='swarm-orca-offline-banner']")).toBeNull();
        expect(host.querySelector('[data-node-id="chief"]')?.textContent).toContain("0 代理在动");

        host.querySelector<HTMLButtonElement>('[data-testid="now-view-list"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-now-section="working"]')?.textContent).toContain("没有代理在动");
        expect(host.querySelector("[data-now-source-error]")).toBeNull();
    });

    test("无遮罩右侧 L2 实况监视窗连续点切两个画布节点：慢回包不会污染后选中的节点尾巴", async () => {
        const slow = gate();
        const entry = (text: string) => ({available: true, error: null, fetchedAt: null, entries: [{kind: "message", text}]});
        const host = await mountNow(
            nowData({workingNow: [agent("a"), agent("b")]}),
            (id) => (id === "a" ? {data: entry("甲的动作尾巴"), wait: slow.promise} : {data: entry("乙的动作尾巴")}),
        );

        const graphNode = (id: string) => host.querySelector<HTMLButtonElement>(`[data-node-id="agent:${id}"]`)!;
        graphNode("a").click();
        await nextTick();
        // 左侧图谱无遮罩，直接点第二个节点秒切监控目标
        graphNode("b").click();
        await waitUntil(
            "L2 监视窗出现乙的动作尾巴",
            () => host.querySelector('[data-testid="swarm-l2-tail-list"]')?.textContent?.includes("乙的动作尾巴") === true,
            {timeoutMs: 3_000},
        );
        slow.open();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-body"]')?.textContent).not.toContain("甲的动作尾巴");
    });

    test("清单视图（?view=list）换着点开两个代理：慢回包不会落到后点的那一行里", async () => {
        const slow = gate();
        const entry = (text: string) => ({available: true, error: null, fetchedAt: null, entries: [{kind: "message", text}]});
        const host = await mountNow(
            nowData({workingNow: [agent("a"), agent("b")]}),
            (id) => (id === "a" ? {data: entry("甲的输出"), wait: slow.promise} : {data: entry("乙的输出")}),
            "/now?view=list",
        );
        const row = (id: string) => host.querySelector<HTMLButtonElement>(`[data-live-agent="${id}"] button`)!;
        row("a").click();
        await nextTick();
        row("b").click();
        await waitUntil("乙的输出出现", () => host.querySelector('[data-live-agent-detail="b"]')?.textContent?.includes("乙的输出") === true, {timeoutMs: 3_000});
        slow.open();
        await nextTick();
        expect(host.querySelector('[data-live-agent-detail="a"]')).toBeNull();
        expect(host.textContent).not.toContain("甲的输出");
    });
});
