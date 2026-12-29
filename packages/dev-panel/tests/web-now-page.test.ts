import {ensureVueTestLoader, useDomEnv, vue, vueRouter} from "./web-vue-mount.js";
import {describe, expect, test} from "bun:test";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {App} from "vue";
import type {LiveAgent, NowData} from "../src/web/host/types.js";
import {gate} from "./web-env.js";

const {createApp, nextTick} = vue;
const {createMemoryHistory, createRouter} = vueRouter;
const {stopPanelData} = await import("../src/web/host/panel-data.js");

/** 此刻页：读不到来源时不能看起来像“没有代理在动”；点开一个代理只显示它自己的输出。 */
ensureVueTestLoader();
// 首次编译单文件组件要几秒，放在模块求值时做，不占用例的时限。
const NowPage = (await import("../src/web/pages/NowPage.vue")).default;
const mounted: App[] = [];
const ctx = useDomEnv(() => {
    for (const app of mounted.splice(0)) app.unmount();
    stopPanelData();
});

const agent = (sessionId: string): LiveAgent => ({
    sessionId, agentType: "claude", title: `会话 ${sessionId}`, state: "working", action: "在跑命令", startedAt: null, updatedAt: null, checkoutRoot: "/r", branch: "b",
    quietMinutes: 0, runningMinutes: 3, rule: "unassigned", workId: null, taskId: null, swarmWorkId: null, nodeId: null, checkoutKey: null,
});
const source = {available: true, error: null, fetchedAt: "2026-12-29T00:00:00.000Z"};
const nowData = (patch: Partial<NowData>): NowData => ({waitingForOwner: [], workingNow: [], recentDelivered: [], deliveredTotal: 0, swarms: [], sources: {orca: source, git: source, records: {fetchedAt: null}}, ...patch});

async function mountNow(data: NowData, tail: (id: string) => {data: unknown; wait?: Promise<unknown>} = () => ({data: null})): Promise<HTMLElement> {
    ctx.env.respond((call) => {
        if (call.url === "/api/now") return {data};
        const id = /^\/api\/now\/agents\/([^/]+)\/tail$/u.exec(call.url)?.[1];
        return id === undefined ? undefined : tail(id);
    });
    const router = createRouter({history: createMemoryHistory(), routes: [{path: "/:rest(.*)*", component: NowPage}]});
    await router.push("/now");
    const host = document.createElement("div");
    ctx.env.root.appendChild(host);
    const app = createApp(NowPage);
    app.use(router);
    app.mount(host);
    mounted.push(app);
    await waitUntil("此刻页读到数据", () => host.querySelector('[data-now-section="working"]') !== null, {timeoutMs: 3_000});
    return host;
}

describe("此刻页", () => {
    test("读不到 Orca：写出原因，正在干活不写数字、也不说没有代理在动", async () => {
        const broken = await mountNow(nowData({sources: {orca: {available: false, error: "orca 超时", fetchedAt: null}, git: source, records: {fetchedAt: null}}}));
        expect(broken.querySelector('[data-now-source-error="Orca"]')?.textContent).toContain("orca 超时");
        const section = broken.querySelector('[data-now-section="working"]')!;
        expect(section.querySelector("h2")?.textContent?.trim()).toBe("正在干活");
        expect(section.textContent).toContain("不知道有没有代理在动");
    });

    test("Orca 正常而没有会话时说没有代理在动", async () => {
        const host = await mountNow(nowData({}));
        expect(host.querySelector('[data-now-section="working"]')?.textContent).toContain("没有代理在动");
        expect(host.querySelector("[data-now-source-error]")).toBeNull();
    });

    test("换着点开两个代理：先点的那个回得晚，它的输出不会落到后点的那一行里", async () => {
        const slow = gate();
        const entry = (text: string) => ({available: true, error: null, fetchedAt: null, entries: [{kind: "message", text}]});
        const host = await mountNow(nowData({workingNow: [agent("a"), agent("b")]}), (id) => (id === "a" ? {data: entry("甲的输出"), wait: slow.promise} : {data: entry("乙的输出")}));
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
