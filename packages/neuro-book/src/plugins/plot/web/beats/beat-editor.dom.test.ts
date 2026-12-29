/**
 * 剧情共用状态、撤销栈与「编辑一拍」窗口（docs/specs/plot/beat-editor.md）在进程内真实世界服务与剧情项目入口上的合同测试。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {computed, defineComponent, h, ref} from "vue";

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
import {composeCreateBeat} from "../../core/beats/beats";
import {RECORD_IDS} from "../../shared/declarations";
import {drafts} from "../../testing/world";
import {createPlotAuthorClient} from "../author";
import type {PlotAuthorClient} from "../author";
import {plotCatalogs} from "../text";
import StoryBeatNetEdit from "../components/beats/StoryBeatNetEdit.vue";
import {useRealBeatEditHost} from "./beat-edit-host";
import {createPlotBeatsSharedStore} from "./shared-store";
import {buildBeatIndex, buildWorldView, solveBeatTimes} from "./story-beat-model";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "beat-editor");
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
        id: "test.plot-beats-probe",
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

describe("共用状态、真修订撤销栈与编辑一拍窗口（plot.beat-editor）", () => {
    it("加载真实世界拍数据，经编辑一拍窗口修改一句话、新建并挂接标签、写入中文时间，并真实撤销与还原摆放", async () => {
        const {reads, client, other} = await setupWorld();
        const ids = await publish(other.canon, [
            {
                ref: {kind: "record", id: "tmp:pov1"},
                after: {id: "tmp:pov1", kind: RECORD_IDS.perspective, version: 1, data: {name: "星瑕", color: "indigo", order: 0}},
            },
            {
                ref: {kind: "change", id: "tmp:b1"},
                after: drafts.change("tmp:b1", {kind: "chapter", chapter: "1", key: 1}, {text: "深夜敲门", booked: false}),
            },
            {
                ref: {kind: "change", id: "tmp:b2"},
                after: drafts.change("tmp:b2", {kind: "chapter", chapter: "1", key: 2}, {text: "妹妹开门", booked: false, causedBy: [{change: "tmp:b1"}]}),
            },
        ]);
        const b1 = ids["tmp:b1"]!;
        const b2 = ids["tmp:b2"]!;

        const openedRev: string[] = [];
        const store = createPlotBeatsSharedStore(reads, client, {openRevision: (id) => openedRev.push(id)});
        cleanups.push(() => store.dispose());

        const loaded = await store.ensureLoaded(true);
        expect(loaded.ok).toBe(true);
        expect(store.beatState(MAIN_LINE)?.beats.map((b) => b.text)).toEqual(["深夜敲门", "妹妹开门"]);

        // 挂载编辑一拍窗口并停靠到宿主容器
        const dock = document.createElement("div");
        dock.id = "edit-dock";
        document.body.appendChild(dock);

        const worldId = ref(MAIN_LINE);
        const beatId = ref<string | null>(b1);
        store.openBeatEditor("causal-net", b1);

        const state = computed(() => {
            void store.dataRevision.value;
            return store.beatState(worldId.value);
        });
        const idx = computed(() => (state.value ? buildBeatIndex(state.value) : null));
        const view = computed(() => (idx.value ? buildWorldView(idx.value, worldId.value) : null));
        const times = computed(() => (idx.value && view.value ? solveBeatTimes(idx.value, view.value) : null));

        const host = useRealBeatEditHost({
            store,
            origin: "causal-net",
            worldId,
            beatId,
            state,
            idx,
            view,
            times,
            onStartPick: () => undefined,
            onGoBeat: (id) => {
                beatId.value = id;
            },
        });

        const HostView = defineComponent({
            setup: () => () => h(StoryBeatNetEdit, {
                open: store.editWindow.value.open,
                data: host.panel.value,
                pickAt: null,
                dock: "#edit-dock",
                width: 420,
                maxHeight: 600,
                parse: host.parse,
                preview: host.preview,
                tellings: host.tellings.value,
                perspectives: host.perspectives.value,
                fieldErrors: host.fieldErrors.value,
                onClose: () => store.closeBeatEditor(),
                onText: host.handlers.text,
                onDescription: host.handlers.description,
                onCertainty: host.handlers.certainty,
                onBooked: host.handlers.booked,
                onOpening: host.handlers.opening,
                onEnding: host.handlers.ending,
                onStandalone: host.handlers.standalone,
                onTags: host.handlers.tags,
                onTagCreateAttach: host.handlers.tagCreateAttach,
                onTagUpdate: host.handlers.tagUpdate,
                onTagDelete: host.handlers.tagDelete,
                onTimeAdd: host.handlers.timeAdd,
                onTimeRemove: host.handlers.timeRemove,
                onTimeEdge: host.handlers.timeEdge,
            }),
        });

        const wrapper = mount(HostView, {global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());

        await waitUntil("编辑一拍窗口出现", () => document.querySelector("[data-bn-edit]") !== null, {timeoutMs: 8000});

        // 1. 改一句话（真实写入世界并入撤销栈）
        host.handlers.text("深夜轻敲门", b1);
        await waitUntil("一句话更新完成", () => store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b1)?.text === "深夜轻敲门", {timeoutMs: 8000});
        expect(store.past.value.length).toBe(1);

        // 2. 一步新建标签并挂接到 b1
        host.handlers.tagCreateAttach("秘密线");
        await waitUntil("新建并挂接标签完成", () => (store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b1)?.tags.length ?? 0) === 1, {timeoutMs: 8000});
        expect(store.beatState(MAIN_LINE)?.tags.some((t) => t.name === "秘密线")).toBe(true);

        // 3. 写入中文时间（“2025 年 9 月”实时解析为 nb-time date 说法并落盘）
        const parsed = host.parse("2025 年 9 月");
        expect(parsed.length).toBeGreaterThan(0);
        host.handlers.timeAdd(parsed[0]!.statement);
        await waitUntil("时间写入完成", () => (store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b1)?.when.length ?? 0) === 1, {timeoutMs: 8000});

        // 4. 撤销时间 + 撤销新建并挂接标签（两样一步全回）
        expect(await store.undo("causal-net")).toBe(true);
        expect(store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b1)?.when.length).toBe(0);
        expect(await store.undo("causal-net")).toBe(true);
        expect(store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b1)?.tags.length).toBe(0);

        // 5. 画布摆放写入与撤销（经 nbook.plot/beats 真实存储）
        const placed = await store.runPlacementWrite({
            label: "手摆",
            origin: "causal-net",
            mutate: (prev) => ({
                shape: 1,
                lines: {...prev.lines, [MAIN_LINE]: {crossOrder: [[b2, b1]], freePositions: {}}},
            }),
        });
        expect(placed.ok).toBe(true);
        expect(store.beatState(MAIN_LINE)?.crossOrder).toEqual([[b2, b1]]);
        expect(await store.undo("causal-net")).toBe(true);
        expect(store.beatState(MAIN_LINE)?.crossOrder).toBeUndefined();

        // 6. 撤销遇到外部依赖（plot.beat-editor 验收 4）：建一拍 N，随后外部给另一拍加上以 N 为前因的修订；撤销“建 N”被拒并拿下栈顶，再撤销回退前一步“改一句话”
        const created = await store.runWorldWrite({
            label: "建拍 N",
            origin: "causal-net",
            line: MAIN_LINE,
            compose: (ctx) => composeCreateBeat(ctx, {text: "新拍 N"}),
        });
        expect(created.ok).toBe(true);
        const beatN = created.ok ? created.ids[created.createdId!]! : "";
        await publish(other.canon, [
            {
                ref: {kind: "change", id: "tmp:after-n"},
                after: drafts.change("tmp:after-n", {kind: "chapter", chapter: "2", key: 1}, {text: "后续拍", causedBy: [{change: beatN}]}),
            },
        ]);
        const blocked = await store.undo("causal-net");
        expect(blocked).toBe(false);
        expect(store.past.value.length).toBe(1);
        expect(store.notice.value?.tone).toBe("warn");
        expect(store.notice.value?.action?.label).toBe("看那次修订");
        store.notice.value?.action?.run();
        expect(openedRev.length).toBe(1);
        // 再次撤销应作用于栈里上一步（“改一句话”回退到“深夜敲门”）
        expect(await store.undo("causal-net")).toBe(true);
        expect(store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b1)?.text).toBe("深夜敲门");
    });

    it("修改在场人物时保留既有 mentioned 与马甲（as），mentioned 加入在场栏晋升为单条 present，且选入马甲不重复", async () => {
        const {reads, client, other} = await setupWorld();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:p1"}, after: drafts.person("tmp:p1", "星瑕")},
            {ref: {kind: "entry", id: "tmp:p2"}, after: drafts.person("tmp:p2", "幕后人")},
            {ref: {kind: "entry", id: "tmp:p3"}, after: drafts.person("tmp:p3", "星瑾")},
            {ref: {kind: "entry", id: "tmp:alias1"}, after: drafts.person("tmp:alias1", "夜行客", {sameAs: "tmp:p1"})},
            {ref: {kind: "entry", id: "tmp:alias2"}, after: drafts.person("tmp:alias2", "灰袍客", {sameAs: "tmp:p2"})},
            {ref: {kind: "entry", id: "tmp:alias3"}, after: drafts.person("tmp:alias3", "白衣人", {sameAs: "tmp:p3"})},
            {
                ref: {kind: "change", id: "tmp:beat"},
                after: drafts.change("tmp:beat", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "雨夜试探",
                    booked: false,
                    cast: [
                        {who: "tmp:p1", role: "present", as: "tmp:alias1"},
                        {who: "tmp:p2", role: "mentioned", as: "tmp:alias2"},
                    ],
                }),
            },
        ]);
        const p1 = ids["tmp:p1"]!;
        const p2 = ids["tmp:p2"]!;
        const p3 = ids["tmp:p3"]!;
        const alias1 = ids["tmp:alias1"]!;
        const alias2 = ids["tmp:alias2"]!;
        const alias3 = ids["tmp:alias3"]!;
        const beat = ids["tmp:beat"]!;

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        expect((await store.ensureLoaded(true)).ok).toBe(true);

        // participants 只投影 present 成员（不含 mentioned）。
        expect(store.beatState(MAIN_LINE)?.beats.find((b) => b.id === beat)?.participants).toEqual(["星瑕"]);

        const worldId = ref(MAIN_LINE);
        const beatId = ref<string | null>(beat);
        store.openBeatEditor("causal-net", beat);
        const state = computed(() => {
            void store.dataRevision.value;
            return store.beatState(worldId.value);
        });
        const idx = computed(() => (state.value ? buildBeatIndex(state.value) : null));
        const view = computed(() => (idx.value ? buildWorldView(idx.value, worldId.value) : null));
        const times = computed(() => (idx.value && view.value ? solveBeatTimes(idx.value, view.value) : null));
        const host = useRealBeatEditHost({
            store,
            origin: "causal-net",
            worldId,
            beatId,
            state,
            idx,
            view,
            times,
            onStartPick: () => undefined,
            onGoBeat: (id) => {
                beatId.value = id;
            },
        });

        // 1. 保留星瑕并新增星瑾：星瑕保留马甲 alias1，幕后人保持 mentioned + alias2 不丢。
        host.handlers.participants(["星瑕", "星瑾"]);
        await waitUntil(
            "首次在场人物更新完成",
            () => (store.beatState(MAIN_LINE)?.beats.find((b) => b.id === beat)?.participants.length ?? 0) === 2,
            {timeoutMs: 8000},
        );
        expect(store.snapshot.value?.changes.find((c) => c.id === beat)?.cast).toEqual([
            {who: p1, role: "present", as: alias1},
            {who: p3, role: "present"},
            {who: p2, role: "mentioned", as: alias2},
        ]);

        // 2. 把原 mentioned（带马甲 alias2）的幕后人加入在场栏，同时混选星瑾本体与其马甲白衣人：
        //    - 幕后人晋升为单条 present 且保留 as: alias2，不残留重复 mentioned；
        //    - 星瑾与其马甲白衣人按本体归一去重，合并保留 as: alias3。
        host.handlers.participants(["星瑕", "幕后人", "星瑾", "白衣人"]);
        await waitUntil(
            "晋升与马甲归一更新完成",
            () => (store.snapshot.value?.changes.find((c) => c.id === beat)?.cast?.every((m) => m.role === "present") ?? false)
                && (store.snapshot.value?.changes.find((c) => c.id === beat)?.cast?.length ?? 0) === 3,
            {timeoutMs: 8000},
        );
        expect(store.snapshot.value?.changes.find((c) => c.id === beat)?.cast).toEqual([
            {who: p1, role: "present", as: alias1},
            {who: p2, role: "present", as: alias2},
            {who: p3, role: "present", as: alias3},
        ]);
    });
});
