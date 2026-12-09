/**
 * 通过 model.ts 的纯函数写入序列搭建各 Lab 场景样本，不直接手写成品记录。
 */
import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";

import {
    USER_DRAFT_CREATE_LIMIT,
    PENDING_FEEDBACK_LIMIT,
    answerIssueReportsSetting,
    confirmDraftToPending,
    createInitialState,
    createUserDraft,
    editDraft,
    markDraftSessionDeleted,
    markIssuePromptShown,
    openDraftByUser,
    recordIssueReport,
    settleIssueReport,
    settlePendingFeedback,
    writeAgentDraft,
    type FeedbackLocale,
    type FeedbackStoreState,
    type PrototypeSurveyItem,
} from "./model";

export interface BuiltSample {
    readonly state: FeedbackStoreState;
    readonly activeDraftId: string | null;
    readonly agentDraftId: string | null;
    readonly pendingUnsentId: string | null;
    readonly pendingSentId: string | null;
    readonly sentDraftId: string | null;
    readonly missingDraftId: string;
}

export type WindowPreset =
    | "from-help"
    | "from-card-review"
    | "auto-selected-agent"
    | "with-pending"
    | "limits-reached"
    | "network-dev"
    | "sent-list"
    | "issues-from-prompt"
    | "issues-auto"
    | "issues-blocked"
    | "empty";

export function sampleEnvironment(locale: FeedbackLocale): Environment {
    return {
        appVersion: "0.19.2",
        channel: "canary",
        form: "desktop",
        os: locale === "en-US" ? "macos" : "linux",
        locale,
    };
}

function sampleSurveys(locale: FeedbackLocale): readonly PrototypeSurveyItem[] {
    if (locale === "en-US") {
        return [
            {surveyId: "writing-habits-2026q4", title: "How you write", questionCount: 4, closesMonth: 12, closesDay: 31, state: "open", cancellable: false},
            {surveyId: "editor-2026q4", title: "The editor", questionCount: 4, closesMonth: 12, closesDay: 31, state: "pending", cancellable: true},
            {surveyId: "agent-2026q3", title: "Agent conversation flow", questionCount: 5, closesMonth: 10, closesDay: 15, state: "done", cancellable: false},
            {surveyId: "onboarding-2026q3", title: "Opening NeuroBook for the first time", questionCount: null, closesMonth: null, closesDay: null, state: "unconfirmed", cancellable: false},
            {surveyId: "sync-2026q3", title: "Multi-device sync", questionCount: null, closesMonth: null, closesDay: null, state: "pending", cancellable: false},
        ];
    }
    return [
        {surveyId: "writing-habits-2026q4", title: "写作习惯调查", questionCount: 4, closesMonth: 12, closesDay: 31, state: "open", cancellable: false},
        {surveyId: "editor-2026q4", title: "编辑器体验", questionCount: 4, closesMonth: 12, closesDay: 31, state: "pending", cancellable: true},
        {surveyId: "agent-2026q3", title: "Agent 对话的使用感受", questionCount: 5, closesMonth: 10, closesDay: 15, state: "done", cancellable: false},
        {surveyId: "onboarding-2026q3", title: "第一次打开 NeuroBook", questionCount: null, closesMonth: null, closesDay: null, state: "unconfirmed", cancellable: false},
        {surveyId: "sync-2026q3", title: "多设备同步", questionCount: null, closesMonth: null, closesDay: null, state: "pending", cancellable: false},
    ];
}

function seedPendingReports(initial: FeedbackStoreState, locale: FeedbackLocale): {state: FeedbackStoreState; ids: string[]} {
    let state = initial;
    const ids: string[] = [];
    const items =
        locale === "en-US"
            ? [
                  {
                      sessionId: "sess-plot-01",
                      tool: "nbook.agent.edit-replace",
                      profile: "nbook.writer",
                      at: "2026-12-09T09:14:00Z",
                      issue: "Returned line range mismatch after replacing a multi-line quote inside <project>/<path>, even though the quoted text matched once.",
                  },
                  {
                      sessionId: "sess-plot-01",
                      tool: "canon.query",
                      profile: "nbook.writer",
                      at: "2026-12-09T10:02:00Z",
                      issue: "Timed out waiting for timeline snapshot on a freshly reopened workspace without surfacing a retryable error code.",
                  },
                  {
                      sessionId: "sess-bot-02",
                      tool: "nbook.files.search",
                      profile: "custom",
                      at: "2026-12-09T11:36:00Z",
                      issue: "Case-insensitive regex ignored full-width quotation marks when searching under <project>/<path>.",
                  },
              ]
            : [
                  {
                      sessionId: "sess-plot-01",
                      tool: "nbook.agent.edit-replace",
                      profile: "nbook.writer",
                      at: "2026-12-09T09:14:00Z",
                      issue: "在 <project>/<path> 替换跨行引文后返回行号不匹配，但目标片段在文件中只出现了一次。",
                  },
                  {
                      sessionId: "sess-plot-01",
                      tool: "canon.query",
                      profile: "nbook.writer",
                      at: "2026-12-09T10:02:00Z",
                      issue: "重新打开作品后立即查询时间线快照超时，返回结果里缺少可识别的错误码。",
                  },
                  {
                      sessionId: "sess-bot-02",
                      tool: "nbook.files.search",
                      profile: "custom",
                      at: "2026-12-09T11:36:00Z",
                      issue: "在 <project>/<path> 执行忽略大小写的正则检索时，漏掉了带全角引号的匹配行。",
                  },
              ];

    for (const item of items) {
        const res = recordIssueReport(
            state,
            {sessionId: item.sessionId, tool: item.tool, issue: item.issue, profile: item.profile},
            item.at,
        );
        state = res.state;
        if (res.result.ok && res.result.report !== null) {
            ids.push(res.result.report.reportId);
        }
    }
    return {state, ids};
}

/** 构造带常规草稿、待发送、已发送的基座样本。 */
function seedMessagesBase(initial: FeedbackStoreState, locale: FeedbackLocale): BuiltSample {
    const en = locale === "en-US";
    let state = initial;

    // 1. 较早的已发送记录（用户直写），先结算使 state.messages.sent 天然保持新的在上。
    const sentUser = createUserDraft(state, "2026-12-05T14:20:00Z");
    state = sentUser.state;
    if (sentUser.result.ok) {
        const id = sentUser.result.draft.id;
        state = editDraft(
            state,
            id,
            {
                category: "problem",
                title: en ? "Exported EPUB drops blank line scene breaks" : "导出 EPUB 时空行分节符被合并",
                body: en
                    ? "Double blank lines inside chapter files collapse into a normal paragraph gap after exporting to EPUB."
                    : "章节里用连续空行隔开的场景转场，在导出为 EPUB 后被压成了普通段距。",
            },
            1,
            "2026-12-05T14:24:00Z",
        ).state;
        const queued = confirmDraftToPending(state, id, 2, "ok", "2026-12-05T14:25:00Z");
        state = queued.state;
        if (queued.result.ok) {
            state = settlePendingFeedback(state, queued.result.pending.messageId, "recorded", "2026-12-05T14:25:03Z").state;
        }
    }

    // 2. 较新的已发送记录（来自 Agent 草稿，验证草稿编号全程跟随）。
    const sentAgent = writeAgentDraft(
        state,
        {
            sessionId: "sess-outline-09",
            sessionTitle: en ? "Volume 2 outline pass" : "第二卷大纲梳理",
            title: en ? "Keep chapter scroll offset when toggling outline" : "切换大纲折叠状态时保留正文滚动位置",
            body: en
                ? "Opening or closing the side outline shifts the chapter text back to the top of the current heading instead of keeping the active paragraph steady."
                : "展开或收起侧边大纲时，正文视图会跳回当前小节开头，希望停留在正在编辑的段落。",
        },
        "2026-12-07T08:10:00Z",
    );
    state = sentAgent.state;
    const sentDraftId = sentAgent.result.ok ? sentAgent.result.draft.id : null;
    if (sentDraftId !== null) {
        state = openDraftByUser(state, sentDraftId).state;
        const edited = editDraft(state, sentDraftId, {category: "suggestion"}, 1, "2026-12-07T08:11:00Z");
        state = edited.state;
        const queued = confirmDraftToPending(state, sentDraftId, 2, "ok", "2026-12-07T08:12:00Z");
        state = queued.state;
        if (queued.result.ok) {
            state = settlePendingFeedback(state, queued.result.pending.messageId, "recorded", "2026-12-07T08:12:05Z").state;
        }
    }

    // 3. 待发送（未发出请求，可“取消发送”回到草稿）。
    const unsentDraft = createUserDraft(state, "2026-12-09T08:40:00Z");
    state = unsentDraft.state;
    let pendingUnsentId: string | null = null;
    if (unsentDraft.result.ok) {
        const id = unsentDraft.result.draft.id;
        state = editDraft(
            state,
            id,
            {
                category: "problem",
                title: en ? "Footnote popover clips inside split editor" : "双栏编辑时脚注气泡在右侧边缘被裁切",
                body: en
                    ? "When two chapters are open side by side, clicking a footnote near the middle divider clips the right third of the popover."
                    : "左右分栏同时打开两章时，点击靠近中缝的脚注，气泡右侧大约三分之一被裁切。",
                includeEnvironment: true,
            },
            1,
            "2026-12-09T08:45:00Z",
        ).state;
        const queued = confirmDraftToPending(state, id, 2, "ok", "2026-12-09T08:46:00Z");
        state = queued.state;
        if (queued.result.ok) {
            pendingUnsentId = queued.result.pending.messageId;
            state = settlePendingFeedback(state, pendingUnsentId, "uncertain", "2026-12-09T08:46:01Z", {
                requestReachedNetwork: false,
                retryAfterSeconds: 90,
            }).state;
        }
    }

    // 4. 待发送（请求已发出但结果不明，只能“放弃发送”）。
    const sentOutAgent = writeAgentDraft(
        state,
        {
            sessionId: "sess-copy-04",
            sessionTitle: en ? "Chapter 14 dialogue polish" : "第十四章对白润色",
            title: en ? "Search highlight stays stuck after renaming a character" : "角色改名后全文检索高亮没有清掉",
            body: en
                ? "After batch-renaming a supporting character across twelve chapters, previous match markers remained painted until reopening the tab."
                : "跨十二个章节批量替换配角姓名后，旧的检索命中高亮一直留在正文里，需要重开标签页才会消失。",
        },
        "2026-12-09T09:30:00Z",
    );
    state = sentOutAgent.state;
    let pendingSentId: string | null = null;
    if (sentOutAgent.result.ok) {
        const id = sentOutAgent.result.draft.id;
        state = openDraftByUser(state, id).state;
        state = editDraft(state, id, {category: "problem"}, 1, "2026-12-09T09:31:00Z").state;
        const queued = confirmDraftToPending(state, id, 2, "ok", "2026-12-09T09:32:00Z");
        state = queued.state;
        if (queued.result.ok) {
            pendingSentId = queued.result.pending.messageId;
            state = settlePendingFeedback(state, pendingSentId, "uncertain", "2026-12-09T09:32:12Z", {
                requestReachedNetwork: true,
                retryAfterSeconds: 180,
            }).state;
        }
    }

    // 5. 一份用户草稿。
    const userDraft = createUserDraft(state, "2026-12-09T10:15:00Z");
    state = userDraft.state;
    if (userDraft.result.ok) {
        state = editDraft(
            state,
            userDraft.result.draft.id,
            {
                category: "suggestion",
                title: en ? "Word count target per volume" : "希望支持按卷单独设置字数目标",
                body: en
                    ? "Right now targets work well per chapter, but tracking progress across a three-volume draft takes manual addition."
                    : "目前单章字数目标很好用，但三卷结构的长篇想看每一卷的完成度，还需要手动汇总。",
                contact: en ? "writer@example.com" : "author@example.com",
            },
            1,
            "2026-12-09T10:18:00Z",
        ).state;
    }

    // 6. 一份来自已删除对话的 Agent 草稿。
    const deletedSessionAgent = writeAgentDraft(
        state,
        {
            sessionId: "sess-removed-99",
            sessionTitle: en ? "Temporary scratchpad" : "临时测试对话",
            title: en ? "Timeline drag skips leap day in custom calendar" : "自定义历法拖拽事件时跳过闰日",
            body: en
                ? "Dragging an event across the final week of a leap month lands one day later than the tooltip preview indicates."
                : "在自定义历法的闰月最后一周拖动事件卡片时，实际落点比预览提示晚了一天。",
        },
        "2026-12-09T11:05:00Z",
    );
    state = deletedSessionAgent.state;
    state = markDraftSessionDeleted(state, "sess-removed-99");

    // 7. 一份当前会话里的 Agent 草稿（未认领）。
    const agentDraft = writeAgentDraft(
        state,
        {
            sessionId: "sess-ch12-review",
            sessionTitle: en ? "Chapter 12 continuity check" : "第十二章连贯性核对",
            title: en ? "Inline citation loses target after moving note into subfolder" : "设定条目移入子目录后正文里的引用小块失联",
            body: en
                ? "When moving a location note from World/ to World/Harbor/, existing inline chips inside Chapter 12 report a missing entry even though search shows the updated path.\n\nExpected: references follow the entry rather than its folder location."
                : "把地点设定从「设定/」拖进「设定/海港/」后，第十二章正文里原有的引用小块提示找不到条目，但全局搜索里能搜到移动后的新位置。\n\n期望：引用能跟着条目本身走，不因整理目录而断开。",
        },
        "2026-12-09T12:08:00Z",
    );
    state = agentDraft.state;
    const agentDraftId = agentDraft.result.ok ? agentDraft.result.draft.id : null;

    return {
        state,
        activeDraftId: null,
        agentDraftId,
        pendingUnsentId,
        pendingSentId,
        sentDraftId,
        missingDraftId: "d-9999",
    };
}

export function buildWindowSample(preset: WindowPreset, locale: FeedbackLocale = "zh-CN"): BuiltSample {
    const env = sampleEnvironment(locale);
    const surveys = sampleSurveys(locale);

    if (preset === "empty") {
        return {
            state: createInitialState(env, surveys),
            activeDraftId: null,
            agentDraftId: null,
            pendingUnsentId: null,
            pendingSentId: null,
            sentDraftId: null,
            missingDraftId: "d-9999",
        };
    }

    const base = seedMessagesBase(createInitialState(env, surveys), locale);
    let {state} = base;

    if (preset === "issues-auto") {
        const seeded = seedPendingReports(state, locale);
        state = answerIssueReportsSetting(seeded.state, "auto");
        if (seeded.ids[0] !== undefined) {
            state = settleIssueReport(state, seeded.ids[0], "recorded", "2026-12-09T12:15:00Z");
        }
        if (seeded.ids[1] !== undefined) {
            state = settleIssueReport(state, seeded.ids[1], "invalid", "2026-12-09T12:15:00Z");
        }
        // 第三份保持 pending。再追加一条脱敏失败（直接进 disabled，不存原文）。
        state = recordIssueReport(
            state,
            {
                sessionId: "sess-redact-03",
                tool: "nbook.files.read",
                profile: "nbook.writer",
                issue: "omitted",
                redactFailed: true,
            },
            "2026-12-09T12:20:00Z",
        ).state;
        return {...base, state, activeDraftId: base.agentDraftId};
    }

    const seededReports = seedPendingReports(state, locale);
    state = seededReports.state;
    if (preset === "issues-from-prompt") {
        state = markIssuePromptShown(state, "2026-12-09T12:10:00Z");
        return {...base, state, activeDraftId: null};
    }

    if (preset === "issues-blocked") {
        return {...base, state, activeDraftId: null};
    }

    if (preset === "from-card-review" && base.agentDraftId !== null) {
        // 点卡片“审阅”即亲手打开，Agent 草稿转为用户的草稿（messages.md 输出 6）。
        state = openDraftByUser(state, base.agentDraftId).state;
        return {...base, state, activeDraftId: base.agentDraftId};
    }

    if (preset === "auto-selected-agent" && base.agentDraftId !== null) {
        // 故意不调 openDraftByUser：验证自动选中不改变 owner，输入后才归用户。
        return {...base, state, activeDraftId: base.agentDraftId};
    }

    if (preset === "network-dev") {
        const created = createUserDraft(state, "2026-12-09T12:30:00Z");
        state = created.state;
        if (created.result.ok) {
            const id = created.result.draft.id;
            state = editDraft(
                state,
                id,
                {
                    category: "problem",
                    title: locale === "en-US" ? "Outline filter clears on panel resize" : "拖动侧栏宽度后大纲筛选词被清空",
                    body: locale === "en-US"
                        ? "Dragging the splitter between the outline and editor resets the filter input."
                        : "拖动大纲和正文之间的分隔条调整宽度时，刚输入的筛选词会恢复为空。",
                },
                1,
                "2026-12-09T12:31:00Z",
            ).state;
            return {...base, state, activeDraftId: id};
        }
    }

    if (preset === "limits-reached") {
        // 补满 5 份待发送（保留已有的 2 份）。
        let seq = 1;
        while (state.messages.pending.length < PENDING_FEEDBACK_LIMIT) {
            const tmp = createUserDraft(state, `2026-12-09T07:${String(seq).padStart(2, "0")}:00Z`);
            state = tmp.state;
            if (!tmp.result.ok) break;
            const id = tmp.result.draft.id;
            state = editDraft(
                state,
                id,
                {
                    category: "other",
                    title: locale === "en-US" ? `Queued note #${seq}` : `排队中的反馈 ${seq}`,
                    body: locale === "en-US" ? `Waiting for retry slot ${seq}.` : `正在等待自动重发队列的第 ${seq} 条记录。`,
                },
                1,
                `2026-12-09T07:${String(seq).padStart(2, "0")}:10Z`,
            ).state;
            const queued = confirmDraftToPending(state, id, 2, "ok", `2026-12-09T07:${String(seq).padStart(2, "0")}:20Z`);
            state = queued.state;
            if (queued.result.ok) {
                state = settlePendingFeedback(state, queued.result.pending.messageId, "uncertain", `2026-12-09T07:${String(seq).padStart(2, "0")}:25Z`, {
                    requestReachedNetwork: seq % 2 === 0,
                }).state;
            }
            seq += 1;
        }
        // 补满 20 份用户的草稿。
        let draftIndex = 1;
        let lastDraftId: string | null = null;
        while (state.messages.drafts.filter((item) => item.owner === "user").length < USER_DRAFT_CREATE_LIMIT) {
            const created = createUserDraft(state, `2026-12-08T10:${String(draftIndex).padStart(2, "0")}:00Z`);
            state = created.state;
            if (!created.result.ok) break;
            lastDraftId = created.result.draft.id;
            state = editDraft(
                state,
                lastDraftId,
                {
                    category: draftIndex % 2 === 0 ? "suggestion" : "problem",
                    title: locale === "en-US" ? `Draft feedback item ${draftIndex}` : `待整理反馈草稿 ${draftIndex}`,
                    body: locale === "en-US" ? `Sample body content for user draft ${draftIndex}.` : `第 ${draftIndex} 份用户的反馈草稿正文。`,
                },
                1,
                `2026-12-08T10:${String(draftIndex).padStart(2, "0")}:30Z`,
            ).state;
            draftIndex += 1;
        }
        return {...base, state, activeDraftId: lastDraftId};
    }

    if (preset === "with-pending" || preset === "sent-list") {
        const firstUserDraft = state.messages.drafts.find((item) => item.owner === "user")?.id ?? null;
        return {...base, state, activeDraftId: firstUserDraft};
    }

    // 默认 from-help：打开窗口并新建一份空白的用户草稿。
    const blank = createUserDraft(state, "2026-12-09T12:30:00Z");
    state = blank.state;
    return {
        ...base,
        state,
        activeDraftId: blank.result.ok ? blank.result.draft.id : null,
    };
}

export function buildSettingsSample(setting: "unasked" | "auto" | "never", locale: FeedbackLocale = "zh-CN"): FeedbackStoreState {
    const initial = createInitialState(sampleEnvironment(locale), sampleSurveys(locale));
    const seeded = seedPendingReports(initial, locale);
    let state = seeded.state;
    if (setting === "unasked") {
        state = markIssuePromptShown(state, "2026-12-09T12:10:00Z");
    } else if (setting === "auto") {
        state = answerIssueReportsSetting(state, "auto");
    } else {
        state = answerIssueReportsSetting(state, "never");
    }
    return state;
}

export interface ToolCardSampleItem {
    readonly id: string;
    readonly draftId: string;
    readonly fallbackTitle: string;
    readonly fallbackBody: string;
    readonly errorCode?: string;
    readonly errorMessage?: string;
}

export interface IssueRowSampleItem {
    readonly id: string;
    readonly tool: string;
    readonly issue: string;
    readonly defaultExpanded: boolean;
    readonly errorCode?: string;
    readonly errorMessage?: string;
}

export function buildToolCardsSample(locale: FeedbackLocale = "zh-CN"): {
    readonly built: BuiltSample;
    readonly draftCards: readonly ToolCardSampleItem[];
    readonly issueRows: readonly IssueRowSampleItem[];
} {
    const built = buildWindowSample("with-pending", locale);
    const en = locale === "en-US";
    const pendingSent = built.state.messages.pending.find((item) => item.messageId === built.pendingSentId);
    const sent = built.state.messages.sent.find((item) => item.draftId === built.sentDraftId);
    const agentDraft = built.state.messages.drafts.find((item) => item.id === built.agentDraftId);

    const draftCards: ToolCardSampleItem[] = [
        {
            id: "draft",
            draftId: agentDraft?.id ?? "d-0007",
            fallbackTitle: agentDraft?.title ?? (en ? "Inline citation loses target" : "设定条目移入子目录后引用失联"),
            fallbackBody: agentDraft?.body ?? "",
        },
        {
            id: "pending",
            draftId: pendingSent?.draftId ?? "d-0004",
            fallbackTitle: pendingSent?.payload.title ?? (en ? "Search highlight stays stuck" : "角色改名后高亮未清除"),
            fallbackBody: pendingSent?.payload.body ?? "",
        },
        {
            id: "sent",
            draftId: sent?.draftId ?? "d-0001",
            fallbackTitle: sent?.title ?? (en ? "Keep chapter scroll offset" : "切换大纲折叠状态时保留滚动位置"),
            fallbackBody: en
                ? "Opening or closing the side outline shifts the chapter text back to the top of the current heading instead of keeping the active paragraph steady."
                : "展开或收起侧边大纲时，正文视图会跳回当前小节开头，希望停留在正在编辑的段落。",
        },
        {
            id: "missing",
            draftId: built.missingDraftId,
            fallbackTitle: en ? "Font weight shift when zooming manuscript preview" : "缩放稿面预览时字重变化",
            fallbackBody: en
                ? "This draft was removed from local storage or rotated out of the sent history list."
                : "调整正文缩放比例到 110% 时，标题与加粗段落的笔画粗细差变小。",
        },
        {
            id: "error",
            draftId: "",
            fallbackTitle: en ? "Save another draft for keyboard shortcuts" : "保存快捷键建议草稿",
            fallbackBody: "",
            errorCode: "drafts-full",
            errorMessage: en
                ? "This chat already has 3 unreviewed drafts. Ask the user to review or remove one first."
                : "这个对话已有 3 份未打开的草稿，请先处理已有草稿。",
        },
    ];

    const issueRows: IssueRowSampleItem[] = [
        {
            id: "collapsed",
            tool: "nbook.agent.edit-replace",
            issue: en
                ? "Returned line range mismatch after replacing a multi-line quote inside <project>/<path>, even though the quoted text matched once."
                : "在 <project>/<path> 替换跨行引文后返回行号不匹配，但目标片段在文件中只出现了一次。",
            defaultExpanded: false,
        },
        {
            id: "expanded",
            tool: "canon.query",
            issue: en
                ? "Timed out waiting for timeline snapshot on a freshly reopened workspace without surfacing a retryable error code."
                : "重新打开作品后立即查询时间线快照超时，返回结果里缺少可识别的错误码。",
            defaultExpanded: true,
        },
        {
            id: "error",
            tool: "report_issue",
            issue: "",
            defaultExpanded: true,
            errorCode: "session-limit",
            errorMessage: en ? "This chat already recorded 10 issue reports." : "这个对话已记满 10 份问题报告。",
        },
    ];

    return {built, draftCards, issueRows};
}
