import {onScopeDispose, toRaw, watch, type Ref} from "vue";
import {ANNOTATION_ID_PATTERN, MAX_ANNOTATIONS_PER_ANSWER, MAX_ANNOTATION_MARK_ID_LENGTH, MAX_ANNOTATION_MARK_LENGTH, MAX_ANNOTATION_PAGE_LENGTH, MAX_ANNOTATION_SELECTOR_LENGTH, parseAnnotations, parsePercentBox, type AnswerAnnotation} from "../../core/annotations.js";
import {ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES} from "../../core/attachments.js";
import {MAX_MARKS_PER_FILE, MAX_MARK_LABEL_LENGTH, MAX_MARK_TEXT_LENGTH, resolveMarkColor} from "../../core/marks.js";
import {MAX_TEXT_ANSWER_LENGTH, validateAnswerValue} from "../../core/questions.js";
import {problemText} from "../../core/problem-text.js";
import {controlCharProblem} from "../../core/text-rules.js";
import type {BridgeContext, BridgeQuestion, LabStatusMessage, LightboxImageItem, LightboxMark, PageMessage, ShellMessage} from "../bridge/protocol.js";
import {answerText, groupQuestions, isBlankAnswer, ownFlag, ownString, ownValue, setDraftValue, type AnswerDraft} from "./answers.js";
import type {QuestionState} from "./types.js";

/**
 * 产物页与评审板页面里的桥接对话（t23、t25、t27）：把题表、草稿、上下文与标注状态发给主页面与全屏子页，
 * 收页面发来的草稿取值、单题批注、图片附件、结构化标注与全屏预览请求，校验后更新草稿或舞台状态。
 * 页面是会话写的，它的脚本能伪造任何一条消息，所以页面只能改草稿：提交仍在侧栏里按，开发者提交前看得见改了什么。
 * 消息的形状见 `bridge/protocol.ts`，合同见 docs/panel.md 的“页面里作答”与“评审板交互 SDK”。
 */

let annotationSequence = 0;

/**
 * 兼容两类窗口引用：真实浏览器里跨域 `iframe.contentWindow` 读 `__v_raw` 会抛 SecurityError，
 * 而单测里把假窗口放进 Vue `ref` 会被包成 Proxy；用 `try` 安全解包即可两端都成立。
 */
function unwrapWindow(win: Window | null | undefined): Window | null {
    if (!win) return null;
    try {
        return toRaw(win);
    } catch {
        return win;
    }
}

function nextAnnotationId(existing: readonly AnswerAnnotation[]): string {
    const used = new Set(existing.map((entry) => entry.id));
    let candidate = "";
    do {
        annotationSequence += 1;
        candidate = `ann-${Date.now().toString(36)}-${annotationSequence}`;
    } while (used.has(candidate));
    return candidate;
}

/** 发给页面的题表：这一版里待答与已答的题；之前几版的、已关闭的题不发（页面上已经没有，或者不再收答复）。 */
export function bridgeQuestions(questions: readonly QuestionState[], draft: AnswerDraft): BridgeQuestion[] {
    const {pending, answered} = groupQuestions(questions);
    const entry = (state: QuestionState, kind: BridgeQuestion["state"]): BridgeQuestion => {
        const {id, type, label, options, required, recommend} = state.question;
        const changed = kind === "pending" && ownFlag(draft.touched, id);
        return {
            id, type, label, options, required, recommend, state: kind,
            value: changed ? ownValue(draft.values, id) ?? null : null,
            changed,
            answerText: kind === "answered" ? answerText(state.question, state.answer?.value) : null,
            comment: ownString(draft.comments, id),
            attachments: draft.attachments.filter((attachment) => attachment.questionId === id).length,
        };
    };
    return [...pending.map((state) => entry(state, "pending")), ...answered.map((state) => entry(state, "answered"))];
}

/**
 * 页面里改了一道题：合格就返回改好的整份草稿，不合格返回原因（调用方写一条警告、丢掉这条消息）。
 * 只收这一版里待答的题（已答的题在侧栏“改答”），表单只读时不收；取值按核心的同一份规则校验，`null` 是清空。
 * 文字题还在打字时可能是半截：空白当清空，其余按文字题的规则（长度、控制字符）校验。
 */
export function acceptPageDraft(input: {questions: readonly QuestionState[]; draft: AnswerDraft; disabledReason: string | null; id: unknown; value: unknown}): {draft: AnswerDraft} | {rejected: string} {
    if (input.disabledReason !== null) return {rejected: `表单现在只读：${input.disabledReason}`};
    if (typeof input.id !== "string") return {rejected: "题号不是字符串"};
    const state = groupQuestions(input.questions).pending.find((entry) => entry.question.id === input.id);
    if (!state) return {rejected: `${input.id} 不是这一版里待答的题`};
    if (input.value === null || isBlankAnswer(input.value)) return {draft: setDraftValue(input.draft, input.id, undefined, true)};
    const problem = validateAnswerValue(state.question, input.value);
    if (problem) return {rejected: problemText(problem)};
    return {draft: setDraftValue(input.draft, input.id, input.value, true)};
}

/**
 * 页面里给一道待答题写批注/说明：校验通过后写入 `draft.comments[id]`，非空时在侧栏自动展开该题的说明框，让开发者提交前看得见。
 */
export function acceptPageComment(input: {questions: readonly QuestionState[]; draft: AnswerDraft; disabledReason: string | null; id: unknown; text: unknown}): {draft: AnswerDraft} | {rejected: string} {
    if (input.disabledReason !== null) return {rejected: `表单现在只读：${input.disabledReason}`};
    if (typeof input.id !== "string") return {rejected: "题号不是字符串"};
    if (typeof input.text !== "string") return {rejected: "说明不是字符串"};
    const state = groupQuestions(input.questions).pending.find((entry) => entry.question.id === input.id);
    if (!state) return {rejected: `${input.id} 不是这一版里待答的题`};
    if (input.text.length > MAX_TEXT_ANSWER_LENGTH) return {rejected: `说明超过 ${MAX_TEXT_ANSWER_LENGTH} 字`};
    const charProblem = input.text === "" ? null : controlCharProblem(input.text, true);
    if (charProblem) return {rejected: `说明${problemText(charProblem)}`};
    const nextComments = {...input.draft.comments};
    const nextCommenting = {...input.draft.commenting};
    if (input.text.trim() === "") {
        delete nextComments[input.id];
    } else {
        nextComments[input.id] = input.text;
        nextCommenting[input.id] = true;
    }
    return {draft: {...input.draft, comments: nextComments, commenting: nextCommenting}};
}

/** 页面贴图时可选携带的输入框光标提示（Item 206）。 */
export type PageAttachmentCursor = {
    field?: "value" | "comment";
    selectionStart?: number;
    selectionEnd?: number;
    followLast?: boolean;
};

/**
 * 页面里贴了一张图（事项 #86）：合格就返回要上传的文件与它附在哪（题号，或 null 表示备注），不合格返回原因。
 * 只收附在这一版里待答的题或备注上的图（已答的题在侧栏“改答”时再贴），表单只读时不收；种类与大小先按声明查一道，
 * 上传时服务端再按文件头认一遍。
 */
export function acceptPageAttachment(input: {
    questions: readonly QuestionState[];
    disabledReason: string | null;
    id: unknown;
    name: unknown;
    mime: unknown;
    data: unknown;
    field?: unknown;
    selectionStart?: unknown;
    selectionEnd?: unknown;
    followLast?: unknown;
}): {questionId: string | null; file: File; cursor: PageAttachmentCursor} | {rejected: string} {
    if (input.disabledReason !== null) return {rejected: `表单现在只读：${input.disabledReason}`};
    if (input.id !== null && typeof input.id !== "string") return {rejected: "题号不是字符串或 null"};
    if (typeof input.id === "string" && !groupQuestions(input.questions).pending.some((entry) => entry.question.id === input.id)) return {rejected: `${input.id} 不是这一版里待答的题`};
    // 跨窗口结构化克隆出来的 ArrayBuffer 属于本窗口，但测试与别的宿主里未必同一个构造函数：按内部类型认。
    if (Object.prototype.toString.call(input.data) !== "[object ArrayBuffer]") return {rejected: "图片数据不是 ArrayBuffer"};
    const data = input.data as ArrayBuffer;
    const mime = typeof input.mime === "string" ? input.mime : "";
    if (mime !== "" && !Object.hasOwn(ATTACHMENT_TYPES, mime)) return {rejected: `不收 ${mime}：只能附 PNG、JPEG、WebP 或 GIF 图片`};
    if (data.byteLength === 0 || data.byteLength > MAX_ATTACHMENT_BYTES) return {rejected: data.byteLength === 0 ? "图片是空文件" : `图片超过 ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`};
    const name = typeof input.name === "string" && input.name.trim() !== "" ? input.name.slice(0, 300) : "页面里贴的图片";
    const field = input.field === "value" || input.field === "comment" ? input.field : undefined;
    const selectionStart = typeof input.selectionStart === "number" && Number.isInteger(input.selectionStart) && input.selectionStart >= 0 ? input.selectionStart : undefined;
    const selectionEnd = typeof input.selectionEnd === "number" && Number.isInteger(input.selectionEnd) && input.selectionEnd >= 0 ? input.selectionEnd : undefined;
    const followLast = input.followLast === true ? true : undefined;
    return {
        questionId: input.id as string | null,
        file: new File([data], name, {type: mime}),
        cursor: {
            ...(field !== undefined ? {field} : {}),
            ...(selectionStart !== undefined ? {selectionStart} : {}),
            ...(selectionEnd !== undefined ? {selectionEnd} : {}),
            ...(followLast ? {followLast} : {}),
        },
    };
}

/**
 * 页内新增一条结构化标注（t27）：用户框选元素/区域与回复 Agent 标注走同一份校验。
 * 若回复的是同一处 Agent 标注（`target.markId` 已在草稿里），就地更新该条而不重复堆两条。
 */
export function acceptPageAnnotationAdd(input: {
    draft: AnswerDraft;
    canAnnotate: boolean;
    annotation: unknown;
    defaultPage?: string | null;
}): {draft: AnswerDraft; annotation: AnswerAnnotation} | {rejected: string} {
    if (!input.canAnnotate) return {rejected: "当前状态不能新增标注"};
    if (typeof input.annotation !== "object" || input.annotation === null || Array.isArray(input.annotation)) {
        return {rejected: "标注数据必须是对象"};
    }
    const raw = input.annotation as Record<string, unknown>;
    const rawTarget: unknown = typeof raw.target === "object" && raw.target !== null && !Array.isArray(raw.target)
        ? {...(raw.target as Record<string, unknown>)}
        : raw.target;
    if (typeof rawTarget === "object" && rawTarget !== null && !Array.isArray(rawTarget)) {
        const targetRecord = rawTarget as Record<string, unknown>;
        if ((targetRecord.page === undefined || targetRecord.page === null) && input.defaultPage) {
            targetRecord.page = input.defaultPage;
        }
    }
    const givenId = typeof raw.id === "string" && ANNOTATION_ID_PATTERN.test(raw.id) && !input.draft.annotations.some((entry) => entry.id === raw.id)
        ? raw.id
        : nextAnnotationId(input.draft.annotations);

    const parsed = parseAnnotations([{id: givenId, target: rawTarget, note: raw.note}]);
    if ("problem" in parsed) return {rejected: parsed.problem};
    const entry = parsed.annotations[0]!;

    if (entry.target.markId !== null) {
        const existingIndex = input.draft.annotations.findIndex((item) => item.target.markId === entry.target.markId);
        if (existingIndex >= 0) {
            const existing = input.draft.annotations[existingIndex]!;
            const updated: AnswerAnnotation = {id: existing.id, target: entry.target, note: entry.note};
            const next = input.draft.annotations.map((item, idx) => (idx === existingIndex ? updated : item));
            return {draft: {...input.draft, annotations: next}, annotation: updated};
        }
    }

    if (input.draft.annotations.length >= MAX_ANNOTATIONS_PER_ANSWER) {
        return {rejected: `一份答复最多带 ${MAX_ANNOTATIONS_PER_ANSWER} 条标注`};
    }
    return {draft: {...input.draft, annotations: [...input.draft.annotations, entry]}, annotation: entry};
}

/** 页内或侧栏修改一条草稿标注的文字。 */
export function acceptPageAnnotationUpdate(input: {
    draft: AnswerDraft;
    canAnnotate: boolean;
    id: unknown;
    note: unknown;
}): {draft: AnswerDraft} | {rejected: string} {
    if (!input.canAnnotate) return {rejected: "当前状态不能修改标注"};
    if (typeof input.id !== "string") return {rejected: "标注编号不是字符串"};
    const existing = input.draft.annotations.find((entry) => entry.id === input.id);
    if (!existing) return {rejected: `找不到编号为 ${input.id} 的草稿标注`};
    const parsed = parseAnnotations([{id: existing.id, target: existing.target, note: input.note}]);
    if ("problem" in parsed) return {rejected: parsed.problem};
    const updated = parsed.annotations[0]!;
    return {draft: {...input.draft, annotations: input.draft.annotations.map((entry) => (entry.id === existing.id ? updated : entry))}};
}

/** 页内或侧栏删除一条草稿标注。 */
export function acceptPageAnnotationRemove(input: {
    draft: AnswerDraft;
    canAnnotate: boolean;
    id: unknown;
}): {draft: AnswerDraft} | {rejected: string} {
    if (!input.canAnnotate) return {rejected: "当前状态不能删除标注"};
    if (typeof input.id !== "string") return {rejected: "标注编号不是字符串"};
    if (!input.draft.annotations.some((entry) => entry.id === input.id)) return {rejected: `找不到编号为 ${input.id} 的草稿标注`};
    return {draft: {...input.draft, annotations: input.draft.annotations.filter((entry) => entry.id !== input.id)}};
}

function sanitizeLightboxMark(raw: unknown): LightboxMark | null {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    const markId = typeof item.markId === "string" ? item.markId.trim() : "";
    const key = typeof item.key === "string" ? item.key.trim() : "";
    const categoryId = typeof item.categoryId === "string" ? item.categoryId.trim() : "";
    const label = typeof item.label === "string" ? item.label.trim() : "";
    if (markId === "" || key === "" || categoryId === "" || label === "") return null;
    if (typeof item.color !== "string") return null;
    const color = resolveMarkColor(item.color);
    if (!color) return null;
    const parsedBox = parsePercentBox(item.box, "box");
    if ("problem" in parsedBox || parsedBox.box === null) return null;
    const reason = typeof item.reason === "string" && item.reason.trim() !== "" ? item.reason.trim().slice(0, MAX_MARK_TEXT_LENGTH) : null;
    const suggestion = typeof item.suggestion === "string" && item.suggestion.trim() !== "" ? item.suggestion.trim().slice(0, MAX_MARK_TEXT_LENGTH) : null;
    return {
        markId: markId.slice(0, MAX_ANNOTATION_MARK_ID_LENGTH),
        key: key.slice(0, MAX_ANNOTATION_MARK_LENGTH),
        categoryId: categoryId.slice(0, 64),
        color,
        box: parsedBox.box,
        label: label.slice(0, MAX_MARK_LABEL_LENGTH),
        reason,
        suggestion,
    };
}

/**
 * 逐字段白名单清洗页面 iframe 发来的 `nbdev:lightbox-open` 画廊：
 * 页面脚本不受信任，必须校验图片地址、每条标注的坐标与十六进制色值，并重映射对比同伴索引，防止崩毁视图或样式注入。
 */
export function sanitizeLightboxGallery(
    rawGallery: unknown,
    rawActiveIndex: unknown,
    fallbackPage: string | null,
): {gallery: LightboxImageItem[]; activeIndex: number} | null {
    if (!Array.isArray(rawGallery) || rawGallery.length === 0 || typeof rawActiveIndex !== "number" || !Number.isFinite(rawActiveIndex)) {
        return null;
    }
    const safeSrc = (src: unknown): src is string => typeof src === "string" && (/^https?:\/\//iu.test(src) || /^data:image\//iu.test(src));
    const capped = rawGallery.slice(0, 200);
    const oldToNew = new Map<number, number>();
    const validRaw: Array<{raw: Record<string, unknown>; src: string}> = [];
    for (let i = 0; i < capped.length; i += 1) {
        const entry = capped[i];
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
        const record = entry as Record<string, unknown>;
        if (!safeSrc(record.src)) continue;
        oldToNew.set(i, validRaw.length);
        validRaw.push({raw: record, src: record.src});
    }
    if (validRaw.length === 0) return null;

    const gallery: LightboxImageItem[] = validRaw.map(({raw, src}, newIdx) => {
        const alt = typeof raw.alt === "string" ? raw.alt.slice(0, 300) : "";
        const caption = typeof raw.caption === "string" && raw.caption.trim() !== "" ? raw.caption.trim().slice(0, 300) : null;
        const selector = typeof raw.selector === "string" && raw.selector.trim() !== "" ? raw.selector.slice(0, MAX_ANNOTATION_SELECTOR_LENGTH) : "img";
        const page = typeof raw.page === "string" && raw.page.trim() !== "" ? raw.page.trim().slice(0, MAX_ANNOTATION_PAGE_LENGTH) : fallbackPage;
        const naturalWidth = typeof raw.naturalWidth === "number" && Number.isFinite(raw.naturalWidth) && raw.naturalWidth >= 0 ? Math.min(32768, Math.round(raw.naturalWidth)) : 0;
        const naturalHeight = typeof raw.naturalHeight === "number" && Number.isFinite(raw.naturalHeight) && raw.naturalHeight >= 0 ? Math.min(32768, Math.round(raw.naturalHeight)) : 0;
        const agentMarks = Array.isArray(raw.agentMarks)
            ? raw.agentMarks.slice(0, MAX_MARKS_PER_FILE).map(sanitizeLightboxMark).filter((m): m is LightboxMark => m !== null)
            : [];
        const hiddenCategories = Array.isArray(raw.hiddenCategories)
            ? raw.hiddenCategories.filter((c): c is string => typeof c === "string" && c.trim() !== "").slice(0, 64)
            : [];

        const rawRole = raw.compareRole === "left" || raw.compareRole === "right" ? raw.compareRole : null;
        const mappedPartner = typeof raw.comparePartnerIndex === "number" && Number.isInteger(raw.comparePartnerIndex)
            ? oldToNew.get(raw.comparePartnerIndex) ?? null
            : null;
        const hasValidPair = rawRole !== null && mappedPartner !== null && mappedPartner !== newIdx && mappedPartner >= 0 && mappedPartner < validRaw.length;

        const questionId = typeof raw.questionId === "string" && raw.questionId.trim() !== "" ? raw.questionId.trim().slice(0, 128) : undefined;
        const initialMarkId = typeof raw.initialMarkId === "string" && raw.initialMarkId.trim() !== "" ? raw.initialMarkId.trim().slice(0, MAX_ANNOTATION_MARK_ID_LENGTH) : undefined;

        return {
            src,
            alt,
            caption,
            selector,
            page,
            naturalWidth,
            naturalHeight,
            agentMarks,
            hiddenCategories,
            comparePartnerIndex: hasValidPair ? mappedPartner : null,
            compareRole: hasValidPair ? rawRole : null,
            ...(questionId !== undefined ? {questionId} : {}),
            ...(initialMarkId !== undefined ? {initialMarkId} : {}),
        };
    });

    const clampedRawIdx = Math.min(capped.length - 1, Math.max(0, Math.floor(rawActiveIndex)));
    const activeIndex = oldToNew.get(clampedRawIdx) ?? 0;
    return {gallery, activeIndex};
}

/**
 * 把页面请求全屏预览的相对路径解析成同产物目录内的完整 URL；拒绝协议地址、跨源或逃出当前产物目录的路径。
 */
export function resolveArtifactSubpageUrl(pageUrl: string, relativePath: string): string | null {
    const trimmed = relativePath.trim();
    if (trimmed === "" || /^[a-z][a-z0-9+.-]*:/iu.test(trimmed) || trimmed.startsWith("//") || trimmed.includes("\\") || trimmed.includes("\0")) {
        return null;
    }
    let base: URL;
    let resolved: URL;
    try {
        base = new URL(pageUrl);
        resolved = new URL(trimmed, base);
    } catch {
        return null;
    }
    if (resolved.origin !== base.origin) return null;
    const artifactRootMatch = /^(.*\/artifacts\/[^/]+\/)/u.exec(base.pathname);
    const allowedPrefix = artifactRootMatch ? artifactRootMatch[1]! : base.pathname.slice(0, base.pathname.lastIndexOf("/") + 1);
    if (!resolved.pathname.startsWith(allowedPrefix)) return null;
    return resolved.href;
}

/**
 * 校验页面请求全屏打开的 Lab 地址：只允许本机回环显式端口（`http://127.0.0.1:<port>/lab...` 或 `http://localhost:<port>/lab...`），
 * 拒绝凭据段、跨公网域名、非 HTTP 协议、非 `/lab` 路径以及面板自身端口。
 */
export function sanitizeLabFullscreenUrl(rawUrl: unknown, options: {disallowedPorts?: readonly string[]} = {}): string | null {
    if (typeof rawUrl !== "string") return null;
    const trimmed = rawUrl.trim();
    if (trimmed === "" || trimmed.length > 2048) return null;
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }
    if (parsed.protocol !== "http:") return null;
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") return null;
    if (parsed.username !== "" || parsed.password !== "") return null;
    if (parsed.port === "") return null;
    const blockedPorts = new Set<string>(options.disallowedPorts ?? []);
    if (typeof window !== "undefined" && window.location?.port) {
        blockedPorts.add(window.location.port);
    }
    if (blockedPorts.has(parsed.port)) return null;
    if (parsed.pathname !== "/lab") return null;
    return parsed.href;
}

/**
 * 向处于全屏 Lab 舞台的 iframe 同步明暗主题（仅在 `kind === "lab"` 且未锁死 `cw` 时发送 `nb-lab:set-state`）。
 */
export function syncLabFullscreenTheme(
    targetWindow: Window | null,
    subpage: {url: string; kind?: "subpage" | "lab"; followTheme?: boolean} | null,
    theme: "light" | "dark",
): boolean {
    if (!targetWindow || !subpage || subpage.kind !== "lab" || !subpage.followTheme) return false;
    let embedId = "";
    try {
        embedId = new URL(subpage.url).searchParams.get("embedId") ?? "";
    } catch {
        return false;
    }
    targetWindow.postMessage({type: "nb-lab:set-state", embedId, cw: theme}, "*");
    return true;
}

export type ArtifactBridgeOptions = {
    /** 产物页主 iframe 的窗口；还没挂上时是 null。 */
    frame: () => Window | null;
    /** 同产物全屏子页预览 iframe 的窗口与相对路径；未打开时为 null。 */
    subpageFrame?: () => {window: Window; page: string} | null;
    /** 现在的题表；没有可答的表单（还没发布、Work 级产物）时是 null，页面里不画答题控件，但仍允许标注。 */
    questions: () => readonly QuestionState[] | null;
    draft: Ref<AnswerDraft>;
    /** 历史已提交答复里的标注（供页面只读定位闪烁用）；可选。 */
    submittedAnnotations?: () => readonly AnswerAnnotation[];
    /** 不能答的原因（看的不是最新一版、产物已关闭、主工作区不能写、正在提交）；有值时页面里的答题控件只读、草稿消息丢掉。 */
    disabledReason: () => string | null;
    /** 是否允许新增/修改/删除标注；缺省跟随 `disabledReason() === null`。 */
    canAnnotate?: () => boolean;
    /** 当前标注模式开关（受控）；开启/关闭会同步发往主页面与全屏子页。 */
    annotateMode?: Ref<boolean>;
    /** 推送给页面的只读上下文（明暗、产物元信息与在跑开发服务）；可选。 */
    context?: () => BridgeContext | null;
    /** 页面调用 `nbdev.stage.openFullscreen` 时触发；由宿主校验并打开全屏预览层。 */
    onOpenFullscreen?: (target: {path: string; title: string | null}) => void;
    /** 页面里贴了一张图且校验通过（`acceptPageAttachment`）：宿主上传，传好的写进草稿；可选，没给时页面贴的图丢掉。 */
    onAttach?: (questionId: string | null, file: File, cursor: PageAttachmentCursor) => void;
    /** 页面汇报找不到目标元素的标注 id（按页面键分区）。 */
    onMissingChange?: (page: string | null, missingIds: string[]) => void;
    /** 用户在页内按 Esc 退出标注模式。 */
    onAnnotateExit?: () => void;
    /** 页面点击可放大图片触发宿主全窗 Lightbox（t27 阶段 4）。 */
    onLightboxOpen?: (payload: {gallery: LightboxImageItem[]; activeIndex: number}) => void;
    /** 页面自绘脚本抛错或未捕获拒绝（t29 第 2 批），供底条亮轻提示直达核对单。 */
    onPageError?: (message: string) => void;
    /** 页面请求解析/按需唤醒 Lab 开发服务（t30）：宿主调 `POST /api/lab/ensure` 并通过 `reply` 回推状态。 */
    onLabEnsure?: (payload: {
        requestId: string;
        checkout: string | null;
        forceLowMem: boolean;
        retry: boolean;
        reply: (status: Omit<LabStatusMessage, "type">) => void;
    }) => void;
    /** 页面请求弹出 Lab 全屏舞台（t30）。 */
    onLabFullscreen?: (payload: {url: string; title: string | null; openExternalUrl: string | null; followTheme: boolean}) => void;
    /** 把页面里开着的一层垫进返回键（`host/back-layers.ts` 的 `openBackLayer`）；返回值是这层自己关掉时的注销。 */
    openLayer?: (close: () => void) => () => void;
};

export type ArtifactBridgeHandle = {
    reveal: (id: string) => void;
    setAnnotateMode: (active: boolean, opts?: {focus?: boolean}) => void;
    revealAnnotation: (id: string, page?: string | null) => void;
    notifyLightboxClosed: () => void;
    notifyAttachInserted: (id: string | null, field: "value" | "comment" | "note", value: string, caret: number) => void;
};

/**
 * 在产物页上挂一次：页面发 `ready` 之后才往它发上下文、题表与标注（页面换了、刷新了会再发 `ready`），
 * 之后题表、草稿、上下文、标注模式或只读原因一变就重发。
 * 只认 `event.source` 是主 iframe 或当前全屏子页 iframe 的消息：沙箱 iframe 是不透明来源，`event.origin` 总是 "null"。
 */
export function useArtifactBridge(options: ArtifactBridgeOptions): ArtifactBridgeHandle {
    let mainReady = false;
    let readySubpageWindow: Window | null = null;
    let pendingSubpageReveal: {page: string; id: string} | null = null;
    let lastSyncedMode: boolean | null = null;

    /** 页面报来的层数在返回键那里各占的登记，主页面与全屏子页分开记。 */
    const pageLayers: Record<"main" | "sub", Array<() => void>> = {main: [], sub: []};
    const layerWindow = (from: "main" | "sub") => unwrapWindow(from === "main" ? options.frame() : options.subpageFrame?.()?.window);

    function syncPageLayers(from: "main" | "sub", count: number): void {
        const releases = pageLayers[from];
        while (options.openLayer && releases.length < count) {
            const release = options.openLayer(() => {
                releases.splice(releases.indexOf(release), 1);
                postTo(layerWindow(from), {type: "nbdev:close-layer"});
            });
            releases.push(release);
        }
        while (releases.length > count) releases.pop()!();
    }

    const annotatable = () => (options.canAnnotate ? options.canAnnotate() : options.disabledReason() === null);

    function postTo(target: Window | null, message: ShellMessage): void {
        if (!target) return;
        // 草稿是响应式代理，结构化克隆不了：转成普通 JSON。iframe 是不透明来源，`targetOrigin` 只能写 "*"。
        target.postMessage(JSON.parse(JSON.stringify(message)) as ShellMessage, "*");
    }

    function sendContextTo(target: Window | null): void {
        if (!target || !options.context) return;
        const context = options.context();
        if (context) postTo(target, {type: "nbdev:context", context});
    }

    function sendContext(): void {
        if (mainReady) sendContextTo(unwrapWindow(options.frame()));
        const rawSub = options.subpageFrame?.();
        const subWin = unwrapWindow(rawSub?.window);
        if (subWin && readySubpageWindow === subWin) sendContextTo(subWin);
    }

    function sendMainState(): void {
        if (!mainReady) return;
        const questions = options.questions();
        postTo(unwrapWindow(options.frame()), {
            type: "nbdev:state",
            questions: questions ? bridgeQuestions(questions, options.draft.value) : [],
            disabledReason: options.disabledReason(),
            note: options.draft.value.note,
            noteAttachments: options.draft.value.attachments.filter((attachment) => attachment.questionId === null).length,
            annotations: options.draft.value.annotations,
            submittedAnnotations: [...(options.submittedAnnotations?.() ?? [])],
            canAnnotate: annotatable(),
        });
    }

    function sendSubpageState(): void {
        const rawSub = options.subpageFrame?.();
        const subWin = unwrapWindow(rawSub?.window);
        if (!rawSub || !subWin || readySubpageWindow !== subWin) return;
        const submitted = options.submittedAnnotations?.() ?? [];
        postTo(subWin, {
            type: "nbdev:state",
            questions: [],
            disabledReason: options.disabledReason(),
            annotations: options.draft.value.annotations.filter((ann) => ann.target.page === rawSub.page),
            submittedAnnotations: submitted.filter((ann) => ann.target.page === rawSub.page),
            canAnnotate: annotatable(),
        });
    }

    function sendState(): void {
        sendMainState();
        sendSubpageState();
    }

    function pushAnnotateMode(active: boolean, focus = false): void {
        const allowedActive = active && annotatable();
        lastSyncedMode = allowedActive;
        const rawSub = options.subpageFrame?.();
        const subWin = unwrapWindow(rawSub?.window);
        if (subWin && readySubpageWindow === subWin) {
            postTo(subWin, {type: "nbdev:annotate-mode", active: allowedActive, ...(focus ? {focus: true} : {})});
            if (mainReady) postTo(unwrapWindow(options.frame()), {type: "nbdev:annotate-mode", active: false});
            return;
        }
        if (mainReady) {
            postTo(unwrapWindow(options.frame()), {type: "nbdev:annotate-mode", active: allowedActive, ...(focus ? {focus: true} : {})});
        }
    }

    function setAnnotateMode(active: boolean, opts?: {focus?: boolean}): void {
        const next = active && annotatable();
        if (options.annotateMode && options.annotateMode.value !== next) {
            options.annotateMode.value = next;
        }
        pushAnnotateMode(next, opts?.focus === true);
    }

    function revealAnnotation(id: string, page?: string | null): void {
        const rawSub = options.subpageFrame?.();
        const subWin = unwrapWindow(rawSub?.window);
        if (page && rawSub && subWin && rawSub.page === page) {
            if (readySubpageWindow === subWin) {
                postTo(subWin, {type: "nbdev:reveal-annotation", id});
            } else {
                pendingSubpageReveal = {page, id};
            }
            return;
        }
        pendingSubpageReveal = page ? {page, id} : null;
        if (mainReady) postTo(unwrapWindow(options.frame()), {type: "nbdev:reveal-annotation", id});
    }

    function onMessage(event: MessageEvent): void {
        const mainWin = unwrapWindow(options.frame());
        const rawSub = options.subpageFrame?.() ?? null;
        const subWin = unwrapWindow(rawSub?.window);
        const sub = rawSub && subWin ? {window: subWin, page: rawSub.page} : null;
        const isMain = mainWin !== null && event.source === mainWin;
        const isSub = sub !== null && event.source === sub.window;
        if (!isMain && !isSub) return;

        const data = event.data as PageMessage | null;
        if (typeof data !== "object" || data === null) return;

        if (data.type === "nbdev:ready") {
            // 页面刚载入（换了、刷新了）：上一份报的层都没了。
            syncPageLayers(isMain ? "main" : "sub", 0);
            if (isMain) {
                mainReady = true;
                sendContextTo(mainWin);
                sendMainState();
                if (options.annotateMode?.value && !sub) {
                    postTo(mainWin, {type: "nbdev:annotate-mode", active: annotatable()});
                }
            } else if (sub) {
                readySubpageWindow = sub.window;
                postTo(sub.window, {type: "nbdev:subpage", page: sub.page});
                sendContextTo(sub.window);
                sendSubpageState();
                if (options.annotateMode?.value) {
                    postTo(sub.window, {type: "nbdev:annotate-mode", active: annotatable()});
                }
                if (pendingSubpageReveal && pendingSubpageReveal.page === sub.page) {
                    const revealId = pendingSubpageReveal.id;
                    pendingSubpageReveal = null;
                    postTo(sub.window, {type: "nbdev:reveal-annotation", id: revealId});
                }
            }
            return;
        }

        if (data.type === "nbdev:layers") {
            // 页面的脚本能伪造这条消息：层数夹住，免得往历史里垫一长串。
            if (Number.isInteger(data.count) && data.count >= 0) syncPageLayers(isMain ? "main" : "sub", Math.min(data.count, 8));
            return;
        }

        if (data.type === "nbdev:stage-fullscreen") {
            if (typeof data.path === "string" && data.path.trim() !== "") {
                options.onOpenFullscreen?.({path: data.path.trim(), title: typeof data.title === "string" && data.title.trim() !== "" ? data.title.trim() : null});
            }
            return;
        }

        if (data.type === "nbdev:annotation-add") {
            const outcome = acceptPageAnnotationAdd({
                draft: options.draft.value,
                canAnnotate: annotatable(),
                annotation: data.annotation,
                defaultPage: isSub ? sub!.page : null,
            });
            if ("rejected" in outcome) {
                console.warn("评审板页面发来的标注没收：", outcome.rejected);
                sendState();
                return;
            }
            options.draft.value = outcome.draft;
            return;
        }

        if (data.type === "nbdev:annotation-update") {
            const outcome = acceptPageAnnotationUpdate({draft: options.draft.value, canAnnotate: annotatable(), id: data.id, note: data.note});
            if ("rejected" in outcome) {
                console.warn("评审板页面发来的标注修改没收：", outcome.rejected);
                sendState();
                return;
            }
            options.draft.value = outcome.draft;
            return;
        }

        if (data.type === "nbdev:annotation-remove") {
            const outcome = acceptPageAnnotationRemove({draft: options.draft.value, canAnnotate: annotatable(), id: data.id});
            if ("rejected" in outcome) {
                console.warn("评审板页面发来的标注删除没收：", outcome.rejected);
                sendState();
                return;
            }
            options.draft.value = outcome.draft;
            return;
        }

        if (data.type === "nbdev:annotation-status") {
            const page = typeof data.page === "string" && data.page.trim() !== "" ? data.page.trim() : isSub ? sub!.page : null;
            const missingIds = Array.isArray(data.missingIds) ? data.missingIds.filter((id): id is string => typeof id === "string") : [];
            options.onMissingChange?.(page, missingIds);
            return;
        }

        if (data.type === "nbdev:annotate-exit") {
            lastSyncedMode = false;
            if (options.annotateMode) options.annotateMode.value = false;
            options.onAnnotateExit?.();
            return;
        }

        if (data.type === "nbdev:page-error") {
            if (typeof data.message === "string" && data.message.trim() !== "") {
                options.onPageError?.(data.message.trim().slice(0, 200));
            }
            return;
        }

        if (data.type === "nbdev:lightbox-open") {
            const sanitized = sanitizeLightboxGallery(data.gallery, data.activeIndex, isSub ? sub!.page : null);
            if (sanitized) options.onLightboxOpen?.(sanitized);
            return;
        }

        if (data.type === "nbdev:lab-ensure") {
            const requestId = typeof data.requestId === "string" ? data.requestId.trim() : "";
            if (requestId === "" || requestId.length > 64) return;
            const checkout = typeof data.checkout === "string" && data.checkout.trim() !== "" ? data.checkout.trim().slice(0, 128) : null;
            const targetWin = isMain ? mainWin : sub!.window;
            options.onLabEnsure?.({
                requestId,
                checkout,
                forceLowMem: data.forceLowMem === true,
                retry: data.retry === true,
                reply: (status) => postTo(targetWin, {type: "nbdev:lab-status", ...status}),
            });
            return;
        }

        if (data.type === "nbdev:lab-fullscreen") {
            const safeUrl = sanitizeLabFullscreenUrl(data.url);
            if (!safeUrl) return;
            const openExternalUrl = sanitizeLabFullscreenUrl(data.openExternalUrl);
            const title = typeof data.title === "string" && data.title.trim() !== "" ? data.title.trim().slice(0, 120) : null;
            options.onLabFullscreen?.({url: safeUrl, title, openExternalUrl, followTheme: data.followTheme === true});
            return;
        }

        if (!isMain) return;
        const questions = options.questions();
        if (!questions) return;

        if (data.type === "nbdev:attach") {
            if (!options.onAttach) return;
            const outcome = acceptPageAttachment({
                questions,
                disabledReason: options.disabledReason(),
                id: data.id,
                name: data.name,
                mime: data.mime,
                data: data.data,
                field: data.field,
                selectionStart: data.selectionStart,
                selectionEnd: data.selectionEnd,
                followLast: data.followLast,
            });
            if ("rejected" in outcome) {
                console.warn("评审板页面发来的图片没收：", outcome.rejected);
                return;
            }
            options.onAttach(outcome.questionId, outcome.file, outcome.cursor);
            return;
        }

        if (data.type === "nbdev:comment") {
            const outcome = acceptPageComment({questions, draft: options.draft.value, disabledReason: options.disabledReason(), id: data.id, text: data.text});
            if ("rejected" in outcome) {
                console.warn("评审板页面发来的说明没收：", outcome.rejected);
                sendState();
                return;
            }
            options.draft.value = outcome.draft;
            return;
        }

        if (data.type !== "nbdev:draft") return;
        const outcome = acceptPageDraft({questions, draft: options.draft.value, disabledReason: options.disabledReason(), id: data.id, value: data.value});
        if ("rejected" in outcome) {
            console.warn("评审板页面发来的取值没收：", outcome.rejected);
            // 页面上的控件可能已经显示了没收的取值：重发一份题表，让它回到草稿里的样子。
            sendState();
            return;
        }
        options.draft.value = outcome.draft;
    }

    window.addEventListener("message", onMessage);
    onScopeDispose(() => {
        window.removeEventListener("message", onMessage);
        syncPageLayers("main", 0);
        syncPageLayers("sub", 0);
    });
    watch(() => unwrapWindow(options.frame()), () => syncPageLayers("main", 0));
    watch([() => options.questions(), () => options.disabledReason(), annotatable, options.draft, () => options.submittedAnnotations?.()], sendState, {deep: true});
    if (options.context) watch(() => options.context!(), sendContext, {deep: true});
    if (options.annotateMode) {
        watch(options.annotateMode, (active) => {
            if (lastSyncedMode === active) return;
            pushAnnotateMode(active, false);
        });
    }
    if (options.subpageFrame) {
        watch(() => unwrapWindow(options.subpageFrame!()?.window), (win) => {
            if (win !== readySubpageWindow) {
                readySubpageWindow = null;
                syncPageLayers("sub", 0);
            }
            if (win === null && options.annotateMode?.value && mainReady) {
                postTo(unwrapWindow(options.frame()), {type: "nbdev:annotate-mode", active: annotatable()});
            }
        });
    }
    return {
        reveal: (id) => postTo(unwrapWindow(options.frame()), {type: "nbdev:reveal", id}),
        setAnnotateMode,
        revealAnnotation,
        notifyLightboxClosed() {
            const rawSub = options.subpageFrame?.();
            const subWin = unwrapWindow(rawSub?.window);
            if (subWin && readySubpageWindow === subWin) postTo(subWin, {type: "nbdev:lightbox-closed"});
            else if (mainReady) postTo(unwrapWindow(options.frame()), {type: "nbdev:lightbox-closed"});
        },
        notifyAttachInserted(id, field, value, caret) {
            if (mainReady) postTo(unwrapWindow(options.frame()), {type: "nbdev:attach-inserted", id, field, value, caret});
        },
    };
}
