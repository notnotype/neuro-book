/**
 * S6 双树「故事编排」工作台 DOM 集成测试（docs/specs/plot/author-ui.md 输出 7–9；plan.md 3.6 & 第 8 节）。
 *
 * 覆盖：
 * - 承载树（前史、递归 `<group>` 卷→章、未排章灵感池、原章已移出、点击跳正文无文件轻提示）；
 * - 局部因果自动展开规则（有未接因/跨章边自动展开，纯净章自动收起）与手动开关记忆；
 * - 新建拍默认中性未接因、连续快速新建经 `createIntentQueue` 串行不丢写、切换 `standalone`、新建剧情线；
 * - 未写计划合法原子拆分（原计划 + `tmp:split` + 交接下游前因）与合并（双 `replaces` 边 + 交接下游前因）；
 * - 模式 2 互斥三类待收编（`unlinked`/`rootless`/`dangling`、悬尾未接不提供标日常而提供标完结）、
 *   缩进大纲快捷键（`Enter` / `Tab` / `Shift+Tab` / `Esc` 退出并回焦原行）、多前因 `↳ 另源于`、SVG 画布切换；
 * - 时间倒置非阻断标记与 `[data-inversion-fix-popover]` 修正；
 * - 390px 窄编辑区单栏与左抽屉退化。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {reactive} from "vue";
import type {Component} from "vue";

import type {StoryChange} from "@notnotype/nb-canon/schema";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {CANON_OPEN_CHAPTER_COMMAND} from "nbook/plugins/canon/shared/contracts";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import type {WorkshopPageState} from "./pages";
import {plotBrowserPlugin, WORKSHOP_PAGE} from "./plugin";
import {plotCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "workshop");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(
        join(tmp, "Book", "manuscripts.binder", "binder.xml"),
        '<binder nextId="5"><group title="第一卷"><chapter id="1" title="入学"/><chapter id="2" title="打工"/></group><chapter id="3" title="雨夜"/></binder>',
    );
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

function change(id: string, fields: Partial<StoryChange> & Pick<StoryChange, "text" | "at">): StoryChange {
    return {
        id,
        kind: "plan",
        told: [],
        involves: [],
        lines: [],
        links: [],
        patches: [],
        status: "active",
        by: {kind: "author"},
        ...fields,
    };
}

async function setup() {
    venue = await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    const standIn = pageStandIn();
    await venue.window("mine", [standIn.plugin, definitionAt("browser", descriptor, plotBrowserPlugin)]);
    const other = await venue.window("other");
    const open = async () => {
        const page = standIn.page<WorkshopPageState>(WORKSHOP_PAGE);
        const component: Component = await page.load();
        const context: EditorPageContext<WorkshopPageState> = {recent: [], state: reactive(page.initialState!(undefined)) as WorkshopPageState};
        const wrapper = mount(component, {props: {context}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        return {wrapper, state: context.state};
    };
    return {other, open, standIn};
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    el.value = value;
    el.dispatchEvent(new Event("input", {bubbles: true}));
}

describe("双树故事编排工作台", () => {
    it("渲染卷→章承载树、原章已移出分组，支持局部因果自动展开与手动记忆，无正文文件跳转给轻提示", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "change", id: "tmp:pre"}, after: change("tmp:pre", {kind: "written", text: "旧宅往事", at: {kind: "prehistory", order: 1}})},
            // 第 1 章：仅有日常独立拍（无跨章边、无未接因） -> 切入第 1 章应自动收起局部因果栏
            {ref: {kind: "change", id: "tmp:1a"}, after: change("tmp:1a", {kind: "written", text: "晨跑买早餐", at: {kind: "chapter", chapter: "1", key: 1}, standalone: true})},
            // 第 2 章：有一条未接因拍 -> 切入第 2 章应自动展开局部因果栏
            {ref: {kind: "change", id: "tmp:2a"}, after: change("tmp:2a", {kind: "plan", text: "打工遇到熟人", at: {kind: "chapter", chapter: "2", key: 1}})},
            // 原章已移出（99 不在 binder.xml 中）
            {ref: {kind: "change", id: "tmp:orphan"}, after: change("tmp:orphan", {kind: "plan", text: "旧章残拍", at: {kind: "chapter", chapter: "99", key: 1}})},
            // 未排章灵感池
            {ref: {kind: "change", id: "tmp:idea"}, after: change("tmp:idea", {kind: "plan", text: "天台烟火灵感", at: {kind: "unscheduled"}})},
        ]);
        const id2a = ids["tmp:2a"]!;

        const {wrapper, state} = await open();
        await waitUntil("承载树加载完", () => wrapper.find('[data-carrier-group="第一卷"]').exists(), {timeoutMs: 10_000});

        expect(wrapper.find('[data-plot-page="workshop"]').attributes("data-workshop-mode")).toBe("write");
        expect(wrapper.find('[data-carrier-node="prehistory"]').exists()).toBe(true);
        expect(wrapper.find('[data-carrier-node="chapter:1"]').exists()).toBe(true);
        expect(wrapper.find('[data-carrier-node="unscheduled"]').exists()).toBe(true);
        expect(wrapper.find('[data-carrier-node="orphaned"]').exists()).toBe(true);

        // 切到第 1 章：无跨章边、无未接因 -> 自动收起局部因果
        await wrapper.find('[data-carrier-node="chapter:1"]').trigger("click");
        expect(wrapper.find('[data-plot-page="workshop"]').attributes("data-local-causal-open")).toBe("false");

        // 切到第 2 章：有未接因 -> 自动展开局部因果
        await wrapper.find('[data-carrier-node="chapter:2"]').trigger("click");
        expect(wrapper.find('[data-plot-page="workshop"]').attributes("data-local-causal-open")).toBe("true");
        expect(wrapper.find("[data-local-causal-pane]").exists()).toBe(true);
        expect(wrapper.find(`[data-beat-id="${id2a}"]`).attributes("data-beat-unlinked")).toBe("true");
        // 手动关闭局部因果后应记住本标签选择
        await wrapper.find("[data-toggle-local-causal]").trigger("click");
        expect(state.localCausalManual).toBe(false);
        expect(wrapper.find('[data-plot-page="workshop"]').attributes("data-local-causal-open")).toBe("false");
        expect(wrapper.find("[data-local-causal-pane]").exists()).toBe(false);

        // 点击跳转章节正文（standIn 无正文文件命令实现时返回 no-file 轻提示）
        await wrapper.find('[data-open-chapter="1"]').trigger("click");
        await waitUntil("显示无正文文件轻提示", () => wrapper.find("[data-chapter-notice]").exists());
        expect(CANON_OPEN_CHAPTER_COMMAND).toBe("nbook.canon.open-chapter");

        // 切到原章已移出分组，保留原拍供重新安放
        await wrapper.find('[data-carrier-node="orphaned"]').trigger("click");
        expect(wrapper.text()).toContain("旧章残拍");
    });

    it("模式 1 支持快速连续新建拍串行入队、标为日常、新建剧情线，以及未写计划原子拆分与合并", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "change", id: "tmp:pa"}, after: change("tmp:pa", {kind: "plan", text: "准备夜探仓库", at: {kind: "chapter", chapter: "1", key: 1}})},
            {ref: {kind: "change", id: "tmp:pb"}, after: change("tmp:pb", {kind: "plan", text: "顺路借来手电", at: {kind: "chapter", chapter: "1", key: 2}})},
            {ref: {kind: "change", id: "tmp:pdown"}, after: change("tmp:pdown", {kind: "plan", text: "发现加密箱", at: {kind: "chapter", chapter: "2", key: 1}, causedBy: ["tmp:pa"]})},
        ]);
        const pa = ids["tmp:pa"]!;
        const pb = ids["tmp:pb"]!;
        const pdown = ids["tmp:pdown"]!;

        const {wrapper} = await open();
        await waitUntil("拍流加载完", () => wrapper.find(`[data-beat-id="${pa}"]`).exists(), {timeoutMs: 10_000});

        // 1. 连续提交两条快速新建拍，串行队列保证两条都落盘且默认中性未接因
        await wrapper.find('[data-carrier-node="chapter:3"]').trigger("click");
        const quickInput = wrapper.find<HTMLInputElement>("[data-quick-beat-input] input, input[data-quick-beat-input]");
        const quickForm = wrapper.find("[data-beat-stream] form");
        setInputValue(quickInput.element, "连发第一拍");
        await quickForm.trigger("submit");
        setInputValue(quickInput.element, "连发第二拍");
        await quickForm.trigger("submit");
        await waitUntil("两条快速新建拍都落盘", () => {
            const err = wrapper.find("[data-workshop-queue-error]");
            if (err.exists()) throw new Error(`队列错误：${err.text()}`);
            return wrapper.text().includes("连发第一拍") && wrapper.text().includes("连发第二拍");
        }, {timeoutMs: 10_000});
        const firstCreated = wrapper.findAll("[data-beat-id]").find((node) => node.text().includes("连发第一拍"))!;
        expect(firstCreated.attributes("data-beat-unlinked")).toBe("true");
        const createdId = firstCreated.attributes("data-beat-id")!;

        // 2. 切换 standalone 日常独立拍
        await wrapper.find(`[data-toggle-standalone="${createdId}"]`).trigger("click");
        await waitUntil("已标为日常独立拍", () => wrapper.find(`[data-beat-id="${createdId}"]`).attributes("data-beat-standalone") === "true", {timeoutMs: 10_000});

        // 3. 新建剧情线
        await wrapper.find("[data-workshop-new-line]").trigger("click");
        await waitUntil("新建剧情线弹窗打开", () => document.querySelector("[data-workshop-create-line-dialog]") !== null);
        const lineNameInput = document.querySelector<HTMLInputElement>("[data-new-line-name] input, input[data-new-line-name]")!;
        setInputValue(lineNameInput, "暗巷调查线");
        document.querySelector<HTMLButtonElement>("[data-new-line-submit]")!.click();
        await waitUntil("新建剧情线弹窗关闭", () => {
            const alert = document.querySelector("[data-workshop-create-line-dialog] [role='alert']")?.textContent?.trim();
            if (alert) throw new Error(`新建剧情线失败：${alert}`);
            return document.querySelector("[data-workshop-create-line-dialog]") === null;
        }, {timeoutMs: 10_000});

        // 4. 原子拆分未写计划 pa（保留前半段 + 新建后半段挂 causedBy: [pa] + 下游 pdown 改接后半段）
        await wrapper.find('[data-carrier-node="all"]').trigger("click");
        await waitUntil("回到全部拍", () => wrapper.find(`[data-edit-beat="${pa}"]`).exists());
        await wrapper.find(`[data-edit-beat="${pa}"]`).trigger("click");
        await waitUntil("节拍编辑浮层打开", () => document.querySelector("[data-beat-open-split]") !== null);
        document.querySelector<HTMLButtonElement>("[data-beat-open-split]")!.click();
        await waitUntil("拆分面板展开", () => document.querySelector("[data-split-second-input]") !== null);
        const splitInput = document.querySelector<HTMLInputElement>("[data-split-second-input] input, input[data-split-second-input]")!;
        setInputValue(splitInput, "撬开仓库后窗");
        document.querySelector<HTMLButtonElement>("[data-split-submit]")!.click();
        await waitUntil("拆分后半段出现", () => wrapper.text().includes("撬开仓库后窗"), {timeoutMs: 10_000});

        // 核验下游 pdown 的 causedBy 已改接到拆出的新拍
        const downObj = await other.canon.call("object", {ref: {kind: "change", id: pdown}});
        expect(downObj.ok).toBe(true);
        if (downObj.ok) {
            const down = downObj.value.object as StoryChange;
            expect(down.causedBy).toHaveLength(1);
            expect(down.causedBy![0]).not.toBe(pa);
        }

        // 5. 原子合并两条未写计划（pa 与 pb，经双 replaces 边）
        await wrapper.find(`[data-edit-beat="${pa}"]`).trigger("click");
        await waitUntil("再次打开 pa 编辑浮层", () => document.querySelector("[data-beat-open-merge]") !== null);
        document.querySelector<HTMLButtonElement>("[data-beat-open-merge]")!.click();
        await waitUntil("合并面板展开", () => document.querySelector("[data-merge-target-select]") !== null);
        const mergeTrigger = document.querySelector<HTMLElement>("[data-merge-target-select]")!;
        mergeTrigger.focus();
        mergeTrigger.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
        await waitUntil("合并下拉选项展开", () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].some((o) => o.textContent?.includes("顺路借来手电")));
        const pbOpt = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.includes("顺路借来手电"))!;
        pbOpt.dispatchEvent(new PointerEvent("pointerup", {bubbles: true, button: 0, pointerType: "mouse"}));
        pbOpt.click();
        const mergeResult = document.querySelector<HTMLInputElement>("[data-merge-result-input] input, input[data-merge-result-input]")!;
        setInputValue(mergeResult, "借手电并夜探仓库");
        const mergeBtn = document.querySelector<HTMLButtonElement>("[data-merge-submit]")!;
        await waitUntil("合并按钮可用", () => !mergeBtn.disabled);
        mergeBtn.click();
        await waitUntil("合并后的新计划落盘", () => {
            const alert = document.querySelector("[data-beat-editor-popover] [role='alert']")?.textContent?.trim();
            if (alert) throw new Error(`合并失败：${alert}`);
            return wrapper.text().includes("借手电并夜探仓库");
        }, {timeoutMs: 10_000});
        const mergedNode = wrapper.findAll("[data-beat-id]").find((node) => node.text().includes("借手电并夜探仓库"))!;
        const mergedObj = await other.canon.call("object", {ref: {kind: "change", id: mergedNode.attributes("data-beat-id")!}});
        expect(mergedObj.ok).toBe(true);
        if (mergedObj.ok) {
            const merged = mergedObj.value.object as StoryChange;
            expect(merged.links).toEqual(expect.arrayContaining([{kind: "replaces", plan: pa}, {kind: "replaces", plan: pb}]));
        }
    });

    it("模式 2 支持互斥三类待收编、大纲快捷键与 Esc 回焦、多前因 ↳ 另源于、SVG 画布与时间倒置非阻断修正", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "change", id: "tmp:root"}, after: change("tmp:root", {kind: "written", text: "失踪的怀表", at: {kind: "chapter", chapter: "1", key: 1}})},
            {ref: {kind: "change", id: "tmp:pre"}, after: change("tmp:pre", {kind: "written", text: "前史契约", at: {kind: "prehistory", order: 1}})},
            // multi 有双前因 pre 与 root（渲染 ↳ 另源于）
            {ref: {kind: "change", id: "tmp:multi"}, after: change("tmp:multi", {kind: "written", text: "触发旧契约共鸣", at: {kind: "chapter", chapter: "3", key: 1}, causedBy: ["tmp:pre", "tmp:root"]})},
            // inv 落在第 2 章但以第 3 章的 multi 为前因 -> 早于前因（倒置）
            {ref: {kind: "change", id: "tmp:inv"}, after: change("tmp:inv", {kind: "plan", text: "提前拿到共鸣钥匙", at: {kind: "chapter", chapter: "2", key: 1}, causedBy: ["tmp:multi"]})},
            // dangle：悬尾未接（已写、有前因、无后果）
            {ref: {kind: "change", id: "tmp:dangle"}, after: change("tmp:dangle", {kind: "written", text: "留下神秘字条", at: {kind: "chapter", chapter: "2", key: 2}, causedBy: ["tmp:pre"]})},
            // free：未接因
            {ref: {kind: "change", id: "tmp:free"}, after: change("tmp:free", {kind: "plan", text: "路过花店", at: {kind: "chapter", chapter: "1", key: 2}})},
        ]);
        const bRoot = ids["tmp:root"]!;
        const bMulti = ids["tmp:multi"]!;
        const bInv = ids["tmp:inv"]!;
        const bDangle = ids["tmp:dangle"]!;

        const {wrapper, state} = await open();
        await waitUntil("工作台加载完", () => wrapper.find(`[data-beat-id="${bMulti}"]`).exists(), {timeoutMs: 10_000});

        // 切到模式 2：因果梳理
        state.mode = "causal";
        await waitUntil("进入因果梳理模式", () => wrapper.find('[data-plot-page="workshop"]').attributes("data-workshop-mode") === "causal");

        // 1. 互斥待收编三类检查
        expect(wrapper.find('[data-inbox-group="unlinked"]').text()).toContain("路过花店");
        const inboxTabs = wrapper.findAll("[data-inbox-tabs] button, [data-inbox-tabs] [role='tab'], [data-inbox-tabs] [role='radio']");
        // 切到“无根拍”
        await inboxTabs[1]!.trigger("click");
        expect(wrapper.find('[data-inbox-group="rootless"]').text()).toContain("失踪的怀表");
        // 切到“悬尾未接”：有“标完结”但无“标为日常”
        await inboxTabs[2]!.trigger("click");
        expect(wrapper.find('[data-inbox-group="dangling"]').text()).toContain("留下神秘字条");
        expect(wrapper.find(`[data-inbox-standalone="${bDangle}"]`).exists()).toBe(false);
        expect(wrapper.find(`[data-inbox-conclude="${bDangle}"]`).exists()).toBe(true);

        // 2. 多前因副行 ↳ 另源于
        expect(wrapper.find(`[data-also-from="${bMulti}:${bRoot}"]`).text()).toContain("↳ 另源于");

        // 3. 大纲快捷键 Tab 打开生后果行内编辑，Esc 退出并将焦点交还给原行按钮
        const rootRow = wrapper.find<HTMLButtonElement>(`[data-outline-row="${bRoot}"]`);
        rootRow.element.focus();
        await rootRow.trigger("keydown", {key: "Tab"});
        await waitUntil("打开生后果行内编辑条", () => wrapper.find('[data-outline-inline-form="effect"]').exists());
        await wrapper.find('[data-outline-inline-form="effect"]').trigger("keydown", {key: "Escape"});
        await waitUntil("Esc 关闭行内编辑条", () => !wrapper.find('[data-outline-inline-form="effect"]').exists());
        expect(document.activeElement).toBe(rootRow.element);

        // 4. Tab 真正提交一条后果拍，自动挂 causedBy: [bRoot]
        await rootRow.trigger("keydown", {key: "Tab"});
        await waitUntil("再次打开生后果编辑条", () => wrapper.find("[data-outline-inline-input]").exists());
        const inlineInput = wrapper.find<HTMLInputElement>("[data-outline-inline-input] input, input[data-outline-inline-input]");
        setInputValue(inlineInput.element, "追查怀表刻字");
        await wrapper.find('[data-outline-inline-form="effect"]').trigger("submit");
        await waitUntil("后果拍入大纲", () => wrapper.text().includes("追查怀表刻字"), {timeoutMs: 10_000});

        // 5. 切到 SVG 画布，确认倒置节点与菱形 `!` 标记
        state.causalView = "canvas";
        await waitUntil("渲染 SVG 画布", () => wrapper.find("[data-causal-canvas] svg").exists());
        expect(wrapper.find('[data-plot-page="workshop"]').attributes("data-causal-view")).toBe("canvas");
        expect(wrapper.find(`[data-beat-id="${bInv}"]`).attributes("data-beat-inverted")).toBe("true");
        expect(wrapper.find(`[data-canvas-edge="${bMulti}->${bInv}"]`).attributes("data-edge-inverted")).toBe("true");

        // 6. 点击倒置标记打开 [data-inversion-fix-popover] 并执行“把本拍挪到前因之后”
        await wrapper.find(`[data-inversion-badge="${bInv}:${bMulti}"]`).trigger("click");
        await waitUntil("倒置修正浮层打开", () => document.querySelector("[data-inversion-fix-popover]") !== null);
        document.querySelector<HTMLButtonElement>("[data-fix-move-self]")!.click();
        await waitUntil("倒置标记消除", () => wrapper.find(`[data-beat-id="${bInv}"]`).attributes("data-beat-inverted") === "false", {timeoutMs: 10_000});
    });

    it("390px 窄编辑区退化为单栏与可切换左抽屉", async () => {
        const {other, open} = await setup();
        await publish(other.canon, [
            {ref: {kind: "change", id: "tmp:n1"}, after: change("tmp:n1", {kind: "plan", text: "窄屏测试拍", at: {kind: "chapter", chapter: "1", key: 1}})},
        ]);

        // 模拟 390px 容器宽度
        const origRO = globalThis.ResizeObserver;
        globalThis.ResizeObserver = class {
            #cb: ResizeObserverCallback;
            constructor(cb: ResizeObserverCallback) { this.#cb = cb; }
            observe(target: Element) {
                this.#cb([{target, contentRect: {width: 390, height: 860} as DOMRectReadOnly} as ResizeObserverEntry], this as unknown as ResizeObserver);
            }
            unobserve() {}
            disconnect() {}
        } as unknown as typeof ResizeObserver;
        cleanups.push(() => { globalThis.ResizeObserver = origRO; });

        const {wrapper} = await open();
        await waitUntil("进入窄屏单栏模式并加载完", () => wrapper.find('[data-plot-page="workshop"]').attributes("data-workshop-narrow") === "true" && wrapper.find("[data-beat-stream]").exists(), {timeoutMs: 10_000});
        expect(wrapper.find("[data-toggle-left-drawer]").exists()).toBe(true);
        expect(wrapper.find("[data-narrow-left-drawer]").exists()).toBe(false);

        await wrapper.find("[data-toggle-left-drawer]").trigger("click");
        expect(wrapper.find("[data-narrow-left-drawer]").exists()).toBe(true);
        expect(wrapper.find('[data-carrier-node="chapter:1"]').exists()).toBe(true);
    });
});
