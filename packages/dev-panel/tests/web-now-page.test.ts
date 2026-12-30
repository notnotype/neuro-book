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
        expect(offlineBanner?.textContent).toContain("连不上 Orca");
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

    test("无遮罩右侧 L2 实况监视窗连续点切两个画布节点：慢回包不会污染后选中的节点尾巴，且动作倒序最新在上、读取时间独立展示", async () => {
        const slow = gate();
        const entry = (texts: string[]) => ({
            available: true,
            error: null,
            fetchedAt: "2026-12-29T16:40:05.000Z",
            entries: texts.map((text) => ({kind: "message", text})),
        });
        const host = await mountNow(
            nowData({workingNow: [agent("a"), agent("b")]}),
            (id) => (id === "a" ? {data: entry(["甲的动作"]), wait: slow.promise} : {data: entry(["乙的旧动作", "乙的最新动作"])}),
        );

        const graphNode = (id: string) => host.querySelector<HTMLButtonElement>(`[data-node-id="agent:${id}"]`)!;
        graphNode("a").click();
        await nextTick();
        // 左侧图谱无遮罩，直接点第二个节点秒切监控目标
        graphNode("b").click();
        await waitUntil(
            "L2 监视窗出现乙的最近动作",
            () => host.querySelector('[data-testid="swarm-l2-tail-list"]')?.textContent?.includes("乙的最新动作") === true,
            {timeoutMs: 3_000},
        );
        slow.open();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-body"]')?.textContent).not.toContain("甲的动作");

        // S6：第一行必须是最新一条（#2 乙的最新动作），读取时间独立显示在列表上方
        const items = [...host.querySelectorAll('[data-testid="swarm-l2-tail-list"] li')];
        expect(items[0]?.textContent).toContain("#2");
        expect(items[0]?.textContent).toContain("乙的最新动作");
        expect(items[1]?.textContent).toContain("#1");
        expect(host.querySelector('[data-testid="swarm-l2-tail-fetched-at"]')?.textContent).toContain("读取于");

        // M6：切到清单视图后按 Esc 同样能关闭已打开的 L2 监视窗；N5：焦点在输入框里按 Esc 不误关监视窗
        graphNode("b").click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("true");
        const fakeInput = document.createElement("input");
        host.appendChild(fakeInput);
        fakeInput.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("true");

        host.querySelector<HTMLButtonElement>('[data-testid="now-view-list"]')!.click();
        await nextTick();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("false");
    });

    test("M5：切到单项目编排全景而蜂群接口报错时，展示错误态与重试按钮，严禁静默退回全仓数据冒充", async () => {
        ctx.env.respond((call) => {
            if (call.url === "/api/swarm/w00076-ui-fidelity-and-ux-overhaul/state") {
                return {status: 500, errors: [{code: "read_failed", message: "蜂群账本读取超时"}]};
            }
            return undefined;
        });
        const host = await mountNow(
            nowData({
                workingNow: [agent("other-work")],
                swarms: [{
                    workId: "w00076-ui-fidelity-and-ux-overhaul",
                    workNumber: "w00076",
                    title: "UI 还原蜂群",
                    lifecyclePhase: "running",
                    source: "standby-config",
                    isolatedWritable: true,
                    activeAgents: 1,
                    externalObserved: 0,
                    hardCap: 16,
                    totalNodes: 7,
                    mergedNodes: 0,
                    trainTotal: 7,
                    deliveredNodes: 1,
                    budgetAvailable: 200,
                    budgetTotal: 256,
                    readyCrCount: 0,
                    auditCrCount: 0,
                    needsOwnerCount: 0,
                    ownerItems: [],
                    awaitingFinalMerge: false,
                    updatedAt: "2026-12-29T00:00:00.000Z",
                    liveAgentCount: 1,
                }],
            }),
        );

        // /api/swarm/w00076.../state 未配置响应（返回 404 错误），点击切换到 w00076 编排全景
        host.querySelector<HTMLButtonElement>('[data-testid="now-view-swarm-w00076"]')!.click();
        await waitUntil(
            "展示 w00076 编排全景读取失败态",
            () => host.querySelector('[data-testid="now-work-swarm-loadstate"]')?.textContent?.includes("w00076") === true,
            {timeoutMs: 3_000},
        );
        const loadBox = host.querySelector('[data-testid="now-work-swarm-loadstate"]')!;
        expect(loadBox.textContent).toContain("重试");
        // 画布处于隐藏保护态，绝不用其它会话冒充 w00076 拓扑
        const graphEl = host.querySelector<HTMLElement>('[data-testid="swarm-live-graph"]')!;
        expect(graphEl.style.display).toBe("none");
    });

    test("R1：选中蜂群节点后切换全仓 / 单项目编排全景 / 清单视图，自动换算 ID 或静默清空，绝不误报“该会话已结束”", async () => {
        const w76Id = "w00076-ui-fidelity-and-ux-overhaul";
        const swarmState = {
            workId: w76Id,
            source: "standby-config",
            snapshot: {
                runId: "run-w76-1",
                stateRevision: 3,
                updatedAt: "2026-12-29T16:00:00.000Z",
                lifecyclePhase: "running",
                title: "UI 还原蜂群",
                integrationBranch: {name: "integration/w76", headSha: "12345678", mergedNodeIds: [], mergeQueue: []},
                nodes: [
                    {
                        nodeId: "S4-Workflow",
                        title: "工作流运行视图定案",
                        kind: "slice",
                        deliverableKind: "ui",
                        wave: "W1",
                        parentTeamId: "T2-workflow",
                        tier: 1,
                        canonicalDependsOn: [],
                        status: "completed",
                        integrationStatus: "ready_for_audit",
                        executionRef: {workspace: "w76-s4", branch: "notnotype/w76-s4", worktreeName: "w76-s4", sessionId: null, headSha: "608243db"},
                        visualEvidence: {references: [], latestCaptures: []},
                        metrics: {spentCalls: 3},
                    },
                    {
                        nodeId: "S0-Standby",
                        title: "未开工基座节点",
                        kind: "slice",
                        deliverableKind: "code",
                        wave: "W0",
                        parentTeamId: "T2-workflow",
                        tier: 0,
                        canonicalDependsOn: [],
                        status: "standby",
                        integrationStatus: "none",
                        executionRef: {workspace: null, branch: null, worktreeName: null, sessionId: null, headSha: null},
                        visualEvidence: {references: [], latestCaptures: []},
                        metrics: {spentCalls: 0},
                    },
                ],
                handoffSlices: [{
                    sliceId: "sl-s4",
                    nodeId: "S4-Workflow",
                    teamId: "T2-workflow",
                    project: "neuro-book",
                    sourceCoordinator: "c",
                    sourceWorkId: w76Id,
                    sourceTaskId: "t09",
                    branch: "notnotype/w76-s4",
                    worktreeName: "w76-s4",
                    runId: null,
                    taskId: null,
                    dispatchId: null,
                    attempt: 1,
                    knownHeadSha: "608243db",
                    touchedPaths: [],
                    lastEvidenceAt: "2026-12-29T15:55:00.000Z",
                    state: "delivered",
                    doNotRespawn: true,
                    disposition: "ready_for_audit",
                    note: "已交稿待验",
                }],
                notifications: [],
                changeRequests: [],
                ownerCommands: [],
                recentEvents: [],
                cockpit: {
                    agents: {active: 0, effectiveCap: 8, hardCap: 16, needsOwner: 0},
                    budget: {availableCalls: 240, totalCalls: 256, auditBudget: {available: 12, allocated: 14}},
                    hostTelemetry: {limitingGate: "none", cpuCores: 8, availableMemoryGiB: 6, totalMemoryGiB: 15, load1m: 1.2, swapUsedGiB: 0, swapTotalGiB: 8, swapGrowthMiBPerMin: 0},
                    quotas: [],
                    permits: {buildTypecheck: {inUse: 0, limit: 2}, browserPreview: {inUse: 0, limit: 1}},
                },
            },
            topology: {
                swarmId: "w76",
                topologyRevision: 1,
                title: "UI 还原蜂群",
                description: null,
                integrationBranch: "integration/w76",
                integrationWorktreeName: null,
                workRef: {system: "nbdev", workId: w76Id},
                organization: {
                    owner: {label: "主人"},
                    l0Chief: {name: "Chief"},
                    auditGroup: {teamId: "C-Audit", name: "独立验收", subBudget: {allocatedCalls: 14, maxParallelAgents: 2}},
                    l1DomainTeams: [
                        {teamId: "T2-workflow", name: "工作流与会话战队", description: "工作流", ownedPaths: ["packages/**"], subBudget: {allocatedCalls: 30, maxParallelAgents: 4}},
                    ],
                    mergeTrain: {mode: "single-channel", gate1: {name: "G1"}, gate2: {name: "G2"}},
                },
                ownershipPolicy: {pathSyntax: "exact-or-dir-glob", appendSerializedPaths: [], tier0OnlyPaths: [], frozenOverlapGrants: []},
                nodes: [
                    {id: "S4-Workflow", title: "工作流运行视图定案", description: "", kind: "slice", deliverableKind: "ui", wave: "W1", parentTeamId: "T2-workflow", tier: 1, ownedPaths: [], dependsOn: [], heavyClass: "light", subBudget: {maxCalls: 8, maxParallelSeats: 1}, modelAssignment: null, acceptance: {criteria: [], visualCompareRequired: false, gate: "gate2"}},
                    {id: "S0-Standby", title: "未开工基座节点", description: "", kind: "slice", deliverableKind: "code", wave: "W0", parentTeamId: "T2-workflow", tier: 0, ownedPaths: [], dependsOn: [], heavyClass: "light", subBudget: {maxCalls: 8, maxParallelSeats: 1}, modelAssignment: null, acceptance: {criteria: [], visualCompareRequired: false, gate: "gate2"}},
                ],
            },
            policy: {activeMode: "normal", modes: {}},
            evidenceUrls: {references: {}, captures: {}, captureCategories: {}},
            changeRequestDetails: [],
        };

        const baseNow = nowData({
            workingNow: [agent("unassigned-1")],
            swarms: [{
                workId: w76Id,
                workNumber: "w00076",
                title: "UI 还原蜂群",
                lifecyclePhase: "running",
                source: "standby-config",
                isolatedWritable: true,
                activeAgents: 0,
                externalObserved: 0,
                hardCap: 16,
                totalNodes: 2,
                mergedNodes: 0,
                trainTotal: 2,
                deliveredNodes: 1,
                budgetAvailable: 240,
                budgetTotal: 256,
                readyCrCount: 0,
                auditCrCount: 0,
                needsOwnerCount: 0,
                ownerItems: [],
                awaitingFinalMerge: false,
                updatedAt: "2026-12-29T16:00:00.000Z",
                liveAgentCount: 0,
            }],
        });

        ctx.env.respond((call) => {
            if (call.url === `/api/swarm/${w76Id}/state`) return {data: swarmState};
            return undefined;
        });

        const host = await mountNow(baseNow);
        await waitUntil(
            "全仓图谱挂载带前缀的 S4-Workflow 节点",
            () => host.querySelector(`[data-node-id="${w76Id}::S4-Workflow"]`) !== null,
            {timeoutMs: 3_000},
        );

        // 1) 在全仓视图点选 w00076::S4-Workflow → 切到 w00076 编排全景：无缝换算为 S4-Workflow，绝不弹“该会话已结束”
        host.querySelector<HTMLButtonElement>(`[data-node-id="${w76Id}::S4-Workflow"]`)!.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-title"]')?.textContent).toContain("工作流运行视图定案");

        host.querySelector<HTMLButtonElement>('[data-testid="now-view-swarm-w00076"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-ended-notice"]')).toBeNull();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("true");
        expect(host.querySelector('[data-testid="swarm-l2-title"]')?.textContent).toContain("工作流运行视图定案");

        // 2) 在 w00076 编排全景展开待命节点并点选 S0-Standby，再切到全仓视图（待命折叠不在全仓）：静默关闭 L2，绝不弹“该会话已结束”
        host.querySelector<HTMLButtonElement>('[data-testid="now-toggle-all-standby"]')!.click();
        await nextTick();
        host.querySelector<HTMLButtonElement>('[data-node-id="S0-Standby"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-title"]')?.textContent).toContain("未开工基座节点");

        host.querySelector<HTMLButtonElement>('[data-testid="now-view-repo"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-ended-notice"]')).toBeNull();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("false");

        // 3) 在全仓点选非 w00076 的独立会话后切到 w00076 编排全景：同样静默关闭，零误报
        host.querySelector<HTMLButtonElement>('[data-node-id="agent:unassigned-1"]')!.click();
        await nextTick();
        host.querySelector<HTMLButtonElement>('[data-testid="now-view-swarm-w00076"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-ended-notice"]')).toBeNull();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("false");
    });

    test("R1：展开更多分支后选中第 3 条分支卡，再点击“收起”时静默清空选中，绝不误报“该会话已结束”", async () => {
        const branches = [1, 2, 3, 4].map((idx) => ({
            kind: "branch" as const,
            branch: `notnotype/w22-t0${idx}-fix`,
            sha: `abcdef0${idx}`,
            subject: `fix(dev-panel): branch ${idx}`,
            at: `2026-12-29T15:0${idx}:00.000Z`,
            merged: false,
            rule: "task-number" as const,
            checkoutKey: null,
            workId: "w00022-dev-panel",
            taskId: `t0${idx}`,
            swarmWorkId: null,
            nodeId: null,
        }));
        const host = await mountNow(nowData({recentDelivered: branches, deliveredTotal: 4}));

        const expandBtn = host.querySelector<HTMLButtonElement>("[data-toggle-squad-branches]");
        expect(expandBtn).not.toBeNull();
        expandBtn!.click();
        await nextTick();

        // 选中展开后才出现的较早分支（branch 1）
        const expandedCard = host.querySelector<HTMLButtonElement>('[data-node-id="branch:notnotype/w22-t01-fix"]');
        expect(expandedCard).not.toBeNull();
        expandedCard!.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("true");

        // 点击收起更多分支：必须静默关闭监视窗，绝不弹出“这张卡片已不在画布上”
        host.querySelector<HTMLButtonElement>("[data-toggle-squad-branches]")!.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-l2-ended-notice"]')).toBeNull();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("false");
    });

    test("R2：蜂群详情首轮 200 成功后次轮轮询 500 失败时，顶部显示“沿用…的数据”失效提示条与重试按钮，重试 200 后消失", async () => {
        const w76Id = "w00076-ui-fidelity-and-ux-overhaul";
        let shouldFail = false;
        const okSwarm = {
            workId: w76Id,
            source: "standby-config",
            snapshot: {
                runId: "run-w76-r2",
                stateRevision: 1,
                updatedAt: "2026-12-29T16:00:00.000Z",
                lifecyclePhase: "standby",
                title: "UI 还原蜂群",
                integrationBranch: {name: "integration/w76", headSha: "12345678", mergedNodeIds: [], mergeQueue: []},
                nodes: [],
                handoffSlices: [],
                notifications: [],
                changeRequests: [],
                ownerCommands: [],
                recentEvents: [],
                cockpit: {
                    agents: {active: 0, effectiveCap: 8, hardCap: 16, needsOwner: 0},
                    budget: {availableCalls: 240, totalCalls: 256, auditBudget: {available: 12, allocated: 14}},
                    hostTelemetry: {limitingGate: "none", cpuCores: 8, availableMemoryGiB: 6, totalMemoryGiB: 15, load1m: 1, swapUsedGiB: 0, swapTotalGiB: 8, swapGrowthMiBPerMin: 0},
                    quotas: [],
                    permits: {buildTypecheck: {inUse: 0, limit: 2}, browserPreview: {inUse: 0, limit: 1}},
                },
            },
            topology: {
                swarmId: "w76",
                topologyRevision: 1,
                title: "UI 还原蜂群",
                description: null,
                integrationBranch: "integration/w76",
                integrationWorktreeName: null,
                workRef: {system: "nbdev", workId: w76Id},
                organization: {
                    owner: {label: "主人"},
                    l0Chief: {name: "Chief"},
                    auditGroup: {teamId: "C-Audit", name: "独立验收", subBudget: {allocatedCalls: 14, maxParallelAgents: 2}},
                    l1DomainTeams: [],
                    mergeTrain: {mode: "single-channel", gate1: {name: "G1"}, gate2: {name: "G2"}},
                },
                ownershipPolicy: {pathSyntax: "exact-or-dir-glob", appendSerializedPaths: [], tier0OnlyPaths: [], frozenOverlapGrants: []},
                nodes: [],
            },
            policy: {activeMode: "normal", modes: {}},
            evidenceUrls: {references: {}, captures: {}, captureCategories: {}},
            changeRequestDetails: [],
        };

        let nowTick = 1;
        const makeNowSnap = () => nowData({
            deliveredTotal: nowTick,
            swarms: [{
                workId: w76Id,
                workNumber: "w00076",
                title: "UI 还原蜂群",
                lifecyclePhase: "standby",
                source: "standby-config",
                isolatedWritable: true,
                activeAgents: 0,
                externalObserved: 0,
                hardCap: 16,
                totalNodes: 0,
                mergedNodes: 0,
                trainTotal: 0,
                deliveredNodes: 0,
                budgetAvailable: 240,
                budgetTotal: 256,
                readyCrCount: 0,
                auditCrCount: 0,
                needsOwnerCount: 0,
                ownerItems: [],
                awaitingFinalMerge: false,
                updatedAt: "2026-12-29T16:00:00.000Z",
                liveAgentCount: 0,
            }],
        });

        ctx.env.respond((call) => {
            if (call.url === "/api/now") {
                return {
                    data: makeNowSnap(),
                    revisions: {records: 1, activity: 1, sessions: 1, notify: 1, github: 1, now: nowTick},
                };
            }
            if (call.url === `/api/swarm/${w76Id}/state`) {
                if (shouldFail) {
                    return {status: 500, errors: [{code: "read_failed", message: "账本文件忙"}]};
                }
                return {data: okSwarm};
            }
            return undefined;
        });

        const router = createRouter({history: createMemoryHistory(), routes: [{path: "/:rest(.*)*", component: NowPage}]});
        await router.push("/now");
        const host = document.createElement("div");
        ctx.env.root.appendChild(host);
        const app = createApp(NowPage);
        app.use(router);
        app.mount(host);
        mounted.push(app);

        await waitUntil(
            "此刻页读到 /api/now",
            () => host.querySelector('[data-testid="now-view-swarm-w00076"]') !== null,
            {timeoutMs: 3_000},
        );

        // 切到 w00076 编排全景，等待首轮 200 蜂群详情确实落入缓存（LoadState 消失、画布可见）
        host.querySelector<HTMLButtonElement>('[data-testid="now-view-swarm-w00076"]')!.click();
        await waitUntil(
            "首轮 w00076 蜂群详情 200 缓存就绪",
            () =>
                host.querySelector('[data-testid="now-work-swarm-loadstate"]') === null
                && host.querySelector('[data-testid="now-swarm-stale-banner"]') === null,
            {timeoutMs: 3_000},
        );

        // 次轮可见性恢复触发蜂群重取并遭遇 500 失败：顶部出现“沿用…的数据”与“重试”按钮
        shouldFail = true;
        nowTick = 2;
        Object.defineProperty(document, "visibilityState", {value: "visible", configurable: true});
        document.dispatchEvent(new Event("visibilitychange"));
        await waitUntil(
            "次轮失败后显示沿用旧数据的失效提示条",
            () => host.querySelector('[data-testid="now-swarm-stale-banner"]') !== null,
            {timeoutMs: 3_000},
        );
        const banner = host.querySelector('[data-testid="now-swarm-stale-banner"]')!;
        expect(banner.textContent).toContain("蜂群状态更新失败");
        expect(banner.textContent).toContain("当前沿用");
        const retryBtn = host.querySelector<HTMLButtonElement>('[data-testid="now-swarm-stale-retry"]');
        expect(retryBtn).not.toBeNull();

        // 恢复 200 后点击“重试”：失效提示条消失
        shouldFail = false;
        retryBtn!.click();
        await waitUntil(
            "点击重试成功后失效提示条消失",
            () => host.querySelector('[data-testid="now-swarm-stale-banner"]') === null,
            {timeoutMs: 3_000},
        );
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

    test("顶部「此刻在动」实时直达条：0 席在动时自动收隐不占位", async () => {
        const emptyHost = await mountNow(nowData({}));
        expect(emptyHost.querySelector('[data-testid="swarm-active-strip"]')).toBeNull();
    });

    test("顶部「此刻在动 N 席」实时直达条：有在动显模型短标且点卡展开 L2、单项目显示跨项目直达链接且零「未经调度」", async () => {
        // 全仓 2 席在动（1 席在 w00076、1 席在 w00074），其中 1 席携带 model 字段、1 席回退 agentType
        const w76Id = "w00076-ui-fidelity-and-ux-overhaul";
        const w74Id = "w00074-external-agent-sessions";
        const agW76: LiveAgent = {
            ...agent("s-w76"),
            agentType: "antigravity",
            model: "gemini-4-carbon",
            title: "Stage 2 真机实装：左侧剧情与设定条",
            action: "在读 panel-metrics.css",
            runningMinutes: 14,
            workId: w76Id,
            checkoutRoot: "/repo/.worktree/w76-t05-left-story-s02",
        };
        const agW74: LiveAgent = {
            ...agent("s-w74"),
            agentType: "claude",
            model: null,
            title: "外接 Agent 会话融合",
            action: "在改 session-panel.vue",
            runningMinutes: 6,
            workId: w74Id,
            checkoutRoot: "/repo/.worktree/w74-t03-star",
        };
        const w76State = {
            workId: w76Id,
            source: "standby-config",
            snapshot: {
                runId: "run-w76-strip",
                stateRevision: 1,
                updatedAt: "2026-12-30T02:51:00.000Z",
                lifecyclePhase: "completed",
                title: "UI 还原蜂群",
                integrationBranch: {name: "integration/w76", headSha: "e30b27df", mergedNodeIds: ["S1-Writing"], mergeQueue: []},
                nodes: [],
                handoffSlices: [],
                notifications: [],
                changeRequests: [],
                ownerCommands: [],
                recentEvents: [],
                cockpit: {
                    agents: {active: 0, effectiveCap: 4, hardCap: 16, needsOwner: 0},
                    budget: {availableCalls: 242, totalCalls: 256, auditBudget: {available: 14, allocated: 14}},
                    hostTelemetry: {limitingGate: "none", cpuCores: 8, availableMemoryGiB: 7, totalMemoryGiB: 15, load1m: 1, swapUsedGiB: 0, swapTotalGiB: 8, swapGrowthMiBPerMin: 0},
                    quotas: [],
                    permits: {buildTypecheck: {inUse: 0, limit: 1}, browserPreview: {inUse: 0, limit: 1}},
                },
            },
            topology: {
                swarmId: "w76",
                topologyRevision: 2,
                title: "UI 还原蜂群",
                description: null,
                integrationBranch: "integration/w76",
                integrationWorktreeName: null,
                workRef: {system: "nbdev", workId: w76Id},
                organization: {
                    owner: {label: "主人"},
                    l0Chief: {name: "Chief"},
                    auditGroup: {teamId: "C-Audit", name: "独立验收", subBudget: {allocatedCalls: 14, maxParallelAgents: 2}},
                    l1DomainTeams: [],
                    mergeTrain: {mode: "single-channel", gate1: {name: "G1"}, gate2: {name: "G2"}},
                },
                ownershipPolicy: {pathSyntax: "exact-or-dir-glob", appendSerializedPaths: [], tier0OnlyPaths: [], frozenOverlapGrants: []},
                nodes: [],
            },
            policy: {activeMode: "normal", modes: {}},
            evidenceUrls: {references: {}, captures: {}, captureCategories: {}},
            changeRequestDetails: [],
        };

        ctx.env.respond((call) => {
            if (call.url === `/api/swarm/${w76Id}/state`) return {data: w76State};
            return undefined;
        });

        const host = await mountNow(nowData({
            workingNow: [agW76, agW74],
            swarms: [{
                workId: w76Id,
                workNumber: "w00076",
                title: "UI 还原蜂群",
                lifecyclePhase: "completed",
                source: "standby-config",
                isolatedWritable: true,
                activeAgents: 0,
                externalObserved: 0,
                hardCap: 16,
                totalNodes: 0,
                mergedNodes: 0,
                trainTotal: 0,
                deliveredNodes: 0,
                budgetAvailable: 242,
                budgetTotal: 256,
                readyCrCount: 0,
                auditCrCount: 0,
                needsOwnerCount: 0,
                ownerItems: [],
                awaitingFinalMerge: false,
                updatedAt: "2026-12-30T02:51:00.000Z",
                liveAgentCount: 1,
            }],
        }));

        const strip = host.querySelector('[data-testid="swarm-active-strip"]');
        expect(strip).not.toBeNull();
        expect(strip!.textContent).toContain("此刻在动 2 席");
        expect(strip!.textContent).toContain("Gemini Carbon");
        expect(strip!.textContent).toContain("Claude");
        expect(strip!.textContent).toContain("在读 panel-metrics.css");
        expect(host.textContent).not.toContain("未经调度");

        // 点击直达条中的活跃卡，展开右侧 L2 实况监视窗并高亮对应按钮
        const cardBtn = host.querySelector<HTMLButtonElement>('[data-active-strip-node="agent:s-w76"]')!;
        expect(cardBtn).not.toBeNull();
        cardBtn.click();
        await nextTick();
        expect(cardBtn.getAttribute("aria-pressed")).toBe("true");
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("true");
        expect(host.querySelector('[data-testid="swarm-l2-title"]')?.textContent).toContain("Stage 2 真机实装");
        expect(host.querySelector('[data-testid="swarm-l2-runner"]')?.textContent?.trim()).toBe("Gemini Carbon");

        // 切到单项目 w00076 编排全景：直达条展示本项目的 1 席在动 + 右端温和提示「另有 1 席在其他项目 · 去看此刻 →」
        host.querySelector<HTMLButtonElement>('[data-testid="now-view-swarm-w00076"]')!.click();
        await waitUntil(
            "单项目编排全景直达条展示跨项目提示",
            () => host.querySelector('[data-testid="swarm-active-strip-other"]') !== null,
            {timeoutMs: 3_000},
        );
        const otherLink = host.querySelector<HTMLAnchorElement>('[data-testid="swarm-active-strip-other"]')!;
        expect(otherLink.textContent).toContain("另有 1 席在其他项目");
        expect(otherLink.textContent).toContain("去看此刻");
        otherLink.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-active-strip-count"]')?.textContent).toContain("此刻在动 2 席");
    });

    test("N-S1：选中已完工组内节点后，用户主动点击「收起 N 已完工」应清选中并立即收起该组且不误报结束", async () => {
        const w76Id = "w00076-ui-fidelity-and-ux-overhaul";
        const w76State = {
            workId: w76Id,
            source: "standby-config",
            snapshot: {
                runId: "run-w76-fold",
                stateRevision: 1,
                updatedAt: "2026-12-30T03:00:00.000Z",
                lifecyclePhase: "completed",
                title: "UI 还原蜂群",
                integrationBranch: {name: "integration/w76", headSha: "e30b27df", mergedNodeIds: ["S1-Writing"], mergeQueue: []},
                nodes: [
                    {
                        nodeId: "S1-Writing",
                        title: "写作景定案",
                        parentTeamId: "T1-writing",
                        tier: "tier1_vertical",
                        wave: "W1",
                        kind: "product_track",
                        deliverableKind: "ui_surface",
                        canonicalDependsOn: [],
                        blockedReasons: [],
                        executionStatus: "completed",
                        integrationStatus: "merged",
                        attempts: 1,
                        budgetUsed: 1,
                        lastHeartbeatAt: "2026-12-30T02:40:00.000Z",
                    },
                ],
                handoffSlices: [],
                notifications: [],
                changeRequests: [],
                ownerCommands: [],
                recentEvents: [],
                cockpit: {
                    agents: {active: 0, effectiveCap: 4, hardCap: 16, needsOwner: 0},
                    budget: {availableCalls: 242, totalCalls: 256, auditBudget: {available: 14, allocated: 14}},
                    hostTelemetry: {limitingGate: "none", cpuCores: 8, availableMemoryGiB: 7, totalMemoryGiB: 15, load1m: 1, swapUsedGiB: 0, swapTotalGiB: 8, swapGrowthMiBPerMin: 0},
                    quotas: [],
                    permits: {buildTypecheck: {inUse: 0, limit: 1}, browserPreview: {inUse: 0, limit: 1}},
                },
            },
            topology: {
                swarmId: "w76",
                topologyRevision: 2,
                title: "UI 还原蜂群",
                description: null,
                integrationBranch: "integration/w76",
                integrationWorktreeName: null,
                workRef: {system: "nbdev", workId: w76Id},
                organization: {
                    owner: {label: "主人"},
                    l0Chief: {name: "Chief"},
                    auditGroup: {teamId: "C-Audit", name: "独立验收", subBudget: {allocatedCalls: 14, maxParallelAgents: 2}},
                    l1DomainTeams: [
                        {teamId: "T1-writing", name: "写作与世界", ownedPaths: [], subBudget: {allocatedCalls: 10, maxParallelAgents: 2}},
                    ],
                    mergeTrain: {mode: "single-channel", gate1: {name: "G1"}, gate2: {name: "G2"}},
                },
                ownershipPolicy: {pathSyntax: "exact-or-dir-glob", appendSerializedPaths: [], tier0OnlyPaths: [], frozenOverlapGrants: []},
                nodes: [
                    {id: "S1-Writing", title: "写作景定案", parentTeamId: "T1-writing", tier: "tier1_vertical", wave: "W1", kind: "product_track", deliverableKind: "ui_surface", dependsOn: [], ownedPaths: []},
                ],
            },
            policy: {activeMode: "normal", modes: {}},
            evidenceUrls: {references: {}, captures: {}, captureCategories: {}},
            changeRequestDetails: [],
        };

        ctx.env.respond((call) => {
            if (call.url === `/api/swarm/${w76Id}/state`) return {data: w76State};
            return undefined;
        });

        const host = await mountNow(nowData({
            swarms: [{
                workId: w76Id,
                workNumber: "w00076",
                title: "UI 还原蜂群",
                lifecyclePhase: "completed",
                source: "standby-config",
                isolatedWritable: true,
                activeAgents: 0,
                externalObserved: 0,
                hardCap: 16,
                totalNodes: 1,
                mergedNodes: 1,
                trainTotal: 1,
                deliveredNodes: 1,
                budgetAvailable: 242,
                budgetTotal: 256,
                readyCrCount: 0,
                auditCrCount: 0,
                needsOwnerCount: 0,
                ownerItems: [],
                awaitingFinalMerge: false,
                updatedAt: "2026-12-30T03:00:00.000Z",
                liveAgentCount: 0,
            }],
        }));

        const squadId = `${w76Id}::T1-writing`;
        await waitUntil(
            "纯已完工分组默认收折",
            () => host.querySelector(`[data-toggle-squad-completed="${squadId}"]`) !== null,
            {timeoutMs: 3_000},
        );
        const toggleBtn = () => host.querySelector<HTMLButtonElement>(`[data-toggle-squad-completed="${squadId}"]`)!;
        expect(toggleBtn().textContent).toContain("展开 1 已完工");

        // 1) 展开该组并选中组内节点 S1-Writing
        toggleBtn().click();
        await nextTick();
        const nodeBtn = host.querySelector<HTMLButtonElement>(`[data-node-id="${w76Id}::S1-Writing"]`)!;
        expect(nodeBtn).not.toBeNull();
        nodeBtn.click();
        await nextTick();
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("true");
        expect(toggleBtn().textContent).toContain("收起 1 已完工");

        // 2) 主动点击「收起 1 已完工」：应清掉选中、关闭监视窗并立刻收折该组，绝不误报“已结束”
        toggleBtn().click();
        await nextTick();
        expect(host.querySelector(`[data-node-id="${w76Id}::S1-Writing"]`)).toBeNull();
        expect(toggleBtn().textContent).toContain("展开 1 已完工");
        expect(host.querySelector('[data-testid="swarm-live-inspector"]')?.getAttribute("data-open")).toBe("false");
        expect(host.textContent).not.toContain("已结束");
    });
});
