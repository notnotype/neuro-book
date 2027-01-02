/** “工作流”底部面板运行列表、主画布运行大图页与对话卡片（docs/specs/workflow/host.md 的“窗口里的运行视图”）：运行在内存里，接口与窗口的运行会话一致。 */

import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {reactive, ref} from "vue";
import type {Component} from "vue";

import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {WORKFLOW_TOOL_IDS} from "../../shared/contracts";
import {provideRunCardEnv} from "../card-env";
import {SAMPLE_PROJECT, sampleRuns, WAITING_RUN} from "../lab/sample-session";
import {workflowCatalogs} from "../text";
import {CARD_DECLARATIONS} from "../tool-cards";
import WorkflowRunCard from "./WorkflowRunCard.vue";
import WorkflowRunPage from "./WorkflowRunPage.vue";
import WorkflowRunsView from "./WorkflowRunsView.vue";

const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    document.body.innerHTML = "";
});
function show(component: Component, props: Record<string, unknown>): VueWrapper {
    const wrapper = mount(component, {props, attachTo: document.body, global: {provide: provideText(testTextPort("zh-CN", {"nbook.workflow": workflowCatalogs}))}});
    cleanups.push(() => wrapper.unmount());
    return wrapper;
}
const context: ViewContext = {id: "nbook.workflow.runs", generation: 1, visible: ref(true), location: ref("panel")};
const pageContext = (arg: string): EditorPageContext<{selected: string | null}> => ({recent: [], arg, state: reactive({selected: null})});

describe("底部面板“工作流”运行列表视图", () => {
    it("列出作品运行，点任意一行交由主画布打开完整运行图，激活行保持高亮", async () => {
        const opened: string[] = [];
        const session = sampleRuns({record: () => undefined});
        const wrapper = show(WorkflowRunsView, {context, session, onOpenRun: (run: string) => opened.push(run)});
        const rows = wrapper.findAll("[data-workflow-row]");
        expect(rows).toHaveLength(5);
        expect(rows[0]!.text()).toContain("回调超时复盘");
        expect(rows[0]!.text()).toContain("等你处理");
        await rows[0]!.trigger("click");
        await flushPromises();
        expect(opened).toEqual([WAITING_RUN]);
        expect(rows[0]!.attributes("aria-current")).toBe("true");
    });

    it("没有运行时写一句", () => {
        expect(show(WorkflowRunsView, {context, session: sampleRuns({empty: true, record: () => undefined}), onOpenRun: () => undefined}).text()).toContain("这部作品还没有工作流运行");
    });

    it("主画布工作流运行页关闭或切走卸载后，底栏列表清除激活高亮", async () => {
        const session = sampleRuns({record: () => undefined});
        const list = show(WorkflowRunsView, {context, session, onOpenRun: () => undefined});
        const page = mount(WorkflowRunPage, {
            props: {context: pageContext(WAITING_RUN), session},
            attachTo: document.body,
            global: {provide: provideText(testTextPort("zh-CN", {"nbook.workflow": workflowCatalogs}))},
        });
        await flushPromises();
        expect(list.get(`[data-run="${WAITING_RUN}"]`).attributes("aria-current")).toBe("true");
        page.unmount();
        await flushPromises();
        expect(list.get(`[data-run="${WAITING_RUN}"]`).attributes("aria-current")).toBeUndefined();
    });
});

describe("主画布“工作流运行”大图页", () => {
    it("展示完整活态拓扑图与检视器；人工门未登记自定义动作时写去发起处处理", async () => {
        const session = sampleRuns({record: () => undefined});
        const wrapper = show(WorkflowRunPage, {context: pageContext(WAITING_RUN), session});
        await flushPromises();
        expect(wrapper.get("[data-workflow-run]").attributes("data-run")).toBe(WAITING_RUN);
        expect(wrapper.text()).toContain("这一步在发起它的地方处理");
    });

    it("停下的运行可以接着做；不在这部作品里的写一句，没有空白", async () => {
        const log: string[] = [];
        const session = sampleRuns({record: (name) => log.push(name)});
        const stopped = show(WorkflowRunPage, {context: pageContext("run-stopped"), session});
        await flushPromises();
        await stopped.get("[data-workflow-resume]").trigger("click");
        await flushPromises();
        expect(log).toEqual(["resume"]);
        expect(stopped.find("[data-workflow-resume]").exists()).toBe(false);

        const missing = show(WorkflowRunPage, {context: pageContext("gone"), session});
        await flushPromises();
        expect(missing.text()).toContain("这次运行不在当前作品里");
    });

    it("问过模型的运行能点去看它的模型请求；没有那一页时不画", async () => {
        const session = sampleRuns({record: () => undefined});
        const opened: string[] = [];
        const wrapper = show(WorkflowRunPage, {context: pageContext(WAITING_RUN), session, onRequests: (run: string) => opened.push(run)});
        await flushPromises();
        await wrapper.get("[data-workflow-requests]").trigger("click");
        expect(opened).toEqual([WAITING_RUN]);
        const without = show(WorkflowRunPage, {context: pageContext(WAITING_RUN), session});
        await flushPromises();
        expect(without.find("[data-workflow-requests]").exists()).toBe(false);
    });

    it("出错的运行写一句为什么", async () => {
        const session = sampleRuns({record: () => undefined});
        const wrapper = show(WorkflowRunPage, {context: pageContext("run-failed"), session});
        await flushPromises();
        expect(wrapper.get("[data-workflow-failure]").text()).toBe("模型没有给出能用的回答");
    });
});

describe("对话里的卡片", () => {
    const opened: Array<[string, string | null]> = [];
    const provideEnv = (): void => {
        opened.length = 0;
        const session = sampleRuns({record: () => undefined});
        cleanups.push(provideRunCardEnv({project: SAMPLE_PROJECT, track: session.track, open: (run, node) => void opened.push([run, node])}));
    };
    const card = (call: Record<string, unknown>): VueWrapper => show(WorkflowRunCard, {sessionId: null, call: {status: "success", args: {flow: "ops.triage"}, ...call}});

    it("两个工具各登记一张卡，工具 id 与服务端登记的一致", () => {
        expect(Object.values(CARD_DECLARATIONS).map((declaration) => declaration.tool)).toEqual([WORKFLOW_TOOL_IDS.run, WORKFLOW_TOOL_IDS.status]);
    });

    it("这部作品的运行写实时的状态，点一下在主画布打开运行图", async () => {
        provideEnv();
        const wrapper = card({result: {details: {run: WAITING_RUN, flow: "ops.triage", project: SAMPLE_PROJECT}}});
        expect(wrapper.text()).toContain("回调超时复盘");
        expect(wrapper.text()).toContain("等你处理");
        await wrapper.get("[data-workflow-open]").trigger("click");
        expect(opened).toEqual([[WAITING_RUN, null]]);
    });

    it("没连上时写暂时连不上，仍能打开：主画布运行页里可以重试", () => {
        const session = sampleRuns({record: () => undefined});
        cleanups.push(provideRunCardEnv({project: SAMPLE_PROJECT, track: (run) => ({...session.track(run), state: ref("failed")}), open: () => undefined}));
        const wrapper = card({result: {details: {run: "offline", flow: "ops.triage", project: SAMPLE_PROJECT}}});
        expect(wrapper.text()).toContain("暂时连不上");
        expect(wrapper.find("[data-workflow-open]").exists()).toBe(true);
    });

    it("正在启动、没能启动、在别的作品里、已经清掉的：各写一句，都不能打开", () => {
        provideEnv();
        const starting = card({status: "running"});
        const refused = card({status: "error", error: "这部作品里已经有一次在跑"});
        const elsewhere = card({result: {details: {run: "x", flow: "ops.triage", project: "p-other"}}});
        expect(starting.text()).toContain("正在启动");
        expect(refused.text()).toContain("这部作品里已经有一次在跑");
        expect(elsewhere.text()).toContain("在另一部作品里");
        const gone = card({result: {details: {run: "swept", flow: "ops.triage", project: SAMPLE_PROJECT}}});
        expect(gone.text()).toContain("找不到这次运行");
        for (const wrapper of [starting, refused, elsewhere, gone]) expect(wrapper.find("[data-workflow-open]").exists()).toBe(false);
    });
});
