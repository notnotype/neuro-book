import {parseAnnotations, type AnswerAnnotation} from "../../core/annotations.js";
import {BUILTIN_OTHER_LABEL, BUILTIN_OTHER_VALUE, isEarlierPageQuestion} from "../../core/questions.js";
import type {QuestionState, VersionQuestion} from "./types.js";

/**
 * 产物页侧栏的分组与答案的文字（t15 阶段 4 第 1 批）：答复表单、问题侧栏与提交成功的提示共用。
 * 分组只看最新一版的题表与现算的状态（docs/file-formats.md 的“状态现算”），不另存。
 */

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
        return question.options.find((option) => option.value === entry)?.label ?? String(entry);
    };
    if (question.type === "confirm") return value === true ? "同意" : value === false ? "不同意" : String(value);
    if (Array.isArray(value)) return value.map(label).join("、");
    return question.type === "single" ? label(value) : String(value);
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

/**
 * 这份草稿会交哪些题：待答的，加上点了“改答”的已答题，其中改过取值或写了说明的。
 * 表单的“提交 N 题”与产物页收起答题栏后的提交栏共用（t23）。
 */
export function chosenQuestions(questions: readonly QuestionState[], draft: Pick<AnswerDraft, "touched" | "comments" | "editing" | "attachments">): QuestionState[] {
    const {pending, answered} = groupQuestions(questions);
    const editable = [...pending, ...answered.filter((state) => draft.editing[state.question.id])];
    // 只附了图的题也交：图要挂在一道交了的题上（已答的题交现在的答案，见 submittedValue）。
    const withImages = new Set(draft.attachments.flatMap((attachment) => (attachment.questionId === null ? [] : [attachment.questionId])));
    return editable.filter((state) => draft.touched[state.question.id] || (draft.comments[state.question.id] ?? "").trim() !== "" || withImages.has(state.question.id));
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
    return touched[state.question.id] ? values[state.question.id] : state.answer?.value;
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
 * 提交时带哪些图：附在备注上的，加上附在这次会交的题上的；附在不再交的题上的（题撤回了、别处答了、取消了改答）不带，与说明一样。
 */
export function submittedAttachments(draft: Pick<AnswerDraft, "attachments">, chosenIds: ReadonlySet<string>): Array<{uploadId: string; questionId: string | null}> {
    return draft.attachments.filter((attachment) => attachment.questionId === null || chosenIds.has(attachment.questionId)).map(({uploadId, questionId}) => ({uploadId, questionId}));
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
            && (item.key === undefined || typeof item.key === "string");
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
