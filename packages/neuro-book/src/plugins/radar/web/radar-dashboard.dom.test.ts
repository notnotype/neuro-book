/**
 * 扫榜融合采风看板组件与控制器行为测试（Spec radar.dashboard-ui 输出 1–10，验收 1–5）：
 * 覆盖四项减法核验、异构第 6 源纯声明驱动动态列与派生列、后台新切片冻结不跳行、整章吸顶脉冲与三段原文上下文键盘/点击联动、
 * 高回复待辨争议评（`replyCount >= 3`）分桶、Day-1 隐藏走势列、七猫今日名次与昨日有效热度分离、真实目录锁章缺口预演、
 * 2–4 本同站黄金三章对照与跨站拦截、Mode C 小说正文拒绝、StyleLab 按需展开样例，以及零竞品污染立项开书交接。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, shallowRef} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {RADAR_TEXT_NAMESPACE} from "../shared/text";
import RadarDashboard from "./components/RadarDashboard.vue";
import {createRadarDashboardController, type RadarHostActions} from "./dashboard-controller";
import {escapeFormulaSafeCsvCell, formatMetricValue, selectDefaultVisibleMetricKeys} from "./formatters";
import {createMockRadarRemote, type CreateMockRadarRemoteOptions} from "./lab/mock-remote";
import {radarCatalogs} from "./text";

const mountedWrappers: Array<{unmount(): void}> = [];

afterEach(() => {
    while (mountedWrappers.length > 0) {
        mountedWrappers.pop()?.unmount();
    }
    document.body.innerHTML = "";
});

function mountDashboard(
    options: CreateMockRadarRemoteOptions = {},
    hostOverrides: RadarHostActions = {},
    locale: "zh-CN" | "en-US" = "zh-CN",
) {
    const remote = createMockRadarRemote(options);
    const engine = createHostTextEngine({locale});
    engine.register(RADAR_TEXT_NAMESPACE, radarCatalogs.catalogs, radarCatalogs.source);

    const controller = createRadarDashboardController(remote, {
        getLocale: () => locale,
        ...hostOverrides,
    });

    const controllerRef = shallowRef(controller);
    const Host = defineComponent({
        name: "RadarTestHost",
        setup() {
            provideHostText(engine.port);
            return () => h(RadarDashboard, {controller: controllerRef, showBackToShelf: true});
        },
    });

    const wrapper = mount(Host, {
        attachTo: document.body,
    });
    mountedWrappers.push(wrapper);
    return {wrapper, controller, remote, engine};
}

describe("Spec radar.dashboard-ui 融合采风看板行为合同", () => {
    it("场景 1：冷启动零快照引导与全套四项减法（无契约 JSON 按钮、无四象限气泡图、无常驻 StyleLab 代码框、无主观蓝海断言）", async () => {
        const {wrapper: coldWrapper, controller: coldCtrl} = mountDashboard({coldStart: true});
        await coldCtrl.bootstrap("fanqie");
        await waitUntil("cold-start", () => coldWrapper.find('[data-testid="radar-cold-start-state"]').exists());
        expect(coldWrapper.text()).toContain("本地尚未建立扫榜快照库");

        const {wrapper, controller} = mountDashboard();
        await controller.bootstrap("fanqie");
        await waitUntil("fanqie-table", () => wrapper.find('[data-testid="radar-works-table"]').exists());

        const text = wrapper.text();
        expect(text).not.toContain("源契约");
        expect(text).not.toContain("口径契约");
        expect(text).not.toContain("新人蓝海");
        expect(text).not.toContain("优先开书窗口");
        expect(text).not.toContain("弃坑率");
        // 右栏不常驻大块 StyleLab JSONL 代码预览框
        expect(wrapper.find('[data-testid="radar-stylelab-sample-json"]').exists()).toBe(false);
        // 长篇集中题材呈现诚实斜纹标文案
        expect(text).toContain("本次新榜未见，主榜长篇集中");
    });

    it("场景 1 & 输出 4：异构第 6 扩展源（boluobao）纯声明驱动动态列（下界 +、percentScale=100、枚举分级与 derivedRatio 派生密度）", async () => {
        const {wrapper, controller} = mountDashboard();
        await controller.bootstrap("boluobao");
        await waitUntil("boluobao-row", () => wrapper.find('[data-testid="radar-work-row-boluobao:9001"]').exists());

        // 默认最多展示 2 核心指标列 + 1 derivedRatio 派生列，第 4 列收进 列显示 (+1)
        expect(controller.visibleMetricKeys.value).toEqual(["fire_tickets", "completion_rate", "fire_per_10k"]);
        expect(controller.hiddenMetricCount.value).toBe(1);
        expect(wrapper.find('[data-testid="radar-column-picker-btn"]').text()).toContain("+1");

        const rowText = wrapper.find('[data-testid="radar-work-row-boluobao:9001"]').text();
        // lower_bound 自动带 +，percentScale=100 正确渲染 74.6%（不放大 100 倍成 7460%）
        expect(rowText).toContain("18.6万+");
        expect(rowText).toContain("74.6%");

        // 动态勾选枚举分级列 contract_tier 后自动按 enumLabels 渲染“殿堂A签”
        await controller.toggleVisibleMetricColumn("contract_tier");
        await waitUntil("contract-tier-col", () => wrapper.find('[data-testid="radar-col-metric-contract_tier"]').exists());
        expect(wrapper.find('[data-testid="radar-work-row-boluobao:9001"]').text()).toContain("殿堂A签");
    });

    it("场景 2：历史日期回拨器、单行题记点击过滤与后台新切片冻结非打扰提示", async () => {
        const {wrapper, controller, remote} = mountDashboard();
        await controller.bootstrap("fanqie");
        await waitUntil("date-2026-12-26", () => wrapper.find('[data-testid="radar-date-current"]').text() === "2026-12-26");

        // 后台推送 slicesUpdated 时视图保持冻结不自动刷新，仅点亮切换提示条
        remote.emitSlicesUpdated({
            runId: "run_bg_2",
            sliceIds: ["slc_fanqie_new"],
            platforms: ["fanqie"],
        });
        await nextTick();
        expect(wrapper.find('[data-testid="radar-new-slices-banner"]').exists()).toBe(true);

        // 点击回看上一快照日期
        await wrapper.find('[data-testid="radar-date-prev"]').trigger("click");
        await waitUntil("date-2026-12-25", () => wrapper.find('[data-testid="radar-date-current"]').text() === "2026-12-25");

        // 点击题记中的“新入 5 本”联动切换主表新入过滤态
        await wrapper.find('[data-testid="radar-epigraph-new"]').trigger("click");
        expect(controller.filter.onlyNewEntries).toBe(true);
    });

    it("场景 3 & 输出 5：起点单书整章吸顶脉冲（未观测段留白缺口）、点击/方向键切换三段上下文、折叠作话与高回复待辨争议评", async () => {
        const {wrapper, controller} = mountDashboard();
        await controller.bootstrap("qidian");
        await controller.selectWork("qidian:101");
        await waitUntil("sticky-pulse-bar", () => wrapper.find('[data-testid="radar-sticky-pulse-bar"]').exists());

        // 未观测第 4 段画空白缺口，不画伪矮柱
        expect(wrapper.find('[data-testid="radar-pulse-gap-4"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="radar-pulse-bar-4"]').exists()).toBe(false);

        // 默认定位峰值段 #2：前段 #1 + 当前锚点 #2 + 后段 #3 同时可见
        expect(wrapper.find('[data-testid="radar-para-prev"]').text()).toContain("#1");
        expect(wrapper.find('[data-testid="radar-para-anchor"]').text()).toContain("把你的怀表倒拨一刻钟");
        expect(wrapper.find('[data-testid="radar-para-next"]').text()).toContain("#3");

        // 高回复·待辨争议桶（回复 9 >= 3）展示争议评
        const controv = wrapper.find('[data-testid="radar-controversial-bucket"]');
        expect(controv.exists()).toBe(true);
        expect(controv.text()).toContain("回复 9");

        // 在吸顶脉冲条按 ArrowLeft 键盘步进到第 1 段，再点第 0 段验证章首不跨章拼接
        const pulseSlider = wrapper.find('[data-testid="radar-sticky-pulse-bar"]');
        await pulseSlider.trigger("keydown", {key: "ArrowLeft"});
        await waitUntil("step-to-para-1", () => wrapper.find('[data-testid="radar-para-anchor"]').text().includes("#1"));

        await wrapper.find('[data-testid="radar-pulse-bar-0"]').trigger("click");
        await waitUntil("para-start-boundary", () => wrapper.find('[data-testid="radar-para-start-boundary"]').exists());
        expect(wrapper.find('[data-testid="radar-para-prev"]').exists()).toBe(false);

        // 更改筛选使当前书不在筛选集中时，伴读岛不静默换书，顶部提示“此书不在当前筛选结果中”
        await controller.updateFilter({keyword: "完全不存在的关键词"});
        await waitUntil("not-in-filter", () => wrapper.find('[data-testid="radar-dossier-not-in-filter"]').exists());
        expect(controller.selectedWorkUid.value).toBe("qidian:101");
    });

    it("场景 3：Day-1 单快照隐藏走势列、七猫今日名次与昨日有效热度分离、晋江无段评自适应降级与盯盘池跨日徽标", async () => {
        // 1. Day-1 单快照不画迷你走势列与 0% 假涨跌
        const {wrapper: day1W, controller: day1C} = mountDashboard({day1Only: true});
        await day1C.bootstrap("fanqie");
        await waitUntil("day1-table", () => day1W.find('[data-testid="radar-works-table"]').exists());
        expect(day1W.find('[data-testid="radar-col-trend-spark"]').exists()).toBe(false);
        day1C.macroRightTab.value = "trends";
        await nextTick();
        expect(day1W.find('[data-testid="radar-day1-trend-locked"]').exists()).toBe(true);

        // 2. 七猫今日 partial 切片仅有名次，昨日有效热度分离标注
        const {wrapper: qmW, controller: qmC} = mountDashboard();
        await qmC.bootstrap("qimao");
        await waitUntil("qimao-separated-heat", () => qmW.find('[data-testid="radar-separated-yesterday-heat"]').exists());
        expect(qmW.find('[data-testid="radar-separated-yesterday-heat"]').text()).toContain("12-25");

        // 3. 晋江无段评自动展示按章盖楼提示，盯盘池保留掉榜与改名作品
        await qmC.switchPlatform("jjwxc");
        await qmC.selectWork("jjwxc:5001");
        await waitUntil("jjwxc-chapter-centric", () => qmW.find('[data-testid="radar-pulse-chapter-centric-banner"]').exists());
        expect(qmW.text()).toContain("曾用名：坊间春事");
        expect(qmW.text()).toContain("已掉出本榜");
    });

    it("场景 4 & 5：单书锁章缺口预演、黄金三章对照（含普通对照段）、Mode C 小说正文拒绝、StyleLab 按需样例与零污染立项交接", async () => {
        const createdProjectPayloads: Array<Parameters<NonNullable<RadarHostActions["createProjectWithGenesisNotes"]>>[0]> = [];
        const syncedDraftPayloads: Array<Parameters<NonNullable<RadarHostActions["syncOpeningDraft"]>>[0]> = [];
        let sentAgentPrompt = "";

        const {wrapper, controller} = mountDashboard({}, {
            createProjectWithGenesisNotes: async (input) => {
                createdProjectPayloads.push(input);
                return {ok: true, projectId: "proj_new_1"};
            },
            syncOpeningDraft: async (input) => {
                syncedDraftPayloads.push(input);
                return {ok: true};
            },
            sendToAgentSession: async (promptText) => {
                sentAgentPrompt = promptText;
                return {ok: true};
            },
        });

        await controller.bootstrap("qidian");
        await waitUntil("qidian-row-104", () => wrapper.find('[data-testid="radar-work-row-qidian:104"]').exists());

        // 1. 未深采作品点击“采样前 3 个可读叙事章”如实展示请假条跳过与 VIP 锁章缺口警告
        await controller.selectWork("qidian:104");
        await waitUntil("sample-opening3-btn", () => wrapper.find('[data-testid="radar-sample-opening3-btn"]').exists());
        await wrapper.find('[data-testid="radar-sample-opening3-btn"]').trigger("click");
        await waitUntil("locked-gap-warning", () => wrapper.find('[data-testid="radar-locked-gap-warning"]').exists());
        expect(wrapper.find('[data-testid="radar-sampling-preview"]').text()).toContain("上架前更新说明");

        // 2. 勾选 2 本同站作品打开黄金三章对照，并拦截跨站混选
        const rows = controller.worksPage.value!.rows;
        controller.toggleCompareWork(rows[0]!);
        controller.toggleCompareWork(rows[1]!);
        controller.toggleCompareWork({...rows[2]!, platform: "fanqie", workUid: "fanqie:cross"});
        expect(controller.compareCrossPlatformWarning.value).toBe(true);

        await controller.openTriptychDialog(["qidian:101", "qidian:102"]);
        await waitUntil("triptych-window", () => document.body.querySelector('[data-testid="radar-triptych-window"]') !== null);
        expect(document.body.querySelector('[data-testid="radar-triptych-control-para"]')?.textContent).toContain("值班簿最后一页");
        expect(document.body.querySelector('[data-testid="radar-triptych-locked-gap"]')).not.toBeNull();
        controller.activeDialog.value = null;

        // 3. Mode C 粘贴普通小说长段落被 not-a-board-snapshot 当场拒绝
        controller.openManualImportDialog();
        await waitUntil("manual-import-dialog", () => document.body.querySelector('[data-testid="radar-manual-import-dialog"]') !== null);
        controller.manualDraft.rawContent = "那是一个阴雨绵绵的黄昏，少年推开客栈斑驳的木门，拍落肩头的积雪，向柜台后的掌柜要了一壶温热的黄酒与两碟茴香豆。";
        await controller.previewManualImport();
        await nextTick();
        expect(document.body.querySelector('[data-testid="radar-manual-novel-rejected"]')).not.toBeNull();
        controller.activeDialog.value = null;

        // 4. StyleLab 预演：先看中文摘要，未点击前不渲染 JSON 样例，点击后按需展开
        await controller.openStyleLabDialog();
        await waitUntil("stylelab-summary", () => document.body.querySelector('[data-testid="radar-stylelab-summary"]') !== null);
        expect(document.body.querySelector('[data-testid="radar-stylelab-sample-json"]')).toBeNull();
        await controller.toggleStyleLabSampleRows();
        await waitUntil("stylelab-sample-json", () => document.body.querySelector('[data-testid="radar-stylelab-sample-json"]') !== null);
        controller.activeDialog.value = null;

        // 5. 零竞品污染立项开书交接：新书标题初始为空，对标书名隔离在 privateNotes，AI 原则剥离作品名
        await controller.selectWork("qidian:103");
        await waitUntil("select-103", () => controller.dossierData.value?.work.workUid === "qidian:103");
        await controller.openGenesisDialog({
            mainCategory: "都市脑洞",
            tags: ["规则怪谈"],
            referenceWorks: [{workUid: "qidian:103", title: "我在旧神档案馆值夜班"}],
        });
        expect(controller.genesisDraft.newBookTitle).toBe("");
        expect(controller.genesisDraft.authorDirectionNote).toBe("");

        controller.genesisDraft.selectedMainGenre = "mystery_thriller";
        controller.genesisDraft.newBookTitle = "雾海巡夜司";
        controller.genesisDraft.authorDirectionNote = "写一座海上灯塔档案馆的夜班守则";
        controller.genesisDraft.checkedAiPrinciples = ["参考《我在旧神档案馆值夜班》前三章不铺背景直入异常规则"];

        await controller.submitGenesisSyncOpeningDraft();
        expect(syncedDraftPayloads[0]?.recommendedGenre).toBe("mystery_thriller");
        expect(syncedDraftPayloads[0]?.seedNote).toBe("写一座海上灯塔档案馆的夜班守则");

        await controller.submitGenesisCreateProject();
        expect(createdProjectPayloads[0]?.title).toBe("雾海巡夜司");
        expect(createdProjectPayloads[0]?.privateNotes[0]?.content).toContain("qidian:103");
        expect(createdProjectPayloads[0]?.aiNotes[0]?.principle).not.toContain("我在旧神档案馆值夜班");

        // 6. 交由 Agent 深析先展示含 sliceIds 的结构化预览卡
        controller.openAgentDeepDiveDialog({
            workUid: "qidian:103",
            title: "我在旧神档案馆值夜班",
            mainCategory: "都市脑洞",
        });
        expect(controller.agentPreviewPrompt.value).toContain("sliceIds:");
        await controller.confirmSendToAgent();
        expect(sentAgentPrompt).toContain("qidian:103");
    });

    it("纯格式化与防公式注入辅助函数边界校验", () => {
        expect(escapeFormulaSafeCsvCell("=1+1")).toBe("'=1+1");
        expect(escapeFormulaSafeCsvCell("+SUM(A1)")).toBe("'+SUM(A1)");
        expect(escapeFormulaSafeCsvCell("@cmd")).toBe("'@cmd");
        expect(escapeFormulaSafeCsvCell("普通书名")).toBe("普通书名");

        const keys = selectDefaultVisibleMetricKeys([
            {key: "a", label: "A", format: "compact", temporalKind: "rolling_gauge", primary: true, metricGroup: "g"},
            {key: "b", label: "B", format: "compact", temporalKind: "rolling_gauge", metricGroup: "g"},
            {key: "c", label: "C", format: "compact", temporalKind: "rolling_gauge", metricGroup: "g"},
            {key: "d", label: "D", format: "ratio", temporalKind: "rolling_gauge", metricGroup: "g", derivedRatio: {numerator: "a", denominator: "word_count_10k"}},
        ], "a");
        expect(keys).toEqual(["a", "b", "d"]);

        expect(formatMetricValue(0.425, {
            key: "p",
            label: "P",
            format: "percent",
            percentScale: 1,
            temporalKind: "rolling_gauge",
            metricGroup: "g",
        })).toBe("42.5%");
    });
});
