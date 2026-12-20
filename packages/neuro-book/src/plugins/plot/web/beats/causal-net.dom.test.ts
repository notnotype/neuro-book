/**
 * 因果网图完整页面（`CausalNetPage` + `StoryBeatNet` + `plotBrowserPlugin` 注册）在真实进程内世界服务上的合同测试。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {reactive} from "vue";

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
import CausalNetPage from "../components/beats/CausalNetPage.vue";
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
});
