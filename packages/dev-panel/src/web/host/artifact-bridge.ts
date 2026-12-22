import {onScopeDispose, watch, type Ref} from "vue";
import {ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES} from "../../core/attachments.js";
import {MAX_TEXT_ANSWER_LENGTH, validateAnswerValue} from "../../core/questions.js";
import {problemText} from "../../core/problem-text.js";
import {controlCharProblem} from "../../core/text-rules.js";
import type {BridgeContext, BridgePin, BridgeQuestion, PageMessage, ShellMessage} from "../bridge/protocol.js";
import {answerText, groupQuestions, isBlankAnswer, setDraftValue, type AnswerDraft} from "./answers.js";
import type {QuestionState} from "./types.js";

/**
 * 产物页与评审板页面里的桥接对话（t23、t25）：把题表、草稿、上下文与图钉发给页面，收页面发来的草稿取值、
 * 单题批注、图钉与全屏预览请求，校验后更新草稿或舞台状态。
 * 页面是会话写的，它的脚本能伪造任何一条消息，所以页面只能改草稿：提交仍在侧栏里按，开发者提交前看得见改了什么。
 * 消息的形状见 `bridge/protocol.ts`，合同见 docs/panel.md 的“页面里作答”与“评审板交互 SDK”。
 */

const PINS_HEADER = "--- 图钉批注 ---";
const MAX_PIN_LABEL_LENGTH = 80;
const MAX_PIN_NOTE_LENGTH = 500;
let pinSequence = 0;

/** 发给页面的题表：这一版里待答与已答的题；之前几版的、已关闭的题不发（页面上已经没有，或者不再收答复）。 */
export function bridgeQuestions(questions: readonly QuestionState[], draft: AnswerDraft): BridgeQuestion[] {
    const {pending, answered} = groupQuestions(questions);
    const entry = (state: QuestionState, kind: BridgeQuestion["state"]): BridgeQuestion => {
        const {id, type, label, options, required, recommend} = state.question;
        const changed = kind === "pending" && draft.touched[id] === true;
        return {
            id, type, label, options, required, recommend, state: kind,
            value: changed ? draft.values[id] ?? null : null,
            changed,
            answerText: kind === "answered" ? answerText(state.question, state.answer?.value) : null,
            comment: draft.comments[id] ?? "",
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

/**
 * 页面里贴了一张图（事项 #86）：合格就返回要上传的文件与它附在哪（题号，或 null 表示备注），不合格返回原因。
 * 只收附在这一版里待答的题或备注上的图（已答的题在侧栏“改答”时再贴），表单只读时不收；种类与大小先按声明查一道，
 * 上传时服务端再按文件头认一遍。
 */
export function acceptPageAttachment(input: {questions: readonly QuestionState[]; disabledReason: string | null; id: unknown; name: unknown; mime: unknown; data: unknown}): {questionId: string | null; file: File} | {rejected: string} {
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
    return {questionId: input.id as string | null, file: new File([data], name, {type: mime})};
}

/** 把图钉批注列表汇总到整份草稿备注（`draft.note`）末尾的固定分区里，保留开发者自己手写的备注正文。 */
export function syncPinsToNote(existingNote: string, pins: readonly BridgePin[]): string {
    const markerIndex = existingNote.indexOf(PINS_HEADER);
    const manual = (markerIndex >= 0 ? existingNote.slice(0, markerIndex) : existingNote).trimEnd();
    if (pins.length === 0) return manual;
    const lines = pins.map((pin, index) => {
        const title = pin.label.trim() !== "" ? pin.label.trim() : `#${index + 1}`;
        return `- [${title} @ ${pin.xPct}%,${pin.yPct}%] ${pin.note}`;
    });
    const block = `${PINS_HEADER}\n${lines.join("\n")}`;
    return manual === "" ? block : `${manual}\n\n${block}`;
}

/** 新增一条图钉批注（页面 SDK 与工具条共用同一份校验与备注汇总逻辑）。 */
export function acceptPagePin(input: {
    draft: AnswerDraft;
    pins: readonly BridgePin[];
    disabledReason: string | null;
    pin: unknown;
}): {pins: BridgePin[]; draft: AnswerDraft} | {rejected: string} {
    if (input.disabledReason !== null) return {rejected: `表单现在只读：${input.disabledReason}`};
    if (typeof input.pin !== "object" || input.pin === null) return {rejected: "图钉参数必须是对象"};
    const raw = input.pin as Record<string, unknown>;
    const xPct = Number(raw.xPct);
    const yPct = Number(raw.yPct);
    if (!Number.isFinite(xPct) || !Number.isFinite(yPct)) return {rejected: "图钉坐标不是合法数字"};
    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    const note = typeof raw.note === "string" ? raw.note.trim() : "";
    if (note === "") return {rejected: "图钉批注不能为空"};
    if (label.length > MAX_PIN_LABEL_LENGTH) return {rejected: `图钉标签超过 ${MAX_PIN_LABEL_LENGTH} 字`};
    if (note.length > MAX_PIN_NOTE_LENGTH) return {rejected: `图钉批注超过 ${MAX_PIN_NOTE_LENGTH} 字`};
    const labelProblem = label === "" ? null : controlCharProblem(label, false);
    if (labelProblem) return {rejected: `图钉标签${problemText(labelProblem)}`};
    const noteProblem = controlCharProblem(note, false);
    if (noteProblem) return {rejected: `图钉批注${problemText(noteProblem)}`};
    pinSequence += 1;
    const nextPin: BridgePin = {
        id: `pin-${pinSequence}`,
        xPct: Math.min(100, Math.max(0, Math.round(xPct * 10) / 10)),
        yPct: Math.min(100, Math.max(0, Math.round(yPct * 10) / 10)),
        label,
        note,
    };
    const nextPins = [...input.pins, nextPin];
    return {pins: nextPins, draft: {...input.draft, note: syncPinsToNote(input.draft.note, nextPins)}};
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

export type ArtifactBridgeOptions = {
    /** 产物页的 iframe 的窗口；还没挂上时是 null。只收它发来的消息、只往它发。 */
    frame: () => Window | null;
    /** 现在的题表；没有可答的表单（还没发布、Work 级产物）时是 null，页面里不画控件。 */
    questions: () => readonly QuestionState[] | null;
    draft: Ref<AnswerDraft>;
    /** 不能答的原因（看的不是最新一版、产物已关闭、主工作区不能写、正在提交）；有值时页面里的控件只读、草稿消息丢掉。 */
    disabledReason: () => string | null;
    /** 推送给页面的只读上下文（明暗、产物元信息与在跑开发服务）；可选。 */
    context?: () => BridgeContext | null;
    /** 当前产物画布上的图钉列表；可选，提供后会与页面 `nbdev.pins` 双向同步并汇总进草稿备注。 */
    pins?: Ref<BridgePin[]>;
    /** 页面调用 `nbdev.stage.openFullscreen` 时触发；由宿主校验并打开全屏预览层。 */
    onOpenFullscreen?: (target: {path: string; title: string | null}) => void;
    /** 页面里贴了一张图且校验通过（`acceptPageAttachment`）：宿主上传，传好的写进草稿；可选，没给时页面贴的图丢掉。 */
    onAttach?: (questionId: string | null, file: File) => void;
};

/**
 * 在产物页上挂一次：页面发 `ready` 之后才往它发上下文与题表（页面换了、刷新了会再发 `ready`），之后题表、草稿、上下文、图钉或只读原因一变就重发。
 * 只认 `event.source` 是这个 iframe 的消息：沙箱 iframe 是不透明来源，`event.origin` 总是 "null"，认不出是谁。
 */
export function useArtifactBridge(options: ArtifactBridgeOptions): {reveal: (id: string) => void} {
    let ready = false;
    function send(message: ShellMessage): void {
        // 草稿是响应式代理，结构化克隆不了：转成普通 JSON。iframe 是不透明来源，`targetOrigin` 只能写 "*"。
        options.frame()?.postMessage(JSON.parse(JSON.stringify(message)) as ShellMessage, "*");
    }
    function sendContext(): void {
        if (!ready || !options.context) return;
        const context = options.context();
        if (context) send({type: "nbdev:context", context});
    }
    function sendState(): void {
        if (!ready) return;
        const questions = options.questions();
        send({
            type: "nbdev:state",
            questions: questions ? bridgeQuestions(questions, options.draft.value) : [],
            disabledReason: options.disabledReason(),
            note: options.draft.value.note,
            pins: options.pins ? options.pins.value : [],
            noteAttachments: options.draft.value.attachments.filter((attachment) => attachment.questionId === null).length,
        });
    }
    function onMessage(event: MessageEvent): void {
        const frame = options.frame();
        if (frame === null || event.source !== frame) return;
        const data = event.data as PageMessage | null;
        if (typeof data !== "object" || data === null) return;
        if (data.type === "nbdev:ready") {
            ready = true;
            sendContext();
            sendState();
            return;
        }
        if (data.type === "nbdev:stage-fullscreen") {
            if (typeof data.path === "string" && data.path.trim() !== "") {
                options.onOpenFullscreen?.({path: data.path.trim(), title: typeof data.title === "string" && data.title.trim() !== "" ? data.title.trim() : null});
            }
            return;
        }
        if (data.type === "nbdev:pin-add") {
            if (!options.pins) return;
            const outcome = acceptPagePin({draft: options.draft.value, pins: options.pins.value, disabledReason: options.disabledReason(), pin: data.pin});
            if ("rejected" in outcome) {
                console.warn("评审板页面发来的图钉没收：", outcome.rejected);
                sendState();
                return;
            }
            options.pins.value = outcome.pins;
            options.draft.value = outcome.draft;
            return;
        }
        const questions = options.questions();
        if (!questions) return;
        if (data.type === "nbdev:attach") {
            if (!options.onAttach) return;
            const outcome = acceptPageAttachment({questions, disabledReason: options.disabledReason(), id: data.id, name: data.name, mime: data.mime, data: data.data});
            if ("rejected" in outcome) {
                console.warn("评审板页面发来的图片没收：", outcome.rejected);
                return;
            }
            options.onAttach(outcome.questionId, outcome.file);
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
    onScopeDispose(() => window.removeEventListener("message", onMessage));
    watch([() => options.questions(), () => options.disabledReason(), options.draft, () => options.pins?.value], sendState, {deep: true});
    if (options.context) watch(() => options.context!(), sendContext, {deep: true});
    return {reveal: (id) => send({type: "nbdev:reveal", id})};
}
