/**
 * IDE 模式全书剧情载体（F-1 准全屏沉浸大画布浮层、F-2/F-3 切换）与原生 `nb-layout`「本章剧情」视图
 * 在进程内真实世界服务上的 DOM 合同测试。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {nextTick, ref} from "vue";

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
import {plotCatalogs} from "../text";
import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import ChapterVellum from "../components/beats/ChapterVellum.vue";
import PlotCanvasOverlay from "../components/beats/PlotCanvasOverlay.vue";
import {createPlotCanvasOverlayController, type PlotCanvasMode} from "./canvas-overlay";
import {firstBinderChapterId, parseBinderChapterId} from "./chapter-address";
import {createPlotBeatsSharedStore} from "./shared-store";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "ide-carriers");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(
        join(tmp, "Book", "manuscripts.binder", "binder.xml"),
        '<binder nextId="4"><chapter id="1" title="雨夜初遇"/><chapter id="2" title="旧信浮现"/><chapter id="3" title="钟楼对峙"/></binder>',
    );
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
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
        id: "test.ide-carriers-probe",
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

async function seedBeats(other: Awaited<ReturnType<CanonNodeWorld["window"]>>) {
    return publish(other.canon, [
        {
            ref: {kind: "record", id: "tmp:pov1"},
            after: {id: "tmp:pov1", kind: RECORD_IDS.perspective, version: 1, data: {name: "星瑕", color: "indigo", order: 0}},
        },
        {
            ref: {kind: "entry", id: "tmp:fs1"},
            after: drafts.foreshadow("tmp:fs1", "星石碎片来历", {种类: "mystery"}),
        },
        {
            ref: {kind: "change", id: "tmp:b1"},
            after: drafts.change("tmp:b1", {kind: "chapter", chapter: "1", key: 1}, {
                text: "星瑕在雨夜收到匿名密信",
                booked: false,
                told: [{source: "outline", chapter: "1", order: 1, anchor: "雨夜密信", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: "tmp:pov1"}]}],
            }),
        },
        {
            ref: {kind: "change", id: "tmp:b2"},
            after: drafts.change("tmp:b2", {kind: "chapter", chapter: "2", key: 1}, {
                text: "拆开旧信发现妹妹失踪线索",
                booked: false,
                causedBy: [{change: "tmp:b1"}],
                told: [{source: "outline", chapter: "2", order: 1, anchor: "旧信线索", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: "tmp:pov1"}]}],
            }),
        },
        {
            ref: {kind: "change", id: "tmp:b3"},
            after: drafts.change("tmp:b3", {kind: "chapter", chapter: "2", key: 2}, {
                text: "在钟楼暗格找到星石碎片",
                booked: false,
                causedBy: [{change: "tmp:b2"}],
                told: [{
                    source: "outline",
                    chapter: "2",
                    order: 2,
                    anchor: "钟楼星石",
                    marks: [{kind: MARK_IDS.node, version: 1, foreshadow: "tmp:fs1", role: "payoff", note: "点出碎片暗纹"}],
                }],
            }),
        },
        {
            ref: {kind: "decision", id: "tmp:d1"},
            after: {
                id: "tmp:d1",
                status: "pending",
                text: "第 2 章是否揭露寄信人真实身份",
                due: "2",
                candidates: ["先留悬念", "当场揭穿"],
                about: [],
                hints: [],
            },
        },
    ]);
}

describe("活页夹章节地址解析", () => {
    it("解析活页夹里的章节文件，挪进子文件夹的也认；拒绝别的文件", () => {
        expect(parseBinderChapterId("project://manuscripts.binder/00001-好哥哥真难当.md")).toBe("1");
        expect(parseBinderChapterId("project://manuscripts.binder/00012-钟楼.md")).toBe("12");
        expect(parseBinderChapterId("project://manuscripts.binder/binder.xml")).toBeNull();
        expect(parseBinderChapterId("project://notes/00001-草稿.md")).toBeNull();
        expect(parseBinderChapterId("project://manuscripts.binder/sub/00001-嵌套.md")).toBe("1");
        expect(parseBinderChapterId("project://manuscripts.binder/00001-目录/草稿.md")).toBeNull();
        expect(parseBinderChapterId("")).toBeNull();
        expect(firstBinderChapterId(["project://notes/a.md", "project://manuscripts.binder/00003-第三章.md"])).toBe("3");
    });
});

describe("F-1 准全屏剧情大画布浮层（PlotCanvasOverlay）", () => {
    it("支持开关、三视图切换、Esc 优先关编辑窗再关大浮层并恢复正文焦点，以及移至标签页与右分屏对照", async () => {
        const {reads, client, other} = await setupWorld();
        const ids = await seedBeats(other);
        const b1 = ids["tmp:b1"]!;

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());

        // 模拟底层的正文编辑器可聚焦元素
        const proseEl = document.createElement("div");
        proseEl.tabIndex = 0;
        proseEl.setAttribute("data-mock-prose", "true");
        document.body.appendChild(proseEl);
        proseEl.focus();
        expect(document.activeElement).toBe(proseEl);

        let fallbackFocusCalls = 0;
        const controller = createPlotCanvasOverlayController({
            onRestoreEditorFocus: () => {
                fallbackFocusCalls += 1;
            },
        });
        const movedTabs: PlotCanvasMode[] = [];
        const splitRightCalls: PlotCanvasMode[] = [];

        const wrapper = mount(PlotCanvasOverlay, {
            props: {
                reads,
                beatsStore: store,
                controller,
                onMoveToTab: (m) => movedTabs.push(m),
                onOpenSplitRight: (m) => splitRightCalls.push(m),
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        // 初始关闭
        expect(document.querySelector("[data-plot-canvas-overlay]")).toBeNull();

        // 呼出 F-1 浮层（记录 proseEl 焦点）
        controller.openOverlay({mode: "causal-net"});
        await waitUntil("F-1 浮层打开并渲染因果网", () => document.querySelector("[data-plot-canvas-stage='causal-net'] [data-beat-net]") !== null, {timeoutMs: 12_000});

        // 切到「章节编排」
        const modeRadios = document.querySelectorAll<HTMLElement>("[data-plot-canvas-modes] [role='radio']");
        expect(modeRadios.length).toBe(3);
        modeRadios[1]!.click();
        await waitUntil("浮层切换到章节编排", () => document.querySelector("[data-plot-canvas-stage='arrange'] [data-story-beat-arrange]") !== null, {timeoutMs: 12_000});

        // 收起章节编排的侧栏，切去因果网再回来：仍然收着，不回到缺省
        const sideToggle = () => document.querySelector<HTMLElement>("[data-plot-canvas-stage='arrange'] [data-ba-region='head'] [data-ba-side-toggle]");
        expect(sideToggle()!.getAttribute("aria-pressed")).toBe("true");
        sideToggle()!.click();
        await nextTick();
        expect(sideToggle()!.getAttribute("aria-pressed")).toBe("false");
        modeRadios[0]!.click();
        await waitUntil("切回因果网", () => document.querySelector("[data-plot-canvas-stage='causal-net'] [data-beat-net]") !== null, {timeoutMs: 12_000});
        modeRadios[1]!.click();
        await waitUntil("再切到章节编排", () => sideToggle() !== null, {timeoutMs: 12_000});
        expect(sideToggle()!.getAttribute("aria-pressed")).toBe("false");

        // 切到「双视图对照」：两侧同时挂真实因果网与章节编排
        modeRadios[2]!.click();
        await waitUntil(
            "双视图对照同时渲染因果网与章节编排",
            () => document.querySelector("[data-plot-canvas-pane='causal-net'] [data-beat-net]") !== null
                && document.querySelector("[data-plot-canvas-pane='arrange'] [data-story-beat-arrange]") !== null,
            {timeoutMs: 12_000},
        );

        // 当「编辑这一拍」打开时按 Esc：优先关闭编辑窗口，不误关大浮层
        store.select(b1, "causal-net");
        store.openBeatEditor("causal-net", b1, "text");
        await nextTick();
        expect(store.editWindow.value.open).toBe(true);
        // 把焦点放到浮层根（非输入框）按 Esc
        document.querySelector<HTMLElement>("[data-plot-canvas-overlay] section")?.focus();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(store.editWindow.value.open).toBe(false);
        expect(controller.open.value).toBe(true);

        // 焦点在输入框内按 Esc：不误关大浮层
        const tempInput = document.createElement("input");
        document.querySelector("[data-plot-canvas-overlay]")!.appendChild(tempInput);
        tempInput.focus();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(controller.open.value).toBe(true);
        tempInput.remove();

        // 编辑窗已关且焦点不在输入框时按 Esc：关闭大浮层并无痛恢复焦点到 proseEl
        document.querySelector<HTMLElement>("[data-plot-canvas-overlay] section")?.focus();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("Esc 关闭浮层并将焦点交回呼出前的正文元素", () => !controller.open.value && document.activeElement === proseEl, {timeoutMs: 5000});
        expect(fallbackFocusCalls).toBe(0);

        // 再次打开并点击「移至标签页」
        controller.openOverlay({mode: "arrange"});
        await waitUntil("浮层再次打开", () => document.querySelector("[data-plot-canvas-to-tab]") !== null, {timeoutMs: 8000});
        document.querySelector<HTMLButtonElement>("[data-plot-canvas-to-tab]")!.click();
        await nextTick();
        expect(controller.open.value).toBe(false);
        expect(movedTabs).toEqual(["arrange"]);

        // 再次打开并点击「右分屏对照」
        controller.openOverlay({mode: "causal-net"});
        await waitUntil("浮层再次打开", () => document.querySelector("[data-plot-canvas-split-right]") !== null, {timeoutMs: 8000});
        document.querySelector<HTMLButtonElement>("[data-plot-canvas-split-right]")!.click();
        await nextTick();
        expect(controller.open.value).toBe(false);
        expect(splitRightCalls).toEqual(["causal-net"]);
    });
});

describe("原生 nb-layout 视图「本章剧情」（ChapterCheatView）", () => {
    it("自动跟随活动章节切换同步拍卡与到期决策提醒，支持无正文空态与底条快捷入口", async () => {
        const {reads, client, other} = await setupWorld();
        await seedBeats(other);

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());

        const activeDocument = ref("");
        const canvasCalls: Array<unknown> = [];
        const splitCalls: Array<string | undefined> = [];

        const wrapper = mount(ChapterCheatView, {
            props: {
                reads,
                client,
                beatsStore: store,
                activeDocument,
                onOpenCanvas: (opts) => canvasCalls.push(opts),
                onOpenArrangeSplit: (ch) => splitCalls.push(ch),
                onOpenLedger: () => undefined,
                onOpenDecisions: () => undefined,
                onOpenModels: () => undefined,
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        // 1. 尚未打开正文时显示友好空态与章节快捷选择
        await waitUntil("空态与快捷章出现", () => wrapper.find("[data-cheat-empty]").exists() && wrapper.find("[data-cheat-pick-chapter='1']").exists(), {timeoutMs: 10_000});

        // 2. 切到第 1 章正文：自动跟随显示第 1 章拍卡
        activeDocument.value = "project://manuscripts.binder/00001-雨夜初遇.md";
        await waitUntil(
            "跟随第 1 章",
            () => wrapper.find("[data-cheat-head]").exists() && wrapper.text().includes("星瑕在雨夜收到匿名密信"),
            {timeoutMs: 10_000},
        );
        expect(wrapper.find("[data-plot-chapter-cheat]").attributes("data-cheat-chapter")).toBe("1");
        expect(wrapper.findAll("[data-cheat-beat]").length).toBe(1);

        // 3. 切到第 2 章正文：自动跟随显示第 2 章 2 张拍卡与到期决策提醒
        activeDocument.value = "project://manuscripts.binder/00002-旧信浮现.md";
        await waitUntil(
            "跟随第 2 章并拉出到期决策提醒",
            () => wrapper.find("[data-plot-chapter-cheat]").attributes("data-cheat-chapter") === "2"
                && wrapper.findAll("[data-cheat-beat]").length === 2
                && wrapper.find("[data-cheat-reminders]").exists(),
            {timeoutMs: 10_000},
        );
        expect(wrapper.text()).toContain("拆开旧信发现妹妹失踪线索");
        expect(wrapper.text()).toContain("在钟楼暗格找到星石碎片");
        expect(wrapper.text()).toContain("第 2 章是否揭露寄信人真实身份");

        // 4. 快捷底条触发大画布与右分屏编排，并带上当前第 2 章
        await wrapper.find("[data-cheat-open-canvas]").trigger("click");
        await wrapper.find("[data-cheat-split-arrange]").trigger("click");
        expect(canvasCalls).toEqual([{mode: "causal-net", chapterId: "2"}]);
        expect(splitCalls).toEqual(["2"]);

        // 5. 换页签：本章的拍没写人物，人物一页说清楚，不留空白
        await wrapper.find("[data-tab-value='people']").trigger("click");
        await waitUntil("人物一页", () => wrapper.find("[data-cheat-pane='people']").exists());
        expect(wrapper.find("[data-cheat-beats]").exists()).toBe(false);
    });

    it("人物与知情：列本章在场的人，误信的写出相信的是什么；底栏打开“谁知道什么”", async () => {
        const {reads, client, other} = await setupWorld();
        const seeded = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:jin"}, after: drafts.person("tmp:jin", "星瑾")},
            {ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:secret1"}, after: drafts.point("tmp:secret1", "星瑕入狱真相", "tmp:xia")},
            {
                ref: {kind: "change", id: "tmp:ch1"},
                after: drafts.change("tmp:ch1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "星瑾在家中枯等多年",
                    cast: [{who: "tmp:jin", role: "present"}],
                    patches: [
                        {op: "listAdd", at: {entry: "tmp:jin", path: "know.知情"}, value: {id: "tmp:secret1", 程度: "misbelieves", 他以为的: "哥哥那几年只是不想回家"}},
                    ],
                    told: [{source: "outline", chapter: "1", order: 1, anchor: "枯等"}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:ch2"},
                after: drafts.change("tmp:ch2", {kind: "chapter", chapter: "2", key: 1}, {
                    text: "星瑾与星瑕在钟楼对峙",
                    cast: [{who: "tmp:jin", role: "present"}, {who: "tmp:xia", role: "present"}],
                    told: [{source: "outline", chapter: "2", order: 1, anchor: "对峙"}],
                }),
            },
        ]);

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());

        const activeDocument = ref("project://manuscripts.binder/00002-旧信浮现.md");
        let openSecretsCalls = 0;

        const wrapper = mount(ChapterCheatView, {
            props: {
                reads,
                client,
                beatsStore: store,
                activeDocument,
                onOpenCanvas: () => undefined,
                onOpenArrangeSplit: () => undefined,
                onOpenLedger: () => undefined,
                onOpenDecisions: () => undefined,
                onOpenModels: () => undefined,
                onOpenSecrets: () => {
                    openSecretsCalls += 1;
                },
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        await waitUntil("拍读出来", () => wrapper.find("[data-tab-value='people']").exists(), {timeoutMs: 12_000});
        await wrapper.find("[data-tab-value='people']").trigger("click");
        await waitUntil(
            "在场人物误信的原句",
            () => wrapper.find("[data-cheat-misbelief]").exists(),
            {timeoutMs: 12_000},
        );
        const jinId = seeded["tmp:jin"]!;
        expect(wrapper.find(`[data-cheat-stage-person="${jinId}"]`).exists()).toBe(true);
        expect(wrapper.find("[data-cheat-misbelief]").text()).toContain("哥哥那几年只是不想回家");
        await wrapper.find("[data-cheat-open-secrets]").trigger("click");
        expect(openSecretsCalls).toBe(1);

        // 换成一个人的眼睛：不在场的也能选，只列他一个，不知道的事也列出来。
        const xiaId = seeded["tmp:xia"]!;
        const choose = async (label: string): Promise<void> => {
            const trigger = wrapper.get("[data-cheat-actor]").element as HTMLElement;
            trigger.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
            trigger.dispatchEvent(new MouseEvent("click", {bubbles: true}));
            await waitUntil(`菜单里有${label}`, () => [...document.querySelectorAll<HTMLElement>("[role='menuitemradio']")].some((item) => item.textContent?.trim() === label));
            [...document.querySelectorAll<HTMLElement>("[role='menuitemradio']")].find((item) => item.textContent?.trim() === label)!.click();
        };
        await choose("星瑕");
        await waitUntil("只剩星瑕", () => wrapper.findAll("[data-cheat-stage-person]").map((item) => item.attributes("data-cheat-stage-person")).join() === xiaId, {timeoutMs: 12_000});
        expect(wrapper.get("[data-cheat-stage-item]").attributes("data-cheat-stage-degree")).toBe("unaware");
        expect(wrapper.get("[data-cheat-actor]").text()).toBe("星瑕");
        await choose("在场的人");
        await waitUntil("在场的人回来", () => wrapper.find(`[data-cheat-stage-person="${jinId}"]`).exists(), {timeoutMs: 12_000});
    });
});

describe("页边的硫酸纸（ChapterVellum）", () => {
    it("跟着正在编辑的章写保密、伏笔与拍；只看一个人时留他的；换章跟着换，编辑的不是章时说明", async () => {
        const {reads, client, other} = await setupWorld();
        const seeded = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:jin"}, after: drafts.person("tmp:jin", "星瑾")},
            {ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:secret1"}, after: drafts.point("tmp:secret1", "星瑕入狱真相", "tmp:xia")},
            {ref: {kind: "entry", id: "tmp:fs1"}, after: drafts.foreshadow("tmp:fs1", "星石碎片来历", {种类: "mystery"})},
            {
                ref: {kind: "change", id: "tmp:ch1"},
                after: drafts.change("tmp:ch1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "星瑾在家中枯等多年",
                    cast: [{who: "tmp:jin", role: "present"}],
                    patches: [{op: "listAdd", at: {entry: "tmp:jin", path: "know.知情"}, value: {id: "tmp:secret1", 程度: "misbelieves", 他以为的: "哥哥那几年只是不想回家"}}],
                    told: [{source: "outline", chapter: "1", order: 1, anchor: "枯等", marks: [{kind: MARK_IDS.node, version: 1, foreshadow: "tmp:fs1", role: "plant", note: "窗台上的碎片"}]}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:ch1b"},
                after: drafts.change("tmp:ch1b", {kind: "chapter", chapter: "1", key: 2}, {
                    text: "星瑕独自走过旧桥",
                    cast: [{who: "tmp:xia", role: "present"}],
                    told: [{source: "outline", chapter: "1", order: 2, anchor: "旧桥"}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:ch2"},
                after: drafts.change("tmp:ch2", {kind: "chapter", chapter: "2", key: 1}, {
                    text: "两人在钟楼对峙",
                    cast: [{who: "tmp:xia", role: "present"}],
                    told: [{source: "outline", chapter: "2", order: 1, anchor: "对峙"}],
                }),
            },
        ]);
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const activeDocument = ref("project://manuscripts.binder/00001-雨夜初遇.md");
        const wrapper = mount(ChapterVellum, {props: {reads, client, beatsStore: store, activeDocument, onOpenModels: () => undefined}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        const beatsShown = (): string[] => wrapper.findAll("[data-vellum-note='beat'] .cv-name").map((item) => item.text());

        await waitUntil("第 1 章的条目", () => wrapper.find("[data-vellum-note='foreshadow']").exists(), {timeoutMs: 12_000});
        expect(beatsShown()).toEqual(["星瑾在家中枯等多年", "星瑕独自走过旧桥"]);
        expect(wrapper.get("[data-vellum-note='foreshadow']").text()).toContain("窗台上的碎片");

        await wrapper.get(`[data-vellum-people] [data-tab-value="${seeded["tmp:jin"]!}"]`).trigger("click");
        expect(beatsShown()).toEqual(["星瑾在家中枯等多年"]);

        activeDocument.value = "project://manuscripts.binder/00002-旧信浮现.md";
        // 第 2 章没有星瑾：按全部看。
        await waitUntil("第 2 章的拍", () => beatsShown().join() === "两人在钟楼对峙", {timeoutMs: 12_000});
        expect(wrapper.find("[data-vellum-note='foreshadow']").exists()).toBe(false);

        activeDocument.value = "project://notes/草稿.md";
        await nextTick();
        expect(wrapper.find("[data-vellum-empty]").exists()).toBe(true);
        expect(wrapper.find("[data-vellum-note]").exists()).toBe(false);
        await wrapper.get("[data-vellum-close]").trigger("click");
        expect(wrapper.emitted("close")).toHaveLength(1);
    });

    it("写前简报：真实的剧情服务拼好这一章的秘密与在场的人，换页签还在，剧情改了标成不是最新的；没有正文的一章体检写明原因", async () => {
        const {reads, client, other} = await setupWorld();
        const seeded = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:jin"}, after: drafts.person("tmp:jin", "星瑾")},
            {ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:secret1"}, after: drafts.point("tmp:secret1", "星瑕入狱真相", "tmp:xia", {保密: "secret"})},
            {
                ref: {kind: "change", id: "tmp:ch1"},
                after: drafts.change("tmp:ch1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "星瑾在家中枯等多年",
                    booked: false,
                    cast: [{who: "tmp:jin", role: "present"}, {who: "tmp:xia", role: "present"}],
                    patches: [{op: "listAdd", at: {entry: "tmp:jin", path: "know.知情"}, value: {id: "tmp:secret1", 程度: "suspects"}}],
                    told: [{source: "outline", chapter: "1", order: 1, anchor: "枯等"}],
                }),
            },
        ]);
        expect(seeded["tmp:ch1"]).toBeTruthy();
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const wrapper = mount(ChapterCheatView, {
            props: {reads, client, beatsStore: store, activeDocument: ref("project://manuscripts.binder/00001-雨夜初遇.md"), onOpenCanvas: () => undefined, onOpenArrangeSplit: () => undefined, onOpenLedger: () => undefined, onOpenDecisions: () => undefined, onOpenModels: () => undefined},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());
        await waitUntil("两行出现", () => wrapper.find("[data-brief-generate]").exists(), {timeoutMs: 12_000});
        const state = (): string | undefined => wrapper.get("[data-chapter-brief]").attributes("data-brief-state");
        await wrapper.get("[data-brief-generate]").trigger("click");
        await waitUntil("简报拼好", () => state() === "ready", {timeoutMs: 12_000});
        expect(wrapper.get("[data-brief-block='secrets']").text()).toContain("星瑕入狱真相");
        expect(wrapper.get("[data-brief-block='people']").text()).toContain("星瑾");
        // 写给写手的说明不列给作者看。
        expect(wrapper.get("[data-brief-block='people']").text()).not.toContain("以下是动机");

        await wrapper.get("[data-cheat-tabs] [data-tab-value='people']").trigger("click");
        await wrapper.get("[data-cheat-tabs] [data-tab-value='beats']").trigger("click");
        expect(wrapper.find("[data-brief-block='secrets']").exists()).toBe(true);

        await publish(other.canon, [{ref: {kind: "entry", id: "tmp:new"}, after: drafts.person("tmp:new", "老周")}]);
        await waitUntil("剧情改过", () => state() === "outdated", {timeoutMs: 12_000});
        expect(wrapper.find("[data-brief-block='secrets']").exists()).toBe(true);

        const check = wrapper.get("[data-chapter-check]");
        await waitUntil("读到还没体检", () => check.attributes("data-check-phase") === "none", {timeoutMs: 12_000});
        await wrapper.get("[data-check-run]").trigger("click");
        // 场地里第 1 章没有正文：服务拒绝，不调模型。
        await waitUntil("写明原因", () => check.attributes("data-check-failure") === "chapter-empty", {timeoutMs: 12_000});
        expect(wrapper.get("[data-chapter-check] [data-loop-status]").text()).toBe("这一章还没有正文，写完再体检");
    });
});
