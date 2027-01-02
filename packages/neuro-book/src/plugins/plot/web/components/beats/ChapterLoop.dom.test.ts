/** 发给写手的内容（写前简报）与章节体检（docs/specs/plot/author-ui.md 输出 25、26）：接在一个能推着走的体检服务上，看作者看得到什么。 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {CheckRecord, PlotChecksOutputs} from "../../../shared/checks";
import {ZERO_USAGE} from "../../../shared/checks";
import type {PlotAuthorClient} from "../../author";
import {sampleClient, sampleReads} from "../../lab/beat-sample";
import {LoopHost, SAMPLE_REPORT, sampleLoop} from "../../lab/loop-sample";
import {plotCatalogs} from "../../text";
import ChapterCheck from "./ChapterCheck.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});
const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
});

/** 体检服务的替身：状态机同 `backend/checks.ts`（同时只跑一次、失败留在 `lastFailure`、取消也算失败）。 */
function checkService() {
    let running = false;
    let status: PlotChecksOutputs["record"]["status"] = "none";
    let lastFailure: PlotChecksOutputs["status"]["lastFailure"] = null;
    let done: ((code: string | null) => void) | null = null;
    const record = {calls: [], usage: {narrow: 14, fixed: 0, trial: 0, judge: 0, reused: 0, total: SAMPLE_REPORT.usage.total}} as unknown as CheckRecord;
    const finish = (code: string | null): void => {
        running = false;
        lastFailure = code === null ? null : {code, usage: ZERO_USAGE};
        if (code === null) status = "valid";
        done?.(code);
        done = null;
    };
    const check = (async (method: string) => {
        if (method === "status") return {ok: true, value: {running, lastFailure}};
        if (method === "record") return {ok: true, value: {status, record: status === "none" ? null : record, findings: status === "valid" ? [...SAMPLE_REPORT.findings] : []}};
        if (method === "cancel") {
            finish("plot-check-cancelled");
            return {ok: true, value: null};
        }
        if (running) return {ok: false, failure: {code: "plot-check-busy"}};
        running = true;
        lastFailure = null;
        const code = await new Promise<string | null>((resolve) => (done = resolve));
        return code === null ? {ok: true, value: {}} : {ok: false, failure: {code}};
    }) as unknown as NonNullable<PlotAuthorClient["check"]>;
    return {check, finish, startElsewhere: () => (running = true)};
}

function open(service: ReturnType<typeof checkService>, onOpenModels: () => void = () => undefined) {
    const {reads} = sampleReads();
    const wrapper = mount(LoopHost, {
        props: {reads, client: {...sampleClient("sample"), brief: sampleLoop("none").brief, check: service.check}, chapterId: "1", outline: ["浓雾封港", "老周认出火漆"], onOpenModels},
        global: {provide: provideText(port)},
        attachTo: document.body,
    });
    cleanups.push(() => wrapper.unmount());
    const phase = (): string | undefined => wrapper.get("[data-chapter-check]").attributes("data-check-phase");
    const status = (): string => wrapper.get("[data-chapter-check] [data-loop-status]").text();
    return {wrapper, phase, status};
}

describe("写前简报", () => {
    it("挂上即拼好；换章各自拼、收起再回来已拼好的直接就在，别的章各是各的", async () => {
        const {reads} = sampleReads();
        const client = {...sampleClient("sample"), brief: sampleLoop("none").brief, check: checkService().check};
        const show = (chapterId: string) => {
            const wrapper = mount(LoopHost, {props: {reads, client, chapterId, outline: ["浓雾封港"], onOpenModels: () => undefined}, global: {provide: provideText(port)}, attachTo: document.body});
            cleanups.push(() => wrapper.unmount());
            return {wrapper, phase: () => wrapper.get("[data-chapter-brief]").attributes("data-brief-state")};
        };
        const first = show("1");
        expect(first.phase()).toBe("busy");
        await waitUntil("第 1 章简报拼好", () => first.phase() === "ready");
        first.wrapper.unmount();
        const second = show("2");
        expect(second.phase()).toBe("busy");
        await waitUntil("第 2 章简报拼好", () => second.phase() === "ready");
        second.wrapper.unmount();
        // 换回第 1 章时，同一客户端下之前拼好的简报还在，不必重拼。
        expect(show("1").phase()).toBe("ready");
    });
});

describe("章节体检", () => {
    it("点体检：立刻换成体检中与取消；有了结果替作者展开，按类列出发现与原句，已处理的只计数", async () => {
        const service = checkService();
        const {wrapper, phase, status} = open(service);
        await waitUntil("读到还没体检", () => phase() === "none");
        await wrapper.get("[data-check-run]").trigger("click");
        expect(phase()).toBe("running");
        expect(wrapper.find("[data-check-run]").exists()).toBe(false);

        service.finish(null);
        await waitUntil("发现列出来", () => wrapper.find("[data-check-finding]").exists());
        expect(status()).toBe("7 项待处理");
        expect(wrapper.findAll("[data-check-group]").map((group) => group.attributes("data-check-group"))).toEqual(["slip", "earlyReveal", "violated", "newFact", "fork", "object"]);
        expect(wrapper.get("[data-check-group='slip']").text()).toContain("老周没有抬头");
        expect(wrapper.get("[data-check-group='violated']").text()).toContain("写作指示说不写：沈砚的内心独白");
        expect(wrapper.get("[data-check-group='violated']").text()).not.toContain("有没有");
        expect(wrapper.findAll("[data-check-hint]").map((hint) => hint.text())).toEqual(["还有 3 处没有问到", "1 条引文与正文对不上，已不采用"]);
        expect(wrapper.get("[data-check-handled]").text()).toBe("另有 1 项已按决策处理");
        expect(wrapper.get("[data-check-usage]").text()).toContain("调用 14 次");
    });

    it("取消：回到没体检，不当成失败", async () => {
        const {wrapper, phase, status} = open(checkService());
        await waitUntil("读到还没体检", () => phase() === "none");
        await wrapper.get("[data-check-run]").trigger("click");
        await wrapper.get("[data-check-cancel]").trigger("click");
        await waitUntil("取消完", () => phase() === "none");
        expect(status()).toBe("还没有体检，会调用模型计费");
        expect(wrapper.get("[data-chapter-check]").attributes("data-check-failure")).toBeUndefined();
        expect(wrapper.find("[data-check-run]").exists()).toBe(true);
    });

    it("别处开的体检：显示体检中，跑完自己换上结果，不替作者展开", async () => {
        const service = checkService();
        service.startElsewhere();
        const {wrapper, phase, status} = open(service);
        await waitUntil("看到在跑", () => phase() === "running");
        service.finish(null);
        await waitUntil("换上结果", () => phase() === "valid", {timeoutMs: 10_000});
        expect(status()).toBe("7 项待处理");
        expect(wrapper.get("[data-chapter-check] [data-loop-toggle]").attributes("aria-expanded")).toBe("false");
    });

    it("没有可用的模型：写明原因并能去设置；上一次的结果在时仍能展开", async () => {
        const service = checkService();
        let opened = 0;
        const {wrapper, phase, status} = open(service, () => (opened += 1));
        await waitUntil("读到还没体检", () => phase() === "none");
        await wrapper.get("[data-check-run]").trigger("click");
        service.finish("plot-check-unavailable");
        await waitUntil("写出原因", () => wrapper.find("[data-check-open-models]").exists());
        expect(status()).toBe("还没有可用的模型，配好后再体检");
        await wrapper.get("[data-check-open-models]").trigger("click");
        expect(opened).toBe(1);
        expect(wrapper.get("[data-check-run]").attributes("disabled")).toBeUndefined();
    });

    it("没归类的新检查照它自己的名字列，不吞掉", () => {
        const finding = {...SAMPLE_REPORT.findings[4]!, diagnostic: "nbook.plot.check.future", label: "将来的检查"};
        const wrapper = mount(ChapterCheck, {props: {phase: "valid", report: {...SAMPLE_REPORT, findings: [finding]}, failure: null, cancelling: false, open: true}, global: {provide: provideText(port)}});
        cleanups.push(() => wrapper.unmount());
        expect(wrapper.get("[data-check-group]").text()).toContain("将来的检查");
        expect(wrapper.get("[data-loop-status]").text()).toBe("1 项待处理");
    });
});

describe("写前简报", () => {
    it("挂上即拼好、点开看全文；开着时改了字数只说一声、不换掉，收起时自动重拼；换章收起，换回来还在", async () => {
        const {wrapper} = open(checkService());
        const state = (): string | undefined => wrapper.get("[data-chapter-brief]").attributes("data-brief-state");
        await waitUntil("拼好", () => state() === "ready");
        await wrapper.get("[data-brief-toggle]").trigger("click");
        const paper = wrapper.get("[data-brief-text]");
        expect(paper.findAll(".cb-part").map((part) => part.text())).toEqual(["写作指示", "细纲", "简报", "通则", "这一场的秘密", "在场的人", "场景条件", "伏笔", "上一章末尾", "目标字数"]);
        expect(paper.text()).toContain("先写雾里的声音");
        expect(paper.text()).toContain("信是陆停藏的");
        expect(paper.text()).toContain("“雾散之前，谁也别下船。”");
        expect(wrapper.get("[data-brief-hints]").text()).toContain("k-seal");

        await wrapper.get("[data-brief-adjust]").trigger("click");
        await wrapper.get("[data-brief-words] input, input[data-brief-words]").setValue("4000");
        expect(state()).toBe("outdated");
        expect(wrapper.find("[data-brief-text]").exists()).toBe(true);
        await wrapper.get("[data-brief-toggle]").trigger("click");
        await waitUntil("收起后自动重拼好", () => state() === "ready");
        await wrapper.get("[data-brief-toggle]").trigger("click");
        await wrapper.get("[data-brief-words] input, input[data-brief-words]").setValue("5000");
        expect(state()).toBe("outdated");

        await wrapper.setProps({chapterId: "2"});
        await waitUntil("第 2 章拼好", () => state() === "ready");
        expect(wrapper.find("[data-brief-text]").exists()).toBe(false);
        await wrapper.setProps({chapterId: "1"});
        // 换回时处于收起态，ChapterBriefCard 会在收起态自动按新字数重拼。
        await waitUntil("换回第 1 章自动重拼好", () => state() === "ready");
    });
});
