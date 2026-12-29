import {describe, expect, test} from "bun:test";
import {
    arrangeNavWorks,
    byAttention,
    clampNavWidth,
    describeSwarmPosture,
    entryActive,
    foldNavTasks,
    formatSwarmPhase,
    NAV_GROUPS,
    navWidthMax,
    pageTitle,
    railContextForRoute,
    splitNavWorks,
} from "../src/web/host/nav.js";
import type {OverviewTask, OverviewWork, RecordedValue, SwarmSummary} from "../src/web/host/types.js";

/** 左栏的描述表与 Work 树的取舍（t15 阶段 2b，D4）。 */
const recorded = <T extends string>(value: T | null, origin: RecordedValue["origin"] = value === null ? "unset" : "recorded"): RecordedValue<T> => ({value, origin});
const work = (workId: string, status: "active" | "done" | "shelved" | null, updated: string | null, origin?: RecordedValue["origin"], patch: Partial<OverviewWork> = {}) => ({workId, title: workId, status: recorded(status, origin), updated: recorded(updated), tasks: [], waiting: 0, activeLeases: [], ...patch}) as unknown as OverviewWork;
const NOW = new Date("2026-10-14T12:00:00");

describe("Work 树只列活跃的（D4）", () => {
    test("进行中的都列（不管多久没更新）；未标的只列 30 天内更新过的；完成、搁置、更早的、状态写坏的收进“更多”，各自保持原顺序", () => {
        const works = [
            work("w1", "active", "2026-01-01"),
            work("w2", null, "2026-09-14"),
            work("w3", null, "2026-09-13"),
            work("w4", "done", "2026-10-14"),
            work("w5", "shelved", "2026-10-14"),
            work("w6", null, null),
            work("w7", null, "2026-10-14", "invalid"),
            work("w8", "active", null),
        ];
        const {shown, more} = splitNavWorks(works, NOW);
        expect([shown.map((entry) => entry.workId), more.map((entry) => entry.workId)]).toEqual([["w1", "w2", "w8"], ["w3", "w4", "w5", "w6", "w7"]]);
    });
});

describe("Task 多的 Work 缺省收起一部分（开发者 11-05）", () => {
    const task = (number: number, patch: Partial<OverviewTask> = {}) => ({taskId: `t${String(number).padStart(2, "0")}-x`, status: recorded<"done">("done"), waiting: 0, leaseCount: 0, ...patch}) as OverviewTask;
    const numbers = (count: number) => Array.from({length: count}, (_, index) => task(index + 1));
    const ids = (tasks: readonly OverviewTask[]) => tasks.map((entry) => entry.taskId.slice(0, 3));

    test("不超过 8 个不折叠；超过时留最新的 6 个，顺序不变", () => {
        expect(foldNavTasks(numbers(8), null)).toMatchObject({folded: 0});
        const fold = foldNavTasks(numbers(9), null);
        expect([ids(fold.shown), fold.folded]).toEqual([["t04", "t05", "t06", "t07", "t08", "t09"], 3]);
    });

    test("当前 Task、有题待答、有会话在动、进行中的再旧也留着，超过 6 个也不收", () => {
        const tasks = numbers(30);
        tasks[0] = task(1, {waiting: 2});
        tasks[1] = task(2, {leaseCount: 1});
        tasks[2] = task(3, {status: recorded<"active">("active") as OverviewTask["status"]});
        const fold = foldNavTasks(tasks, "t04-x");
        expect(ids(fold.shown)).toEqual(["t01", "t02", "t03", "t04", "t29", "t30"]);
        tasks.splice(4, 3, task(5, {waiting: 1}), task(6, {waiting: 1}), task(7, {waiting: 1}));
        expect(ids(foldNavTasks(tasks, "t04-x").shown)).toEqual(["t01", "t02", "t03", "t04", "t05", "t06", "t07"]);
    });
});

describe("左栏条目的高亮", () => {
    const entry = (key: string) => NAV_GROUPS.flatMap((group) => group.entries).find((item) => item.key === key)!;
    test("首页只在 / 上；此刻同时高亮 /now 与 /swarm/:workId；其余条目在它下面的页也算，但不认前缀相同的别的路径", () => {
        expect([entryActive(entry("home"), "/"), entryActive(entry("home"), "/work/w1")]).toEqual([true, false]);
        expect([
            entryActive(entry("now"), "/now"),
            entryActive(entry("now"), "/swarm/w00076-ui-fidelity-and-ux-overhaul"),
            entryActive(entry("now"), "/work/w00076"),
        ]).toEqual([true, true, false]);
        expect([
            entryActive(entry("sessions"), "/live/sessions"),
            entryActive(entry("artifacts"), "/artifacts"),
            entryActive(entry("artifacts"), "/artifact/w1/t1/a1"),
            entryActive(entry("artifacts"), "/artifactsx"),
        ]).toEqual([true, true, true, false]);
        expect([
            railContextForRoute("/"),
            railContextForRoute("/now"),
            railContextForRoute("/swarm/w00076"),
            railContextForRoute("/work/w00076"),
            railContextForRoute("/artifact/w1/t1/a1"),
            railContextForRoute("/docs"),
            railContextForRoute("/live/runs"),
        ]).toEqual(["home", "now", "now", "works", "artifacts", "docs", "live"]);
    });
});

describe("标签页标题（2e）", () => {
    const works = [{...work("w00022-dev-panel", "active", "2026-10-14"), title: "开发者面板", tasks: [{taskId: "t15-ui-polish", title: "面板界面打磨"}]}] as unknown as OverviewWork[];
    // 页面名来自路由元信息（router.ts 的 meta.title），这里按路由表的写法给。
    const route = (name: string | null, title: string | null, params: Record<string, string> = {}, query: Record<string, string> = {}) => ({name, title, params, query});
    test("“页面名 · nbdev”：页面名取路由元信息；Work、Task 取标题，还没读到时用编号；文档与编辑带文件名；搜索带搜索词", () => {
        expect([
            pageTitle(route("home", "首页"), works),
            pageTitle(route("work", "Work", {workId: "w00022-dev-panel"}), works),
            pageTitle(route("task", "Task", {workId: "w00022-dev-panel", taskId: "t15-ui-polish"}), works),
            pageTitle(route("task", "Task", {workId: "w00022-dev-panel", taskId: "t15-ui-polish"}), null),
            pageTitle(route("artifact", "产物", {workId: "w1", taskId: "-", artifactId: "uxq"}), works),
            pageTitle(route("docs", "文档", {}, {path: "docs/specs/AGENTS.md"}), works),
            pageTitle(route("docs", "文档"), works),
            pageTitle(route("edit", "编辑", {}, {path: "a/b/README.md"}), works),
            pageTitle(route("search", "搜索", {}, {q: "滚动"}), works),
            pageTitle(route("runs", "在跑"), works),
            pageTitle(route("now", "此刻"), works),
            pageTitle(route("swarm", "蜂群总控", {workId: "w00022-dev-panel"}), works),
            pageTitle(route("swarm", "蜂群总控", {workId: "w00022-dev-panel"}), null),
            pageTitle(route(null, null), works),
        ]).toEqual(["首页 · nbdev", "开发者面板 · nbdev", "面板界面打磨 · nbdev", "w00022-dev-panel/t15-ui-polish · nbdev", "uxq · nbdev", "AGENTS.md · nbdev", "文档 · nbdev", "编辑 README.md · nbdev", "搜索 滚动 · nbdev", "在跑 · nbdev", "此刻 · nbdev", "开发者面板 · 蜂群总控 · nbdev", "w00022-dev-panel · 蜂群总控 · nbdev", "nbdev"]);
    });
});

describe("左栏 Work 列表的排列与筛选（t15 阶段 4 第 2 批）", () => {
    const works = [
        work("w1-alpha", "active", "2026-10-01"),
        work("w2-beta", null, "2026-10-13"),
        work("w3-gamma", "done", "2026-10-14"),
        work("w4-delta", "active", "2026-09-01", undefined, {waiting: 2}),
        work("w5-old", null, "2026-01-01", undefined, {title: "很久没动的 Work"} as Partial<OverviewWork>),
    ];
    const ids = (groups: ReturnType<typeof arrangeNavWorks>) => groups.map((group) => [group.key, group.foldable, group.works.map((entry) => entry.workId)]);

    test("有事等我在前：有待答的、进行中的、再按最近更新；首页卡片也用这个顺序", () => {
        expect([...works].sort(byAttention).map((entry) => entry.workId)).toEqual(["w4-delta", "w1-alpha", "w3-gamma", "w2-beta", "w5-old"]);
    });

    test("按编号、最近更新、有事等我都保留 D4 的“更多”；按状态分组时完成的一组缺省收起", () => {
        expect(ids(arrangeNavWorks(works, "number", "", NOW))).toEqual([["shown", false, ["w1-alpha", "w2-beta", "w4-delta"]], ["more", true, ["w3-gamma", "w5-old"]]]);
        expect(ids(arrangeNavWorks(works, "updated", "", NOW))).toEqual([["shown", false, ["w2-beta", "w1-alpha", "w4-delta"]], ["more", true, ["w3-gamma", "w5-old"]]]);
        expect(ids(arrangeNavWorks(works, "status", "", NOW))).toEqual([["active", false, ["w1-alpha", "w4-delta"]], ["unset", false, ["w2-beta", "w5-old"]], ["done", true, ["w3-gamma"]]]);
    });

    test("有事等我在前：待答的、有代理在动的各成一组，搁置的 Work 有人在动也提上来；其余是近期与更多", () => {
        const moving = work("w6-shelved", "shelved", "2026-01-01", undefined, {liveAgents: {inSwarm: 0, outside: 1}} as Partial<OverviewWork>);
        expect(ids(arrangeNavWorks([...works, moving], "attention", "", NOW))).toEqual([
            ["waiting", false, ["w4-delta"]],
            ["moving", false, ["w6-shelved"]],
            ["shown", false, ["w1-alpha", "w2-beta"]],
            ["more", true, ["w3-gamma", "w5-old"]],
        ]);
    });

    test("筛选按编号或标题、不分大小写，筛出来的不再收进“更多”", () => {
        expect(ids(arrangeNavWorks(works, "number", "W3", NOW))).toEqual([["matched", false, ["w3-gamma"]]]);
        expect(ids(arrangeNavWorks(works, "attention", "很久", NOW))).toEqual([["matched", false, ["w5-old"]]]);
    });

    test("含蜂群置顶：带 hasSwarm 的 Work 永远置顶成组且不被收进“更多”，蜂群阶段与态势文案直白准确", () => {
        const withSwarm = [
            ...works,
            work("w00076-ui", "active", "2026-10-12", undefined, {hasSwarm: true}),
            work("w00060-swarm-archive", "done", "2026-02-01", undefined, {hasSwarm: true}),
        ];
        expect(ids(arrangeNavWorks(withSwarm, "swarm", "", NOW))).toEqual([
            ["swarm", false, ["w00076-ui", "w00060-swarm-archive"]],
            ["shown", false, ["w2-beta", "w1-alpha", "w4-delta"]],
            ["more", true, ["w3-gamma", "w5-old"]],
        ]);
        expect(formatSwarmPhase("running", 0)).toEqual({label: "运行中", tone: "running"});
        expect(formatSwarmPhase("running", 2)).toEqual({label: "待你拍板", tone: "warning"});
        expect(formatSwarmPhase("awaiting_owner_merge", 1)).toEqual({label: "待终审放行", tone: "warning"});
        expect(formatSwarmPhase("standby", 0)).toEqual({label: "待命就绪", tone: "neutral"});
        const summary: SwarmSummary = {
            workId: "w00076",
            workNumber: "w00076",
            title: "UI 还原专项",
            lifecyclePhase: "standby",
            source: "standby-config",
            isolatedWritable: true,
            activeAgents: 0,
            hardCap: 32,
            externalObserved: 3,
            totalNodes: 12,
            mergedNodes: 0,
            trainTotal: 10,
            deliveredNodes: 2,
            budgetAvailable: 242,
            budgetTotal: 256,
            readyCrCount: 0,
            auditCrCount: 4,
            needsOwnerCount: 0,
            ownerItems: [],
            awaitingFinalMerge: false,
            updatedAt: "2026-12-29T12:00:00Z",
        };
        expect(describeSwarmPosture(summary)).toBe("共 12 节点（3 个外部交接） · 已交稿 2/12 节点 · 4 项原语待审计查重");
    });
});

describe("左侧导航浮岛宽度", () => {
    test("上限取 440 与视口 38% 中较小的一个，下限 200", () => {
        expect(navWidthMax(1440)).toBe(440);
        expect(navWidthMax(1024)).toBe(389);
        expect(clampNavWidth(120, 1440)).toBe(200);
        expect(clampNavWidth(360, 1440)).toBe(360);
        expect(clampNavWidth(900, 1440)).toBe(440);
        expect(clampNavWidth(440, 1024)).toBe(389);
    });
});
