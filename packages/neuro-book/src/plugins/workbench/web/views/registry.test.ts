/**
 * 视图注册表（docs/specs/workbench/views.md 输出 1–6、8、13，验收 2、3、5、6）：真实内核的浏览器实例，拥有者插件用产品的
 * 贡献点校验与 `ViewRegistry`，宿主能力用产品的 `createWindowPlugins` 接在插件观察者上。贡献方插件按开关失败、
 * 自己关闭激活作用域、加载时等测试放行，这些都是插件自己的真实代码路径。
 */

import {afterEach, describe, expect, it} from "bun:test";

import {computed, shallowRef} from "@vue/reactivity";
import {defineComponent} from "vue";
import type {Component} from "vue";

import type {Application} from "@notnotype/nb-runtime/application";
import type {ActivationContext, ContributionDescriptor, ContributionHandle, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {Text} from "@notnotype/nb-ui/text";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createApplication} from "nbook/application";
import {createWindowPlugins} from "nbook/web/host/window-plugins";

import {viewsPoint, WORKBENCH_VIEWS_POINT} from "../../shared/views";
import type {ViewDeclaration} from "../../shared/views";
import {VIEW_ENTRY, VIEW_HEAD, VIEW_OWN_HEAD, VIEW_RAIL} from "../../shared/contracts";
import type {ViewEntryFace, ViewRailBounds} from "../../shared/contracts";
import type {ViewImplementation} from "../contracts";
import {regionContainers} from "../state/containers";
import {defaultLayoutDoc} from "../state/default-tree";
import {ViewRegistry} from "./registry";

const started: Application[] = [];

afterEach(async () => {
    for (const application of started.splice(0)) await application.stop();
});

function declaration(name: string, order?: number): ViewDeclaration {
    return {title: {"zh-CN": name, "en-US": name}, icon: "i-lucide-square", location: "sidebar", layout: "scroll", ...(order === undefined ? {} : {order})};
}

interface Owner {
    registry: ViewRegistry | null;
    context: ActivationContext | null;
    reports: string[];
    /** 接收者预占某一项时让测试持住串行锁（真实接收者没有 prepare，这里在产品接收者外加一层）。 */
    prepare?: (handle: ContributionHandle<ViewDeclaration, ViewImplementation>) => Promise<void> | void;
}

/** 拥有者：定义贡献点、在激活时建注册表；与产品的工作台入口同一接法。 */
function ownerPlugin(owner: Owner, plugins: () => ReturnType<typeof createWindowPlugins>["capability"]): PluginDefinition {
    return {
        id: "test.owner",
        contributionPoints: [viewsPoint],
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            receives: [WORKBENCH_VIEWS_POINT],
            activate: (context) => {
                owner.context = context;
                owner.registry = new ViewRegistry(context.declarations.list<ViewDeclaration>(WORKBENCH_VIEWS_POINT), plugins(), context.signal, (message) => owner.reports.push(message));
                const receiver = owner.registry.receiver();
                return {receivers: {[WORKBENCH_VIEWS_POINT]: owner.prepare === undefined ? receiver : {...receiver, prepare: owner.prepare}}};
            },
        }],
    };
}

interface ContributorControl {
    fail: boolean;
    context: ActivationContext | null;
    load: () => Promise<Component>;
    badge?: () => number | null;
    titleSuffix?: ViewImplementation["titleSuffix"];
    /** 实现申请标题区（输出 19）。 */
    head?: boolean;
    /** 实现声明浮动窗里自绘头（同条的“自绘头”）。 */
    ownHead?: {readonly band: number};
    /** 实现声明的视图段（输出 21）。 */
    rail?: unknown;
    /** 右栏顶头里的样子（输出 27）。 */
    entry?: () => ViewEntryFace;
}

const Sample = defineComponent({name: "SampleView", render: () => null});

/** `orders` 给部分视图写 `order`，其余不写。 */
function contributor(id: string, views: ReadonlyArray<string>, control: ContributorControl, extra: Partial<PluginDefinition["entries"][number]> = {}, orders: Readonly<Record<string, number>> = {}): PluginDefinition {
    return {
        id,
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            contributions: views.map((view) => ({capability: WORKBENCH_VIEWS_POINT, id: view, declaration: declaration(view, orders[view])})),
            activate: (context) => {
                if (control.fail) throw new Error("样例入口按开关激活失败");
                control.context = context;
                const badge = control.badge;
                const implementation: ViewImplementation = {load: () => control.load(), ...(badge === undefined ? {} : {badge: () => badge()}), ...(control.titleSuffix === undefined ? {} : {titleSuffix: control.titleSuffix}), ...(control.head === true ? {[VIEW_HEAD]: true as const} : {}), ...(control.ownHead === undefined ? {} : {[VIEW_OWN_HEAD]: control.ownHead}), ...(control.rail === undefined ? {} : {[VIEW_RAIL]: control.rail as ViewRailBounds}), ...(control.entry === undefined ? {} : {[VIEW_ENTRY]: control.entry})};
                return {contributions: {[WORKBENCH_VIEWS_POINT]: Object.fromEntries(views.map((view) => [view, implementation]))}};
            },
            ...extra,
        }],
    };
}

async function start(plugins: ReadonlyArray<PluginDefinition>, prepare?: Owner["prepare"]): Promise<{application: Application; registry: ViewRegistry; owner: Owner}> {
    const owner: Owner = {registry: null, context: null, reports: [], prepare};
    let application: Application | null = null;
    const feed = createWindowPlugins(() => application?.plugins ?? null, (error) => {
        throw error;
    });
    application = createApplication(
        {identity: {location: "browser", instanceId: "views-registry"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {plugins: [ownerPlugin(owner, () => feed.capability), ...plugins], requiredPlugins: ["test.owner"], gates: [], observers: {plugins: feed}},
    );
    started.push(application);
    await application.startup;
    if (owner.registry === null) throw new Error("拥有者没有激活");
    return {application, registry: owner.registry, owner};
}

/**
 * 入口关闭自己这一代的激活作用域（`context.scope` 是它下面的入口工作作用域，单关它会等别处借用它的资源）。这是
 * 内核里入口正常停止的真实路径：声明仍在，交付项以 `scope-closed` 撤回。
 */
async function stopEntry(toggle: ContributorControl): Promise<void> {
    expect((await toggle.context?.scope.parent?.close())?.status).toBe("closed");
}

function control(overrides: Partial<ContributorControl> = {}): ContributorControl {
    return {fail: false, context: null, load: async () => Sample, ...overrides};
}

describe("视图注册表", () => {
    it("视图计数：不加载视图就能读、随贡献方的状态重算；只交回正整数，抛错按没有计数并只记一次诊断（views.md 输出 17）", async () => {
        const count = shallowRef<number | null>(2);
        let loads = 0;
        let broken = false;
        const {registry, owner} = await start([contributor("test.badge", ["test.badge.view"], control({load: async () => {
            loads += 1;
            return Sample;
        }, badge: () => {
            if (broken) throw new Error("badge failed");
            return count.value;
        }}))]);
        const shown = computed(() => registry.badge("test.badge.view"));
        expect(shown.value).toBe(2);
        count.value = 5;
        expect(shown.value).toBe(5);
        for (const value of [0, -1, 2.5, null]) {
            count.value = value;
            expect(registry.badge("test.badge.view")).toBeNull();
        }
        broken = true;
        expect(registry.badge("test.badge.view")).toBeNull();
        expect(registry.badge("test.badge.view")).toBeNull();
        expect(owner.reports.filter((report) => report.includes("badge()"))).toHaveLength(1);
        expect(loads).toBe(0);
        expect(registry.badge("test.missing")).toBeNull();
    });

    it("右栏顶头里的样子：不加载视图就能读、随贡献方的状态重算；抛错按没声明并只记一次诊断；第三方视图读得出是哪个插件的（views.md 输出 27）", async () => {
        const waiting = shallowRef(1);
        let broken = false;
        const {registry, owner} = await start([
            contributor("test.entry", ["test.entry.view"], control({entry: () => {
                if (broken) throw new Error("entry failed");
                return {title: "星璃", waiting: waiting.value};
            }})),
            contributor("test.plain", ["test.plain.view"], control()),
        ]);
        const shown = computed(() => registry.entryOf("test.entry.view"));
        expect(shown.value).toEqual({title: "星璃", waiting: 1});
        waiting.value = 3;
        expect(shown.value?.waiting).toBe(3);
        broken = true;
        expect(registry.entryOf("test.entry.view")).toBeNull();
        expect(registry.entryOf("test.entry.view")).toBeNull();
        expect(owner.reports.filter((report) => report.includes("entry face failed"))).toHaveLength(1);
        expect([registry.entryOf("test.plain.view"), registry.entryOf("test.missing")]).toEqual([null, null]);
        expect([registry.pluginOf("test.plain.view"), registry.pluginOf("test.missing")]).toEqual(["test.plain", null]);
    });

    it("标题后的文字：不加载视图就能读、随贡献方的状态重算；不是文字的、抛错的按没有（views.md 输出 17）", async () => {
        const suffix = shallowRef<unknown>(null);
        let broken = false;
        const {registry, owner} = await start([contributor("test.suffix", ["test.suffix.view"], control({titleSuffix: () => {
            if (broken) throw new Error("suffix failed");
            return suffix.value as Text | null;
        }}))]);
        const shown = computed(() => registry.titleSuffix("test.suffix.view"));
        expect(shown.value).toBeNull();
        suffix.value = "（全部）";
        expect(shown.value).toBe("（全部）");
        suffix.value = 3;
        expect(shown.value).toBeNull();
        broken = true;
        expect(registry.titleSuffix("test.suffix.view")).toBeNull();
        expect(registry.titleSuffix("test.suffix.view")).toBeNull();
        expect(owner.reports.filter((report) => report.includes("titleSuffix()"))).toHaveLength(1);
    });

    it("缺省收起与权重只认内置视图的：第三方写了也从目录里去掉", () => {
        const written = (plugin: string) => ({id: `${plugin}.view`, plugin, entry: "browser", declaration: {...declaration(plugin), collapsed: true, weight: 100}}) as unknown as ContributionDescriptor<ViewDeclaration>;
        const registry = new ViewRegistry([written("nbook.sample"), written("test.sample")], null, new AbortController().signal);
        expect(registry.catalog.get("nbook.sample.view")).toMatchObject({collapsed: true, weight: 100});
        expect(registry.catalog.get("test.sample.view")?.collapsed).toBeUndefined();
        expect(registry.catalog.get("test.sample.view")?.weight).toBeUndefined();
    });

    it("视图段：不加载视图就能读，加载结果也带着；形状不合按没声明；撤回后没有（views.md 输出 21）", async () => {
        let loads = 0;
        const bounds = {width: 260, minimum: 200, maximum: 420, chatMinimum: 320};
        const good = control({load: async () => {
            loads += 1;
            return Sample;
        }, rail: bounds});
        const {registry} = await start([contributor("test.rail", ["test.rail.view"], good), contributor("test.bad", ["test.bad.low", "test.bad.nan"], control({rail: {width: 100, minimum: 200, maximum: 420, chatMinimum: 320}}))]);
        expect(registry.railOf("test.rail.view")).toEqual(bounds);
        expect(loads).toBe(0);
        expect(registry.railOf("test.bad.low")).toBeNull();
        expect(await registry.load("test.rail.view")).toMatchObject({status: "loaded", rail: bounds});
        expect(registry.railOf("test.missing")).toBeNull();
        await stopEntry(good);
        expect(registry.railOf("test.rail.view")).toBeNull();
    });

    it("目录来自已接受的声明：没交付的视图也在目录里；不合规则的声明不进目录", async () => {
        const lazy = contributor("test.lazy", ["test.lazy.one"], control(), {activationEvents: []});
        const wrong = contributor("test.wrong", ["other.view"], control());
        const {application, registry} = await start([lazy, wrong]);
        expect([...registry.catalog.keys()]).toEqual(["test.lazy.one"]);
        expect(registry.delivery("test.lazy.one")).toEqual({kind: "declared"});
        expect(application.plugins.contribution(WORKBENCH_VIEWS_POINT, "other.view")[0]?.validation).toEqual({status: "rejected", reason: "invalid-declaration", detail: "贡献 id 要以插件 id test.wrong 加“.”开头：other.view"});
        expect(await registry.load("test.lazy.one")).toEqual({status: "stale"});
    });

    it("没写 order 的第三方视图排在内置视图之后，写了的照写的排（输出 13）", async () => {
        // acme 按 id 排在 nbook 前面：没有这条缺省时，第三方视图会排在内置视图前面。
        const builtin = contributor("nbook.sample", ["nbook.sample.view"], control());
        const third = contributor("acme.sample", ["acme.sample.later", "acme.sample.first"], control(), {}, {"acme.sample.first": 0});
        const {registry} = await start([builtin, third]);
        // 没声明容器的视图各在自己的容器里：侧栏里容器的先后就是视图的先后。
        const order = regionContainers(defaultLayoutDoc(registry.catalog), "sidebar").flatMap((container) => container.views);
        expect(order).toEqual(["acme.sample.first", "nbook.sample.view", "acme.sample.later"]);
    });

    it("交付后可用，每次加载经句柄取实现", async () => {
        let loads = 0;
        const {registry} = await start([contributor("test.views", ["test.views.a"], control({load: async () => {
            loads += 1;
            return Sample;
        }}))]);
        expect(registry.delivery("test.views.a")).toEqual({kind: "available"});
        expect(await registry.load("test.views.a")).toEqual({status: "loaded", component: Sample});
        expect(await registry.load("test.views.a")).toEqual({status: "loaded", component: Sample});
        expect(loads).toBe(2);
    });

    it("实现带标题区的申请标记时，加载结果交回 head；不带的没有（输出 19）", async () => {
        const {registry} = await start([contributor("test.heads", ["test.heads.on"], control({head: true})), contributor("test.plain", ["test.plain.view"], control())]);
        expect(await registry.load("test.heads.on")).toEqual({status: "loaded", component: Sample, head: true});
        expect(await registry.load("test.plain.view")).toEqual({status: "loaded", component: Sample});
    });

    it("实现还声明了自绘头时交回 ownHead；只声明自绘头、没申请标题区的不交回（输出 19 的“自绘头”）", async () => {
        const {registry} = await start([contributor("test.own", ["test.own.on"], control({head: true, ownHead: {band: 40}})), contributor("test.bare", ["test.bare.view"], control({ownHead: {band: 40}}))]);
        expect(await registry.load("test.own.on")).toEqual({status: "loaded", component: Sample, head: true, ownHead: {band: 40}});
        expect(await registry.load("test.bare.view")).toEqual({status: "loaded", component: Sample});
    });

    it("加载失败报 failed，与撤回造成的作废分开", async () => {
        const {registry} = await start([contributor("test.views", ["test.views.a"], control({load: async () => {
            throw new Error("组件模块加载失败");
        }}))]);
        const result = await registry.load("test.views.a");
        expect(result.status).toBe("failed");
        expect(result.status === "failed" && (result.error as Error).message).toBe("组件模块加载失败");
    });

    it("入口激活失败：原位给出原因；消除原因后重试，以新代次交付", async () => {
        const toggle = control({fail: true});
        const {application, registry} = await start([contributor("test.views", ["test.views.a"], toggle, {activationEvents: []})]);
        const delivery = computed(() => registry.delivery("test.views.a"));
        expect(delivery.value).toEqual({kind: "declared"});
        // 入口状态的变化经宿主能力的通知到达：已经求过值的 computed 随之重算。
        expect((await application.plugins.activate({plugin: "test.views", entry: "browser"})).status).toBe("failed");
        expect(delivery.value).toEqual({kind: "entry-failed", detail: "样例入口按开关激活失败"});

        toggle.fail = false;
        expect(await registry.retry("test.views.a")).toEqual({status: "activated"});
        expect(delivery.value).toEqual({kind: "available"});
        expect(application.plugins.entryState({plugin: "test.views", entry: "browser"})?.generation).toBe(2);
        expect(await registry.retry("test.views.a")).toEqual({status: "not-failed"});
        expect(await registry.retry("nope.view")).toEqual({status: "failed", reason: "未登记的视图 nope.view"});
    });

    it("入口受阻：原位给出原因，没有重试", async () => {
        const missing = defineServiceKey<unknown>("test/missing");
        const {registry} = await start([contributor("test.views", ["test.views.a"], control(), {dependencies: [{key: missing}]})]);
        const delivery = registry.delivery("test.views.a");
        expect(delivery.kind).toBe("entry-blocked");
        expect(await registry.retry("test.views.a")).toEqual({status: "not-failed"});
    });

    it("入口停止（scope-closed）：撤回后为 entry-stopped，之后的加载作废", async () => {
        const toggle = control();
        const {registry} = await start([contributor("test.views", ["test.views.a"], toggle)]);
        const delivery = computed(() => registry.delivery("test.views.a"));
        expect(delivery.value.kind).toBe("available");
        await stopEntry(toggle);
        expect(delivery.value).toEqual({kind: "entry-stopped", reason: "scope-closed"});
        expect(await registry.load("test.views.a")).toEqual({status: "stale"});
    });

    it("加载进行中入口停止：结果回来时句柄已撤回，结果作废而不是加载失败", async () => {
        let release: (component: Component) => void = () => undefined;
        let started = false;
        const toggle = control({load: () => new Promise<Component>((resolve) => {
            started = true;
            release = resolve;
        })});
        const {registry} = await start([contributor("test.views", ["test.views.a"], toggle)]);
        const pending = registry.load("test.views.a");
        await waitUntil("加载已经发起", () => started);
        await stopEntry(toggle);
        release(Sample);
        expect(await pending).toEqual({status: "stale"});
    });

    it("入口开始停止、撤回还排在接收者的串行锁后面：交付状态按已停止呈现，这时回来的加载结果作废", async () => {
        let releaseLoad: (component: Component) => void = () => undefined;
        let loading = false;
        const toggle = control({load: () => new Promise<Component>((resolve) => {
            loading = true;
            releaseLoad = resolve;
        })});
        let releaseLock: () => void = () => undefined;
        let holding = false;
        const lock = new Promise<void>((resolve) => {
            releaseLock = resolve;
        });
        const slow = contributor("test.slow", ["test.slow.x"], control(), {activationEvents: []});
        const {application, registry} = await start([contributor("test.views", ["test.views.a"], toggle), slow], (handle) => {
            if (handle.id !== "test.slow.x") return undefined;
            holding = true;
            return lock;
        });
        const pending = registry.load("test.views.a");
        await waitUntil("加载已经发起", () => loading);
        // 另一个贡献方激活，接收者预占它时持住串行锁；甲入口这时开始停止，撤回只能排队。
        const slowActivation = application.plugins.activate({plugin: "test.slow", entry: "browser"});
        await waitUntil("串行锁被持住", () => holding);
        const closing = toggle.context?.scope.parent?.close();
        await waitUntil("甲入口开始停止", () => application.plugins.entryState({plugin: "test.views", entry: "browser"})?.status === "stopping");
        expect(registry.delivery("test.views.a")).toEqual({kind: "entry-stopped", reason: "stopped"});
        releaseLoad(Sample);
        expect(await pending).toEqual({status: "stale"});
        releaseLock();
        expect((await closing)?.status).toBe("closed");
        expect((await slowActivation).status).toBe("activated");
        expect(registry.delivery("test.views.a")).toEqual({kind: "entry-stopped", reason: "scope-closed"});
    });

    it("工作台自己的入口停止（receiver-closed）：进行中的加载作废、之后一律作废；贡献方入口照常、代次不变", async () => {
        let releaseLoad: (component: Component) => void = () => undefined;
        let loading = false;
        const toggle = control({load: () => new Promise<Component>((resolve) => {
            loading = true;
            releaseLoad = resolve;
        })});
        const {application, registry, owner} = await start([contributor("test.views", ["test.views.a"], toggle)]);
        const pending = registry.load("test.views.a");
        await waitUntil("加载已经发起", () => loading);
        expect((await owner.context?.scope.parent?.close())?.status).toBe("closed");
        releaseLoad(Sample);
        expect(await pending).toEqual({status: "stale"});
        expect(registry.delivery("test.views.a")).toEqual({kind: "entry-stopped", reason: "receiver-closed"});
        expect(await registry.load("test.views.a")).toEqual({status: "stale"});
        expect(application.plugins.entryState({plugin: "test.views", entry: "browser"})).toMatchObject({status: "available", generation: 1});
    });

});
