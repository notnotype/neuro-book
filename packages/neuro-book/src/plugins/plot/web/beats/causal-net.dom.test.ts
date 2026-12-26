/**
 * 因果网图完整页面（`CausalNetPage` + `StoryBeatNet` + `plotBrowserPlugin` 注册）在真实进程内世界服务上的合同测试。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, reactive, ref, shallowRef} from "vue";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import {definitionAt} from "nbook/manifest";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../../backend/plugin";
import {descriptor} from "../../plugin";
import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {drafts} from "../../testing/world";
import {createPlotAuthorClient} from "../author";
import type {PlotAuthorClient} from "../author";
import type {CausalNetPageState} from "../pages";
import {plotCatalogs} from "../text";
import type {TimelineAsk} from "../timeline/jumps";
import CausalHubPage from "../components/beats/CausalHubPage.vue";
import CausalNetPage from "../components/beats/CausalNetPage.vue";
import {createCausalHub} from "./causal-hub";
import {createPlotBeatsSharedStore} from "./shared-store";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "causal-net");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="1" title="第一章"/><chapter id="2" title="第二章"/></binder>');
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

async function setupWorld(): Promise<{
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly other: Awaited<ReturnType<CanonNodeWorld["window"]>>;
}> {
    venue = await canonNodeWorld(tmp, {
        project: [
            definitionAt("project", storageDescriptor, storageBackendPlugin),
            definitionAt("project", descriptor, plotProjectPlugin),
        ],
    });
    let capturedReads: CanonReads | null = null;
    let capturedClient: PlotAuthorClient | null = null;
    await venue.window("mine", [{
        id: "test.causal-net-probe",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: canonReadsKey}],
            activate: (ctx) => {
                capturedReads = ctx.services.require(canonReadsKey);
                capturedClient = createPlotAuthorClient(() => ctx.remote);
                return {};
            },
        }],
    }]);
    const other = await venue.window("other");
    if (!capturedReads || !capturedClient) throw new Error("failed to capture canon reads / plot client");
    return {reads: capturedReads, client: capturedClient, other};
}

describe("因果网图界面（plot.causal-net）", () => {
    it("空世界线展示建第一拍引导，点击后可输入并发布首拍", async () => {
        const {reads, client} = await setupWorld();
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());

        const state = reactive<CausalNetPageState>({worldId: "", direction: "horizontal"});
        const wrapper = mount(CausalNetPage, {
            props: {reads, beatsStore: store, state},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        await waitUntil("空线引导出现", () => wrapper.find("[data-bn-create-first]").exists(), {timeoutMs: 10_000});
        expect(wrapper.text()).toContain("这条世界线还没有拍");

        await wrapper.find("[data-bn-create-first]").trigger("click");
        await waitUntil("行内输入框出现", () => wrapper.find("[data-bn-typing] input, [data-bn-typing] textarea").exists(), {timeoutMs: 8000});

        const input = wrapper.find("[data-bn-typing] input, [data-bn-typing] textarea");
        await input.setValue("星瑕推开阁楼的窗");
        await input.trigger("keydown", {key: "Enter"});

        await waitUntil(
            "第一拍落盘到真实世界",
            () => (store.beatState(MAIN_LINE)?.beats.some((b) => b.text === "星瑕推开阁楼的窗") ?? false),
            {timeoutMs: 10_000},
        );
        await waitUntil("画布渲染出新拍节点", () => wrapper.find("[data-layout-ready='true']").exists(), {timeoutMs: 10_000});
        expect(wrapper.find("[data-bn-empty-line]").exists()).toBe(false);
        expect(store.past.value.length).toBe(1);
    });

    it("加载真实世界的多拍与一场戏，支持选中、跳拍命令与在编辑一拍窗口修改后撤销", async () => {
        const {reads, client, other} = await setupWorld();
        const labelIds = await publish(other.canon, [
            {
                ref: {kind: "record", id: "tmp:hidden"},
                after: {id: "tmp:hidden", kind: RECORD_IDS.label, version: 1, data: {name: "作者自用", color: "teal", hidden: true}},
            },
            {
                ref: {kind: "record", id: "tmp:shown"},
                after: {id: "tmp:shown", kind: RECORD_IDS.label, version: 1, data: {name: "密信", color: "rose", hidden: false}},
            },
        ]);
        const hiddenLabel = labelIds["tmp:hidden"]!;
        const shownLabel = labelIds["tmp:shown"]!;
        const ids = await publish(other.canon, [
            {
                ref: {kind: "record", id: "tmp:scene1"},
                after: {id: "tmp:scene1", kind: RECORD_IDS.beatScene, version: 1, data: {title: "旧宅夜谈", place: {label: "阁楼"}}},
            },
            {
                ref: {kind: "change", id: "tmp:b1"},
                after: drafts.change("tmp:b1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "星瑕发现密信",
                    booked: false,
                    marks: [{kind: MARK_IDS.inScene, version: 1, scene: "tmp:scene1"}, {kind: MARK_IDS.labels, version: 1, labels: [hiddenLabel, shownLabel]}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:b2"},
                after: drafts.change("tmp:b2", {kind: "chapter", chapter: "1", key: 2}, {
                    text: "决定隐瞒妹妹",
                    booked: false,
                    causedBy: [{change: "tmp:b1", note: "怕妹妹卷入危险"}],
                    marks: [{kind: MARK_IDS.inScene, version: 1, scene: "tmp:scene1"}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:b3"},
                after: drafts.change("tmp:b3", {kind: "chapter", chapter: "2", key: 1}, {
                    text: "次日清晨离家",
                    booked: false,
                    causedBy: [{change: "tmp:b2"}],
                    marks: [{kind: MARK_IDS.labels, version: 1, labels: [hiddenLabel]}],
                }),
            },
        ]);
        const b1 = ids["tmp:b1"]!;
        const b3 = ids["tmp:b3"]!;

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        // 模拟通过命令 nbook.plot.open-causal-net({beat: b3}) 打开并直达指定拍
        store.requestBeatJump(b3);

        const state = reactive<CausalNetPageState>({worldId: "", direction: "horizontal"});
        const wrapper = mount(CausalNetPage, {
            props: {reads, beatsStore: store, state},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        await waitUntil(
            "ELK 排版就绪",
            () => {
                const net = wrapper.find("[data-beat-net]");
                return net.exists() && net.attributes("data-layout-ready") === "true";
            },
            {timeoutMs: 12_000},
        );
        expect(wrapper.find("[data-beat-net]").attributes("data-selected")).toBe(b3);
        expect(Number(wrapper.find("[data-beat-net]").attributes("data-placed-count"))).toBe(3);
        expect(Number(wrapper.find("[data-beat-net]").attributes("data-scene-count"))).toBe(1);

        // 隐藏的标签不画圆点、不写名字：b1 先标了隐藏的、再标“密信”，b3 只有隐藏的
        const b1Row = wrapper.find(`[data-scene-row="${b1}"]`);
        expect((b1Row.element as HTMLElement).style.getPropertyValue("--bns-bar-hue")).toBe(store.beatState(MAIN_LINE)!.tags.find((t) => t.name === "密信")!.hue);
        expect(b1Row.attributes("title")).toContain("密信");
        expect(b1Row.attributes("title")).not.toContain("作者自用");
        expect(wrapper.text()).not.toContain("作者自用");
        // 场里 b1 是 b2 的前因：两行之间有小箭头
        expect(b1Row.find("[data-row-link-mark]").exists()).toBe(true);

        // 打开编辑一拍窗口并修改 b3 的一句话
        store.openBeatEditor("causal-net", b3, "text");
        await waitUntil("编辑一拍窗口打开", () => document.querySelector("[data-bn-edit]") !== null, {timeoutMs: 8000});
        const textInput = document.querySelector<HTMLInputElement>("[data-bn-edit-text] input, input[data-bn-edit-text]");
        expect(textInput).not.toBeNull();
        textInput!.value = "次日清晨悄悄离家";
        textInput!.dispatchEvent(new Event("input", {bubbles: true}));
        textInput!.dispatchEvent(new Event("blur", {bubbles: true}));

        await waitUntil(
            "一句话写入真实世界",
            () => store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b3)?.text === "次日清晨悄悄离家",
            {timeoutMs: 10_000},
        );

        // 撤销回到旧文本
        expect(await store.undo("causal-net")).toBe(true);
        expect(store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b3)?.text).toBe("次日清晨离家");
    });

    it("因果景五个页签：首访才读取，切回因果网后后台页签停放为 display:none、释放读取句柄、推迟时间轴选中重排，并恢复滚动与分叉浮窗（输出 33）", async () => {
        // 模拟真实浏览器对 display:none（.chp-pane.is-parked）量出 0×0 盒子，其余按宽桌面画布返回尺寸
        for (const [name, size] of [["clientWidth", 1360], ["clientHeight", 840], ["offsetWidth", 340]] as const) {
            const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
            Object.defineProperty(HTMLElement.prototype, name, {
                configurable: true,
                get(this: HTMLElement) {
                    return this.closest(".chp-pane.is-parked") !== null ? 0 : size;
                },
            });
            cleanups.push(() => (original === undefined ? Reflect.deleteProperty(HTMLElement.prototype, name) : Object.defineProperty(HTMLElement.prototype, name, original)));
        }

        const {reads, client: rawClient, other} = await setupWorld();
        const calls = {ledger: 0, secretsPage: 0, actorLens: 0, goals: 0, timeline: 0};
        const client: PlotAuthorClient = {
            call: (method, input) => {
                if (method === "ledger") calls.ledger += 1;
                else if (method === "goals") calls.goals += 1;
                else if (method === "secrets") {
                    const peopleArg = (input as {readonly people?: readonly string[]}).people;
                    // 因果网岛头演员视角未选人时传空数组只取候选，知情表页缺省不传 people
                    if (Array.isArray(peopleArg) && peopleArg.length === 0) calls.actorLens += 1;
                    else calls.secretsPage += 1;
                }
                return rawClient.call(method, input);
            },
            canonRead: (method, input) => {
                if (method === "timeline") calls.timeline += 1;
                return rawClient.canonRead(method, input);
            },
            beats: rawClient.beats,
        };

        const basis = {kind: "author"} as const;
        const people = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:jin"}, after: drafts.person("tmp:jin", "星瑾")},
        ]);
        const xia = people["tmp:xia"]!;
        const jin = people["tmp:jin"]!;
        const secretIds = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:sec"}, after: drafts.point("tmp:sec", "软禁真相", xia)},
            {ref: {kind: "entry", id: "tmp:fs"}, after: drafts.foreshadow("tmp:fs", "阁楼旧钥匙", {相关: [{id: xia}]})},
        ]);
        await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:goal"}, after: drafts.goal("tmp:goal", "查清兄长行踪", jin, {基于: [{id: secretIds["tmp:sec"]!}]})},
        ]);
        const beatIds = await publish(other.canon, [
            {
                ref: {kind: "change", id: "tmp:b1"},
                after: drafts.change("tmp:b1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "阁楼落锁",
                    booked: false,
                    when: [{kind: "date", era: "ad", year: 2026, month: "m1", day: 3, basis}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:b2"},
                after: drafts.change("tmp:b2", {kind: "chapter", chapter: "2", key: 1}, {
                    text: "雪夜重逢",
                    booked: false,
                    causedBy: [{change: "tmp:b1", note: "钥匙留在窗台"}],
                    when: [{kind: "date", era: "ad", year: 2026, month: "m1", day: 9, basis}],
                }),
            },
        ]);
        const b1 = beatIds["tmp:b1"]!;
        const b2 = beatIds["tmp:b2"]!;

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const state = reactive<CausalNetPageState>({worldId: "", direction: "horizontal"});
        const hub = createCausalHub({hosted: () => true});
        const activeDocument = ref("");
        const ask = shallowRef<TimelineAsk | null>(null);

        const wrapper = mount(
            defineComponent({
                setup: () => () =>
                    h(CausalHubPage, {
                        reads,
                        client,
                        beatsStore: store,
                        state,
                        hub,
                        open: () => undefined,
                        openArrange: () => undefined,
                        timeline: {jumps: {}, activeDocument, ask},
                    }),
            }),
            {
                global: {provide: provideText(port)},
                attachTo: document.body,
            },
        );
        cleanups.push(() => wrapper.unmount());

        await waitUntil(
            "因果网排版完成",
            () => {
                const net = wrapper.find("[data-beat-net]");
                return net.exists() && net.attributes("data-layout-ready") === "true";
            },
            {timeoutMs: 12_000},
        );
        // 首访前另外四个页签都不挂载、不发后台表读取（只有因果网自己的演员视角取一次候选）
        expect(wrapper.find('[data-causal-hub-pane="ledger"]').exists()).toBe(false);
        expect(calls.ledger).toBe(0);
        expect(calls.secretsPage).toBe(0);
        expect(calls.goals).toBe(0);
        expect(calls.timeline).toBe(0);

        const clickTab = async (tab: "net" | "ledger" | "secrets" | "goals" | "timeline") => {
            await wrapper.find(`[data-causal-hub-tabs] [data-value="${tab}"]`).trigger("click");
            await nextTick();
        };

        // 依次刷过伏笔轴 -> 知情表 -> 目标表 -> 时间轴，并记录滚动偏移
        await clickTab("ledger");
        await waitUntil("伏笔脉络轴加载", () => wrapper.findAll("[data-fs-lane]").length === 1, {timeoutMs: 10_000});
        const fsScroller = wrapper.find("[data-fs-timeline]").element as HTMLElement;
        fsScroller.scrollTop = 144;
        fsScroller.scrollLeft = 96;

        await clickTab("secrets");
        await waitUntil("知情表加载", () => wrapper.findAll("[data-secret-row]").length === 1, {timeoutMs: 10_000});

        await clickTab("goals");
        await waitUntil("目标表加载", () => wrapper.findAll("[data-goal]").length === 1, {timeoutMs: 10_000});

        await clickTab("timeline");
        await waitUntil("时间轴画布加载", () => wrapper.find(`[data-tl-beat="${b1}"]`).exists(), {timeoutMs: 10_000});
        expect(calls.ledger).toBeGreaterThan(0);
        expect(calls.secretsPage).toBeGreaterThan(0);
        expect(calls.goals).toBeGreaterThan(0);
        expect(calls.timeline).toBeGreaterThan(0);
        await wrapper.find(`[data-tl-beat="${b1}"]`).trigger("click");
        expect(wrapper.find(`[data-tl-beat="${b1}"]`).classes()).toContain("is-chosen");

        // 时间轴分叉浮窗：未填内容切走就关掉；填了一半切走收起、回来还在
        await wrapper.find("button[data-tl-fork]").trigger("click");
        await waitUntil("建分叉浮窗打开", () => document.body.querySelector("[data-tl-fork-name]") !== null);
        await clickTab("net");
        await waitUntil("未填过的建分叉浮窗随切页签关闭", () => document.body.querySelector("[data-tl-fork-name]") === null);
        await clickTab("timeline");
        await nextTick();
        expect(document.body.querySelector("[data-tl-fork-name]")).toBeNull();

        await wrapper.find("button[data-tl-fork]").trigger("click");
        await waitUntil("再次打开建分叉浮窗", () => document.body.querySelector("[data-tl-fork-name]") !== null);
        const forkInputHolder = document.body.querySelector<HTMLElement>("[data-tl-fork-name]")!;
        const forkInput = (forkInputHolder instanceof HTMLInputElement ? forkInputHolder : forkInputHolder.querySelector("input"))!;
        forkInput.value = "雨夜回溯线";
        forkInput.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();

        // 切回因果网：四个后台页签均停放为 is-parked（display: none）且带 inert，脏分叉浮窗暂时收起
        await clickTab("net");
        await waitUntil("分叉浮窗不在因果网上浮着", () => document.body.querySelector("[data-tl-fork-name]") === null);
        for (const key of ["ledger", "secrets", "goals", "timeline"] as const) {
            const pane = wrapper.find(`[data-causal-hub-pane="${key}"]`);
            expect(pane.classes()).toContain("is-parked");
            expect(getComputedStyle(pane.element).display).toBe("none");
            expect(pane.attributes("inert")).toBeDefined();
        }
        // 因果网自身未因后台停放/唤醒误判成窄版
        expect(wrapper.find("[data-beat-net]").classes()).not.toContain("is-narrow");

        // 在因果网切换选中到 b2：后台时间轴不跟着重排 DOM，切回时间轴才同步
        store.select(b2, "causal-net");
        await nextTick();
        expect(wrapper.find(`[data-tl-beat="${b2}"]`).classes()).not.toContain("is-chosen");

        // 在因果网发生世界写入：后台已释放句柄的四个页签不重发 RPC
        const callsBeforeWrite = {...calls};
        const prevVersion = store.snapshot.value!.version;
        await publish(other.canon, [
            {
                ref: {kind: "change", id: "tmp:b3"},
                after: drafts.change("tmp:b3", {kind: "chapter", chapter: "2", key: 2}, {
                    text: "黎明出城",
                    booked: false,
                    causedBy: [{change: b2}],
                }),
            },
        ]);
        await waitUntil("世界版本推进并同步到因果网", () => (store.snapshot.value?.version ?? 0) > prevVersion, {timeoutMs: 10_000});
        await nextTick();
        expect(calls.ledger).toBe(callsBeforeWrite.ledger);
        expect(calls.secretsPage).toBe(callsBeforeWrite.secretsPage);
        expect(calls.goals).toBe(callsBeforeWrite.goals);
        expect(calls.timeline).toBe(callsBeforeWrite.timeline);

        // 模拟 Blink 在 display:none 期间重置滚动区偏移，切回伏笔轴后应恢复到离场前保存的滚动位置且保留已渲染行
        fsScroller.scrollTop = 0;
        fsScroller.scrollLeft = 0;
        await clickTab("ledger");
        await waitUntil("伏笔轴滚动偏移恢复", () => fsScroller.scrollTop === 144 && fsScroller.scrollLeft === 96);
        expect(wrapper.findAll("[data-fs-lane]")).toHaveLength(1);

        // 切回时间轴：新选中的 b2 立即同步点亮，填了一半的分叉浮窗原样回来
        await clickTab("timeline");
        await waitUntil("时间轴重读并同步选中 b2", () => wrapper.find(`[data-tl-beat="${b2}"]`).classes().includes("is-chosen"), {timeoutMs: 10_000});
        await waitUntil("填了一半的分叉浮窗恢复", () => {
            const restored = document.body.querySelector<HTMLElement>("[data-tl-fork-name]");
            const input = restored instanceof HTMLInputElement ? restored : restored?.querySelector("input");
            return input?.value === "雨夜回溯线";
        });
    });
});
