import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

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

    it("question、running、files、subchat 四个场景各挂载对应真实视图并可交互切换", async () => {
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

        const f = mountShowcase("files");
        expect(f.find("[data-bot-files]").exists()).toBe(true);
        await f.get("[data-bot-file-item='星瑕词表与地名.md']").trigger("click");
        await nextTick();
        expect(f.get("[data-bot-files-preview]").text()).toContain("断霜津");
        f.unmount();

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
});
