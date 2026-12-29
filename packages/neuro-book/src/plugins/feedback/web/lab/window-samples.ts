/**
 * 反馈窗口 Lab 场景与 dom 测试共用的样本：一份服务端状态（`MemorySeed`）、窗口怎么开到场景要的样子（`open`）、内存版 API 的设定。
 * 场景输入必须是 JSON，会话与函数放不进去，所以夹具按场景 id 查这里（同 `SurveyDialogFixture`）。时间用固定的刻，截图稳定。
 */

import {FORMAT_VERSION} from "@notnotype/nb-site-feedback-contract/constants";
import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";

import {MAX_PENDING_MESSAGES, MAX_USER_DRAFTS} from "../../shared/messages";
import type {Draft, PendingMessage, SentMessage} from "../../shared/messages";
import type {IssueBlocked, IssueView} from "../../shared/issues";
import type {FeedbackSession} from "../session";
import type {MemoryConfirmOutcome, MemoryMessagesApi, MemorySeed} from "./memory-api";
import {issueView} from "./memory-issues";
import type {MemoryIssuesSeed} from "./memory-issues";

export type Language = "zh-CN" | "en-US";

/** 样本里“现在”：2026-12-09 12:30（本机时区）。 */
export const SAMPLE_NOW = new Date(2026, 11, 9, 12, 30).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const sampleEnvironment = (language: Language): Environment => ({appVersion: "0.19.2", channel: "canary", form: "desktop", os: language === "en-US" ? "macos" : "linux", locale: language});

/** 场景里的 Agent 草稿来源会话；别的会话编号视为已删除。 */
export const sampleSessionTitle = (language: Language) => (sessionId: string): string | null => (sessionId === "sess-ch12" ? (language === "en-US" ? "Chapter 12 continuity check" : "第十二章连贯性核对") : null);

/** 一段多行的长正文：撑出正文区的滚动与字数计数。 */
const LONG_BODY = (language: Language): string => (language === "en-US"
    ? "When I move a location note from World/ into World/Harbor/, the inline chips in chapter 12 start reporting a missing entry, although search shows the new path.\n\nExpected: references follow the entry, not its folder.\n\nSteps:\n1. Open chapter 12\n2. Drag the note into the subfolder\n3. Look at the chips"
    : "把地点设定从「设定/」拖进「设定/海港/」后，第十二章正文里原有的引用小块提示找不到条目，但全局搜索里能搜到移动后的新位置。\n\n期望：引用跟着条目本身走，不因整理目录而断开。\n\n步骤：\n1. 打开第十二章\n2. 把设定条目拖进子目录\n3. 看正文里的引用小块");

function draft(id: string, fields: Partial<Draft> & {title: string; body: string}): Draft {
    return {id, origin: "user", owner: "user", sessionId: null, category: "suggestion", contact: "", includeEnvironment: false, edited: true, version: 3, updatedAt: SAMPLE_NOW - 2 * HOUR, returnedReason: null, ...fields};
}

function userDrafts(language: Language): Draft[] {
    const en = language === "en-US";
    return [
        draft("d-user-1", {
            category: "suggestion",
            title: en ? "Word count target per volume" : "希望支持按卷单独设置字数目标",
            body: en ? "Targets work well per chapter, but tracking progress across a three-volume draft takes manual addition." : "目前单章字数目标很好用，但三卷结构的长篇想看每一卷的完成度，还需要手动汇总。",
            contact: "author@example.com",
            updatedAt: SAMPLE_NOW - 40 * 60_000,
        }),
        draft("d-user-2", {
            category: "problem",
            title: en ? "Exported EPUB drops blank-line scene breaks" : "导出 EPUB 时空行分节符被合并",
            body: en ? "Double blank lines inside chapter files collapse into a normal paragraph gap after exporting." : "章节里用连续空行隔开的场景转场，导出为 EPUB 后被压成了普通段距。",
            updatedAt: SAMPLE_NOW - 1 * DAY,
        }),
    ];
}

function agentDrafts(language: Language): Draft[] {
    const en = language === "en-US";
    return [
        draft("d-agent-1", {
            origin: "agent",
            owner: "agent",
            sessionId: "sess-ch12",
            category: "problem",
            title: en ? "Inline citation loses target after moving note into subfolder" : "设定条目移入子目录后正文里的引用小块失联",
            body: LONG_BODY(language),
            edited: false,
            version: 1,
            updatedAt: SAMPLE_NOW - 3 * HOUR,
        }),
        draft("d-agent-2", {
            origin: "agent",
            owner: "agent",
            sessionId: "sess-removed",
            category: "problem",
            title: en ? "Timeline drag skips leap day in custom calendar" : "自定义历法拖拽事件时跳过闰日",
            body: en ? "Dragging an event across the last week of a leap month lands one day later than the preview." : "在闰月最后一周拖动事件卡片时，实际落点比预览提示晚了一天。",
            edited: false,
            version: 1,
            updatedAt: SAMPLE_NOW - 2 * DAY,
        }),
    ];
}

function returnedDraft(language: Language): Draft {
    const en = language === "en-US";
    return draft("d-returned", {
        category: "problem",
        title: en ? "Footnote popover clips inside split editor" : "双栏编辑时脚注气泡在右侧边缘被裁切",
        body: en ? "With two chapters open side by side, clicking a footnote near the divider clips the popover." : "左右分栏同时打开两章时，点击靠近中缝的脚注，气泡右侧被裁切。",
        returnedReason: "invalid",
        version: 1,
        updatedAt: SAMPLE_NOW - 20 * 60_000,
    });
}

function pendingMessage(draftId: string, title: string, body: string, sentEver: boolean, minutesAgo: number): PendingMessage {
    return {
        draftId,
        messageId: `m-${draftId}`,
        body: JSON.stringify({format: FORMAT_VERSION, messageId: `m-${draftId}`, category: "problem", title, body}),
        title,
        category: "problem",
        origin: "user",
        sessionId: null,
        storedAt: SAMPLE_NOW - minutesAgo * 60_000,
        sentEver,
        attempt: false,
        retryAfter: null,
    };
}

function pendingPair(language: Language): PendingMessage[] {
    const en = language === "en-US";
    return [
        pendingMessage("d-pending-1", en ? "Search highlight stays after renaming a character" : "角色改名后全文检索高亮没有清掉", en ? "Match markers stay until the tab is reopened." : "旧的检索命中高亮一直留在正文里，需要重开标签页。", false, 12),
        pendingMessage("d-pending-2", en ? "Sync icon never leaves the spinning state" : "同步图标一直转个不停", en ? "After a failed sync the icon keeps spinning." : "一次同步失败后图标一直保持转动。", true, 35),
    ];
}

function sentRows(language: Language): SentMessage[] {
    const en = language === "en-US";
    return [
        {draftId: "d-sent-1", messageId: "m-sent-1", title: en ? "Keep scroll offset when toggling the outline" : "切换大纲折叠状态时保留正文滚动位置", category: "suggestion", excerpt: en ? "Opening or closing the side outline shifts the text back to the top of the current heading." : "展开或收起侧边大纲时，正文视图会跳回当前小节开头，希望停留在正在编辑的段落。", sentAt: SAMPLE_NOW - 2 * DAY},
        {draftId: "d-sent-2", messageId: "m-sent-2", title: en ? "Crash when importing a 40 MB manuscript" : "导入 40 MB 的稿件时应用崩溃", category: "problem", excerpt: en ? "The import dialog freezes and the app closes." : "导入对话框卡住，随后应用关闭。", sentAt: SAMPLE_NOW - 9 * DAY},
        {draftId: "d-sent-3", messageId: "m-sent-3", title: en ? "Thanks for the reader mode" : "阅读模式很好用", category: "other", excerpt: "", sentAt: SAMPLE_NOW - 20 * DAY},
    ];
}

/** 用户的草稿凑满 20 份。 */
function fullDrafts(language: Language): Draft[] {
    const en = language === "en-US";
    const filler = Array.from({length: MAX_USER_DRAFTS - 2}, (_, index) => draft(`d-fill-${index + 1}`, {title: en ? `Draft number ${index + 1}` : `第 ${index + 1} 份草稿`, body: en ? "A short note." : "一小段记录。", updatedAt: SAMPLE_NOW - (index + 3) * HOUR}));
    return [...userDrafts(language), ...filler];
}

function fullPending(language: Language): PendingMessage[] {
    return Array.from({length: MAX_PENDING_MESSAGES}, (_, index) => pendingMessage(`d-full-pending-${index + 1}`, language === "en-US" ? `Queued report ${index + 1}` : `排队中的反馈 ${index + 1}`, "x", index % 2 === 0, 5 + index * 7));
}

export interface WindowPlan {
    readonly seed: MemorySeed;
    readonly network: "ok" | "dev" | "env";
    readonly confirmOutcome: MemoryConfirmOutcome;
    /** “Agent 遇到的问题”页的服务端状态（内存版 `createMemoryIssues` 的种子）；缺省没有报告、没回答、前提成立。 */
    readonly issues?: MemoryIssuesSeed;
    /** 第一份数据的读取：`loading` 一直不回应（控件“读取完成”放行），`failed` 读不到（控件“恢复连接”之后重试）；缺省正常读到。 */
    readonly startup?: "loading" | "failed";
    /** 会话启动之后怎么把窗口开到场景要的样子。 */
    readonly open: (session: FeedbackSession, api: MemoryMessagesApi) => Promise<void>;
}

const openNew = async (session: FeedbackSession): Promise<void> => session.enter({kind: "new"});
const openDraft = (id: string) => async (session: FeedbackSession): Promise<void> => session.enter({kind: "draft", id});
const openPreview = (id: string) => async (session: FeedbackSession): Promise<void> => {
    await session.enter({kind: "draft", id});
    await session.next();
};
const openIssues = async (session: FeedbackSession): Promise<void> => session.enter({kind: "issues"});
const openTab = (tab: "drafts" | "sent") => async (session: FeedbackSession): Promise<void> => session.setTab(tab);

/**
 * 问题报告样本，从旧到新（记下的先后）。`statuses` 给了几种就凑几种；脱敏失败的那份只在 `withFailure` 时有。
 * 简述里带 `<path>` 这类占位，列表把它们画成等宽小块。
 */
function issueReports(language: Language, kinds: ReadonlyArray<IssueView["status"]>, withFailure: boolean): IssueView[] {
    const en = language === "en-US";
    const environment = sampleEnvironment(language);
    const rows: IssueView[] = [
        issueView("i-1", {at: SAMPLE_NOW - 5 * DAY, tool: "bash", issue: en ? "The shell tool reports exit code 0 for a command that was killed by the timeout." : "shell 工具把超时被杀掉的命令也报成退出码 0。", environment}),
        issueView("i-2", {
            at: SAMPLE_NOW - 3 * DAY,
            format: 2,
            tool: "nbook.canon.edit",
            category: "canon",
            errorCode: "stale-revision",
            issue: en ? "Editing an entry under <path> fails with a stale revision error right after reading it." : "刚读完 <path> 下的条目就去改，报修订过期。",
            expected: en ? "Applying an edit immediately after reading should succeed." : "紧接读取后的编辑应直接生效，不报修订过期。",
            steps: en ? "1. Read entry under <path>\n2. Call edit with the revision returned in step 1" : "1. 读取 <path> 下的条目\n2. 使用刚返回的修订号提交修改",
            recentErrors: [
                {tool: "canon.read", code: "stale-revision", ageSec: 18},
                {tool: "canon.edit", code: "write-failed", ageSec: 5},
            ],
            environment,
        }),
        issueView("i-3", {at: SAMPLE_NOW - 2 * DAY, format: 2, tool: "read", category: "tool", issue: en ? "Reading a 3 MB chapter file returns an empty result with no error." : "读 3 MB 的章节文件时返回空结果，也没有报错。", environment}),
        issueView("i-4", {at: SAMPLE_NOW - 6 * HOUR, tool: "other", issue: en ? "The tool list from <url> was empty after the plugin restarted." : "插件重启之后 <url> 给的工具列表是空的。", environment}),
    ];
    const picked = rows.map((row, index) => ({...row, status: kinds[index % kinds.length] ?? "pending"}));
    return withFailure ? [...picked, issueView("i-5", {at: SAMPLE_NOW - HOUR, tool: "bash", issue: "", redactionFailed: true, status: "never", environment})] : picked;
}

/** 问题报告页的场景计划：设置、前提与报告。 */
function issuesPlan(id: string, language: Language): MemoryIssuesSeed {
    const blocked = {"issues-blocked-dev": "dev", "issues-blocked-env": "env", "issues-blocked-basic-off": "basic-off", "issues-blocked-no-notice": "no-notice"} as const satisfies Record<string, IssueBlocked>;
    switch (id) {
        case "issues-empty":
            return {};
        case "issues-list":
        case "issues-clear-confirm":
            return {setting: "auto", reports: issueReports(language, ["sent", "pending", "rejected", "never"], true)};
        case "issues-blocked-dev":
        case "issues-blocked-env":
        case "issues-blocked-basic-off":
        case "issues-blocked-no-notice":
            return {reports: issueReports(language, ["pending"], false), blocked: blocked[id]};
        default:
            return {reports: issueReports(language, ["pending"], false)};
    }
}

/** 场景 id 到计划；id 以 `english` 结尾的用英文样本。 */
export function planFor(scene: string, language: Language): WindowPlan {
    const base = {network: "ok", confirmOutcome: "recorded"} as const;
    const everything: MemorySeed = {drafts: [...userDrafts(language), ...agentDrafts(language)], pending: pendingPair(language), sent: sentRows(language)};
    const id = scene.replace(/-?english$/u, "");
    switch (id) {
        case "from-help":
            return {...base, seed: everything, open: openNew};
        case "from-card-review":
        case "narrow":
            return {...base, seed: everything, open: openDraft("d-agent-1")};
        case "preview":
        case "preview-narrow":
            return {...base, seed: everything, open: openPreview("d-user-1")};
        case "preview-uncertain":
            return {...base, seed: everything, confirmOutcome: "uncertain", open: openPreview("d-user-1")};
        case "preview-returned":
            return {...base, seed: everything, confirmOutcome: "returned", open: openPreview("d-user-1")};
        case "drafts":
        case "drafts-narrow":
            return {...base, seed: everything, open: openTab("drafts")};
        case "with-pending":
        case "pending-narrow":
            return {...base, seed: everything, open: openTab("sent")};
        case "sent":
            return {...base, seed: {...everything, pending: []}, open: openTab("sent")};
        case "network-dev":
            return {...base, network: "dev", seed: everything, open: openPreview("d-user-1")};
        case "limits-reached":
            return {...base, seed: {drafts: fullDrafts(language), pending: fullPending(language), sent: sentRows(language)}, open: openPreview("d-user-1")};
        case "empty":
            return {...base, seed: {}, open: openTab("drafts")};
        case "drafts-loading":
        case "drafts-failed":
            return {...base, seed: everything, startup: id === "drafts-loading" ? "loading" : "failed", open: openTab("drafts")};
        case "sent-loading":
        case "sent-failed":
            return {...base, seed: everything, startup: id === "sent-loading" ? "loading" : "failed", open: openTab("sent")};
        case "issues-loading":
        case "issues-failed":
            return {...base, seed: {}, issues: issuesPlan("issues-inquiry", language), startup: id === "issues-loading" ? "loading" : "failed", open: openIssues};
        case "issues-empty":
        case "issues-inquiry":
        case "issues-list":
        case "issues-clear-confirm":
        case "issues-blocked-dev":
        case "issues-blocked-env":
        case "issues-blocked-basic-off":
        case "issues-blocked-no-notice":
        case "issues-narrow":
            return {...base, seed: {}, issues: issuesPlan(id, language), open: openIssues};
        case "conflict":
            return {...base, seed: everything, open: async (session, api) => {
                await session.enter({kind: "draft", id: "d-user-1"});
                api.editElsewhere("d-user-1", {body: language === "en-US" ? "Edited in another window." : "在另一个窗口里改过。"});
            }};
        case "returned":
            return {...base, seed: {...everything, drafts: [returnedDraft(language), ...(everything.drafts ?? [])]}, open: openDraft("d-returned")};
        default:
            return {...base, seed: everything, open: openNew};
    }
}
