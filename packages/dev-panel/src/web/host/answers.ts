import {parseAnnotations, type AnswerAnnotation} from "../../core/annotations.js";
import {problemText} from "../../core/problem-text.js";
import {BUILTIN_OTHER_LABEL, BUILTIN_OTHER_VALUE, includesOtherValue, isEarlierPageQuestion, validateAnswerValue} from "../../core/questions.js";
import {controlCharProblem} from "../../core/text-rules.js";
import {draftAttachmentSeq, insertImagePlaceholders, remapImagePlaceholders, removeImagePlaceholder, resolveDraftAttachmentSeqs, sortByAttachmentSeq} from "./attachment-placeholders.js";
import type {QuestionState, VersionQuestion} from "./types.js";

/**
 * 产物页侧栏的分组与答案的文字（t15 阶段 4 第 1 批）：答复表单、问题侧栏与提交成功的提示共用。
 * 分组只看最新一版的题表与现算的状态（docs/file-formats.md 的“状态现算”），不另存。
 */

/** 安全读取映射对象自有布尔标记，防止合法题号（如 constructor、toString）命中 Object.prototype。 */
export function ownFlag(record: Readonly<Record<string, boolean>> | undefined, key: string): boolean {
    return record !== undefined && Object.hasOwn(record, key) && record[key] === true;
}

/** 安全读取映射对象自有字符串值，防止原型属性被当成草稿说明或错误文案。 */
export function ownString(record: Readonly<Record<string, string>> | undefined, key: string): string {
    if (record === undefined || !Object.hasOwn(record, key)) return "";
    const value = record[key];
    return typeof value === "string" ? value : "";
}

/** 安全读取映射对象自有任意值。 */
export function ownValue(record: Readonly<Record<string, unknown>> | undefined, key: string): unknown {
    return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** 安全转字符串：遇到 `{toString: null, valueOf: null}` 这类不可转字符串的坏值时不抛 TypeError。 */
export function safeAnswerString(value: unknown): string {
    if (typeof value === "string") return value;
    if (value === null || value === undefined) return "";
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
    try {
        return String(value);
    } catch {
        try {
            return JSON.stringify(value) ?? "";
        } catch {
            return "";
        }
    }
}

/**
 * 控件里清空了的取值：多选全取消、文字只剩空白、单选与确认点了“清除选择”（`undefined`）。清空的题回到“没答”、不交；
 * 不这样它仍算改过，校验报“要选至少一个选项”，整份答复都交不了（t19，开发者 11-02：有的题不能不选）。
 */
export function isBlankAnswer(value: unknown): boolean {
    return value === undefined || (Array.isArray(value) && value.length === 0) || (typeof value === "string" && value.trim() === "");
}

/** 答案给人看的文字：选项值换成选项名（含内置「其他」），确认题写“同意”“不同意”，多选用顿号连起来。 */
export function answerText(question: Pick<VersionQuestion, "type" | "options">, value: unknown): string {
    const label = (entry: unknown) => {
        if (entry === BUILTIN_OTHER_VALUE) return BUILTIN_OTHER_LABEL;
        return question.options.find((option) => option.value === entry)?.label ?? safeAnswerString(entry);
    };
    if (question.type === "confirm") return value === true ? "同意" : value === false ? "不同意" : safeAnswerString(value);
    if (Array.isArray(value)) return value.map(label).join("、");
    return question.type === "single" ? label(value) : safeAnswerString(value);
}

export type QuestionGroups = {
    /** 这一版里能答、还没答的题（含旧答复作废要重答的）；必答在前 */
    pending: QuestionState[];
    /** 这一版里能答、已经答了的题 */
    answered: QuestionState[];
    /** 之前几版的题：页面上已经没有、只为答案还查得到，只读 */
    earlier: QuestionState[];
    /** 已取代与撤回（服务端拒答时报 question_closed） */
    closed: QuestionState[];
};

export function groupQuestions(questions: readonly QuestionState[]): QuestionGroups {
    const groups: QuestionGroups = {pending: [], answered: [], earlier: [], closed: []};
    for (const state of questions) {
        if (state.state === "withdrawn" || state.state === "superseded") groups.closed.push(state);
        else if (isEarlierPageQuestion(state.question)) groups.earlier.push(state);
        else if (state.state === "answered") groups.answered.push(state);
        else groups.pending.push(state);
    }
    groups.pending.sort((left, right) => Number(right.question.required) - Number(left.question.required));
    return groups;
}

/** 已答题进入改答后，用户主动把当前值清空（如取消勾选全部多选项、文字删空）：不能静默回交旧答案。 */
export function isClearedEditedAnswer(
    state: QuestionState,
    draft: Pick<AnswerDraft, "editing"> & {values?: Readonly<Record<string, unknown>>},
): boolean {
    const id = state.question.id;
    return state.state === "answered"
        && ownFlag(draft.editing, id)
        && draft.values !== undefined
        && Object.hasOwn(draft.values, id)
        && isBlankAnswer(ownValue(draft.values, id));
}

/**
 * 这份草稿会交哪些题：待答的，加上点了“改答”的已答题，其中改过取值、清空了原值或写了说明的。
 * 表单的“提交 N 题”与产物页底条共用（t23、t29）。
 */
export function chosenQuestions(
    questions: readonly QuestionState[],
    draft: Pick<AnswerDraft, "touched" | "comments" | "editing" | "attachments"> & {values?: Readonly<Record<string, unknown>>},
): QuestionState[] {
    const {pending, answered} = groupQuestions(questions);
    const editable = [...pending, ...answered.filter((state) => ownFlag(draft.editing, state.question.id))];
    // 只附了图的题也交：图要挂在一道交了的题上（已答的题交现在的答案，见 submittedValue）；改答清空了取值的也放进来以便拦截报错。
    const withImages = new Set(draft.attachments.flatMap((attachment) => (attachment.questionId === null ? [] : [attachment.questionId])));
    return editable.filter((state) => ownFlag(draft.touched, state.question.id) || isClearedEditedAnswer(state, draft) || ownString(draft.comments, state.question.id).trim() !== "" || withImages.has(state.question.id));
}

/** 判断题目标题开头是否已经自带序号（如“1. ”、“1、”、“1）”、“1) ”、“Q1 ”、“第 1 题”），避免界面再重复加一遍题号。 */
const LEADING_QUESTION_NUMBER_RE = /^(?:Q\s*\d+(?:\s*\/\s*\d+)?(?:[\s.、:：)\]-]|$)|第\s*\d+\s*题(?:[\s.、:：)\]-]|$)|\d+\s*(?:\.(?!\d)|[、)）:：]))/iu;

export function hasLeadingQuestionNumber(label: string): boolean {
    return LEADING_QUESTION_NUMBER_RE.test(label.trimStart());
}

/** 这一版新加的题：第一次出现在最新一版，而且不是第一版（第一版的题都是新的，不标）。 */
export function isNewQuestion(question: Pick<VersionQuestion, "since">, latestVersion: number): boolean {
    return latestVersion > 1 && question.since === latestVersion;
}

/**
 * “改答”与提交时这道题的取值。控件不在加载时预填：提交成功后表单先按提交前的题表清空、新数据随后才到，
 * 别处（代录、另一个标签页）答的题也是推送来的，加载时的预填会漏掉它们。所以开始改答时才取现在的答案，
 * 提交时没改过取值（只写了说明）的题直接用现在的答案。
 */
export function editingValue(state: QuestionState, values: Readonly<Record<string, unknown>>, touched: Readonly<Record<string, boolean>>): unknown {
    return ownFlag(touched, state.question.id) ? ownValue(values, state.question.id) : state.answer?.value;
}
export const submittedValue = editingValue;

/**
 * 草稿里一张已经暂存好的图（`POST /api/answer-uploads` 的回应）：草稿只记 `uploadId` 与显示要的信息，原图在面板的暂存里，
 * 提交时按 `uploadId` 引用。`questionId` 为 null 是附在整份答复的备注上。还在上传、上传失败的不进草稿（见 `host/answer-uploads.ts`）。
 */
export type DraftAttachment = {
    uploadId: string;
    questionId: string | null;
    name: string;
    mime: string;
    size: number;
    width: number | null;
    height: number | null;
    /** 缩略图格子的键：沿用上传时那一格的键，传完后格子原地换状态、不重播入场；读回的旧草稿没有，用 `uploadId`。 */
    key?: string;
    /** 草稿内稳定递增序号（1 起），与文本中的 `[图 N]` 占位符一一对应；读回旧草稿时缺省按数组顺序补齐。 */
    seq?: number;
};

/** 草稿里一张图在缩略图条里的键。 */
export function draftAttachmentKey(attachment: Pick<DraftAttachment, "uploadId" | "key">): string {
    return attachment.key ?? attachment.uploadId;
}

/**
 * 答复表单里还没交的填写（t21）：取值、哪些题改过、各题的说明与是否展开说明框、哪些已答的题点了“改答”、整份的备注，
 * 以及哪些题的取值是在评审板页面里填的（t23，`fromPage`，侧栏据此标“页面里填的”）。
 * 由产物页持有、存在这台浏览器里（`host/answer-draft.ts`），表单经 `v-model:draft` 改它；离开页面、刷新、面板重启后回来还在。
 */
export type AnswerDraft = {
    values: Record<string, unknown>;
    touched: Record<string, boolean>;
    comments: Record<string, string>;
    commenting: Record<string, boolean>;
    editing: Record<string, boolean>;
    note: string;
    fromPage: Record<string, boolean>;
    /** 贴进来的图，按贴的先后。 */
    attachments: DraftAttachment[];
    /** 页内框选与回复 Agent 标注的结构化草稿列表（t27）。 */
    annotations: AnswerAnnotation[];
};

export function emptyAnswerDraft(): AnswerDraft {
    return {values: {}, touched: {}, comments: {}, commenting: {}, editing: {}, note: "", fromPage: {}, attachments: [], annotations: []};
}

/** 草稿里一张图的缩略图与原图地址：还没提交的图在面板的暂存里。 */
export function draftAttachmentUrl(uploadId: string): string {
    return `/api/answer-uploads/${encodeURIComponent(uploadId)}`;
}

/** 图不在这台机器上时格子里写的话（图片不进 Git，只存在提交答复的那台机器上）。 */
export const ATTACHMENT_MISSING_TEXT = "本地附件不存在";

/** 已提交的答复里一张图的地址：`attachmentBase` 加图的 `key`。 */
export function answerAttachmentUrl(base: string, key: string): string {
    return `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * 挑出这次提交会带上的草稿附件，并按草稿稳定序号升序排列，保证第 k 张与重排后的 `[图 k]` 及后端落盘 `<k>.<ext>` 严格对齐。
 */
function orderedKeptAttachments(draft: Pick<AnswerDraft, "attachments">, chosenIds: ReadonlySet<string>): Array<{attachment: DraftAttachment; seq: number}> {
    const seqMap = resolveDraftAttachmentSeqs(draft.attachments);
    const kept = draft.attachments
        .filter((attachment) => attachment.questionId === null || chosenIds.has(attachment.questionId))
        .map((attachment) => ({attachment, seq: seqMap.get(attachment) ?? 1}));
    return sortByAttachmentSeq(kept);
}

/**
 * 提交时带哪些图：附在备注上的，加上附在这次会交的题上的；附在不再交的题上的（题撤回了、别处答了、取消了改答）不带，与说明一样。
 */
export function submittedAttachments(draft: Pick<AnswerDraft, "attachments">, chosenIds: ReadonlySet<string>): Array<{uploadId: string; questionId: string | null}> {
    return orderedKeptAttachments(draft, chosenIds).map(({attachment}) => ({uploadId: attachment.uploadId, questionId: attachment.questionId}));
}

/**
 * 在草稿对应文本字段的光标位置插入 `[图 N]` 占位符，返回更新后的草稿、字段新文本与落点光标。
 * 写入单题说明时同步展开 `commenting[id]`，保证点击“附图片”或拖图后说明框立刻可见。
 */
export function insertDraftImagePlaceholders(
    draft: AnswerDraft,
    input: {
        questionId: string | null;
        field: "value" | "comment" | "note";
        seqs: readonly number[];
        selectionStart?: number | null;
        selectionEnd?: number | null;
        fromPage?: boolean;
    },
): {draft: AnswerDraft; text: string; caret: number} {
    if (input.questionId === null || input.field === "note") {
        const next = insertImagePlaceholders(draft.note, input.seqs, input.selectionStart, input.selectionEnd);
        return {draft: {...draft, note: next.text}, text: next.text, caret: next.caret};
    }
    const id = input.questionId;
    if (input.field === "value") {
        const current = typeof ownValue(draft.values, id) === "string" ? (ownValue(draft.values, id) as string) : "";
        const next = insertImagePlaceholders(current, input.seqs, input.selectionStart, input.selectionEnd);
        return {draft: setDraftValue(draft, id, next.text, input.fromPage === true), text: next.text, caret: next.caret};
    }
    const current = ownString(draft.comments, id);
    const next = insertImagePlaceholders(current, input.seqs, input.selectionStart, input.selectionEnd);
    return {
        draft: {
            ...draft,
            comments: {...draft.comments, [id]: next.text},
            commenting: {...draft.commenting, [id]: true},
        },
        text: next.text,
        caret: next.caret,
    };
}

/**
 * 删除某张图或取消/失败上传时，同步把对应作用域文本里的 `[图 seq]` 占位符干净移除。
 * 若文字题的答案被清空回空白，同步经 `setDraftValue` 复位 `touched` 标记。
 */
export function removeDraftImagePlaceholder(draft: AnswerDraft, questionId: string | null, seq: number): AnswerDraft {
    if (questionId === null) {
        const nextNote = removeImagePlaceholder(draft.note, seq);
        return nextNote === draft.note ? draft : {...draft, note: nextNote};
    }
    let nextDraft = draft;
    const currentComment = ownString(nextDraft.comments, questionId);
    if (currentComment !== "") {
        const nextComment = removeImagePlaceholder(currentComment, seq);
        if (nextComment !== currentComment) {
            const nextComments = {...nextDraft.comments};
            if (nextComment === "") delete nextComments[questionId];
            else nextComments[questionId] = nextComment;
            nextDraft = {...nextDraft, comments: nextComments};
        }
    }
    const currentVal = ownValue(nextDraft.values, questionId);
    if (typeof currentVal === "string") {
        const nextVal = removeImagePlaceholder(currentVal, seq);
        if (nextVal !== currentVal) {
            nextDraft = setDraftValue(nextDraft, questionId, nextVal, ownFlag(nextDraft.fromPage, questionId));
        }
    }
    return nextDraft;
}

/** 从草稿里移除指定键的附图，并同步清理文本里对应的 `[图 N]` 占位符。 */
export function removeDraftAttachmentByKey(draft: AnswerDraft, key: string): AnswerDraft {
    const target = draft.attachments.find((attachment) => draftAttachmentKey(attachment) === key);
    if (!target) return draft;
    const seq = draftAttachmentSeq(target, draft.attachments);
    const remaining = draft.attachments.filter((attachment) => draftAttachmentKey(attachment) !== key);
    return removeDraftImagePlaceholder({...draft, attachments: remaining}, target.questionId, seq);
}

/**
 * 改一道题的取值，返回新的整份草稿：取值照存（文本框里的空白仍显示），清空了的不算改过、不交。
 * `fromPage` 记这次是不是页面里改的：侧栏里再改就去掉标记，清空了也去掉。
 */
export function setDraftValue(draft: AnswerDraft, id: string, value: unknown, fromPage: boolean): AnswerDraft {
    const blank = isBlankAnswer(value);
    const marks = Object.fromEntries(Object.entries(draft.fromPage).filter(([key]) => key !== id));
    return {...draft, values: {...draft.values, [id]: value}, touched: {...draft.touched, [id]: !blank}, fromPage: fromPage && !blank ? {...marks, [id]: true} : marks};
}

/** 彻底清空一道待答题的取值与说明（跳过此题，不交它的任何字段）。 */
export function clearDraftQuestion(draft: AnswerDraft, id: string): AnswerDraft {
    const without = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));
    return {
        ...draft,
        values: without(draft.values),
        touched: without(draft.touched),
        comments: without(draft.comments),
        commenting: without(draft.commenting),
        fromPage: without(draft.fromPage),
        attachments: draft.attachments.filter((attachment) => attachment.questionId !== id),
    };
}

/** 草稿里有没有值得留的东西：改过的取值、写了字的说明或备注、点了“改答”的题、贴的图或标注。只展开了空的说明框不算。 */
export function hasDraftContent(draft: AnswerDraft): boolean {
    const any = (record: Record<string, boolean>) => Object.values(record).some(Boolean);
    return any(draft.touched) || any(draft.editing) || Object.values(draft.comments).some((text) => text.trim() !== "") || draft.note.trim() !== "" || draft.attachments.length > 0 || draft.annotations.length > 0;
}

/** 读回存着的草稿：形状不对（旧版本存的、被手改过）就当没有，返回 null。取值不在这里校验，表单按题当场校验。 */
export function parseAnswerDraft(raw: unknown): AnswerDraft | null {
    if (typeof raw !== "object" || raw === null) return null;
    const draft = raw as Record<string, unknown>;
    const recordOf = (value: unknown, check: (entry: unknown) => boolean) => typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every(check);
    const isBoolean = (entry: unknown) => typeof entry === "boolean";
    const isString = (entry: unknown) => typeof entry === "string";
    if (!recordOf(draft.values, () => true) || !recordOf(draft.touched, isBoolean) || !recordOf(draft.comments, isString) || !recordOf(draft.commenting, isBoolean) || !recordOf(draft.editing, isBoolean) || typeof draft.note !== "string") return null;
    // t21 存下的草稿没有 `fromPage`，贴图之前存下的没有 `attachments`：补成空的；有但形状不对就整份不要。
    if (draft.fromPage !== undefined && !recordOf(draft.fromPage, isBoolean)) return null;
    const isAttachment = (entry: unknown) => {
        if (typeof entry !== "object" || entry === null) return false;
        const item = entry as Record<string, unknown>;
        const dimension = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value));
        return typeof item.uploadId === "string" && /^[0-9a-f]{32}$/u.test(item.uploadId) && (item.questionId === null || typeof item.questionId === "string")
            && typeof item.name === "string" && typeof item.mime === "string" && typeof item.size === "number" && dimension(item.width) && dimension(item.height)
            && (item.key === undefined || typeof item.key === "string")
            && (item.seq === undefined || (typeof item.seq === "number" && Number.isInteger(item.seq) && item.seq >= 1));
    };
    if (draft.attachments !== undefined && !(Array.isArray(draft.attachments) && draft.attachments.every(isAttachment))) return null;
    const parsedAnnotations = parseAnnotations(draft.annotations);
    if ("problem" in parsedAnnotations) return null;
    return {
        values: draft.values as Record<string, unknown>,
        touched: draft.touched as Record<string, boolean>,
        comments: draft.comments as Record<string, string>,
        commenting: draft.commenting as Record<string, boolean>,
        editing: draft.editing as Record<string, boolean>,
        note: draft.note,
        fromPage: (draft.fromPage ?? {}) as Record<string, boolean>,
        attachments: (draft.attachments ?? []) as DraftAttachment[],
        annotations: parsedAnnotations.annotations,
    };
}

/** 作废的旧答复为什么要重答。 */
export function staleText(state: QuestionState): string | null {
    if (!state.stale) return null;
    const value = answerText(state.question, state.stale.value);
    return state.stale.code === "stale_value" ? `旧答复“${value}”按 v${state.stale.artifactVersion} 合法，但选项后来改了，要重新答` : `旧答复“${value}”本身就不合法，要重新答`;
}

/** 一次提交传给宿主与 `POST /api/answers` 的答复内容（`AnswerForm` 与 `ReviewSheet` 共用同一份提交合同）。 */
export type AnswerSubmission = {
    values: Record<string, unknown>;
    comments: Record<string, string>;
    note: string | null;
    attachments: Array<{uploadId: string; questionId: string | null}>;
    annotations: AnswerAnnotation[];
};

/** 这道题在当前评审板页面上是否存在对应元素（`ask` 登记的题与之前几版已移除的题页面上没有）。 */
export function isQuestionOnPage(question: Pick<VersionQuestion, "origin" | "page">): boolean {
    return question.origin === "markup" && question.page !== null;
}

/** 这一版中所有可作答或可改答的题目，严格保持题表的自然顺序（排除撤回、取代与之前几版的只读题）。 */
export function activeQuestionsInOrder(questions: readonly QuestionState[]): QuestionState[] {
    return questions.filter((state) => state.state !== "withdrawn" && state.state !== "superseded" && !isEarlierPageQuestion(state.question));
}

/** 一道活动题在当前草稿视角下是否已有有效内容（必答题必须有合法取值，不能仅靠说明或附图算已填；非法草稿值与改答清空值都不算已填）。 */
export function isQuestionFilledInDraft(
    state: QuestionState,
    draft: Pick<AnswerDraft, "values" | "touched" | "comments" | "editing" | "attachments">,
): boolean {
    const id = state.question.id;
    if (state.state === "answered" && !ownFlag(draft.editing, id)) return true;
    if (isClearedEditedAnswer(state, draft)) return false;
    if (state.state === "answered" && ownFlag(draft.editing, id)) {
        // 已答题进入改答（如点“写一句”或“附图片”）但未重选选项、也未清空原值时，沿用现有有效答案判定。
        const value = editingValue(state, draft.values, draft.touched);
        return !isBlankAnswer(value) && validateAnswerValue(state.question, value) === null;
    }
    const touched = ownFlag(draft.touched, id);
    const hasValidValue = touched && validateAnswerValue(state.question, ownValue(draft.values, id)) === null;
    if (state.question.required) return hasValidValue;
    if (touched) return hasValidValue;
    return ownString(draft.comments, id).trim() !== ""
        || draft.attachments.some((attachment) => attachment.questionId === id);
}

/**
 * 找下一道还没作答的活动题（按题表自然顺序，从 `afterId` 之后往后找，到尾回绕到开头）。
 * 供画布底部审阅条的“下一题”按钮按序推进整张评审板；全部已答或已在草稿里填写时返回 null。
 */
export function nextUnansweredQuestion(
    questions: readonly QuestionState[],
    draft: Pick<AnswerDraft, "values" | "touched" | "comments" | "editing" | "attachments">,
    afterId: string | null = null,
): QuestionState | null {
    const active = activeQuestionsInOrder(questions);
    const unanswered = active.filter((state) => state.state === "open" && !isQuestionFilledInDraft(state, draft));
    if (unanswered.length === 0) return null;
    if (afterId === null) return unanswered[0]!;
    const currentIdx = active.findIndex((state) => state.question.id === afterId);
    if (currentIdx < 0) return unanswered[0]!;
    const after = active.slice(currentIdx + 1).find((state) => state.state === "open" && !isQuestionFilledInDraft(state, draft));
    return after ?? unanswered[0]!;
}

/** 让一道已答题进入“改答”状态：把现有答案与说明带入草稿，供 `AnswerForm` 与 `ReviewSheet` 共用。 */
export function startEditDraftQuestion(draft: AnswerDraft, state: QuestionState): AnswerDraft {
    const id = state.question.id;
    const nextValue = editingValue(state, draft.values, draft.touched);
    const existingComment = Object.hasOwn(draft.comments, id) ? ownString(draft.comments, id) : (state.answer?.comment ?? "");
    return {
        ...draft,
        values: {...draft.values, [id]: nextValue},
        comments: existingComment !== "" ? {...draft.comments, [id]: existingComment} : draft.comments,
        commenting: existingComment !== "" && !includesOtherValue(state.question, nextValue)
            ? {...draft.commenting, [id]: true}
            : draft.commenting,
        editing: {...draft.editing, [id]: true},
    };
}

/** 取消一道已答题的改答：清掉草稿里这题的临时改动与附图，回到原已答状态。 */
export function cancelEditDraftQuestion(draft: AnswerDraft, id: string): AnswerDraft {
    const without = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));
    return {
        ...draft,
        values: without(draft.values),
        touched: without(draft.touched),
        comments: without(draft.comments),
        commenting: without(draft.commenting),
        editing: without(draft.editing),
        fromPage: without(draft.fromPage),
        attachments: draft.attachments.filter((attachment) => attachment.questionId !== id),
    };
}

export type AnswerDraftEvaluation = {
    groups: QuestionGroups;
    editable: QuestionState[];
    chosen: QuestionState[];
    problems: Record<string, string>;
    noteProblem: string | null;
    hasNote: boolean;
    noteImages: number;
    imageCount: number;
    annotationCount: number;
    requiredLeft: number;
    pendingRequired: number;
    canSkipAll: boolean;
    ready: boolean;
};

/**
 * 统一评估一份答复草稿的校验问题、计数与是否允许提交（`AnswerForm` 与 `ReviewSheet` 共用唯一真相源）。
 */
export function evaluateAnswerDraft(questions: readonly QuestionState[], draft: AnswerDraft, uploading: boolean): AnswerDraftEvaluation {
    const groups = groupQuestions(questions);
    const editable = [...groups.pending, ...groups.answered.filter((state) => ownFlag(draft.editing, state.question.id))];
    const chosen = chosenQuestions(questions, draft);
    const problems: Record<string, string> = {};
    for (const state of chosen) {
        const id = state.question.id;
        // 已答题进入改答后被清空了取值：不能静默回交旧答案，显式报错要求重选或点“取消改答”。
        if (isClearedEditedAnswer(state, draft)) {
            const problem = validateAnswerValue(state.question, ownValue(draft.values, id));
            const base = problem ? problemText(problem) : "答案不能为空";
            problems[id] = `${base}（要保留原答案请点取消改答）`;
        } else if (ownFlag(draft.touched, id)) {
            const problem = validateAnswerValue(state.question, ownValue(draft.values, id));
            if (problem) problems[id] = problemText(problem);
        }
        const comment = ownString(draft.comments, id);
        const commentProblem = comment === "" ? null : controlCharProblem(comment, true);
        if (commentProblem) problems[id] = `说明${problemText(commentProblem)}`;
    }
    const rawNoteProblem = draft.note === "" ? null : controlCharProblem(draft.note, true);
    const noteProblem = rawNoteProblem ? problemText(rawNoteProblem) : null;
    const noteImages = draft.attachments.filter((attachment) => attachment.questionId === null).length;
    const hasNote = draft.note.trim() !== "" || noteImages > 0;
    const annotationCount = draft.annotations.length;
    const imageCount = submittedAttachments(draft, new Set(chosen.map((state) => state.question.id))).length;
    const pendingRequired = groups.pending.filter((state) => state.question.required).length;
    const requiredLeft = groups.pending.filter(
        (state) => state.question.required && !(ownFlag(draft.touched, state.question.id) && validateAnswerValue(state.question, ownValue(draft.values, state.question.id)) === null),
    ).length;
    const canSkipAll = groups.pending.length > 0 && pendingRequired === 0;
    const ready = !uploading
        && Object.keys(problems).length === 0
        && noteProblem === null
        && (chosen.length > 0 || annotationCount > 0 || hasNote || canSkipAll);
    return {
        groups,
        editable,
        chosen,
        problems,
        noteProblem,
        hasNote,
        noteImages,
        imageCount,
        annotationCount,
        requiredLeft,
        pendingRequired,
        canSkipAll,
        ready,
    };
}

/** 按待提交内容生成主按钮文案（`AnswerForm` 与 `ReviewSheet` 共用）。 */
export function formatSubmitLabel(
    evaluation: Pick<AnswerDraftEvaluation, "chosen" | "annotationCount" | "hasNote" | "noteImages" | "canSkipAll">,
    noteText: string,
    totalQuestions: number,
): string {
    if (evaluation.chosen.length > 0 && evaluation.annotationCount > 0) {
        return `提交 ${evaluation.chosen.length} 题与 ${evaluation.annotationCount} 条标注`;
    }
    if (evaluation.chosen.length > 0) return `提交 ${evaluation.chosen.length} 题`;
    if (evaluation.annotationCount > 0) return `提交 ${evaluation.annotationCount} 条标注`;
    if (noteText.trim() === "" && evaluation.noteImages > 0) return "仅提交图片";
    if (evaluation.hasNote) return "仅提交备注";
    if (evaluation.canSkipAll) return "都跳过，提交";
    return totalQuestions === 0 ? "提交标注" : "提交 0 题";
}

/** 按草稿打包即将发给 `/api/answers` 的载荷（`AnswerForm` 与 `ReviewSheet` 共用）；提交前将剩余附件与文本中的 `[图 N]` 连续重排为 `1..k`。 */
export function buildAnswerSubmission(questions: readonly QuestionState[], draft: AnswerDraft): AnswerSubmission {
    const chosen = chosenQuestions(questions, draft);
    const chosenIds = new Set(chosen.map((state) => state.question.id));
    const kept = orderedKeptAttachments(draft, chosenIds);
    const seqMap = new Map<number, number>();
    kept.forEach(({seq}, index) => {
        const finalSeq = index + 1;
        if (seq !== finalSeq) seqMap.set(seq, finalSeq);
    });

    const values: Record<string, unknown> = {};
    const comments: Record<string, string> = {};
    for (const state of chosen) {
        const id = state.question.id;
        // 改过取值的题，或已答题改答时只改说明、未清空原值的题，带上取值；改答已清空原值时绝不静默回交旧答案。
        if (ownFlag(draft.touched, id) || (state.answer !== null && !isClearedEditedAnswer(state, draft))) {
            const rawVal = submittedValue(state, draft.values, draft.touched);
            values[id] = state.question.type === "text" && typeof rawVal === "string"
                ? remapImagePlaceholders(rawVal, seqMap)
                : rawVal;
        }
        const comment = ownString(draft.comments, id);
        if (comment.trim() !== "") comments[id] = remapImagePlaceholders(comment, seqMap);
    }
    return {
        values,
        comments,
        note: draft.note.trim() === "" ? null : remapImagePlaceholders(draft.note, seqMap),
        attachments: kept.map(({attachment}) => ({uploadId: attachment.uploadId, questionId: attachment.questionId})),
        annotations: draft.annotations,
    };
}
