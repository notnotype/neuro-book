/**
 * w00053 t11（反馈窗口、反馈设置页与对话工具卡片）第 1 轮可交互原型场景登记。
 * 所有场景样本都经 samples.ts 按纯函数写入序列生成，直接以 JSON 传入 Lab input 层。
 * 场景 id 以 `-english` 结尾时自动切换为英文界面；390 宽场景在 Lab 工具栏或 nbdev shot 选 phone（390×844）查看。
 */
import {defineLabFixture, type LabFixture} from "../../scene-kit";
import type FeedbackSettingsView from "./FeedbackSettingsView.vue";
import type FeedbackToolCards from "./FeedbackToolCards.vue";
import type FeedbackWindowDraft from "./FeedbackWindowDraft.vue";
import type {ComposeStep} from "./FeedbackWindowDraft.vue";
import type {FeedbackTab, IssuePrerequisite, IssueReportSetting, NetworkPrerequisite} from "./model";
import {buildSettingsSample, buildToolCardsSample, buildWindowSample, type WindowPreset} from "./samples";
import {localeFromScene, withDraftFeedbackText} from "./settings-bridge";

interface WindowSceneOptions {
    readonly preset: WindowPreset;
    readonly tab?: FeedbackTab;
    readonly step?: ComposeStep;
    readonly network?: NetworkPrerequisite;
    readonly issuePrerequisite?: IssuePrerequisite;
}

function windowScene(id: string, label: string, options: WindowSceneOptions) {
    const locale = localeFromScene(id);
    const built = buildWindowSample(options.preset, locale);
    const activeDraft =
        built.activeDraftId === null
            ? null
            : (built.state.messages.drafts.find((item) => item.id === built.activeDraftId) ?? null);
    const composeStep: ComposeStep = options.step ?? "edit";
    return {
        id,
        label,
        input: {
            props: {
                state: built.state,
                activeDraftId: built.activeDraftId,
                loadedDraftVersion: activeDraft?.version ?? null,
                composeStep,
                previewVersion: composeStep === "preview" ? (activeDraft?.version ?? null) : null,
                previewVersionChanged: false,
                claimedDraftId: options.preset === "from-card-review" ? built.activeDraftId : null,
                resultTitle: "",
                highlightedId: null,
                submitting: false,
                network: options.network ?? ("ok" as NetworkPrerequisite),
                issuePrerequisite: options.issuePrerequisite ?? ("ok" as IssuePrerequisite),
                focusBodyOnOpen: options.preset === "from-help",
                locale,
            },
            model: {
                open: true,
                activeTab: options.tab ?? ("compose" as FeedbackTab),
            },
        },
    };
}

function settingsScene(
    id: string,
    label: string,
    initialSetting: IssueReportSetting,
    issuePrerequisite: IssuePrerequisite = "ok",
    surveyNetwork: NetworkPrerequisite = "ok",
) {
    const locale = localeFromScene(id);
    const built = buildSettingsSample(initialSetting, locale);
    return {
        id,
        label,
        input: {
            props: {
                issueSetting: built.issueReports.setting,
                issuePrerequisite,
                surveyNetwork,
                surveys: built.surveys,
                locale,
            },
        },
    };
}

function toolCardsScene(id: string, label: string, section: "all" | "draft" | "issue") {
    const locale = localeFromScene(id);
    const sample = buildToolCardsSample(locale);
    return {
        id,
        label,
        input: {
            props: {
                state: sample.built.state,
                draftCards: sample.draftCards,
                issueRows: sample.issueRows,
                section,
                locale,
            },
        },
    };
}

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof FeedbackWindowDraft>({
        component: "FeedbackWindowDraft",
        scenes: [
            windowScene("from-help", "从帮助菜单打开：空白新反馈，光标落正文", {preset: "from-help", tab: "compose", step: "edit"}),
            windowScene("from-card-review", "从卡片“审阅”打开：Agent 草稿已归用户", {preset: "from-card-review", tab: "compose", step: "edit"}),
            windowScene("agent-unclaimed", "自动选中的 Agent 草稿（尚未归用户，输入后归用户）", {preset: "auto-selected-agent", tab: "compose", step: "edit"}),
            windowScene("preview", "发送前确认：清样与可折叠原文（可勾环境联动）", {preset: "from-card-review", tab: "compose", step: "preview"}),
            windowScene("drafts", "草稿列表（仅含草稿，不含版本号与编号）", {preset: "with-pending", tab: "drafts"}),
            windowScene("with-pending", "已发送页：顶部含正在发送（发出过与没发出过各一份）", {preset: "with-pending", tab: "sent"}),
            windowScene("sent", "已发送列表（新的在上，副行预览正文前 200 字）", {preset: "sent-list", tab: "sent"}),
            windowScene("issues-from-prompt", "从询问通知“查看”打开：没问过，顶部对等选择与待发原文", {preset: "issues-from-prompt", tab: "issues"}),
            windowScene("issues-auto", "已选自动发送：含待发送、已发送、被拒、脱敏失败", {preset: "issues-auto", tab: "issues"}),
            windowScene("issues-blocked", "问题报告前提不成立（基础统计已关）", {preset: "issues-blocked", tab: "issues", issuePrerequisite: "telemetry-off"}),
            windowScene("network-dev", "开发构建：能写能存，预览步“发送”不可用", {preset: "network-dev", tab: "compose", step: "preview", network: "dev"}),
            windowScene("limits-reached", "达到上限：用户草稿 20 份且待发 5 份", {preset: "limits-reached", tab: "compose", step: "preview"}),
            windowScene("empty", "空态：无草稿、无待发、无已发送", {preset: "empty", tab: "drafts"}),
            windowScene("narrow-english", "390 宽（视口选 phone）、英文界面：写反馈", {preset: "from-card-review", tab: "compose", step: "edit"}),
            windowScene("preview-narrow-english", "390 宽（视口选 phone）、英文界面：发送前确认", {preset: "from-card-review", tab: "compose", step: "preview"}),
            windowScene("pending-narrow-english", "390 宽（视口选 phone）、英文界面：正在发送与已发送", {preset: "with-pending", tab: "sent"}),
            windowScene("issues-narrow-english", "390 宽（视口选 phone）、英文界面：Agent 遇到的问题", {preset: "issues-from-prompt", tab: "issues"}),
        ],
        load: async () => withDraftFeedbackText((await import("./FeedbackWindowDraftFixture.vue")).default),
    }),
    defineLabFixture<typeof FeedbackSettingsView>({
        component: "FeedbackSettingsView",
        scenes: [
            settingsScene("unasked", "没问过：两个选项都没选", "unasked"),
            settingsScene("auto", "已选自动发送", "auto"),
            settingsScene("never", "已选不发送", "never"),
            settingsScene("prereq-telemetry-off", "前提不成立：基础统计已关（选项停用并写原因）", "unasked", "telemetry-off"),
            settingsScene("narrow-english", "390 宽（视口选 phone）、英文界面", "unasked"),
        ],
        load: async () => withDraftFeedbackText((await import("./FeedbackSettingsViewFixture.vue")).default),
    }),
    defineLabFixture<typeof FeedbackToolCards>({
        component: "FeedbackToolCards",
        scenes: [
            toolCardsScene("all", "全部卡片状态（点“审阅”可联动打开反馈窗口）", "all"),
            toolCardsScene("draft-cards", "feedback_draft 卡片各状态", "draft"),
            toolCardsScene("issue-rows", "report_issue 单行与展开态", "issue"),
            toolCardsScene("narrow-english", "390 宽（视口选 phone）、英文界面", "all"),
        ],
        load: async () => withDraftFeedbackText((await import("./FeedbackToolCardsFixture.vue")).default),
    }),
];
