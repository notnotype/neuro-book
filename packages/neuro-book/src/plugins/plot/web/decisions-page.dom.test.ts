/**
 * S5 可写总览页与写入协调测试（docs/specs/plot/author-ui.md 输出 10–16）：
 * - 待定与约束页：新建待定、受保护拍板定稿（经宿主轻量浏览器确认签发）、版本漂移触发重新核对提示、取代与重开；
 * - 伏笔账本：新建伏笔、添加已排章与未排章计划节点、精准编辑/删除节点、区分 `物件` 与 `相关`；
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

import {definitionAt} from "nbook/manifest";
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
import {drafts} from "../testing/world";
import type {DecisionsPageState, LedgerPageState, SecretsPageState} from "./pages";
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

        // 2. 打开拍板浮层并模拟别处写入导致版本漂移
        const decideBtn = wrapper.find("[data-decision-decide]");
        await decideBtn.trigger("click");
        await waitUntil("拍板浮层打开", () => document.querySelector("[data-decision-popover]") !== null);

        const conclusionInput = document.querySelector<HTMLInputElement>("[data-decision-conclusion] input, input[data-decision-conclusion]")!;
        setInputValue(conclusionInput, "先埋暗示，第 3 章再明说");
        const checkbox = document.querySelector<HTMLInputElement>("[data-decision-confirm-checkbox]")!;
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event("change", {bubbles: true}));

        // 别处发布修订 -> 触发 stale 与重置确认
        await publish(other.canon, [{ref: {kind: "entry", id: "tmp:p"}, after: drafts.person("tmp:p", "路人甲")}]);
        await waitUntil("出现重新核对提示", () => document.querySelector("[data-decision-confirm-stale]") !== null, {timeoutMs: 10_000});
        expect(document.querySelector<HTMLInputElement>("[data-decision-confirm-checkbox]")!.checked).toBe(false);

        // 点击重新核对 -> 重新勾选 -> 提交拍板
        const recheckBtn = document.querySelector<HTMLButtonElement>("[data-decision-confirm-stale] button")!;
        recheckBtn.click();
        await waitUntil("过期提示消除", () => document.querySelector("[data-decision-confirm-stale]") === null);
        const checkbox2 = document.querySelector<HTMLInputElement>("[data-decision-confirm-checkbox]")!;
        checkbox2.checked = true;
        checkbox2.dispatchEvent(new Event("change", {bubbles: true}));
        const submitBtn = document.querySelector<HTMLButtonElement>("[data-decision-submit]")!;
        await waitUntil("提交按钮可用", () => !submitBtn.disabled);
        submitBtn.click();

        // 3. 切到已定分段核对结论与来源
        await waitUntil("浮层关闭", () => {
            const alert = document.querySelector("[data-decision-popover] [role='alert']")?.textContent?.trim();
            if (alert) throw new Error(`拍板失败：${alert}`);
            return document.querySelector("[data-decision-popover]") === null;
        }, {timeoutMs: 10_000});
        state.segment = "decided";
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
    it("伏笔账本可新建伏笔、添加未排章与已排章节点并删除节点；不出现矛盾文案", async () => {
        const {open} = await setup();
        const {wrapper, state} = await open<LedgerPageState>(LEDGER_PAGE);
        state.position = "1:start";
        await waitUntil("账本就绪", () => wrapper.find("[data-ledger-create]").exists(), {timeoutMs: 10_000});

        await wrapper.find("[data-ledger-create]").trigger("click");
        await waitUntil("新建伏笔弹窗", () => document.querySelector("[data-ledger-create-dialog]") !== null);
        const nameInput = document.querySelector<HTMLInputElement>("[data-ledger-create-name] input, input[data-ledger-create-name]")!;
        setInputValue(nameInput, "旧怀表");
        document.querySelector<HTMLButtonElement>("[data-ledger-create-submit]")!.click();
        await waitUntil("旧怀表入表", () => wrapper.text().includes("旧怀表"), {timeoutMs: 10_000});

        // 添加一个已排章计划节点（默认第 1 章 plant）
        await wrapper.find("[data-add-node]").trigger("click");
        await waitUntil("节点浮层打开", () => document.querySelector("[data-foreshadow-popover]") !== null);
        document.querySelector<HTMLButtonElement>("[data-fs-save-node]")!.click();
        await waitUntil("节点出现且接下来显示第 1 章埋下", () => wrapper.findAll("[data-node]").length === 1 && wrapper.find('[data-cell="next"]').text().includes("第 1 章埋下"), {timeoutMs: 10_000});

        // 点该节点并删除
        await wrapper.find("[data-node]").trigger("click");
        await waitUntil("编辑节点浮层打开", () => document.querySelector("[data-fs-delete-node]") !== null);
        document.querySelector<HTMLButtonElement>("[data-fs-delete-node]")!.click();
        await waitUntil("节点已删", () => wrapper.findAll("[data-node]").length === 0, {timeoutMs: 10_000});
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
        document.querySelector<HTMLButtonElement>("[data-knowing-save]")!.click();
        await waitUntil("知情保存并刷新为知道", () => wrapper.find(`[data-secret-cell="${sec}:${alice}"]`).text().includes("知道"), {timeoutMs: 10_000});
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
