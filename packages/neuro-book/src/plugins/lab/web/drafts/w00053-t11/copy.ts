/**
 * w00053 t11 原型的中英文界面文案（纯数据查表，不依赖 inject）。
 * 按钮写动作，不用“匿名”“改善体验”，不写内部处理解释。
 */
import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";

import type {
    DraftFieldName,
    FeedbackCategory,
    FeedbackLocale,
    FieldValidationIssue,
    IssuePrerequisite,
    IssueReportSetting,
    IssueReportStatus,
    NetworkPrerequisite,
} from "./model";

export interface PrototypeCopy {
    readonly windowTitle: string;
    readonly tabsLabel: string;
    readonly tabs: {
        readonly compose: string;
        readonly drafts: string;
        readonly sent: string;
        readonly issues: string;
    };
    readonly categories: Record<FeedbackCategory, string>;
    readonly compose: {
        readonly newDraft: string;
        readonly moreActions: string;
        readonly deleteDraft: string;
        readonly reloadDraft: string;
        readonly savedVersion: (version: number) => string;
        readonly agentUnclaimed: (version: number) => string;
        readonly claimedNotice: (version: number) => string;
        readonly conflictNotice: string;
        readonly returnedInvalid: string;
        readonly returnedTooLarge: string;
        readonly categoryLabel: string;
        readonly titleLabel: string;
        readonly titlePlaceholder: string;
        readonly bodyLabel: string;
        readonly bodyPlaceholder: string;
        readonly contactLabel: string;
        readonly contactPlaceholder: string;
        readonly contactHint: string;
        readonly includeEnv: string;
        readonly fullTitle: string;
        readonly fullDescription: string;
        readonly viewDrafts: string;
        readonly noActiveTitle: string;
        readonly noActiveAction: string;
        readonly userLimitShort: string;
        readonly close: string;
        readonly next: string;
    };
    readonly preview: {
        readonly stepTag: string;
        readonly summaryHeading: string;
        readonly emptyContact: string;
        readonly notice: string;
        readonly includeEnv: string;
        readonly rawHeading: string;
        readonly versionChanged: string;
        readonly pendingFull: string;
        readonly viewPending: string;
        readonly back: string;
        readonly send: string;
    };
    readonly result: {
        readonly recorded: string;
        readonly uncertain: string;
        readonly viewSent: string;
        readonly viewPending: string;
        readonly done: string;
    };
    readonly drafts: {
        readonly pendingHeading: string;
        readonly pendingBadge: string;
        readonly pendingSentMeta: string;
        readonly pendingUnsentMeta: string;
        readonly cancelSend: string;
        readonly abandonSend: string;
        readonly draftsHeading: string;
        readonly untitled: string;
        readonly agentBadge: string;
        readonly needsEditBadge: string;
        readonly deletedSession: string;
        readonly ownerUser: string;
        readonly openDraft: string;
        readonly deleteDraft: string;
        readonly rowActions: string;
        readonly emptyTitle: string;
        readonly emptyAction: string;
        readonly countSummary: (userCount: number, agentCount: number) => string;
    };
    readonly sent: {
        readonly heading: string;
        readonly deleteLocal: string;
        readonly rowActions: string;
        readonly emptyTitle: string;
        readonly emptyAction: string;
    };
    readonly issues: {
        readonly promptHeading: string;
        readonly promptPendingCount: (count: number) => string;
        readonly autoSend: string;
        readonly neverSend: string;
        readonly settingLabel: string;
        readonly settingValues: Record<IssueReportSetting, string>;
        readonly clearAll: string;
        readonly deleteOne: string;
        readonly redactFailed: string;
        readonly emptyTitle: string;
        readonly statuses: Record<IssueReportStatus, string>;
    };
    readonly confirms: {
        readonly cancel: string;
        readonly abandonTitle: string;
        readonly abandonDescription: string;
        readonly abandonConfirm: string;
        readonly deleteDraftTitle: string;
        readonly deleteDraftDescription: string;
        readonly deleteDraftConfirm: string;
        readonly deleteSentTitle: string;
        readonly deleteSentDescription: string;
        readonly deleteSentConfirm: string;
        readonly clearIssuesTitle: (count: number) => string;
        readonly clearIssuesDescription: string;
        readonly clearIssuesConfirm: string;
    };
    readonly networkReasons: Record<Exclude<NetworkPrerequisite, "ok">, string>;
    readonly surveyNetworkReasons: Record<Exclude<NetworkPrerequisite, "ok">, string>;
    readonly issueReasons: Record<Exclude<IssuePrerequisite, "ok">, string>;
    readonly envLabels: {
        readonly appVersion: string;
        readonly channel: string;
        readonly form: string;
        readonly os: string;
        readonly locale: string;
    };
    readonly envValues: {
        readonly channels: Record<Environment["channel"], string>;
        readonly forms: Record<Environment["form"], string>;
        readonly oses: Record<Environment["os"], string>;
        readonly locales: Record<Environment["locale"], string>;
    };
    readonly validation: (field: DraftFieldName, issue: FieldValidationIssue) => string;
    readonly settings: {
        readonly issuesGroup: string;
        readonly invitesGroup: string;
        readonly surveysGroup: string;
        readonly surveyMeta: (count: number, month: number, day: number) => string;
        readonly surveyJoin: string;
        readonly surveyCancel: string;
        readonly surveyStates: {
            readonly pending: string;
            readonly done: string;
            readonly unconfirmed: string;
        };
    };
    readonly cards: {
        readonly draftHeading: string;
        readonly issueHeading: string;
        readonly review: string;
        readonly view: string;
        readonly pending: string;
        readonly sent: string;
        readonly missing: string;
        readonly failed: string;
        readonly reportLine: string;
        readonly reportTool: string;
        readonly reportIssue: string;
        readonly stateLabels: Record<string, string>;
    };
    readonly inspector: {
        readonly title: string;
        readonly close: string;
        readonly scopeLabel: string;
        readonly all: string;
        readonly messages: string;
        readonly issues: string;
    };
}

const ZH: PrototypeCopy = {
    windowTitle: "反馈",
    tabsLabel: "反馈分区",
    tabs: {
        compose: "写反馈",
        drafts: "草稿",
        sent: "已发送",
        issues: "Agent 遇到的问题",
    },
    categories: {
        problem: "问题",
        suggestion: "建议",
        other: "其他",
    },
    compose: {
        newDraft: "新建反馈",
        moreActions: "更多草稿操作",
        deleteDraft: "删除草稿",
        reloadDraft: "重新载入",
        savedVersion: (version) => `已自动保存 · v${version}`,
        agentUnclaimed: (version) => `Agent 草稿 · 输入后归你 · v${version}`,
        claimedNotice: (version) => `已归你编辑 · v${version}`,
        conflictNotice: "这份草稿在别处改过",
        returnedInvalid: "发送失败，可以修改后再发",
        returnedTooLarge: "发送失败，内容超出大小上限，可以修改后再发",
        categoryLabel: "类别",
        titleLabel: "标题",
        titlePlaceholder: "一句话概括问题或建议",
        bodyLabel: "正文",
        bodyPlaceholder: "写下具体经过或想法",
        contactLabel: "联系方式",
        contactPlaceholder: "邮箱或其他联系方式（可选）",
        contactHint: "可选。留了之后，开发者可以按它找到并删除这份反馈。",
        includeEnv: "附上应用版本与环境",
        fullTitle: "用户的草稿已有 20 份",
        fullDescription: "先删掉一些草稿，再新建反馈。",
        viewDrafts: "查看草稿",
        noActiveTitle: "当前没有打开的草稿",
        noActiveAction: "新建反馈",
        userLimitShort: "用户的草稿已满 20 份，请先删除一些",
        close: "关闭",
        next: "下一步",
    },
    preview: {
        stepTag: "发送前确认",
        summaryHeading: "反馈内容",
        emptyContact: "未留",
        notice: "不要写姓名等能认出身份的信息，除非自己愿意。留了联系方式时，开发者可以按它找到并删除这份反馈。",
        includeEnv: "附上应用版本与环境",
        rawHeading: "将要发送的原文",
        versionChanged: "草稿有改动，请再看一遍",
        pendingFull: "待发送已有 5 份，请先取消或放弃其中一份",
        viewPending: "查看待发送",
        back: "上一步",
        send: "发送",
    },
    result: {
        recorded: "已发送，谢谢",
        uncertain: "已保存，稍后自动发送",
        viewSent: "查看已发送",
        viewPending: "查看待发送",
        done: "完成",
    },
    drafts: {
        pendingHeading: "待发送",
        pendingBadge: "待发送",
        pendingSentMeta: "请求已发出，等待确认",
        pendingUnsentMeta: "尚未发出请求",
        cancelSend: "取消发送",
        abandonSend: "放弃发送",
        draftsHeading: "草稿",
        untitled: "无标题草稿",
        agentBadge: "Agent",
        needsEditBadge: "需修改",
        deletedSession: "来自一次已删除的对话",
        ownerUser: "我的草稿",
        openDraft: "打开",
        deleteDraft: "删除草稿",
        rowActions: "草稿操作",
        emptyTitle: "还没有草稿",
        emptyAction: "新建反馈",
        countSummary: (userCount, agentCount) => (agentCount > 0 ? `我的 ${userCount} / 20 · Agent ${agentCount} / 10` : `我的 ${userCount} / 20`),
    },
    sent: {
        heading: "已发送",
        deleteLocal: "从本机删除",
        rowActions: "已发送操作",
        emptyTitle: "还没有已发送的反馈",
        emptyAction: "新建反馈",
    },
    issues: {
        promptHeading: "选了自动发送，下面这些和以后的都会发出",
        promptPendingCount: (count) => `当前有 ${count} 份待发送，不包含账号、设备或安装标识。`,
        autoSend: "自动发送",
        neverSend: "不发送",
        settingLabel: "发送设置",
        settingValues: {
            unasked: "未选择",
            auto: "自动发送",
            never: "不发送",
        },
        clearAll: "全部清空",
        deleteOne: "删除这份报告",
        redactFailed: "脱敏失败，未保存原文",
        emptyTitle: "还没有问题报告",
        statuses: {
            pending: "待发送",
            sent: "已发送",
            disabled: "不发送",
            rejected: "被拒",
        },
    },
    confirms: {
        cancel: "取消",
        abandonTitle: "放弃发送这份反馈？",
        abandonDescription: "开发者可能已经收到这一份。放弃后不再重发，也不会回到草稿。",
        abandonConfirm: "放弃发送",
        deleteDraftTitle: "删除这份草稿？",
        deleteDraftDescription: "删除后无法恢复。",
        deleteDraftConfirm: "删除草稿",
        deleteSentTitle: "从本机删除这条记录？",
        deleteSentDescription: "只删本机这一行，不影响开发者已收到的反馈。",
        deleteSentConfirm: "删除记录",
        clearIssuesTitle: (count) => `清空全部 ${count} 份问题报告？`,
        clearIssuesDescription: "清空后无法恢复。",
        clearIssuesConfirm: "全部清空",
    },
    networkReasons: {
        dev: "此构建不发送反馈",
        env: "已关闭（环境变量）",
    },
    surveyNetworkReasons: {
        dev: "此构建不取问卷",
        env: "已关闭（环境变量）",
    },
    issueReasons: {
        dev: "此构建不发送",
        env: "已关闭（环境变量）",
        "telemetry-off": "基础统计已关",
        "notice-unseen": "还没看过发送说明",
    },
    envLabels: {
        appVersion: "应用版本",
        channel: "发行渠道",
        form: "运行形态",
        os: "系统",
        locale: "界面语言",
    },
    envValues: {
        channels: {canary: "早期验证版", preview: "预览版", stable: "稳定版"},
        forms: {desktop: "桌面版", cli: "命令行"},
        oses: {windows: "Windows", macos: "macOS", linux: "Linux", other: "其他"},
        locales: {"zh-CN": "简体中文", "en-US": "English", other: "其他"},
    },
    validation(field, issue) {
        const names: Record<DraftFieldName, string> = {title: "标题", body: "正文", contact: "联系方式"};
        const name = names[field];
        if (issue === "required") return `请填写${name}`;
        if (issue === "too-long") return `${name}超出字数上限`;
        if (issue === "control-chars") return `${name}包含不能发送的控制字符`;
        return `${name}包含无效字符`;
    },
    settings: {
        issuesGroup: "Agent 遇到的问题",
        invitesGroup: "邀请",
        surveysGroup: "当前问卷",
        surveyMeta: (count, month, day) => `${count} 道题，${month} 月 ${day} 日截止`,
        surveyJoin: "参加",
        surveyCancel: "取消发送",
        surveyStates: {
            pending: "待发送",
            done: "已提交",
            unconfirmed: "没能确认",
        },
    },
    cards: {
        draftHeading: "feedback_draft 卡片",
        issueHeading: "report_issue 行",
        review: "审阅",
        view: "查看",
        pending: "正在发送",
        sent: "已发送",
        missing: "草稿已不在",
        failed: "失败",
        reportLine: "向开发者报告了一个问题",
        reportTool: "工具",
        reportIssue: "简述",
        stateLabels: {
            draft: "草稿（Agent 未认领，点“审阅”归用户）",
            pending: "正在发送",
            sent: "已发送",
            missing: "草稿已不在",
            error: "工具失败",
            collapsed: "默认收起",
            expanded: "已展开",
        },
    },
    inspector: {
        title: "当前数据",
        close: "关闭数据面板",
        scopeLabel: "数据范围",
        all: "全部",
        messages: "messages",
        issues: "issueReports",
    },
};

const EN: PrototypeCopy = {
    windowTitle: "Feedback",
    tabsLabel: "Feedback sections",
    tabs: {
        compose: "Write",
        drafts: "Drafts",
        sent: "Sent",
        issues: "Issues",
    },
    categories: {
        problem: "Bug",
        suggestion: "Idea",
        other: "Other",
    },
    compose: {
        newDraft: "New draft",
        moreActions: "More draft actions",
        deleteDraft: "Delete draft",
        reloadDraft: "Reload",
        savedVersion: (version) => `Saved · v${version}`,
        agentUnclaimed: (version) => `Agent draft · edits claim it · v${version}`,
        claimedNotice: (version) => `Moved to your drafts · v${version}`,
        conflictNotice: "This draft was changed elsewhere",
        returnedInvalid: "Sending failed. Edit and try again",
        returnedTooLarge: "Feedback exceeds the size limit. Edit and try again",
        categoryLabel: "Category",
        titleLabel: "Title",
        titlePlaceholder: "Short summary of the bug or idea",
        bodyLabel: "Details",
        bodyPlaceholder: "Describe what happened or what you want",
        contactLabel: "Contact",
        contactPlaceholder: "Email or handle (optional)",
        contactHint: "Optional. Developers can use it to find and delete this feedback.",
        includeEnv: "Include app version and environment",
        fullTitle: "You already have 20 drafts",
        fullDescription: "Delete a draft before creating a new one.",
        viewDrafts: "View drafts",
        noActiveTitle: "No draft selected",
        noActiveAction: "New draft",
        userLimitShort: "20 user drafts reached. Delete one first",
        close: "Close",
        next: "Next",
    },
    preview: {
        stepTag: "Review before sending",
        summaryHeading: "Summary",
        emptyContact: "None",
        notice: "Avoid names or details that identify you unless you choose to share them. If you leave contact info, developers can use it to find and delete this feedback.",
        includeEnv: "Include app version and environment",
        rawHeading: "JSON to be sent",
        versionChanged: "Draft changed. Review it again before sending",
        pendingFull: "5 items are waiting to send. Cancel or discard one first",
        viewPending: "View waiting",
        back: "Back",
        send: "Send",
    },
    result: {
        recorded: "Sent, thank you",
        uncertain: "Saved; it will be sent automatically later",
        viewSent: "View sent",
        viewPending: "View waiting",
        done: "Done",
    },
    drafts: {
        pendingHeading: "Waiting to send",
        pendingBadge: "Waiting",
        pendingSentMeta: "Request sent, awaiting reply",
        pendingUnsentMeta: "Not sent yet",
        cancelSend: "Cancel send",
        abandonSend: "Discard",
        draftsHeading: "Drafts",
        untitled: "Untitled draft",
        agentBadge: "Agent",
        needsEditBadge: "Needs edit",
        deletedSession: "From a deleted chat",
        ownerUser: "Your draft",
        openDraft: "Open",
        deleteDraft: "Delete draft",
        rowActions: "Draft actions",
        emptyTitle: "No drafts yet",
        emptyAction: "New draft",
        countSummary: (userCount, agentCount) => (agentCount > 0 ? `Yours ${userCount} / 20 · Agent ${agentCount} / 10` : `Yours ${userCount} / 20`),
    },
    sent: {
        heading: "Sent",
        deleteLocal: "Remove from device",
        rowActions: "Sent item actions",
        emptyTitle: "No sent feedback yet",
        emptyAction: "New draft",
    },
    issues: {
        promptHeading: "With automatic sending on, these and future reports will be sent",
        promptPendingCount: (count) => `${count} waiting to send. No account, device or installation identifiers are included.`,
        autoSend: "Send automatically",
        neverSend: "Don't send",
        settingLabel: "Sending",
        settingValues: {
            unasked: "Not chosen",
            auto: "Send automatically",
            never: "Don't send",
        },
        clearAll: "Clear all",
        deleteOne: "Delete report",
        redactFailed: "Redaction failed; text not stored",
        emptyTitle: "No issue reports yet",
        statuses: {
            pending: "Waiting",
            sent: "Sent",
            disabled: "Don't send",
            rejected: "Rejected",
        },
    },
    confirms: {
        cancel: "Cancel",
        abandonTitle: "Discard this feedback?",
        abandonDescription: "The developers may already have received it. It will not be retried or returned to drafts.",
        abandonConfirm: "Discard",
        deleteDraftTitle: "Delete this draft?",
        deleteDraftDescription: "This cannot be undone.",
        deleteDraftConfirm: "Delete draft",
        deleteSentTitle: "Remove this entry from this device?",
        deleteSentDescription: "Only this local record is removed. Feedback already received is unchanged.",
        deleteSentConfirm: "Remove",
        clearIssuesTitle: (count) => `Clear all ${count} issue reports?`,
        clearIssuesDescription: "This cannot be undone.",
        clearIssuesConfirm: "Clear all",
    },
    networkReasons: {
        dev: "This build does not send feedback",
        env: "Turned off (environment variable)",
    },
    surveyNetworkReasons: {
        dev: "This build does not fetch surveys",
        env: "Turned off (environment variable)",
    },
    issueReasons: {
        dev: "This build does not send reports",
        env: "Turned off (environment variable)",
        "telemetry-off": "Basic stats are off",
        "notice-unseen": "Sending notice not reviewed yet",
    },
    envLabels: {
        appVersion: "App version",
        channel: "Release channel",
        form: "Form",
        os: "System",
        locale: "Display language",
    },
    envValues: {
        channels: {canary: "Canary", preview: "Preview", stable: "Stable"},
        forms: {desktop: "Desktop", cli: "Command line"},
        oses: {windows: "Windows", macos: "macOS", linux: "Linux", other: "Other"},
        locales: {"zh-CN": "简体中文", "en-US": "English", other: "Other"},
    },
    validation(field, issue) {
        const names: Record<DraftFieldName, string> = {title: "Title", body: "Details", contact: "Contact"};
        const name = names[field];
        if (issue === "required") return `${name} is required`;
        if (issue === "too-long") return `${name} exceeds the character limit`;
        if (issue === "control-chars") return `${name} has control characters that cannot be sent`;
        return `${name} contains invalid Unicode`;
    },
    settings: {
        issuesGroup: "Agent issues",
        invitesGroup: "Invitations",
        surveysGroup: "Current surveys",
        surveyMeta: (count, month, day) => `Questions: ${count} · closes ${month}/${day}`,
        surveyJoin: "Take part",
        surveyCancel: "Cancel send",
        surveyStates: {
            pending: "Waiting",
            done: "Submitted",
            unconfirmed: "Not confirmed",
        },
    },
    cards: {
        draftHeading: "feedback_draft card",
        issueHeading: "report_issue row",
        review: "Review",
        view: "View",
        pending: "Sending",
        sent: "Sent",
        missing: "Draft gone",
        failed: "Failed",
        reportLine: "Reported an issue to the developers",
        reportTool: "Tool",
        reportIssue: "Summary",
        stateLabels: {
            draft: "Draft (owned by Agent until Review is clicked)",
            pending: "Sending",
            sent: "Sent",
            missing: "Draft gone",
            error: "Tool failed",
            collapsed: "Collapsed",
            expanded: "Expanded",
        },
    },
    inspector: {
        title: "Stored data",
        close: "Close data panel",
        scopeLabel: "Data slice",
        all: "All",
        messages: "messages",
        issues: "issueReports",
    },
};

export function copyOf(locale: FeedbackLocale): PrototypeCopy {
    return locale === "en-US" ? EN : ZH;
}

/** 将 UTC ISO 时间压成紧凑的等宽可读串（YYYY-MM-DD HH:mm）。 */
export function formatTimestamp(iso: string): string {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}
