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
import {writeField} from "nbook/plugins/book-opening/web/draft";
import {createOpening} from "nbook/plugins/book-opening/web/opening";
import RadarDashboard from "./components/RadarDashboard.vue";
import {createRadarDashboardController, type RadarHostActions, type RadarRemoteAdapter} from "./dashboard-controller";
import {escapeFormulaSafeCsvCell, formatMetricValue, selectDefaultVisibleMetricKeys} from "./formatters";
import {createDesignSampleRemote} from "./lab/design-samples";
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
    remote: RadarRemoteAdapter = createMockRadarRemote(options),
) {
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
        expect(coldWrapper.text()).toContain("还没有采到任何榜单");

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
        const remote = createMockRadarRemote();
        const {wrapper, controller} = mountDashboard({}, {}, "zh-CN", remote);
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
        expect(wrapper.find('[data-testid="radar-para-prev"]').text()).toContain("第 2 段");
        expect(wrapper.find('[data-testid="radar-para-anchor"]').text()).toContain("把你的怀表倒拨一刻钟");
        expect(wrapper.find('[data-testid="radar-para-next"]').text()).toContain("第 4 段");

        // 高回复·待辨争议桶（回复 9 >= 3）展示争议评
        const controv = wrapper.find('[data-testid="radar-controversial-bucket"]');
        expect(controv.exists()).toBe(true);
        expect(controv.text()).toContain("回复 9");

        // 在吸顶脉冲条按 ArrowLeft 键盘步进到第 1 段，再点第 0 段验证章首不跨章拼接
        const pulseSlider = wrapper.find('[data-testid="radar-sticky-pulse-bar"]');
        await pulseSlider.trigger("keydown", {key: "ArrowLeft"});
        await waitUntil("step-to-para-1", () => wrapper.find('[data-testid="radar-para-anchor"]').text().includes("第 2 段"));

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

        // S1：无硬编码 rank_pos_diff 特例键——任何第三方源若把主/中位指标命名为 rank_pos_diff 照常按声明选入核心列
        const customRankPosDiffKeys = selectDefaultVisibleMetricKeys([
            {key: "heat", label: "热度", format: "compact", temporalKind: "rolling_gauge", primary: true, metricGroup: "g", allowedOps: ["sort", "median"]},
            {key: "rank_pos_diff", label: "名次跃升中位值", format: "integer", temporalKind: "rolling_gauge", metricGroup: "g", allowedOps: ["sort", "median"]},
            {key: "aux_only_sort", label: "附加排序项", format: "integer", temporalKind: "rolling_gauge", metricGroup: "g", allowedOps: ["sort"]},
        ], "heat");
        expect(customRankPosDiffKeys).toEqual(["heat", "rank_pos_diff"]);
    });

    it("审查回归 M1 & M2 & S7：私密手记与公开简介物理隔离、脱敏 seedNote 同步、二次刷新失败阻断旧包建书、手动改选主类保留与活跃开书实例交接", async () => {
        const createdPayloads: Array<Parameters<NonNullable<RadarHostActions["createProjectWithGenesisNotes"]>>[0]> = [];
        const syncedPayloads: Array<Parameters<NonNullable<RadarHostActions["syncOpeningDraft"]>>[0]> = [];
        let failNextHandoff = false;
        let failNextDraftSync = false;

        const baseRemote = createMockRadarRemote();
        const remote: RadarRemoteAdapter = {
            ...baseRemote,
            async prepareBookOpeningHandoff(input) {
                if (failNextHandoff) {
                    return {ok: false, errorCode: "slice-expired", message: "当前切片已被清理过期"};
                }
                const res = await baseRemote.prepareBookOpeningHandoff(input);
                if (!res.ok) return res;
                // 模拟真实后端剥离竞品书名后的 seedNote，以及都市脑洞默认返回 urban-aura 胶囊
                const scrubbed = (input.authorDirectionNote ?? "")
                    .replaceAll("《我在旧神档案馆值夜班》", "该赛道标杆作品")
                    .replaceAll("我在旧神档案馆值夜班", "该赛道标杆作品");
                return {
                    ok: true,
                    value: {
                        ...res.value,
                        prefillDraft: {
                            ...res.value.prefillDraft,
                            seedNote: scrubbed,
                            subGenreCapsules: ["urban-aura", "xianxia"],
                        },
                    },
                };
            },
        };

        const engine = createHostTextEngine({locale: "zh-CN"});
        engine.register(RADAR_TEXT_NAMESPACE, radarCatalogs.catalogs, radarCatalogs.source);
        const controller = createRadarDashboardController(remote, {
            getLocale: () => "zh-CN",
            createProjectWithGenesisNotes: async (input) => {
                createdPayloads.push(input);
                return {ok: true, projectId: "proj_isolated_1"};
            },
            syncOpeningDraft: async (input) => {
                if (failNextDraftSync) {
                    return {ok: false, message: "本地草稿存储写入失败"};
                }
                syncedPayloads.push(input);
                return {ok: true};
            },
        });
        const controllerRef = shallowRef(controller);
        const Host = defineComponent({
            setup() {
                provideHostText(engine.port);
                return () => h(RadarDashboard, {controller: controllerRef});
            },
        });
        const wrapper = mount(Host, {attachTo: document.body});
        mountedWrappers.push(wrapper);

        await controller.bootstrap("qidian");
        await controller.selectWork("qidian:103");
        await waitUntil("select-103", () => controller.dossierData.value?.work.workUid === "qidian:103");

        await controller.openGenesisDialog({
            mainCategory: "都市脑洞",
            tags: ["规则怪谈"],
            referenceWorks: [{workUid: "qidian:103", title: "我在旧神档案馆值夜班"}],
        });

        // 作者手动改选主类为 eastern_cultivation：必须置位手选标记，立即剔除不兼容的 urban-aura，且后续刷新绝不回退回推荐主类
        controller.selectGenesisMainGenre("eastern_cultivation");
        expect(controller.genesisDraft.selectedCapsules).toEqual(["xianxia"]);

        controller.genesisDraft.newBookTitle = "太行守碑记";
        controller.genesisDraft.authorDirectionNote = "对标《我在旧神档案馆值夜班》的值班守则结构，但改做古典仙侠残碑镇魔";
        // 公开作品简介保持默认留空
        expect(controller.genesisDraft.publicDescription).toBe("");

        // 勾选 AI 原则触发 refreshGenesisHandoffPackage：手选的 eastern_cultivation 必须保留
        controller.genesisDraft.checkedAiPrinciples = ["开篇三章立住守碑禁忌"];
        await controller.refreshGenesisHandoffPackage();
        expect(controller.genesisDraft.selectedMainGenre).toBe("eastern_cultivation");
        expect(controller.genesisDraft.selectedCapsules).toEqual(["xianxia"]);

        // S7：若草稿存储持久化失败，不关闭立项窗口、不虚报成功
        failNextDraftSync = true;
        const failedSyncOk = await controller.submitGenesisSyncOpeningDraft();
        expect(failedSyncOk).toBe(false);
        expect(controller.activeDialog.value).toBe("genesis");
        expect(controller.statusMessage.value).toBe("");

        // 恢复存储后同步草稿：传给开书草稿的必须是服务端脱作品名后的 seedNote 与兼容胶囊，绝不是含竞品原名的原始手记
        failNextDraftSync = false;
        const syncOk = await controller.submitGenesisSyncOpeningDraft();
        expect(syncOk).toBe(true);
        expect(syncedPayloads).toHaveLength(1);
        expect(syncedPayloads[0]?.recommendedGenre).toBe("eastern_cultivation");
        expect(syncedPayloads[0]?.subGenreCapsules).toEqual(["xianxia"]);
        expect(syncedPayloads[0]?.seedNote).not.toContain("我在旧神档案馆值夜班");
        expect(syncedPayloads[0]?.seedNote).toContain("古典仙侠残碑镇魔");

        // M1：重新打开并创建作品，公开简介 description 必须为空串 ""（零私密手记泄漏），mainGenre 传递最终手选主类
        controller.activeDialog.value = "genesis";
        const createOk = await controller.submitGenesisCreateProject();
        expect(createOk).toBe(true);
        expect(createdPayloads).toHaveLength(1);
        expect(createdPayloads[0]?.description).toBe("");
        expect(createdPayloads[0]?.mainGenre).toBe("eastern_cultivation");
        expect(createdPayloads[0]?.privateNotes[0]?.content).toContain("我在旧神档案馆值夜班");

        // M2：再次打开弹窗但令刷新失败，确认建书必须立即中止，严禁复用上一次残留的旧 genesisPackage
        await controller.openGenesisDialog({
            mainCategory: "都市脑洞",
            referenceWorks: [{workUid: "qidian:103", title: "我在旧神档案馆值夜班"}],
        });
        controller.selectGenesisMainGenre("mystery_thriller");
        controller.genesisDraft.newBookTitle = "过期切片测试书";
        failNextHandoff = true;
        const staleCreateOk = await controller.submitGenesisCreateProject();
        expect(staleCreateOk).toBe(false);
        expect(createdPayloads).toHaveLength(1);
        await nextTick();
        expect(document.body.querySelector('[data-testid="radar-genesis-error-banner"]')).not.toBeNull();

        // S7 活跃开书编辑器实例合并：已挂载的 Opening 实例收到外部交接时保留人类手写字段并将新建议放入 offer
        const liveOpening = createOpening({
            remote: {
                available: async () => ({ok: true, value: {problem: null}}),
                compose: async () => ({ok: false, code: "no-model", message: "no model"}),
                inspire: async () => ({ok: false, code: "no-model", message: "no model"}),
            } as unknown as Parameters<typeof createOpening>[0]["remote"],
            text: engine.port,
            clock: {now: () => Date.now(), schedule: () => () => {}},
            saved: Promise.resolve(null),
            save: () => {},
            openModels: () => {},
            report: () => {},
        });
        writeField(liveOpening.draft, "premise", "作者正在编辑的原始核心梗");
        const mergedSnapshot = liveOpening.applyExternalHandoff({
            mappedStar: "xianxia",
            seedNote: "来自扫榜看板的外部赛道建议",
        });
        expect(mergedSnapshot.fields.premise.text).toBe("作者正在编辑的原始核心梗");
        expect(mergedSnapshot.fields.premise.by).toBe("human");
        expect(mergedSnapshot.fields.premise.offer).toBe("来自扫榜看板的外部赛道建议");
        liveOpening.dispose();
    });

    it("审查回归 M3 & M4 & M5 & M6：清理截止日编辑即时作废确认、跨源空切片与慢段落防串台、真实 AbortSignal 取消、空计划禁免费确认与部分已采补采面板", async () => {
        const executedCleanups: string[] = [];
        const previewSamplingCalls: Array<{workUid: string; includeVip?: boolean}> = [];
        let lastCollectSignal: AbortSignal | undefined;
        let pendingCollectResolve: (() => void) | null = null;
        let pendingPageAResolve: (() => void) | null = null;
        let failBookBPara = false;
        let forceEmptyFreePlan = false;

        const baseRemote = createMockRadarRemote();
        const remote: RadarRemoteAdapter = {
            ...baseRemote,
            async queryDashboardOverview(input) {
                if (input.platform === "ciweimao") {
                    const base = await baseRemote.queryDashboardOverview(input);
                    if (!base.ok) return base;
                    // 模拟平台 B 尚无任何有效快照切片（sliceIds: []）
                    return {
                        ok: true,
                        value: {
                            ...base.value,
                            availableDates: [],
                            sliceContext: {
                                ...base.value.sliceContext,
                                snapshotDate: null,
                                sliceIds: [],
                            },
                            overview: null,
                        },
                    };
                }
                return baseRemote.queryDashboardOverview(input);
            },
            async queryBoardWorksPage(query) {
                if (query.platform === "fanqie" && query.keyword === "触发慢分页竞态") {
                    await new Promise<void>((resolve) => {
                        pendingPageAResolve = resolve;
                    });
                }
                const res = await baseRemote.queryBoardWorksPage(query);
                if (!res.ok) return res;
                if (query.cursor === "page_2_cursor") {
                    return {
                        ok: true,
                        value: {
                            ...res.value,
                            rows: res.value.rows.slice(2),
                            checkedWorkInMatchedSet: true,
                        },
                    };
                }
                return res;
            },
            async queryChapterParagraphContext(input) {
                if (failBookBPara && input.workUid === "qidian:102") {
                    return {ok: false, errorCode: "db-error", message: "本地章节偏移校验失败"};
                }
                return baseRemote.queryChapterParagraphContext(input);
            },
            async previewChapterSampling(input) {
                previewSamplingCalls.push({workUid: input.workUid, includeVip: input.includeVip});
                const res = await baseRemote.previewChapterSampling(input);
                if (!res.ok) return res;
                if (forceEmptyFreePlan && !input.includeVip) {
                    return {
                        ok: true,
                        value: {
                            ...res.value,
                            hasLockedGap: true,
                            lockedGapChapters: [{chapterId: "vip_1", chapterIndex: 1, chapterTitle: "第一章 首章即入V锁章"}],
                            plannedChapters: [
                                {
                                    chapterId: "vip_1",
                                    chapterIndex: 1,
                                    volumeName: null,
                                    chapterTitle: "第一章 首章即入V锁章",
                                    isVip: true,
                                    isLocked: true,
                                    publishedAt: null,
                                    wordCount: 3000,
                                    sourceUrl: null,
                                },
                            ],
                        },
                    };
                }
                if (forceEmptyFreePlan && input.includeVip) {
                    return {
                        ok: true,
                        value: {
                            ...res.value,
                            hasLockedGap: false,
                            lockedGapChapters: [],
                            plannedChapters: [
                                {
                                    chapterId: "vip_1",
                                    chapterIndex: 1,
                                    volumeName: null,
                                    chapterTitle: "第一章 首章即入V锁章",
                                    isVip: true,
                                    isLocked: false,
                                    publishedAt: null,
                                    wordCount: 3000,
                                    sourceUrl: null,
                                },
                            ],
                        },
                    };
                }
                return res;
            },
            async collectChapters(_input, options) {
                lastCollectSignal = options?.signal;
                await new Promise<void>((resolve) => {
                    pendingCollectResolve = resolve;
                    options?.signal?.addEventListener("abort", () => resolve(), {once: true});
                });
                if (options?.signal?.aborted) {
                    return {ok: false, errorCode: "cancelled", message: "cancelled"};
                }
                return {
                    ok: true,
                    value: {
                        workUid: _input.workUid,
                        collectedChapters: 1,
                        skippedChapters: [{chapterId: "ch_skip_2", code: "auth-required", message: "locked"}],
                        collectedParagraphStats: 0,
                        collectedBookReviews: 0,
                    },
                };
            },
            async previewCleanup(cutoffDate) {
                return {
                    ok: true,
                    value: {
                        cutoffDate,
                        deletableSliceCount: 4,
                        deletableWorkCount: 18,
                        deletableChapterCount: 6,
                        protectedStarredWorkCount: 2,
                        protectedLockedSliceIds: [],
                        affectedSliceIds: ["slc_old_1"],
                        estimatedReclaimBytes: 524_288,
                        preservesExports: true,
                        preservesChromeProfile: true,
                        preservesSaltKey: true,
                    },
                };
            },
            async executeCleanup(cutoffDate) {
                executedCleanups.push(cutoffDate);
                return {ok: true, value: {deletedSlices: 4, deletedWorks: 18, deletedChapters: 6, vacuumedPages: 32}};
            },
        };

        const engine = createHostTextEngine({locale: "zh-CN"});
        engine.register(RADAR_TEXT_NAMESPACE, radarCatalogs.catalogs, radarCatalogs.source);
        const controller = createRadarDashboardController(remote, {getLocale: () => "zh-CN"});
        const controllerRef = shallowRef(controller);
        const Host = defineComponent({
            setup() {
                provideHostText(engine.port);
                return () => h(RadarDashboard, {controller: controllerRef});
            },
        });
        const wrapper = mount(Host, {attachTo: document.body});
        mountedWrappers.push(wrapper);

        await controller.bootstrap("fanqie");
        await waitUntil("fanqie-loaded", () => (controller.worksPage.value?.rows.length ?? 0) > 0);

        // 1. M3：预演 2026-12-20 后修改输入框为 2026-12-01，旧预演必须立即作废，确认删除绝不可按旧日期执行
        await controller.openStorageDialog();
        controller.setCleanupCutoffDate("2026-12-20");
        await controller.runCleanupPreview();
        await nextTick();
        const execBtnBefore = document.body.querySelector('[data-testid="radar-cleanup-execute-btn"]');
        expect(execBtnBefore?.textContent).toContain("2026-12-20");

        controller.setCleanupCutoffDate("2026-12-01");
        await nextTick();
        expect(controller.cleanupPreview.value).toBeNull();
        expect(document.body.querySelector('[data-testid="radar-cleanup-execute-btn"]')).toBeNull();
        await controller.confirmExecuteCleanup();
        expect(executedCleanups).toEqual([]);
        controller.activeDialog.value = null;

        // 2. M4：平台 A 翻页/筛选请求在途时快速切到零切片平台 B，A 晚到结果绝不回填污染 B
        const slowPagePromise = controller.updateFilter({keyword: "触发慢分页竞态"});
        await waitUntil("slow-page-in-flight", () => pendingPageAResolve !== null);
        const switchBPromise = controller.switchPlatform("ciweimao");
        await switchBPromise;
        expect(controller.worksPage.value?.rows).toEqual([]);
        pendingPageAResolve!();
        await slowPagePromise;
        expect(controller.selectedPlatform.value).toBe("ciweimao");
        expect(controller.worksPage.value?.rows).toEqual([]);
        expect(controller.selectedWorkUid.value).toBeNull();

        // 3. M4：书 A 已加载正文，切到书 B 时段落读取失败 -> 立即清空书 A 正文并渲染错误告警；翻页 checkedWorkInMatchedSet=true 不误报不在筛选集
        await controller.switchPlatform("qidian");
        await controller.selectWork("qidian:101");
        await waitUntil("book-a-para", () => wrapper.find('[data-testid="radar-para-anchor"]').exists());
        expect(wrapper.find('[data-testid="radar-para-anchor"]').text()).toContain("把你的怀表倒拨一刻钟");

        failBookBPara = true;
        await controller.selectWork("qidian:102");
        await waitUntil("book-b-para-error", () => wrapper.find('[data-testid="radar-para-load-error"]').exists());
        expect(wrapper.find('[data-testid="radar-three-para-context"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="radar-para-load-error"]').text()).toContain("本地数据库读写失败");
        failBookBPara = false;

        // 模拟翻到第 2 页（本页 rows 不含 qidian:101，但服务端返回 checkedWorkInMatchedSet: true）
        await controller.selectWork("qidian:101");
        await waitUntil("book-a-restored", () => controller.dossierData.value?.work.workUid === "qidian:101");
        controller.worksPage.value = {
            ...controller.worksPage.value!,
            nextCursor: "page_2_cursor",
        };
        await controller.updateFilter({serialStatus: "ongoing"});
        controller.worksPage.value = {
            ...controller.worksPage.value!,
            nextCursor: "page_2_cursor",
        };
        await controller.nextPage();
        expect(controller.worksPage.value?.rows.some((r) => r.workUid === "qidian:101")).toBe(false);
        expect(wrapper.find('[data-testid="radar-dossier-not-in-filter"]').exists()).toBe(false);

        // 4. M6 & M5：空免费可读计划禁用免费确认按钮；点击已登录 CDP 采样先重预演 includeVip=true，进行中点击取消传播真实 AbortSignal；已采部分章节作品可打开补采面板
        forceEmptyFreePlan = true;
        await controller.selectWork("qidian:104");
        await controller.requestSamplingPreview(3);
        await nextTick();
        const freeBtn = wrapper.find('[data-testid="radar-confirm-sample-free-btn"]');
        expect(freeBtn.attributes("disabled")).toBeDefined();
        expect(wrapper.find('[data-testid="radar-sampling-empty-plan-hint"]').exists()).toBe(true);

        const cdpSampleTask = controller.executeChapterSampling({allowCdp: true});
        await waitUntil("collect-started-after-vip-repreview", () => pendingCollectResolve !== null);
        expect(previewSamplingCalls.some((c) => c.workUid === "qidian:104" && c.includeVip === true)).toBe(true);
        expect(lastCollectSignal?.aborted).toBe(false);

        await wrapper.find('[data-testid="radar-cancel-sampling-btn"]').trigger("click");
        expect(lastCollectSignal?.aborted).toBe(true);
        await cdpSampleTask;
        expect(controller.samplingInProgress.value).toBe(false);
        forceEmptyFreePlan = false;

        // 已采 1 章的 jjwxc:5002 点击“补采 / 重采章节…”可直接在伴读岛展开补采预演面板
        await controller.switchPlatform("jjwxc");
        await controller.selectWork("jjwxc:5002");
        await waitUntil("supplement-btn", () => wrapper.find('[data-testid="radar-supplement-chapters-btn"]').exists());
        await wrapper.find('[data-testid="radar-supplement-chapters-btn"]').trigger("click");
        await nextTick();
        expect(wrapper.find('[data-testid="radar-supplement-sampling-panel"]').exists()).toBe(true);
    });

    it("审查回归 M7 & M9 & M12 & S3 & S4：对照跨列草稿保存不丢失、合并页禁裸名次、非首页导出范围与切格式防串台、首采全失败原位告警、手动节选独立视图与 CDP 登录待核验态", async () => {
        const exportQueries: Array<Parameters<RadarRemoteAdapter["previewExportOrBrief"]>[0]> = [];
        let slowCsvResolve: ((val: {contentText: string; rowCount: number}) => void) | null = null;

        const baseRemote = createMockRadarRemote({coldStart: true});
        let coldMode = true;
        const remote: RadarRemoteAdapter = {
            ...baseRemote,
            async queryDashboardOverview(input) {
                if (coldMode && (!input.explicitSliceIds || input.explicitSliceIds.length === 0)) {
                    const coldRes = await baseRemote.queryDashboardOverview(input);
                    if (!coldRes.ok) return coldRes;
                    return {
                        ok: true,
                        value: {
                            ...coldRes.value,
                            // 模拟首采全失败后数据库文件已创建，但没有任何快照切片
                            databaseInitialized: true,
                        },
                    };
                }
                const liveMock = createMockRadarRemote();
                const res = await liveMock.queryDashboardOverview(input);
                if (!res.ok) return res;
                const isExcerpt = Boolean(input.explicitSliceIds && input.explicitSliceIds.length > 0);
                return {
                    ok: true,
                    value: {
                        ...res.value,
                        sliceContext: {
                            ...res.value.sliceContext,
                            isMergedOverview: true,
                            sliceModes: isExcerpt ? ["manual"] : ["direct", "manual"],
                            hasExcerptSlice: isExcerpt,
                        },
                        cdp: {
                            ...res.value.cdp,
                            reachable: true,
                            siteLoggedIn: null,
                            contentAuthorized: null,
                        },
                    },
                };
            },
            async collect() {
                return {
                    ok: true,
                    value: {
                        runId: "run_all_failed_1",
                        snapshotDate: "2026-12-26",
                        startedAt: "2026-12-26T10:00:00Z",
                        finishedAt: "2026-12-26T10:00:05Z",
                        triggerKind: "manual",
                        status: "failed",
                        publishedSliceIds: [],
                        items: [
                            {
                                boardId: "fanqie:main_hot",
                                platform: "fanqie",
                                sliceId: null,
                                modeUsed: "direct",
                                degradedFrom: null,
                                status: "failed",
                                reasonCode: "captcha-timeout",
                                skipCode: "captcha-timeout",
                                itemCount: 0,
                                fieldCompleteness: 0,
                                diagnosticDetail: "403 站点触发人机验证挑战",
                            },
                        ],
                    },
                };
            },
            async commitManualSnapshot(input) {
                const base = await baseRemote.commitManualSnapshot(input);
                if (!base.ok) return base;
                return {
                    ok: true,
                    value: {
                        ...base.value,
                        slice: {
                            ...base.value.slice,
                            sliceId: "slc_manual_excerpt_1",
                            platform: input.platform,
                            boardId: input.boardId,
                            genderChannel: input.genderChannel,
                            snapshotDate: input.snapshotDate ?? "2026-12-26",
                            status: input.coverageKind === "manual_excerpt" ? "excerpt_only" : "active",
                            coverageKind: input.coverageKind ?? "full_board",
                            modeUsed: "manual",
                        },
                    },
                };
            },
            async status(q) {
                const base = await createMockRadarRemote().status(q);
                if (!base.ok) return base;
                return {
                    ok: true,
                    value: {
                        ...base.value,
                        cdp: {
                            ...base.value.cdp,
                            reachable: true,
                            siteLoggedIn: null,
                            contentAuthorized: null,
                        },
                    },
                };
            },
            async queryBoardWorksPage(q) {
                return createMockRadarRemote().queryBoardWorksPage(q);
            },
            async queryWorkDossier(q) {
                return createMockRadarRemote().queryWorkDossier(q);
            },
            async queryChapterParagraphContext(q) {
                return createMockRadarRemote().queryChapterParagraphContext(q);
            },
            async queryOpeningTriptych(q) {
                return createMockRadarRemote().queryOpeningTriptych(q);
            },
            async saveStudyNote(q) {
                return createMockRadarRemote().saveStudyNote(q);
            },
            async previewExportOrBrief(q) {
                exportQueries.push(q);
                if (q.kind === "csv_table" && slowCsvResolve === null) {
                    const delayed = await new Promise<{contentText: string; rowCount: number}>((resolve) => {
                        slowCsvResolve = resolve;
                    });
                    return {
                        ok: true,
                        value: {
                            kind: "csv_table",
                            sliceIds: [...(q.sliceIds ?? [])],
                            expiredSliceIds: [],
                            contentText: delayed.contentText,
                            rowCount: delayed.rowCount,
                        },
                    };
                }
                return {
                    ok: true,
                    value: {
                        kind: q.kind,
                        sliceIds: [...(q.sliceIds ?? [])],
                        expiredSliceIds: [],
                        contentText: q.kind === "json_table" ? '[{"workUid":"qidian:101"}]' : "# 简报正文",
                        rowCount: 1,
                    },
                };
            },
        };

        const engine = createHostTextEngine({locale: "zh-CN"});
        engine.register(RADAR_TEXT_NAMESPACE, radarCatalogs.catalogs, radarCatalogs.source);
        const controller = createRadarDashboardController(remote, {getLocale: () => "zh-CN"});
        const controllerRef = shallowRef(controller);
        const Host = defineComponent({
            setup() {
                provideHostText(engine.port);
                return () => h(RadarDashboard, {controller: controllerRef});
            },
        });
        const wrapper = mount(Host, {attachTo: document.body});
        mountedWrappers.push(wrapper);

        // 1. S3：首次直连采集全部子项失败（即使 databaseInitialized 已变 true），仍留在冷启动页原位展示失败详情与专用 Chrome 入口
        await controller.bootstrap("fanqie");
        expect(controller.isColdStart.value).toBe(true);
        await controller.collectCurrentPlatform();
        await nextTick();
        expect(controller.isColdStart.value).toBe(true);
        expect(wrapper.find('[data-testid="radar-cold-start-collect-error"]').text()).toContain("平台要求人机验证");
        expect(wrapper.find('[data-testid="radar-cold-start-chrome-btn"]').exists()).toBe(true);

        // 2. S3：提交 manual_excerpt 手动节选后按返回 sliceId 独立锁定展示，顶栏提示节选视图
        controller.manualPreview.value = {
            previewToken: "tok_1",
            contentSha256: "a".repeat(64),
            detectedFormat: "triplet_lines",
            platform: "qidian",
            boardId: "qidian:main_hot",
            genderChannel: "male",
            snapshotDate: "2026-12-26",
            timezone: "Asia/Shanghai",
            coverageKind: "manual_excerpt",
            validCount: 2,
            duplicateCount: 0,
            rejectedCount: 0,
            pendingClaimCount: 0,
            rows: [],
        };
        await controller.commitManualImport();
        await nextTick();
        expect(controller.explicitSliceIds.value).toEqual(["slc_manual_excerpt_1"]);
        expect(wrapper.find('[data-testid="radar-excerpt-mode-banner"]').exists()).toBe(true);

        // 退出节选视图切入正式多榜总览
        coldMode = false;
        await controller.exitExcerptSliceView();
        await nextTick();

        // 3. M9 & S4：多榜合并页名次单元格显式携带来源子榜名称（绝不显示裸 #1）；通道浮层对 siteLoggedIn=null 显式报“登录与权限待核验”及多通道混合快照
        const rankCellText = wrapper.find('[data-testid="radar-rank-cell-qidian:101"]').text();
        expect(rankCellText).toContain("风云主榜");
        expect(rankCellText).toContain("#1");

        await controller.openChannelPopover();
        await waitUntil("channel-popover-open", () => document.body.querySelector('[data-testid="radar-four-state-label"]') !== null);
        expect(document.body.querySelector('[data-testid="radar-four-state-label"]')?.textContent).toContain("登录与权限待核验");
        expect(document.body.textContent).toContain("Mode A + Mode C");
        controller.channelPopoverOpen.value = false;

        // 4. M7：黄金三章对照在两列同时输入手记，保存第 1 列刷新后绝不清空第 2 列未保存手记与标签；导出简报携带同一 studyKey
        await controller.openTriptychDialog(["qidian:101", "qidian:102"]);
        await waitUntil("triptych-ready", () => document.body.querySelector('[data-testid="radar-triptych-window"]') !== null);
        const noteA = document.body.querySelector<HTMLTextAreaElement>(
            '[data-testid="radar-triptych-note-input-qidian:101"] textarea, textarea[data-testid="radar-triptych-note-input-qidian:101"]',
        )!;
        const noteB = document.body.querySelector<HTMLTextAreaElement>(
            '[data-testid="radar-triptych-note-input-qidian:102"] textarea, textarea[data-testid="radar-triptych-note-input-qidian:102"]',
        )!;
        noteA.value = "第一列已提交的判断";
        noteA.dispatchEvent(new Event("input", {bubbles: true}));
        noteB.value = "第二列尚未保存的重要反例草稿";
        noteB.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();

        const saveBtnA = document.body.querySelector<HTMLButtonElement>('[data-testid="radar-triptych-note-save-qidian:101"]')!;
        saveBtnA.click();
        await waitUntil("col-a-cleared", () => noteA.value === "");
        expect(noteB.value).toBe("第二列尚未保存的重要反例草稿");

        const exportBriefBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="radar-triptych-export-brief-btn"]')!;
        exportBriefBtn.click();
        await waitUntil("brief-exported", () => exportQueries.some((q) => q.kind === "markdown_brief"));
        expect(exportQueries.find((q) => q.kind === "markdown_brief")?.studyKey).toBe("triptych:qidian:101|qidian:102");

        // 5. M12：翻到第 2 页导出 CSV 时保留当前页真实游标，且切到 JSON 后晚到的慢 CSV 响应不会覆盖 JSON 内容
        controller.worksPage.value = {...controller.worksPage.value!, nextCursor: "cursor_for_page_2"};
        await controller.nextPage();
        const csvOpenTask = controller.openExportDialog("csv_table");
        await waitUntil("csv-in-flight", () => slowCsvResolve !== null);
        const capturedCsvQuery = exportQueries.find((q) => q.kind === "csv_table")!;
        expect(capturedCsvQuery.boardQuery?.cursor).toBe("cursor_for_page_2");

        await controller.setExportKind("json_table");
        expect(controller.exportPreview.value?.contentText).toContain("qidian:101");
        slowCsvResolve!({contentText: "stale,csv,payload", rowCount: 99});
        await csvOpenTask;
        expect(controller.exportKind.value).toBe("json_table");
        expect(controller.exportPreview.value?.contentText).toBe('[{"workUid":"qidian:101"}]');
    });
});

describe("radar.dashboard-ui：加固后的行为", () => {
    it("异动徽标的热度涨幅按百分数显示，算不出涨幅且名次没升时不列出", async () => {
        const base = createMockRadarRemote();
        const overview = await base.queryDashboardOverview({platform: "fanqie"});
        if (!overview.ok) throw new Error("mock overview");
        const sample = overview.value.overview!.trends.surging[0]!;
        const remote: RadarRemoteAdapter = {
            ...base,
            async queryDashboardOverview(input) {
                const res = await base.queryDashboardOverview(input);
                if (!res.ok || res.value.overview === null) return res;
                return {ok: true, value: {...res.value, overview: {...res.value.overview, trends: {
                    ...res.value.overview.trends,
                    surging: [
                        {...sample, workUid: "w:pct", title: "只涨热度", rankDelta: null, heatDeltaPct: 31.5},
                        {...sample, workUid: "w:none", title: "无可比热度", rankDelta: null, heatDeltaPct: null},
                    ],
                }}}};
            },
        };
        const {wrapper, controller} = mountDashboard({}, {}, "zh-CN", remote);
        await controller.bootstrap("fanqie");
        await waitUntil("mover", () => wrapper.find('[data-testid="radar-mover-w:pct"]').exists());
        expect(wrapper.find('[data-testid="radar-mover-w:pct"]').text()).toContain("+32%");
        expect(wrapper.find('[data-testid="radar-mover-w:none"]').exists()).toBe(false);
    });

    it("离线导入：改动任一字段即作废预演，在途的旧响应不写回", async () => {
        const base = createMockRadarRemote();
        let release: (() => void) | null = null;
        let slow = false;
        const remote: RadarRemoteAdapter = {
            ...base,
            async previewManualSnapshot(input) {
                const res = await base.previewManualSnapshot(input);
                if (slow) await new Promise<void>((resolve) => { release = resolve; });
                return res;
            },
        };
        const {controller} = mountDashboard({}, {}, "zh-CN", remote);
        await controller.bootstrap("fanqie");
        controller.openManualImportDialog();
        controller.manualDraft.rawContent = "1 《甲》 作者";
        await controller.previewManualImport();
        expect(controller.manualPreview.value).not.toBeNull();
        controller.manualDraft.snapshotDate = "2026-01-02";
        expect(controller.manualPreview.value).toBeNull();

        slow = true;
        const pending = controller.previewManualImport();
        await waitUntil("preview-in-flight", () => release !== null);
        controller.manualDraft.rawContent = "1 《乙》 作者";
        release!();
        await pending;
        expect(controller.manualPreview.value).toBeNull();
        expect(controller.manualPreviewLoading.value).toBe(false);
    });

    it("伴读岛换书立即清掉上一本的案卷，读取失败时显示原因与重试", async () => {
        const base = createMockRadarRemote();
        let failing = false;
        const remote: RadarRemoteAdapter = {
            ...base,
            async queryWorkDossier(input) {
                if (failing) return {ok: false, errorCode: "db-error", message: "raw backend text"};
                return base.queryWorkDossier(input);
            },
        };
        const {wrapper, controller} = mountDashboard({}, {}, "zh-CN", remote);
        await controller.bootstrap("fanqie");
        const rows = controller.worksPage.value!.rows;
        await controller.selectWork(rows[0]!.workUid);
        expect(controller.dossierData.value).not.toBeNull();

        failing = true;
        const switching = controller.selectWork(rows[1]!.workUid);
        expect(controller.dossierData.value).toBeNull();
        await switching;
        await nextTick();
        const alert = wrapper.find('[data-testid="radar-dossier-error"]');
        expect(alert.text()).toContain("本地数据库读写失败");
        expect(alert.text()).not.toContain("raw backend text");

        failing = false;
        await wrapper.find('[data-testid="radar-dossier-retry-btn"]').trigger("click");
        await waitUntil("retried", () => controller.dossierData.value?.work.workUid === rows[1]!.workUid);
    });

    it("读回的列偏好会恢复，读回之前作者改过的平台以作者的为准", async () => {
        const written: unknown[] = [];
        const {controller} = mountDashboard({}, {writePreferences: (prefs) => written.push(prefs)});
        await controller.bootstrap("fanqie");
        const key = controller.visibleMetricDescriptors.value[0]!.key;
        await controller.toggleVisibleMetricColumn(key);
        const mine = [...controller.visibleMetricKeys.value];
        controller.applyPreferences({
            visibleMetricsByPlatform: {fanqie: [key], qidian: ["x"]},
            dossierWidthPx: 500,
            dossierCollapsed: false,
        });
        expect(controller.visibleMetricKeys.value).toEqual(mine);
        expect(controller.dossierWidthPx.value).toBe(500);
        expect(written.at(-1)).toMatchObject({visibleMetricsByPlatform: {fanqie: mine, qidian: ["x"]}});
    });

    it("分析模型没配好时给出说明和模型设置入口，不显示失败码", async () => {
        let opened = 0;
        const {wrapper, controller} = mountDashboard({}, {
            sendToAgentSession: async () => ({ok: false, message: "role-unbound"}),
            openModelSettings: () => { opened += 1; },
        });
        await controller.bootstrap("fanqie");
        controller.openAgentDeepDiveDialog();
        expect(await controller.confirmSendToAgent()).toBe(false);
        await waitUntil("error-shown", () => document.querySelector('[data-testid="radar-agent-send-error"]') !== null);
        const box = document.querySelector('[data-testid="radar-agent-send-error"]')!;
        expect(box.textContent).toContain("还没有配置分析要用的模型");
        expect(box.textContent).not.toContain("role-unbound");
        document.querySelector<HTMLButtonElement>('[data-testid="radar-agent-model-settings-btn"]')!.click();
        expect(opened).toBe(1);
        expect(wrapper.exists()).toBe(true);
    });

    it("一次没采过的平台给采集入口；采集可以取消", async () => {
        const base = createMockRadarRemote();
        let signal: AbortSignal | undefined;
        let release: (() => void) | null = null;
        const notices: string[] = [];
        const remote: RadarRemoteAdapter = {
            ...base,
            async queryDashboardOverview(input) {
                const res = await base.queryDashboardOverview(input);
                if (!res.ok) return res;
                return {ok: true, value: {
                    ...res.value,
                    platforms: res.value.platforms.map((p) => p.platform === "fanqie" ? {...p, snapshotDayCount: 0, storedWorkCount: 0} : p),
                    availableDates: [],
                    sliceContext: {...res.value.sliceContext, snapshotDate: null, sliceIds: []},
                    overview: null,
                }};
            },
            async collect(input, options) {
                signal = options?.signal;
                await new Promise<void>((resolve) => { release = resolve; });
                return {ok: false, errorCode: "cancelled", message: "cancelled"};
            },
        };
        const {wrapper, controller} = mountDashboard({}, {notify: (text) => notices.push(text)}, "zh-CN", remote);
        await controller.bootstrap("fanqie");
        await nextTick();
        expect(wrapper.find('[data-testid="radar-uncollected-state"]').exists()).toBe(true);
        await wrapper.find('[data-testid="radar-uncollected-collect-btn"]').trigger("click");
        await nextTick();
        await wrapper.find('[data-testid="radar-collect-cancel-btn"]').trigger("click");
        expect(signal?.aborted).toBe(true);
        release!();
        await waitUntil("cancelled", () => !controller.collectingBoards.value && notices.length > 0);
        expect(notices[0]).toContain("已取消采集");
    });

    it("取消重试失败榜单时，取消信号送达适配器", async () => {
        const base = createMockRadarRemote();
        let signal: AbortSignal | undefined;
        let release: (() => void) | null = null;
        const remote: RadarRemoteAdapter = {
            ...base,
            async status(input) {
                const res = await base.status(input);
                if (!res.ok) return res;
                return {ok: true, value: {...res.value, latestRun: {
                    runId: "run_failed", snapshotDate: "2026-12-26", startedAt: "2026-12-26T16:00:00Z", finishedAt: "2026-12-26T16:00:01Z",
                    triggerKind: "manual", status: "failed", items: [],
                }}};
            },
            async retryFailedRunItems(_input, options) {
                signal = options?.signal;
                await new Promise<void>((resolve) => { release = resolve; });
                return {ok: false, errorCode: "cancelled", message: "cancelled"};
            },
        };
        const {controller} = mountDashboard({}, {}, "zh-CN", remote);
        await controller.bootstrap("fanqie");
        await controller.openChannelPopover();
        const retrying = controller.retryRecoverableRunItems();
        controller.cancelCollect();
        expect(signal?.aborted).toBe(true);
        release!();
        await retrying;
    });

    it("对照窗只认最后一次打开的响应，手记按打开时的榜单保存", async () => {
        const base = createMockRadarRemote();
        const releases: Array<() => void> = [];
        const savedSliceIds: Array<readonly string[]> = [];
        const remote: RadarRemoteAdapter = {
            ...base,
            async queryOpeningTriptych(input) {
                const res = await base.queryOpeningTriptych(input);
                await new Promise<void>((resolve) => releases.push(resolve));
                return res;
            },
            async saveStudyNote(input) {
                savedSliceIds.push(input.lockedSliceIds ?? []);
                return base.saveStudyNote(input);
            },
        };
        const {controller} = mountDashboard({}, {}, "zh-CN", remote);
        await controller.bootstrap("fanqie");
        const uids = controller.worksPage.value!.rows.map((r) => r.workUid);
        const first = controller.openTriptychDialog(uids.slice(0, 2));
        const second = controller.openTriptychDialog(uids.slice(1, 3));
        await waitUntil("both-in-flight", () => releases.length === 2);
        releases[1]!();
        await second;
        const shown = controller.triptychData.value!.studyKey;
        releases[0]!();
        await first;
        expect(controller.triptychData.value!.studyKey).toBe(shown);

        const opened = [...controller.overviewData.value!.sliceContext.sliceIds];
        controller.overviewData.value = {...controller.overviewData.value!, sliceContext: {...controller.overviewData.value!.sliceContext, sliceIds: ["later"]}};
        const saving = controller.saveTriptychStudyNote(uids[1]!, "my_judgment", "记一笔");
        await waitUntil("refetch", () => releases.length === 3);
        releases[2]!();
        await saving;
        expect(savedSliceIds).toEqual([opened]);
    });

    it("点高频标签按标签筛书，点书名用词按它搜书名，再点一次都取消", async () => {
        const {wrapper, controller} = mountDashboard({}, {}, "zh-CN", createDesignSampleRemote(createMockRadarRemote()));
        await controller.bootstrap("fanqie");
        await waitUntil("chips", () => wrapper.find('[data-testid="radar-keyword-chips"]').exists());
        const report = controller.overviewData.value!.overview!;
        const chip = (word: string) => wrapper.findAll('[data-testid="radar-keyword-chips"] button').find((b) => b.text().includes(word))!;

        const tag = report.topTags[0]!.tag;
        await chip(tag).trigger("click");
        expect(controller.filter.tagsAll).toEqual([tag]);
        await waitUntil("tag-pressed", () => chip(tag).attributes("aria-pressed") === "true");
        await chip(tag).trigger("click");
        expect(controller.filter.tagsAll).toEqual([]);

        const gram = report.titleGrams[0]!.gram;
        await chip(gram).trigger("click");
        expect(controller.filter.keyword).toBe(gram);
        await waitUntil("gram-pressed", () => chip(gram).attributes("aria-pressed") === "true");
        await chip(gram).trigger("click");
        expect(controller.filter.keyword).toBe("");
    });

    it("单书只有一天快照时写出那天的名次，不画折线", async () => {
        const base = createMockRadarRemote();
        const remote: RadarRemoteAdapter = {
            ...base,
            async queryWorkDossier(query) {
                const res = await base.queryWorkDossier(query);
                if (!res.ok) return res;
                const {timeline} = res.value;
                const point = {...timeline.points[0]!, snapshotDate: "2026-12-26", rankPos: 7};
                return {ok: true, value: {...res.value, timeline: {...timeline, points: [point], compareWorks: []}}};
            },
        };
        const {wrapper, controller} = mountDashboard({}, {}, "zh-CN", remote);
        await controller.bootstrap("fanqie");
        await controller.selectWork("fanqie:101");
        await waitUntil("single-day", () => wrapper.find('[data-testid="radar-trajectory-single-day"]').exists());
        const text = wrapper.find('[data-testid="radar-trajectory-single-day"]').text();
        expect(text).toContain("12-26");
        expect(text).toContain("第 7 名");
        expect(text).toContain("积累次日快照");
    });
});
