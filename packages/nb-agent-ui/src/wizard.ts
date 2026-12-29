/**
 * 审批与提问向导的纯逻辑（docs/specs/agent/conversation.md 输出 11–13）：选了什么、能不能提交、提交什么。放在组件外，单测能逐条覆盖。
 *
 * 选了的只在界面状态里，提交前不进内核：模型一次发起几个调用时，用户是对着这一批作答，能来回改。
 */
import type {InputResolution, JsonValue, PendingApprovalView, PendingInputView, PendingModeSwitchView, PendingQuestionsView, PendingQuestionView} from "./types";

export type ApprovalDecision = "allow" | "allow-session" | "allow-always" | "deny";
export type ApprovalChoice = {decision: ApprovalDecision; note?: string};
/** `formInvalid`：表单现在填得不对。跟着答案存：向导收起、切标签都会卸载表单，不能只记在组件里。提交时不带它。 */
export type QuestionAnswer = {selected: string[]; other?: string; form?: JsonValue; formInvalid?: boolean};

/** 向导的界面状态，能完整表示成 JSON：宿主替它存着，切标签回来还在。 */
export type WizardState = {
    collapsed: boolean;
    /** 第几步（第几个审批、第几题），从 0 数。 */
    step: number;
    /** 按事项 id。 */
    approvals: {[id: string]: ApprovalChoice};
    /** 没选定的附言，按事项 id：写到一半切走再回来还在。 */
    notes: {[id: string]: string};
    /** 按事项 id、再按题。 */
    answers: {[id: string]: QuestionAnswer[]};
    /** 退出计划时选的审批模式，按事项 id。 */
    modeSwitch?: {[id: string]: {approvalMode: string}};
};

export const EMPTY_WIZARD: WizardState = {collapsed: false, step: 0, approvals: {}, notes: {}, answers: {}};

/** 宿主放回来的是 JSON；读不懂的按空的来，不让向导画不出来。 */
export function readWizardState(value: JsonValue | undefined): WizardState {
    if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) return EMPTY_WIZARD;
    return {...EMPTY_WIZARD, ...(value as unknown as Partial<WizardState>)};
}

export const isApproval = (item: PendingInputView): item is PendingApprovalView => item.kind === "approval";
export const isQuestions = (item: PendingInputView): item is PendingQuestionsView => item.kind === "question";
export const isModeSwitch = (item: PendingInputView): item is PendingModeSwitchView => item.kind === "mode-switch";

/** 内置工具的完整 id：审批卡按它们选怎么画。 */
const SHELL_TOOL_ID = "nbook.agent.shell";
const EDIT_TOOL_IDS: readonly string[] = ["nbook.agent.write", "nbook.agent.edit", "nbook.agent.edit-replace"];

/**
 * 审批卡怎么画：`shell` 看命令，`edit` 看改动预览（`write`、`edit` 同画法），`other` 列参数。有 `toolId` 时只认它：插件的工具显示名可能是
 * `shell`、`write`，不能被画成命令或改文件；没有（旧宿主）才按显示名。
 */
export function approvalDrawing(item: Pick<PendingApprovalView, "tool" | "toolId">): "shell" | "edit" | "other" {
    if (item.toolId === undefined) return item.tool === "shell" ? "shell" : item.tool === "edit" || item.tool === "write" ? "edit" : "other";
    return item.toolId === SHELL_TOOL_ID ? "shell" : EDIT_TOOL_IDS.includes(item.toolId) ? "edit" : "other";
}

/** 收起的小条、停靠区摘要、读屏播报里写的“是哪个调用”：宿主给了标题写标题，否则写显示名。 */
export const approvalLabel = (item: Pick<PendingApprovalView, "tool" | "title">): string => item.title ?? item.tool;

/** “本会话都批准”覆盖的范围：同一个工具、同一条记住的规则。不能记住的为 null。同显示名的不同工具（插件的 `write` 与内置的 `write`）不互相带过去。 */
export const rememberKey = (item: PendingApprovalView): string | null => (item.remember === false ? null : `${item.toolId ?? item.tool}\n${item.remember?.label ?? ""}`);

/**
 * 选了一个决定。“本会话都批准”“以后都允许”同时选中这批里记的东西相同、还没选的调用：已经选了的（尤其是拒绝）是用户的决定，不改。
 * “以后都允许”不选 `always` 为 `false` 的：它在那一项上没有这个按钮，替用户选了等于选了一个看不到的决定，留给用户逐个定。
 */
export function choose(state: WizardState, items: readonly PendingApprovalView[], id: string, decision: ApprovalDecision, note?: string): WizardState {
    const approvals = {...state.approvals, [id]: {decision, ...(note === undefined || note === "" ? {} : {note})}};
    if (decision === "allow-session" || decision === "allow-always") {
        const chosen = items.find((item) => item.id === id);
        const key = chosen === undefined ? null : rememberKey(chosen);
        for (const item of items) {
            if (key === null || rememberKey(item) !== key || approvals[item.id] !== undefined) continue;
            if (decision === "allow-always" && item.always === false) continue;
            approvals[item.id] = {decision};
        }
    }
    return {...state, approvals};
}

/** 都选了才能提交。 */
export const allChosen = (state: WizardState, items: readonly PendingApprovalView[]): boolean => items.every((item) => state.approvals[item.id] !== undefined);

/** 第一个还没选的；都选了时是 null。 */
export function nextUnchosen(state: WizardState, items: readonly PendingApprovalView[], after: number): number | null {
    for (let offset = 1; offset <= items.length; offset += 1) {
        const index = (after + offset) % items.length;
        if (state.approvals[items[index]!.id] === undefined) return index;
    }
    return null;
}

export const approvalResolution = (choice: ApprovalChoice): InputResolution => ({kind: "approval", decision: choice.decision, ...(choice.note === undefined ? {} : {note: choice.note})});

export const emptyAnswer = (): QuestionAnswer => ({selected: []});

/** 这一题答了没有：选了选项、写了“其它”，或填了对的表单。 */
export function answered(question: PendingQuestionView, answer: QuestionAnswer | undefined): boolean {
    if (answer === undefined) return false;
    if (question.form !== undefined && answer.form !== undefined && answer.formInvalid === true) return false;
    return answer.selected.length > 0 || (answer.other ?? "").trim() !== "" || answer.form !== undefined;
}

/** 内核要求回答有文字（harness/runtime.md 输出 41）：按题拼成人话，写进日志。模型看到的是工具按结构化的值拼的。 */
export function answerText(questions: readonly PendingQuestionView[], answers: readonly QuestionAnswer[], labels: {other: string; form: string}): string {
    return questions.map((question, index) => {
        const answer = answers[index] ?? emptyAnswer();
        const parts = [...answer.selected, ...((answer.other ?? "").trim() === "" ? [] : [`${labels.other}${answer.other!.trim()}`]), ...(answer.form === undefined ? [] : [`${labels.form}${JSON.stringify(answer.form)}`])];
        return `${question.question} ${parts.join("、")}`;
    }).join("\n");
}

/** 提交的回答：没答的题给空的选项，“其它”去掉首尾空白，空的不带。 */
export function questionResolution(questions: readonly PendingQuestionView[], answers: readonly QuestionAnswer[], labels: {other: string; form: string}): InputResolution {
    const cleaned = questions.map((_, index) => {
        const answer = answers[index] ?? emptyAnswer();
        const other = (answer.other ?? "").trim();
        return {selected: answer.selected, ...(other === "" ? {} : {other}), ...(answer.form === undefined ? {} : {form: answer.form})};
    });
    return {kind: "question", answer: {text: answerText(questions, answers, labels), data: {answers: cleaned as unknown as JsonValue}}};
}

/**
 * 进停靠区的事项：来自后代会话的（带 `source`）与异步提问；其余是阻塞的，替换输入框（Spec“输入框与待处理区”）。替换输入框的判断、
 * 同步向导与状态栏的“等你批准”都只看阻塞的。
 */
export const isDocked = (item: PendingInputView): boolean => item.source !== undefined || item.async === true;

/**
 * 这条待处理事项是跳进委托单详情里答（派出去的改稿与设定入库），还是在聊天里就地展开停靠区答
 * （选择题、模式切换、单次非改稿审批，以及没有对应委托单的主对话自身审批）。
 */
export function prefersDelegateDetail(item: PendingInputView): boolean {
    if (item.source === undefined || item.source.kind === "external") return false;
    if (item.kind !== "approval") return false;
    if (approvalDrawing(item) === "edit") return true;
    return item.toolId?.startsWith("nbook.canon.") === true;
}

/** 停靠区的界面状态：用户的展开与否、看到第几个、各事项填了一半的答案（与同步向导的分开存）。 */
export type DockState = {
    collapsed: boolean;
    index: number;
    wizard: WizardState;
};

export const EMPTY_DOCK: DockState = {collapsed: false, index: 0, wizard: EMPTY_WIZARD};

export function readDockState(value: JsonValue | undefined, defaultCollapsed = false): DockState {
    if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) return {...EMPTY_DOCK, collapsed: defaultCollapsed};
    const given = value as unknown as Partial<DockState>;
    return {
        collapsed: typeof given.collapsed === "boolean" ? given.collapsed : defaultCollapsed,
        index: typeof given.index === "number" && Number.isInteger(given.index) && given.index >= 0 ? given.index : 0,
        wizard: readWizardState(given.wizard as JsonValue | undefined),
    };
}
