/**
 * S5 可写总览页与写入协调测试（docs/specs/plot/author-ui.md 输出 10–16）：
 * - 待定与约束页：新建待定、受保护拍板定稿（经宿主轻量浏览器确认签发）、版本漂移触发重新核对提示、取代与重开；
 * - 伏笔脉络轴：新建伏笔并排进章、抽屉里改属性、删节点、从待排落轴、确认后删伏笔；
 * - 谁知道什么：新建秘密、点击角色格为未启用 `know` 模块的人物原子补建并写入知情、切换位置自动关闭浮层防串写；
 * - `createIntentQueue` FIFO 串行执行与失败不阻塞后续意图。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {reactive} from "vue";
import type {Component} from "vue";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {ReadPosition} from "@notnotype/nb-canon/schema";

import {definitionAt} from "nbook/manifest";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {drafts} from "../testing/world";
import type {PlotAuthorClient} from "./author";
import type {DecisionsPageState, LedgerPageState, SecretsPageState} from "./pages";
import SecretsPage from "./components/SecretsPage.vue";
import {DECISIONS_PAGE, LEDGER_PAGE, plotBrowserPlugin, SECRETS_PAGE} from "./plugin";
import {plotCatalogs} from "./text";
import {createIntentQueue} from "./write-queue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "decisions-page");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="4"><chapter id="1" title="入学"/><chapter id="2" title="打工"/><chapter id="3" title="雨夜"/></binder>');
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

async function setup() {
    venue = await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    const standIn = pageStandIn();
    await venue.window("mine", [standIn.plugin, definitionAt("browser", descriptor, plotBrowserPlugin)]);
    const other = await venue.window("other");
    const open = async <State extends object>(id: string) => {
        const page = standIn.page<State>(id);
        const component: Component = await page.load();
        const context: EditorPageContext<State> = {recent: [], state: reactive(page.initialState!(undefined)) as State};
        const wrapper = mount(component, {props: {context}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        return {wrapper, state: context.state};
    };
    return {other, open};
}

/** 点开一个下拉、选里面的一项；已经选着的照样能点。 */
async function pick(trigger: string, label: string): Promise<void> {
    const root = document.querySelector<HTMLElement>(trigger)!;
    const box = root.matches("[role='combobox']") ? root : root.querySelector<HTMLElement>("[role='combobox']")!;
    box.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
    const option = () => [...document.querySelectorAll<HTMLElement>("[role='option']")].find((found) => found.textContent?.trim() === label);
    await waitUntil(`下拉里有${label}`, () => option() !== undefined);
    option()!.focus();
    option()!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
    await waitUntil("下拉收起", () => option() === undefined);
}

function setInputValue(el: HTMLInputElement, value: string): void {
    el.value = value;
    el.dispatchEvent(new Event("input", {bubbles: true}));
}

describe("待定与约束可写页", () => {
    it("可新建待定并经浏览器作者确认签发拍板定稿；世界版本变动时提示重新核对并重置勾选", async () => {
        const {other, open} = await setup();
        const {wrapper, state} = await open<DecisionsPageState>(DECISIONS_PAGE);
        await waitUntil("待定页加载完", () => wrapper.find("[data-decisions-create]").exists(), {timeoutMs: 10_000});

        // 1. 新建待定
        await wrapper.find("[data-decisions-create]").trigger("click");
        await waitUntil("新建弹窗打开", () => document.querySelector("[data-decisions-create-dialog]") !== null);
        const textInput = document.querySelector<HTMLInputElement>("[data-decisions-create-text] input, input[data-decisions-create-text]")!;
        setInputValue(textInput, "第 2 章是否直接揭露魔偶");
        document.querySelector<HTMLButtonElement>("[data-decisions-create-submit]")!.click();
        await waitUntil("新建待定入表", () => wrapper.text().includes("第 2 章是否直接揭露魔偶"), {timeoutMs: 10_000});

        // 2. 打开拍板浮层：首屏直出主动作“定案”，底部可钻入次级子层“放弃”并退回，再模拟别处写入导致版本漂移
        const decideBtn = wrapper.find("[data-decision-decide]");
        await decideBtn.trigger("click");
        await waitUntil("拍板浮层打开", () => document.querySelector("[data-decision-popover]") !== null);

        document.querySelector<HTMLButtonElement>('[data-decision-enter="drop"]')!.click();
        await waitUntil("钻入放弃子层", () => document.querySelector("[data-decision-subhead]") !== null);
        document.querySelector<HTMLButtonElement>("[data-decision-back]")!.click();
        await waitUntil("退回主动作层", () => document.querySelector("[data-decision-subhead]") === null && document.querySelector("[data-decision-conclusion]") !== null);

        const conclusionInput = document.querySelector<HTMLInputElement>("[data-decision-conclusion] input, input[data-decision-conclusion]")!;
        setInputValue(conclusionInput, "先埋暗示，第 3 章再明说");
        const checkbox = () => document.querySelector<HTMLInputElement>("[data-decision-confirm-checkbox] input")!;
        const submit = () => document.querySelector<HTMLButtonElement>("[data-decision-submit]")!;
        const confirmBox = document.querySelector("[data-decision-author-confirm]")!;
        expect(confirmBox.textContent).toContain("我想好了，就这么定");
        expect(confirmBox.textContent).not.toMatch(/宿主|签发|受保护|转换/u);
        expect(submit().disabled).toBe(true);
        expect(submit().title).toBe("先勾选上面的确认");
        checkbox().click();
        await waitUntil("勾选后能提交", () => !submit().disabled);

        // 别处发布修订 -> 触发 stale 与重置确认
        await publish(other.canon, [{ref: {kind: "entry", id: "tmp:p"}, after: drafts.person("tmp:p", "路人甲")}]);
        await waitUntil("出现重新核对提示", () => document.querySelector("[data-decision-confirm-stale]") !== null, {timeoutMs: 10_000});
        expect(checkbox().checked).toBe(false);

        // 点击重新核对 -> 重新勾选 -> 提交拍板
        const recheckBtn = document.querySelector<HTMLButtonElement>("[data-decision-confirm-stale] button")!;
        recheckBtn.click();
        await waitUntil("过期提示消除", () => document.querySelector("[data-decision-confirm-stale]") === null);
        checkbox().click();
        await waitUntil("提交按钮可用", () => !submit().disabled);
        submit().click();

        // 3. 点单行筛选栏切到已定分段核对结论与来源
        await waitUntil("浮层关闭", () => {
            const alert = document.querySelector("[data-decision-popover] [role='alert']")?.textContent?.trim();
            if (alert) throw new Error(`拍板失败：${alert}`);
            return document.querySelector("[data-decision-popover]") === null;
        }, {timeoutMs: 10_000});
        await waitUntil("已定筛选项出现", () => wrapper.find('[data-decisions-filter] button[data-filter-value="decided"]').exists(), {timeoutMs: 10_000});
        await wrapper.find('[data-decisions-filter] button[data-filter-value="decided"]').trigger("click");
        expect(state.segment).toBe("decided");
        await waitUntil("进入已定列表", () => wrapper.text().includes("先埋暗示，第 3 章再明说"), {timeoutMs: 10_000});
        const rowId = wrapper.find("[data-decision-row]").attributes("data-decision-row")!;
        const stored = await other.canon.call("object", {ref: {kind: "decision", id: rowId}});
        expect(stored.ok).toBe(true);
        if (stored.ok) {
            const dec = stored.value.object as {status: string; conclusion: string; source?: unknown};
            expect(dec.status).toBe("decided");
            expect(dec.conclusion).toBe("先埋暗示，第 3 章再明说");
            expect(dec.source).toBeTruthy();
        }
    });

    it("带 groups（几组设想拍）的决策列出并在编辑浮层中候选只读，编辑标题不写 candidates", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "change", id: "tmp:a"}, after: drafts.change("tmp:a", {kind: "chapter", chapter: "2", key: 1}, {certainty: "idea", booked: false, text: "方案甲的拍"})},
            {ref: {kind: "change", id: "tmp:b"}, after: drafts.change("tmp:b", {kind: "chapter", chapter: "2", key: 2}, {certainty: "idea", booked: false, text: "方案乙的拍"})},
            {ref: {kind: "decision", id: "tmp:dg"}, after: {
                id: "tmp:dg",
                text: "第二章走哪条走向",
                status: "pending",
                about: [],
                groups: [
                    {id: "g1", label: "先瞒住", changes: ["tmp:a"]},
                    {id: "g2", label: "直接摊牌", changes: ["tmp:b"]},
                ],
                hints: [],
            }},
        ]);
        const decId = ids["tmp:dg"]!;
        const {wrapper} = await open<DecisionsPageState>(DECISIONS_PAGE);
        await waitUntil("带 groups 决策列出", () => wrapper.find(`[data-decision-row="${decId}"] [data-decision-groups]`).exists(), {timeoutMs: 10_000});
        expect(wrapper.find(`[data-decision-row="${decId}"] [data-decision-groups]`).text()).toContain("先瞒住");

        await wrapper.find(`[data-decision-manage="${decId}"]`).trigger("click");
        await waitUntil("编辑浮层显示只读分组", () => document.querySelector("[data-decision-groups-readonly]") !== null);
        const textInput = document.querySelector<HTMLInputElement>("[data-decision-edit-text] input, input[data-decision-edit-text]")!;
        setInputValue(textInput, "第二章最终走向");
        document.querySelector<HTMLButtonElement>("[data-decision-submit]")!.click();
        await waitUntil("保存后浮层关闭", () => document.querySelector("[data-decision-popover]") === null, {timeoutMs: 10_000});
        const stored = await other.canon.call("object", {ref: {kind: "decision", id: decId}});
        expect(stored.ok).toBe(true);
        if (stored.ok) {
            const dec = stored.value.object as {text: string; candidates?: unknown; groups?: unknown[]};
            expect(dec.text).toBe("第二章最终走向");
            expect(dec.candidates).toBeUndefined();
            expect(dec.groups).toHaveLength(2);
        }
    });
});

describe("伏笔账本与秘密矩阵写入", () => {
    it("伏笔脉络轴：新建并排进章、在抽屉里改名改重要程度、删节点、从待排落轴、二次确认后删伏笔；刷新后仍是写进去的样子", async () => {
        const {open} = await setup();
        const {wrapper, state} = await open<LedgerPageState>(LEDGER_PAGE);
        state.position = "1:start";
        await waitUntil("脉络轴就绪", () => wrapper.find("[data-ledger-create]").exists() && wrapper.find("[data-fs-empty]").exists(), {timeoutMs: 10_000});
        const lane = () => wrapper.find("[data-fs-lane]");
        const drawer = () => document.querySelector<HTMLElement>("[data-fs-drawer]");
        const click = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
        const radio = (root: Element, label: string) => [...root.querySelectorAll<HTMLElement>('[role="radio"]')].find((item) => item.textContent?.trim() === label)!;

        // 新建：缺省排在所选位置的下一章（第 2 章）埋下。
        await wrapper.find("[data-ledger-create]").trigger("click");
        await waitUntil("新建窗口", () => document.querySelector("[data-ledger-create-dialog]") !== null);
        setInputValue(document.querySelector<HTMLInputElement>("[data-ledger-create-name] input, input[data-ledger-create-name]")!, "旧怀表");
        click("[data-ledger-create-submit]");
        await waitUntil("旧怀表上轴并在第 2 章有一颗打算写的珠子", () => lane().exists() && lane().text().includes("旧怀表") && lane().findAll("[data-fs-bead]").length === 1, {timeoutMs: 10_000});
        expect(lane().find("[data-fs-bead]").attributes("aria-label")).toBe("第 2 章埋下，打算写");

        // 抽屉：首屏展示属性，可钻入节点编排子层再退回；改名、改成支线，保存后收起。
        await lane().find("[data-fs-lane-name]").trigger("click");
        await waitUntil("抽屉打开", () => drawer() !== null);
        expect(document.querySelector("[data-fs-veil]")).not.toBeNull();
        expect(document.querySelector('[data-fs-field="intent"] [role="switch"]')?.getAttribute("aria-checked")).toBe("true");
        click("[data-fs-enter-nodes]");
        await waitUntil("钻入节点编排子层", () => (document.querySelector('[data-fs-pane="nodes"]')?.getAttribute("style") ?? "").includes("display: none") === false);
        click("[data-fs-back-props]");
        await waitUntil("退回属性主层", () => (document.querySelector('[data-fs-pane="props"]')?.getAttribute("style") ?? "").includes("display: none") === false);
        setInputValue(document.querySelector<HTMLInputElement>('[data-fs-field="name"] input, input[data-fs-field="name"]')!, "旧怀表（停在三点）");
        radio(document.querySelector('[data-fs-field="importance"]')!, "支线").click();
        await waitUntil("能保存", () => document.querySelector<HTMLButtonElement>("[data-fs-save]")?.disabled === false);
        click("[data-fs-save]");
        await waitUntil("改名写进去、抽屉收起", () => drawer() === null && lane().find("[data-fs-lane-name]").text().includes("停在三点"), {timeoutMs: 10_000});
        expect(lane().find(".fs-dot--side").exists()).toBe(true);

        // 点珠子：抽屉停在节点页、选中这个节点；删掉它。
        await lane().find("[data-fs-bead]").trigger("click");
        await waitUntil("节点页", () => document.querySelector("[data-fs-delete-node]") !== null);
        expect(document.querySelector('[data-fs-pane="nodes"]')!.getAttribute("style") ?? "").not.toContain("display: none");
        click("[data-fs-delete-node]");
        await waitUntil("节点删掉了", () => lane().findAll("[data-fs-bead]").length === 0, {timeoutMs: 10_000});
        click("[data-fs-cancel]");
        await waitUntil("抽屉收起", () => drawer() === null);

        // 没节点了，进待排；从待排落到第 3 章。
        await waitUntil("待排有一条", () => wrapper.find("[data-fs-unplaced-count]").text() === "1");
        await wrapper.find("[data-fs-unplaced-fab]").trigger("click");
        await waitUntil("待排浮笺", () => document.querySelector("[data-fs-unplaced-item]") !== null);
        setInputValue(document.querySelector<HTMLInputElement>("[data-fs-unplaced-chapter] input, input[data-fs-unplaced-chapter]")!, "3");
        await waitUntil("落轴可点", () => document.querySelector<HTMLButtonElement>("[data-fs-unplaced-place]")?.disabled === false);
        click("[data-fs-unplaced-place]");
        await waitUntil("落到第 3 章", () => lane().find("[data-fs-bead]").exists() && lane().find("[data-fs-bead]").attributes("aria-label") === "第 3 章埋下，打算写", {timeoutMs: 10_000});
        await waitUntil("待排空了", () => wrapper.find("[data-fs-unplaced-count]").text() === "0");

        // 刷新：重新挂载页面，读回来的还是写进去的。
        wrapper.unmount();
        const again = await open<LedgerPageState>(LEDGER_PAGE);
        again.state.position = "1:start";
        await waitUntil("刷新后读回", () => again.wrapper.find("[data-fs-lane]").exists() && again.wrapper.find("[data-fs-lane-name]").text().includes("停在三点") && again.wrapper.findAll("[data-fs-bead]").length === 1, {timeoutMs: 10_000});

        // 删伏笔要二次确认。
        await again.wrapper.find("[data-fs-lane-name]").trigger("click");
        await waitUntil("抽屉打开", () => drawer() !== null);
        click("[data-fs-delete]");
        await waitUntil("确认框", () => [...document.querySelectorAll("button")].some((button) => button.textContent?.trim() === "删除这条伏笔"));
        expect(again.wrapper.find("[data-fs-lane]").exists()).toBe(true);
        [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "删除这条伏笔")!.click();
        await waitUntil("伏笔删掉了", () => again.wrapper.find("[data-fs-empty]").exists(), {timeoutMs: 10_000});
    });

    it("秘密矩阵点击角色格可为未启用 know 模块的人物原子启用并写入知情；切换位置自动关闭浮层", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:alice"}, after: {id: "tmp:alice", type: "人物", parent: null, folder: "", order: 0, init: {name: "爱丽丝", aliases: [], summary: "", text: [], data: {}}}},
            {ref: {kind: "entry", id: "tmp:sec"}, after: drafts.point("tmp:sec", "塔顶的钥匙", "tmp:alice")},
            {ref: {kind: "entry", id: "tmp:goal"}, after: drafts.goal("tmp:goal", "找到钥匙", "tmp:alice")},
        ]);
        const alice = ids["tmp:alice"]!;
        const sec = ids["tmp:sec"]!;

        const {wrapper, state} = await open<SecretsPageState>(SECRETS_PAGE);
        await waitUntil("秘密矩阵就绪", () => wrapper.find(`[data-secret-cell="${sec}:${alice}"]`).exists(), {timeoutMs: 10_000});

        // 切换位置自动关闭浮层
        await wrapper.find(`[data-secret-cell="${sec}:${alice}"]`).trigger("click");
        await waitUntil("知情浮层打开", () => document.querySelector("[data-knowing-popover]") !== null);
        await waitUntil("显示延迟启用提示", () => document.querySelector("[data-knowing-lazy-hint]") !== null, {timeoutMs: 5_000});
        state.position = "1:end";
        await waitUntil("切换位置自动关闭浮层", () => document.querySelector("[data-knowing-popover]") === null);

        // 重新打开并保存（原子启用 know + 记第 1 章知情）
        await wrapper.find(`[data-secret-cell="${sec}:${alice}"]`).trigger("click");
        await waitUntil("知情浮层再次打开", () => document.querySelector("[data-knowing-save]") !== null);
        const save = () => document.querySelector<HTMLButtonElement>("[data-knowing-save]");
        await waitUntil("能保存", () => save()?.disabled === false);
        save()!.click();
        // “不知道”里也有“知道”两个字，连着章一起认。
        await waitUntil("知情保存并刷新为知道", () => wrapper.find(`[data-secret-cell="${sec}:${alice}"]`).text().includes("知道第 1 章"), {timeoutMs: 10_000});

        // 计划格浮层：首屏展示“计划揭示”，可钻入“关联待定”子层并退回
        await wrapper.find(`[data-secret-plan="${sec}"]`).trigger("click");
        await waitUntil("计划浮层打开", () => document.querySelector("[data-knowing-enter-decision]") !== null);
        document.querySelector<HTMLButtonElement>("[data-knowing-enter-decision]")!.click();
        await waitUntil("钻入关联待定子层", () => document.querySelector("[data-knowing-decision-head]") !== null);
        document.querySelector<HTMLButtonElement>("[data-knowing-back-reveal]")!.click();
        await waitUntil("退回计划揭示主层", () => document.querySelector("[data-knowing-decision-head]") === null && document.querySelector("[data-reveal-chapter]") !== null);
    });

    const know = (extra: object, rows: readonly object[] = []) => ({know: {type: "nbook.plot.knowing", version: 1, enabled: true, fields: {知情: rows, 听过的说法: null}, ...extra}});
    it.each([
        {name: "没有模块", data: () => ({}), before: "none"},
        {name: "模块停用着，留着一行", data: (sec: string) => know({enabled: false}, [{id: sec, 程度: "suspects", 备注: "旧的"}]), before: "suspects"},
        {name: "模块去掉过，留着一行", data: (sec: string) => know({removed: true}, [{id: sec, 程度: "suspects", 备注: "旧的"}]), before: "suspects"},
        {name: "模块去掉过又停用着，没有行", data: () => know({removed: true, enabled: false}), before: "none"},
    ])("有章的作品，$name：在第 2 章记知道，前面的章与最初不变；第二次写没写成时照实报错，再点保存接着写成", async ({data, before}) => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:sec"}, after: drafts.point("tmp:sec", "塔顶的钥匙", null)},
            {ref: {kind: "entry", id: "tmp:bob"}, after: drafts.person("tmp:bob", "鲍勃")},
        ]);
        const sec = ids["tmp:sec"]!;
        const alice = (await publish(other.canon, [{ref: {kind: "entry", id: "tmp:alice"}, after: {...drafts.person("tmp:alice", "爱丽丝"), init: {name: "爱丽丝", aliases: [], summary: "", text: [], data: data(sec)}}}]))["tmp:alice"]!;
        const page = await open<SecretsPageState>(SECRETS_PAGE);
        const Page = page.wrapper.findComponent({name: "SecretsPage"});
        // 第二次写在发出之前丢掉一次；第一次与其余的都是真的。
        let lost = 0;
        const given = Page.props() as {readonly reads: CanonReads; readonly client: PlotAuthorClient; readonly open: (id: string) => void};
        const write = (async (method: string, input: unknown) => {
            if (method !== "editEntries" || lost > 0) return (given.reads.write as (method: string, input: unknown) => Promise<unknown>)(method, input);
            lost += 1;
            return {ok: false, failure: {code: "write-failed"}};
        }) as CanonReads["write"];
        const reads = new Proxy(given.reads, {get: (target, key) => (key === "write" ? write : (Reflect.get(target, key) as unknown))});
        const state = reactive<SecretsPageState>({...page.state, people: [alice], position: "2:end"});
        const wrapper = mount(SecretsPage, {props: {reads, client: given.client, open: given.open, state}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        const cell = () => wrapper.find(`[data-secret-cell="${sec}:${alice}"]`);
        const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector);
        const degreeAt = async (position: ReadPosition): Promise<unknown> => {
            const read = await other.canon.call("entry", {id: alice, position, mode: "actual"});
            if (!read.ok) throw new Error(JSON.stringify(read.failure));
            const rows = read.value.view?.namespaces.know?.fields["知情"]?.value as Array<{id: string; 程度: string}> | null | undefined;
            return rows?.find((row) => row.id === sec)?.程度 ?? "none";
        };
        await waitUntil("有爱丽丝的一格", () => cell().exists(), {timeoutMs: 10_000});

        await cell().trigger("click");
        await waitUntil("能保存", () => button("[data-knowing-save]")?.disabled === false);
        // 留着的那一行会先填进“程度”，选成知道再存。
        await pick("[data-knowing-degree]", "知道");
        button("[data-knowing-save]")!.click();
        await waitUntil("写明没有写进去", () => document.querySelector("[data-knowing-popover] [role='alert']")?.textContent?.includes("没有写进去") === true, {timeoutMs: 10_000});
        expect(lost).toBe(1);
        expect(await degreeAt({kind: "chapter", chapter: "2", edge: "end"})).toBe(before);
        await waitUntil("不用先核对就能再保存", () => button("[data-knowing-save]")?.disabled === false, {timeoutMs: 10_000});
        button("[data-knowing-save]")!.click();
        await waitUntil("从第 2 章起知道", () => cell().text().includes("知道第 2 章"), {timeoutMs: 10_000});
        expect([await degreeAt({kind: "initial"}), await degreeAt({kind: "chapter", chapter: "1", edge: "end"}), await degreeAt({kind: "chapter", chapter: "2", edge: "end"})]).toEqual([before, before, "knows"]);
    });

    it("还没有人记过知情、也没有主要角色：缺省就有人的列；记一条、清除、编辑秘密、删除秘密，刷新后仍是写进去的样子", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:alice"}, after: drafts.person("tmp:alice", "爱丽丝")},
            {ref: {kind: "entry", id: "tmp:sec"}, after: drafts.point("tmp:sec", "塔顶的钥匙", "tmp:alice")},
        ]);
        const alice = ids["tmp:alice"]!;
        const sec = ids["tmp:sec"]!;
        const {wrapper, state} = await open<SecretsPageState>(SECRETS_PAGE);
        state.position = "1:end";
        const cell = () => wrapper.find(`[data-secret-cell="${sec}:${alice}"]`);
        const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector);
        await waitUntil("有爱丽丝的一格", () => cell().exists(), {timeoutMs: 10_000});
        await waitUntil("选要看的人写 1 / 1", () => wrapper.find("[data-people-picker]").exists() && wrapper.find("[data-people-picker]").text().includes("1 / 1"));

        // 记一条，再清除。
        const openCell = async (): Promise<void> => {
            await cell().trigger("click");
            await waitUntil("能保存", () => button("[data-knowing-save]")?.disabled === false);
        };
        await openCell();
        expect(button("[data-knowing-clear]")).toBeNull();
        button("[data-knowing-save]")!.click();
        await waitUntil("记成知道", () => cell().text().includes("知道第 1 章"), {timeoutMs: 10_000});
        await waitUntil("浮层收起", () => button("[data-knowing-save]") === null);
        await openCell();
        button("[data-knowing-clear]")!.click();
        await waitUntil("回到没有记录", () => cell().text() === "不知道", {timeoutMs: 10_000});

        // “更多”菜单：编辑名字，再删除。
        const menu = async (label: string): Promise<void> => {
            const trigger = wrapper.get(`[data-secret-more="${sec}"]`).element as HTMLElement;
            trigger.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
            trigger.dispatchEvent(new MouseEvent("click", {bubbles: true}));
            const item = () => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((found) => found.textContent?.trim() === label);
            await waitUntil(`菜单里有${label}`, () => item() !== undefined);
            item()!.click();
        };
        await menu("编辑秘密");
        const name = () => document.querySelector<HTMLInputElement>("[data-secrets-create-name] input, input[data-secrets-create-name]");
        await waitUntil("窗口里填着原来的名字", () => name()?.value === "塔顶的钥匙", {timeoutMs: 10_000});
        setInputValue(name()!, "塔底的钥匙");
        button("[data-secrets-create-submit]")!.click();
        await waitUntil("改了名", () => wrapper.find(`[data-secret-id="${sec}"]`).text().includes("塔底的钥匙"), {timeoutMs: 10_000});
        const stored = await other.canon.call("object", {ref: {kind: "entry", id: sec}});
        expect(stored).toMatchObject({ok: true, value: {object: {parent: alice, init: {name: "塔底的钥匙"}}}});

        await menu("删除秘密");
        const confirm = () => [...document.querySelectorAll<HTMLButtonElement>("[role='alertdialog'] button")].find((found) => found.textContent?.trim() === "删除秘密");
        await waitUntil("先问一句", () => confirm() !== undefined);
        expect(wrapper.find(`[data-secret-id="${sec}"]`).exists()).toBe(true);
        confirm()!.click();
        await waitUntil("表里没有了", () => wrapper.text().includes("还没有秘密"), {timeoutMs: 10_000});
        expect(await other.canon.call("object", {ref: {kind: "entry", id: sec}})).toMatchObject({ok: true, value: {object: {deleted: true}}});
    });
});

describe("createIntentQueue", () => {
    it("严格按 FIFO 串行执行，且前一条失败不阻塞后续意图", async () => {
        const queue = createIntentQueue();
        const order: string[] = [];
        const {promise: firstGate, resolve: releaseFirst} = Promise.withResolvers<void>();

        const p1 = queue.enqueue(async () => {
            order.push("1:start");
            await firstGate;
            order.push("1:end");
            return {ok: false as const, failure: {code: "baseline-conflict"}};
        });
        const p2 = queue.enqueue(async () => {
            order.push("2:start");
            order.push("2:end");
            return {ok: true as const, value: 42};
        });

        expect(queue.pending.value).toBe(2);
        releaseFirst();
        const [r1, r2] = await Promise.all([p1, p2]);
        expect(order).toEqual(["1:start", "1:end", "2:start", "2:end"]);
        expect(r1.ok).toBe(false);
        expect(r2).toEqual({ok: true, value: 42});
        expect(queue.pending.value).toBe(0);
        expect(queue.lastError.value?.code).toBe("baseline-conflict");
    });
});

describe("待定与约束的编号与搜索（输出 14）", () => {
    it("每项显示编号并可复制；按编号与关键词即时筛选，报命中数；没命中时能清除筛选或改看全部", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:p"}, after: drafts.person("tmp:p", "守夜人")},
            {ref: {kind: "decision", id: "tmp:a"}, after: {id: "tmp:a", text: "魔偶何时揭露", status: "pending", about: [{kind: "entry", id: "tmp:p"}], hints: []}},
            {ref: {kind: "decision", id: "tmp:b"}, after: {id: "tmp:b", text: "雨夜谁开的门", status: "pending", about: [], due: "3", candidates: ["房东"], hints: []}},
            {ref: {kind: "decision", id: "tmp:c"}, after: {id: "tmp:c", text: "不写梦境", status: "pending", about: [], hints: []}},
        ]);
        const [a, b, c] = [ids["tmp:a"]!, ids["tmp:b"]!, ids["tmp:c"]!];
        const {wrapper, state} = await open<DecisionsPageState>(DECISIONS_PAGE);
        const rows = () => wrapper.findAll("[data-decision-row]").map((row) => row.attributes("data-decision-row"));
        await waitUntil("三条待定列出", () => rows().length === 3, {timeoutMs: 10_000});
        expect(wrapper.find(`[data-decision-row="${a}"] [data-decision-id]`).text()).toBe(a);
        expect(wrapper.find("[data-decisions-hits]").exists()).toBe(false);

        const copied: string[] = [];
        const before = Object.getOwnPropertyDescriptor(navigator, "clipboard");
        Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText: async (value: string) => void copied.push(value)}});
        cleanups.push(() => {
            if (before === undefined) Reflect.deleteProperty(navigator, "clipboard");
            else Object.defineProperty(navigator, "clipboard", before);
        });
        await wrapper.find(`[data-decision-id-copy="${a}"]`).trigger("click");
        await waitUntil("显示已复制", () => wrapper.find("[data-decision-id-copied]").exists());
        expect(copied).toEqual([a]);

        const search = async (value: string): Promise<void> => {
            await wrapper.find<HTMLInputElement>("[data-decisions-search] input").setValue(value);
        };
        // 完整编号、去掉前缀的数字、标题、候选、关联条目名、到期章名。
        for (const [query, hit] of [[b, b], [b.slice(1), b], ["魔偶", a], ["房东", b], ["守夜人", a], ["雨夜", b]] as const) {
            await search(query);
            expect(rows(), query).toEqual([hit]);
            expect(wrapper.find("[data-decisions-hits]").text(), query).toBe("1 / 3");
        }

        // 本分段没命中、别的分段有：空态说明白，改看全部即可见。
        state.segment = "decided";
        await search("梦境");
        expect(rows()).toEqual([]);
        expect(wrapper.find("[data-decisions-hits]").text()).toBe("0 / 0");
        await wrapper.find("[data-decisions-search-all]").trigger("click");
        expect(state.segment).toBe("all");
        expect(rows()).toEqual([c]);

        await search("哪里都没有");
        expect(wrapper.find("[data-decisions-search-all]").exists()).toBe(false);
        await wrapper.find("[data-decisions-clear-filter]").trigger("click");
        expect(state.query).toBe("");
        expect(rows()).toHaveLength(3);

        await search("魔偶");
        await wrapper.find("[data-decisions-search] input").trigger("keydown", {key: "Escape"});
        expect(rows()).toHaveLength(3);
    });
});
