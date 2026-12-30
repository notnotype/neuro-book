import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {agentCatalogs} from "../text";
import {hostTextProvides} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";
import BotPanelShowcase, {type BotPanelShowcaseScene} from "./BotPanelShowcase.vue";

afterEach(() => {
    document.body.innerHTML = "";
});

function mountShowcase(scene: BotPanelShowcaseScene = "approval") {
    const engine = createHostTextEngine({locale: "zh-CN"});
    engine.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
    return mount(BotPanelShowcase, {
        props: {scene},
        attachTo: document.body,
        global: {provide: hostTextProvides(engine.port)},
    });
}

describe("BotPanelShowcase 完整 Bot 面板整体画布", () => {
    it("approval 场景同时挂载三层名单、面板头三分区、3 路派活批活条与展开态长文修改批准卡，且支持批准后恢复", async () => {
        const wrapper = mountShowcase("approval");
        expect(wrapper.find("[data-showcase-sidebar]").exists()).toBe(true);
        expect(wrapper.findAll("[data-messages-contact]").length).toBe(4);
        expect(wrapper.find("[data-delegates-switch]").exists()).toBe(true);
        expect(wrapper.find("[data-subagent-batch]").exists()).toBe(true);
        expect(wrapper.find("[data-approval-decision='allow']").exists()).toBe(true);
        expect(wrapper.text()).toContain("断霜津北岸");
        // 输入框完全可编辑（非只读死灰）、默认不挂常驻工程状态栏、常规批准卡不写冗余内部模式句
        expect(wrapper.get("[data-agent-composer]").attributes("data-readonly")).toBeUndefined();
        expect(wrapper.find("[data-agent-status]").exists()).toBe(false);
        expect(wrapper.find("[data-approval-reason]").exists()).toBe(false);
        expect(wrapper.find("[data-approval-note]").exists()).toBe(false);

        // 点击批准后清空卡片并出现恢复按钮，点恢复可复原卡片供反复验收
        await wrapper.get("[data-approval-decision='allow']").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-approval-decision='allow']").exists()).toBe(false);
        expect(wrapper.get("[data-showcase-notice]").text()).toContain("已批准本次调用");

        await wrapper.get("[data-showcase-restore]").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-approval-decision='allow']").exists()).toBe(true);
        wrapper.unmount();
    });

    it("approval-third-party 场景常显第三方插件身份条与未折叠参数", () => {
        const wrapper = mountShowcase("approval-third-party");
        expect(wrapper.get("[data-approval-tool-id]").text()).toBe("mcp__github__find");
        expect(wrapper.get("[data-approval-tool-plugin]").text()).toContain("mcp");
        expect(wrapper.get("dl").text()).toContain("starflaw/research-notes");
        expect(wrapper.get("[data-approval-decision='allow-always']").text()).toContain("mcp__github__find");
        wrapper.unmount();
    });

    it("question、running、subchat 三个场景各挂载对应真实视图并可交互切换", async () => {
        const q = mountShowcase("question");
        expect(q.findAll("[data-question-option]").length).toBe(4);
        // 单题单选提问卡省略卡内“其他”框与未选死灰提交按钮
        expect(q.find("[data-question-other]").exists()).toBe(false);
        expect(q.find("[data-question-submit]").exists()).toBe(false);
        q.unmount();

        const r = mountShowcase("running");
        expect(r.find("[data-work-tray]").exists()).toBe(true);
        expect(r.find("[data-subagent-batch]").exists()).toBe(true);
        expect(r.find("[data-approval-decision]").exists()).toBe(false);
        r.unmount();

        const s = mountShowcase("subchat");
        expect(s.get("[data-subchat-title]").text()).toBe("第二卷时间线核对");
        // 点星璃回主聊天，副聊天条随之收起
        await s.get("[data-subchat-main]").trigger("click");
        await nextTick();
        expect(s.find("[data-subchat-bar]").exists()).toBe(false);
        s.unmount();
    });

    it("面板头可在聊天 / 委托单 / 记忆与文件之间实时切换，委托单详情带面包屑且左栏无“+ 新聊天”独占行", async () => {
        const wrapper = mountShowcase("approval");
        // 左栏树底部不再出现独占一行的“+ 新聊天”，Bot 行右端提供轻量“+”新建聊天按钮
        expect(wrapper.find("[data-chat-tree] [data-chat-new]").exists()).toBe(false);
        await wrapper.get("[data-messages-contact-new-chat='nbook.bots/lyra']").trigger("click");
        await nextTick();
        expect(wrapper.get("[data-showcase-notice]").text()).toContain("新建聊天");

        await wrapper.get("[data-delegates-switch] [data-value='delegates']").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-agent-delegates]").exists()).toBe(true);

        // 点进委托详情检查“委托单 / 任务标题”面包屑并返回列表
        await wrapper.get("[data-delegate='sub-place']").trigger("click");
        await nextTick();
        const crumb = wrapper.get("[data-delegate-breadcrumb]");
        expect(crumb.text()).toContain("委托单");
        expect(crumb.text()).toContain("核对第 42 章霜渡地名");
        await wrapper.get("[data-delegate-back]").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-delegate-detail]").exists()).toBe(false);

        await wrapper.get("[data-delegates-switch] [data-value='files']").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-bot-files]").exists()).toBe(true);

        await wrapper.get("[data-delegates-switch] [data-value='chat']").trigger("click");
        await nextTick();
        expect(wrapper.find("[data-agent-delegates]").exists()).toBe(false);
        expect(wrapper.find("[data-bot-files]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("files 场景走完整一圈：检索、开抽页、就地改、Ctrl+S 保存后目录摘要跟着变；files-empty 写空态", async () => {
        const wrapper = mountShowcase("files");
        const glossary = "[data-bot-file-item='星瑕词表与地名.md']";
        await waitUntil("目录读完", () => wrapper.find(glossary).exists() && wrapper.get(glossary).text().includes("断霜津"));
        await wrapper.get("[data-bot-files-search] input").setValue("漕运");
        expect(wrapper.findAll("[data-bot-file-item]").map((row) => row.attributes("data-bot-file-item"))).toEqual(["星瑕词表与地名.md"]);
        await wrapper.get(glossary).trigger("click");
        expect(wrapper.get("[data-bot-files-preview]").text()).toContain("断霜津");
        await wrapper.get("[data-bot-files-edit]").trigger("click");
        const area = wrapper.get("[data-bot-files-editor] textarea");
        await area.setValue("改过的词表：漕运归货栈管。");
        await area.trigger("keydown", {key: "s", ctrlKey: true});
        await waitUntil("回到阅读", () => wrapper.find("[data-bot-files-saved]").exists() && wrapper.find("[data-bot-files-preview]").exists());
        expect(wrapper.get("[data-bot-files-preview]").text()).toContain("改过的词表");
        expect(wrapper.get(glossary).text()).toContain("改过的词表");
        wrapper.unmount();

        const empty = mountShowcase("files-empty");
        await waitUntil("空态", () => empty.find("[data-bot-files-empty]").exists());
        empty.unmount();
    });

    it("输入框是完整的一套：模式、审批、模型角色、上下文、附件入口都在；发出去开始跑，能停；两种视图能换", async () => {
        const wrapper = mountShowcase("subchat");
        for (const action of ["mode", "approval", "plus", "send"]) expect([action, wrapper.find(`[data-composer-action='${action}']`).exists()]).toEqual([action, true]);
        await wrapper.get("[data-composer-action='mode']").trigger("click");
        expect(wrapper.get("[data-composer-action='mode']").text()).toBe("讨论");
        await wrapper.get("[data-agent-composer] textarea").setValue("那就改成三日未眠");
        await wrapper.get("[data-composer-action='send']").trigger("click");
        await nextTick();
        expect(wrapper.get("[data-agent-stream]").text()).toContain("那就改成三日未眠");
        await wrapper.get("[data-composer-action='stop']").trigger("click");
        expect(wrapper.find("[data-composer-action='stop']").exists()).toBe(false);

        // 轮次与原始的切换收在“⋯”里，头上没有常驻的两个图标。
        expect(wrapper.find("[data-header-views]").exists()).toBe(false);
        wrapper.findAllComponents({name: "DropdownMenu"}).find((item) => (item.props("items") as {id: string}[]).some((entry) => entry.id === "toggle-view-mode"))!.vm.$emit("select", "toggle-view-mode");
        await nextTick();
        expect(wrapper.findAll("[data-raw-kind]")).toHaveLength(3);
        wrapper.unmount();
    });

    it("输入框的选模型按钮打开角色优先的浮层：选角色、标星、拨思考档都落到这场聊天上", async () => {
        const wrapper = mountShowcase("subchat");
        const trigger = wrapper.get("[data-agent-composer] [data-model-picker]");
        await trigger.trigger("click");
        // 浮层第一次打开晚于这一拍才挂到 body 上。
        await waitUntil("选模型的浮层", () => document.querySelector("[data-model-picker-panel]") !== null);
        const panel = document.querySelector<HTMLElement>("[data-model-picker-panel]")!;
        expect([...panel.querySelectorAll("[data-model-picker-role]")].map((row) => row.getAttribute("data-model-picker-role"))).toEqual(["role:fast", "role:main", "role:deep"]);
        const slider = panel.querySelector<HTMLElement>("[data-model-picker-thinking]")!;
        expect(slider.getAttribute("role")).toBe("slider");
        slider.dispatchEvent(new KeyboardEvent("keydown", {key: "End", bubbles: true}));
        await nextTick();
        expect(slider.getAttribute("aria-valuenow")).toBe(slider.getAttribute("aria-valuemax"));
        slider.dispatchEvent(new KeyboardEvent("keydown", {key: "Home", bubbles: true}));
        await nextTick();
        expect(slider.getAttribute("aria-valuenow")).toBe("0");
        panel.querySelector<HTMLElement>("[data-model-picker-role='role:deep']")!.click();
        await nextTick();
        expect(trigger.text()).toContain("Claude Opus 4.5");

        panel.querySelectorAll<HTMLElement>("[data-model-picker-pages] button")[1]!.click();
        await nextTick();
        expect(panel.querySelectorAll("[data-model-picker-handy] [data-model-row]")).toHaveLength(2);
        const star = panel.querySelector<HTMLElement>("[data-model-picker-star='deepseek/flash']")!;
        star.click();
        await nextTick();
        expect(star.getAttribute("aria-pressed")).toBe("true");
        wrapper.unmount();
    });
});
