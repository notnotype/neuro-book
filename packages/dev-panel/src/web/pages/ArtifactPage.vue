<script setup lang="ts">
import type {SplitterGestureState} from "@notnotype/nb-layout";
import {Splitter, type SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {AlertDialog, Button, DropdownMenu, IconButton, Input, Popover, SegmentedControl, Select, Tooltip, type DropdownMenuItemData, type SegmentedControlOption} from "@notnotype/nb-ui/components";
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRouter} from "vue-router";
import {formatAnnotationLine, type AnswerAnnotation} from "../../core/annotations.js";
import {taskLabel, workLabel} from "../host/format.js";
import {sendJson} from "../host/api.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {taskHref} from "../host/routes.js";
import {useNotifyActions} from "../host/notify-actions.js";
import type {ArtifactPageData, Meta, NotifyData, RunsData, WriteData} from "../host/types.js";
import type {BridgeAnnotationInput, BridgeContext, LightboxImageItem} from "../bridge/protocol.js";
import {useAnswerDraft} from "../host/answer-draft.js";
import {useAnswerUploads} from "../host/answer-uploads.js";
import {acceptPageAnnotationAdd, acceptPageAnnotationRemove, acceptPageAnnotationUpdate, resolveArtifactSubpageUrl, useArtifactBridge} from "../host/artifact-bridge.js";
import {ARTIFACT_VIEWPORTS, type ArtifactViewport} from "../host/artifact-stage.js";
import {openBackLayer, useBackLayer} from "../host/back-layers.js";
import {currentTheme} from "../host/theme.js";
import {answerText, chosenQuestions, groupQuestions} from "../host/answers.js";
import {readAnswerPanelCollapsed, readAnswerPanelWidth, writeAnswerPanelCollapsed, writeAnswerPanelWidth} from "../host/prefs.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import {useTopbarTooltips} from "../host/topbar-tooltips.js";
import {failureNotice, successNotice, useWrite, type Notice} from "../host/writes.js";
import AnnotationList from "../parts/AnnotationList.vue";
import AnswerForm from "../parts/AnswerForm.vue";
import AnswerHistory from "../parts/AnswerHistory.vue";
import ArtifactFrame from "../parts/ArtifactFrame.vue";
import ArtifactLightbox from "../parts/ArtifactLightbox.vue";
import DeveloperMessageDialog from "../parts/DeveloperMessageDialog.vue";
import LoadState from "../parts/LoadState.vue";
import NotifyStatus from "../parts/NotifyStatus.vue";
import QuestionPanel from "../parts/QuestionPanel.vue";
import ScreenConfirmDialog from "../parts/ScreenConfirmDialog.vue";
import ShellStatus from "../parts/ShellStatus.vue";
import WriteResult from "../parts/WriteResult.vue";

/**
 * 产物页（t27 评审画布升级）：
 * - 从上到下只有一条 ≤48px（44px）的顶栏：返回与标题、版本、标注、看法、全屏、答题栏开关、更多，
 *   以及收成图标的全局搜索、通知与状态（合并“代码已更新”）和明暗切换。
 * - 产物内容贴边铺满，无圆角框与外留白；无待答题也无草稿时答题栏缺省收起，开发者显式开合后记住选择。
 * - 统一页内结构化标注（取代旧图钉），任何产物（含 0 题评审板、内嵌原型、全屏子页）均可用。
 * - 宽屏用 nb-layout `Splitter` 并排页面与答题栏；窄屏同一 `Splitter` 把未选中的一块收成 0，切换不重载 iframe。
 */
const props = defineProps<{workId: string; taskId: string; artifactId: string}>();
const router = useRouter();
const shell = inject(SHELL_HEADER_KEY, null);
const draftTarget = `${props.workId}/${props.taskId}/${props.artifactId}`;

const version = ref<number | null>(null);
const viewport = ref<ArtifactViewport>("auto");
const fullscreen = ref(false);
const annotateMode = ref(false);
const annotateOpenedByKeyboard = ref(false);
const searchOpen = ref(false);
const searchInputWrap = ref<HTMLElement | null>(null);
const annotateBtnWrap = ref<HTMLElement | null>(null);
const topbarEl = ref<HTMLElement | null>(null);
const topbarTooltips = useTopbarTooltips(topbarEl);

const fullscreenSubpage = ref<{url: string; title: string; page: string} | null>(null);
const lightbox = ref<{gallery: LightboxImageItem[]; activeIndex: number} | null>(null);
const knownSubpages = new Set<string>();
const missingByPage = ref<Record<string, string[]>>({});
const missingAnnotationIds = computed(() => new Set(Object.values(missingByPage.value).flat()));

watch([() => props.workId, () => props.taskId, () => props.artifactId], () => {
    version.value = null;
    viewport.value = "auto";
    fullscreen.value = false;
    annotateMode.value = false;
    fullscreenSubpage.value = null;
    lightbox.value = null;
    knownSubpages.clear();
    missingByPage.value = {};
});
// 换版本时收起放大层与全屏子页：它们画的是换之前收集的图与页面。
watch(version, () => {
    lightbox.value = null;
    fullscreenSubpage.value = null;
});

// 外壳收到 `/` 或 `Ctrl+K` 时展开搜索浮层并聚焦输入框。
watch(() => shell?.searchShortcutTick.value ?? 0, (tick, prev) => {
    if (tick === prev || tick === 0) return;
    searchOpen.value = true;
});
watch(searchInputWrap, (el) => {
    if (el) el.querySelector("input")?.focus();
});

const artifact = useResource<ArtifactPageData>(() => `/api/artifact/${encodeURIComponent(props.workId)}/${encodeURIComponent(props.taskId)}/${encodeURIComponent(props.artifactId)}${version.value === null ? "" : `?version=${version.value}`}`, ["records"]);
const data = computed(() => artifact.data.value);
const versionOptions = computed(() => [...(data.value?.versions ?? [])].reverse().map((entry) => ({value: String(entry), label: entry === data.value?.latestVersion ? `v${entry}（最新）` : `v${entry}`})));
const upHref = computed(() => (props.taskId === "-" ? "/artifacts" : taskHref(props.workId, props.taskId)));
const upLabel = computed(() => (props.taskId === "-" ? "返回产物列表" : `返回 ${workLabel(props.workId)} / ${taskLabel(props.taskId)}`));

const meta = useResource<Meta>(() => "/api/meta", ["records"]);
const runs = useResource<RunsData>(() => "/api/runs", ["activity"]);
const write = useWrite();
const notice = ref<Notice | null>(null);
const formErrors = ref<Record<string, string>>({});

const {draft: answerDraft, clear: clearDraftOnly} = useAnswerDraft(draftTarget);
const uploads = useAnswerUploads(answerDraft);
function clearAnswerDraft(): void {
    uploads.reset();
    clearDraftOnly();
}

const showForm = computed(() => data.value !== undefined && data.value !== null && data.value.ref.taskId !== null && data.value.state !== "unpublished");
const answerDisabled = computed(() => {
    const current = data.value;
    if (!current) return null;
    const writable = meta.data.value?.mainWritable;
    if (writable && !writable.ok) return `主工作区现在不能写（${writable.message ?? writable.code}）`;
    if (current.source === "branch") return `记录在分支 ${current.branch ?? ""} 上维护，在那里答或先迁移`;
    if (current.state === "closed") return "产物已关闭，不能再答";
    if (current.version !== current.latestVersion) return `只能对最新一版（v${current.latestVersion}）答复；切回最新一版再答`;
    return null;
});
const frame = ref<InstanceType<typeof ArtifactFrame> | null>(null);
const bridgeDisabledReason = computed(() => answerDisabled.value ?? (write.pending.value ? "正在提交" : null));
const canAnnotate = computed(() => Boolean(data.value?.pageUrl) && bridgeDisabledReason.value === null);
const submittedAnnotations = computed(() => (data.value?.answers ?? []).flatMap((answer) => answer.annotations ?? []));
const draftAnnotations = computed(() => answerDraft.value.annotations);

const bridgeContext = computed<BridgeContext>(() => ({
    theme: currentTheme.value,
    workId: props.workId,
    taskId: props.taskId === "-" ? null : props.taskId,
    artifactId: props.artifactId,
    version: data.value?.version ?? null,
    devUrls: (runs.data.value?.procs ?? []).filter((run) => run.state === "running" && run.url !== null).map((run) => run.url!),
}));

function openSubpageFullscreen(target: {path: string; title: string | null}): void {
    const pageUrl = data.value?.pageUrl;
    if (!pageUrl) return;
    const resolved = resolveArtifactSubpageUrl(pageUrl, target.path);
    if (!resolved) {
        console.warn("评审板请求的全屏路径被拒绝：", target.path);
        return;
    }
    const cleanPage = target.path.trim().replace(/^\.\//u, "");
    knownSubpages.add(cleanPage);
    fullscreenSubpage.value = {url: resolved, title: target.title ?? cleanPage, page: cleanPage};
}

function addLightboxAnnotation(annotation: BridgeAnnotationInput): void {
    const outcome = acceptPageAnnotationAdd({draft: answerDraft.value, canAnnotate: canAnnotate.value, annotation});
    if ("draft" in outcome) answerDraft.value = outcome.draft;
}
function updateDraftAnnotation(id: string, text: string): void {
    const outcome = acceptPageAnnotationUpdate({draft: answerDraft.value, canAnnotate: canAnnotate.value, id, note: text});
    if ("draft" in outcome) answerDraft.value = outcome.draft;
}
function removeDraftAnnotation(id: string): void {
    const outcome = acceptPageAnnotationRemove({draft: answerDraft.value, canAnnotate: canAnnotate.value, id});
    if ("draft" in outcome) answerDraft.value = outcome.draft;
}
function closeLightbox(): void {
    lightbox.value = null;
    bridge.notifyLightboxClosed();
}

const bridge = useArtifactBridge({
    frame: () => frame.value?.contentWindow() ?? null,
    subpageFrame: () => {
        const sub = fullscreenSubpage.value;
        const win = frame.value?.subpageContentWindow() ?? null;
        return sub && win ? {window: win, page: sub.page} : null;
    },
    questions: () => (showForm.value ? data.value?.questions ?? null : null),
    draft: answerDraft,
    submittedAnnotations: () => submittedAnnotations.value,
    disabledReason: () => bridgeDisabledReason.value,
    canAnnotate: () => canAnnotate.value,
    annotateMode,
    context: () => bridgeContext.value,
    onOpenFullscreen: openSubpageFullscreen,
    onAttach: (questionId, file) => void uploads.add(questionId, [file]),
    onMissingChange(page, missingIds) {
        const key = page ?? "__main__";
        missingByPage.value = {...missingByPage.value, [key]: missingIds};
    },
    onAnnotateExit() {
        annotateMode.value = false;
        const restore = annotateOpenedByKeyboard.value;
        annotateOpenedByKeyboard.value = false;
        if (restore) void nextTick(() => annotateBtnWrap.value?.querySelector("button")?.focus());
    },
    onLightboxOpen(payload) {
        lightbox.value = {gallery: payload.gallery, activeIndex: payload.activeIndex};
    },
    openLayer: openBackLayer,
});

function toggleAnnotateMode(viaKeyboard = false): void {
    if (!canAnnotate.value) return;
    const next = !annotateMode.value;
    annotateOpenedByKeyboard.value = next && viaKeyboard;
    if (next) {
        if (!wide.value) mobileView.value = "page";
        frame.value?.focusFrame();
    }
    bridge.setAnnotateMode(next, {focus: next && viaKeyboard});
}

function revealAnnotation(ann: AnswerAnnotation): void {
    if (!wide.value) mobileView.value = "page";
    const targetPage = ann.target.page;
    if (targetPage && fullscreenSubpage.value?.page !== targetPage && knownSubpages.has(targetPage)) {
        openSubpageFullscreen({path: targetPage, title: targetPage});
    }
    bridge.revealAnnotation(ann.id, targetPage);
}

const isQuestionSet = computed(() => data.value?.ref.artifactId === "questions");
const closeLabel = computed(() => (isQuestionSet.value ? "撤回没答的题" : "关闭评审"));
const pendingCount = computed(() => (data.value ? groupQuestions(data.value.questions).pending.length : 0));
const canClose = computed(() => showForm.value && answerDisabled.value === null && (!isQuestionSet.value || pendingCount.value > 0));
const closeAsking = ref(false);
const closeMessage = computed(() => {
    const pending = pendingCount.value === 0 ? "没有没答的题" : `没答的 ${pendingCount.value} 道题会撤回，不再进收件箱`;
    return `${pending}；已答的留着，表单里填了没交的会清掉。${isQuestionSet.value ? "" : "会话要继续问时重新发布就会打开。"}在等答复的会话会醒来，看到这块评审关了。`;
});
async function closeReview(): Promise<string | null> {
    const current = data.value;
    if (!current?.ref.taskId) return `没有可${closeLabel.value}的评审`;
    notice.value = null;
    const outcome = await write.run((writeId) => sendJson<WriteData>("POST", "/api/artifact-close", {workId: current.ref.workId, taskId: current.ref.taskId, artifactId: current.ref.artifactId}, writeId));
    artifact.reload();
    if (!outcome.ok) {
        const {message, items} = failureNotice("", outcome.failure);
        return `没有${closeLabel.value}：${[message, ...items].join("；")}`;
    }
    notice.value = successNotice(isQuestionSet.value ? "撤回了没答的题" : "评审关了", outcome.body);
    annotateMode.value = false;
    clearAnswerDraft();
    return null;
}
async function runNotifyConfirm(): Promise<null> {
    await notifyActions.confirmRun();
    return null;
}

const notify = useResource<NotifyData>(() => (data.value?.ref.taskId ? `/api/notify?workId=${encodeURIComponent(data.value.ref.workId)}&taskId=${encodeURIComponent(data.value.ref.taskId)}` : null), ["notify", "sessions"]);
const notifyActions = useNotifyActions(() => notify.reload());
const lastAnswerId = ref<string | null>(null);
const answerJobs = computed(() => (notify.data.value?.jobs ?? []).filter((job) => [...job.answers, ...job.legacy].some((entry) => entry.answerId === lastAnswerId.value)));
const answerAttempts = computed(() => (notify.data.value?.recent ?? []).filter((attempt) => lastAnswerId.value !== null && attempt.answers.includes(lastAnswerId.value)));
const autoOpened = new Set<string>();
watch(answerJobs, (jobs) => {
    const job = jobs.find((entry) => entry.state === "replaced");
    if (!job || lastAnswerId.value === null || autoOpened.has(lastAnswerId.value)) return;
    autoOpened.add(lastAnswerId.value);
    notifyActions.openReplaced(job);
});

type AnswerInput = {
    values: Record<string, unknown>;
    comments: Record<string, string>;
    note: string | null;
    attachments: Array<{uploadId: string; questionId: string | null}>;
    annotations: AnswerAnnotation[];
};
let lastAnswer: AnswerInput | null = null;
async function submitAnswer(answer: AnswerInput): Promise<void> {
    lastAnswer = answer;
    const current = data.value;
    if (!current?.ref.taskId || current.latestVersion === null) return;
    notice.value = null;
    formErrors.value = {};
    const body = {
        workId: current.ref.workId,
        taskId: current.ref.taskId,
        artifactId: current.ref.artifactId,
        version: current.latestVersion,
        values: answer.values,
        comments: answer.comments,
        note: answer.note,
        attachments: answer.attachments,
        ...(answer.annotations.length > 0 ? {annotations: answer.annotations} : {}),
    };
    const outcome = await write.run((writeId) => sendJson<WriteData>("POST", "/api/answers", body, writeId));
    if (outcome.ok) {
        const summary = Object.entries(answer.values).map(([id, value]) => {
            const question = current.questions.find((state) => state.question.id === id)?.question;
            const comment = answer.comments[id]?.trim();
            const text = question ? `${question.label}：${answerText(question, value)}` : `${id}：${String(value)}`;
            return comment ? `${text}（${comment}）` : text;
        });
        for (const [id, comment] of Object.entries(answer.comments)) {
            if (Object.hasOwn(answer.values, id) || comment.trim() === "") continue;
            const question = current.questions.find((state) => state.question.id === id)?.question;
            summary.push(`${question?.label ?? id}（说明）：${comment.trim()}`);
        }
        for (const ann of answer.annotations) {
            summary.push(`标注：${formatAnnotationLine(ann)}`);
        }
        const valueCount = Object.keys(answer.values).length;
        const annCount = answer.annotations.length;
        const hasNote = answer.note !== null && answer.note.trim() !== "";
        const title = valueCount > 0 && annCount > 0
            ? `答了 ${valueCount} 题 · ${annCount} 条标注`
            : valueCount > 0
                ? `答了 ${valueCount} 题`
                : annCount > 0
                    ? `提交了 ${annCount} 条标注`
                    : summary.length > 0 || hasNote
                        ? "已提交说明/备注"
                        : answer.attachments.length > 0
                            ? "已提交图片"
                            : "已跳过并提交";
        if (hasNote && valueCount === 0) summary.push(`备注：${answer.note!.trim()}`);
        if (answer.attachments.length > 0) summary.push(`图片 ${answer.attachments.length} 张`);
        notice.value = {...successNotice(title, outcome.body), items: summary};
        lastAnswerId.value = (outcome.body.data as WriteData & {answer?: {answerId: string}}).answer?.answerId ?? null;
        notify.reload();
        bridge.setAnnotateMode(false);
        missingByPage.value = {};
        clearAnswerDraft();
        artifact.reload();
        return;
    }
    const {failure} = outcome;
    const problems = Array.isArray(failure.details.problems) ? failure.details.problems as Array<{questionId: string; reason: string}> : [];
    formErrors.value = Object.fromEntries([...problems.map((problem) => [problem.questionId, problem.reason]), ...(typeof failure.details.questionId === "string" ? [[failure.details.questionId, failure.message]] : [])]);
    const {pending, answered} = groupQuestions(current.questions);
    const answerable = new Set([...pending, ...answered].map((state) => state.question.id));
    notice.value = failure.action === "unknown"
        ? {...failureNotice("结果未知", failure), message: `${failure.message}。已重新载入，看上面“已答”里有没有这次的答复`}
        : failureNotice("答复没有提交", failure, answerable);
    if (failure.action === "reload" || failure.action === "unknown") artifact.reload();
}

const navigate = (href: string) => void router.push(href);

/** 宽屏（≥1024px）：页面与答题栏并排；窄屏（含 390px）：通过顶栏按钮切换，不另占一行标签栏。 */
const wideQuery = window.matchMedia("(min-width: 1024px)");
const wide = ref(wideQuery.matches);
const onWideChange = (event: MediaQueryListEvent) => (wide.value = event.matches);
wideQuery.addEventListener("change", onWideChange);
onBeforeUnmount(() => wideQuery.removeEventListener("change", onWideChange));

const compactQuery = window.matchMedia("(max-width: 639px)");
const compactViewport = ref(compactQuery.matches);
const onCompactChange = (event: MediaQueryListEvent) => (compactViewport.value = event.matches);
compactQuery.addEventListener("change", onCompactChange);
onBeforeUnmount(() => compactQuery.removeEventListener("change", onCompactChange));

const PAGE_PANEL = "页面";
const ANSWER_PANEL = "答题";
const answerWidth = ref(readAnswerPanelWidth());
const savedCollapsed = readAnswerPanelCollapsed(draftTarget);
const userToggledAnswer = ref(savedCollapsed !== null);
const answerCollapsed = ref(savedCollapsed ?? true);
const mobileView = ref<"page" | "answer" | null>(null);

/**
 * 答题栏缺省收起规则（t27）：
 * - 产物有页面、且全部待答题都能在页面里答（`origin === "markup" && page !== null`）时缺省收起，把画布宽度留给图文；
 * - 只有存在页面外 `ask` 登记的待答题时才默认展开；
 * - 开发者手动开合过就照他的选择；有草稿时不自动弹出打断浏览，顶栏按钮切换为实色“提交 N”。
 */
watch([() => data.value, () => notice.value !== null], ([current, hasNotice]) => {
    if (!current) return;
    const pendingList = groupQuestions(current.questions).pending;
    const askOnlyPending = pendingList.filter((state) => state.question.origin !== "markup" || state.question.page === null).length;
    const canAnswerInPage = Boolean(current.pageUrl) && askOnlyPending === 0;
    const shouldCollapse = (pendingList.length === 0 || canAnswerInPage) && !hasNotice;
    if (!userToggledAnswer.value) answerCollapsed.value = shouldCollapse;
    if (mobileView.value === null) mobileView.value = shouldCollapse ? "page" : "answer";
}, {immediate: true});

const answerHidden = computed(() => (wide.value ? answerCollapsed.value : mobileView.value !== "answer"));
const pageHidden = computed(() => !wide.value && mobileView.value === "answer");
type PanelCollapse = NonNullable<SplitterPanelConfig["collapse"]>;
const panels = computed<SplitterPanelConfig[]>(() => {
    const answer: SplitterPanelConfig = wide.value
        ? {id: ANSWER_PANEL, defaultSizePx: answerWidth.value, minSizePx: 288, maxSizePx: 720, sizing: "fixed", collapse: {collapsedSize: 0, restoreSize: answerWidth.value, collapseThreshold: 80, expandThreshold: 80, collapsed: answerHidden.value} satisfies PanelCollapse}
        : {id: ANSWER_PANEL, minSizePx: 200, sizing: "weight", collapse: {collapsedSize: 0, restoreSize: 200, collapseThreshold: 80, expandThreshold: 80, collapsed: answerHidden.value} satisfies PanelCollapse};
    if (!data.value?.pageUrl) return [{id: ANSWER_PANEL, sizing: "weight"}];
    // `visible`：产物的全屏就地渲染成 fixed，面板不隔离层级它才盖得住左栏、答题栏与分隔线。
    const page: SplitterPanelConfig = wide.value
        ? {id: PAGE_PANEL, minSizePx: 360, sizing: "weight", overflow: "visible"}
        : {id: PAGE_PANEL, minSizePx: 200, sizing: "weight", overflow: "visible", collapse: {collapsedSize: 0, restoreSize: 200, collapseThreshold: 80, expandThreshold: 80, collapsed: pageHidden.value, toggleable: false} satisfies PanelCollapse};
    return [page, answer];
});
function setAnswerCollapsed(value: boolean): void {
    userToggledAnswer.value = true;
    answerCollapsed.value = value;
    writeAnswerPanelCollapsed(value, draftTarget);
}
function onAnswerGestureEnd(state: SplitterGestureState): void {
    const collapsed = state.collapsed[ANSWER_PANEL];
    if (collapsed !== undefined) setAnswerCollapsed(collapsed);
    const width = state.sizesPx[state.sizesPx.length - 1];
    if (!answerCollapsed.value && width !== undefined && width > 0) {
        answerWidth.value = width;
        writeAnswerPanelWidth(width);
    }
}
const changedCount = computed(() => (data.value ? chosenQuestions(data.value.questions, answerDraft.value).length : 0));
const annotationCount = computed(() => draftAnnotations.value.length);
const hasDraftNote = computed(() => answerDraft.value.note.trim() !== "" || answerDraft.value.attachments.some((attachment) => attachment.questionId === null));
const draftActionCount = computed(() => changedCount.value + annotationCount.value);
const hasDraftAction = computed(() => draftActionCount.value > 0 || hasDraftNote.value);
const sidebarButtonText = computed(() => {
    if (!answerHidden.value) return "收起";
    return hasDraftAction.value ? "提交" : "答题";
});
const sidebarButtonCount = computed(() => {
    if (!answerHidden.value) return 0;
    return hasDraftAction.value ? draftActionCount.value : pendingCount.value;
});
const sidebarButtonTooltip = computed(() => {
    if (!answerHidden.value) return "收起答题栏";
    if (hasDraftAction.value) return draftActionCount.value > 0 ? `打开答题栏核对并提交（${draftActionCount.value} 项）` : "打开答题栏核对并提交";
    return pendingCount.value > 0 ? `展开答题栏（待答 ${pendingCount.value} 题）` : "展开答题栏";
});

function reveal(id: string): void {
    if (!wide.value) mobileView.value = "page";
    bridge.reveal(id);
}
const answerPanel = ref<HTMLElement | null>(null);
async function openAnswer(): Promise<void> {
    if (wide.value) setAnswerCollapsed(false);
    else {
        if (mobileView.value !== "answer") answerOpened.value = true;
        mobileView.value = "answer";
    }
    await nextTick();
    answerPanel.value?.focus({preventScroll: true});
}
// 窄屏上答题栏整个盖住页面：开发者点开的那次算一层；进页面时缺省就停在答题栏的不算，返回照旧离开。
const answerOpened = ref(false);
watch(mobileView, (view) => {
    if (view !== "answer") answerOpened.value = false;
});
useBackLayer(() => !wide.value && answerOpened.value, () => (mobileView.value = "page"));
function toggleSidebar(): void {
    if (wide.value) {
        if (answerCollapsed.value) void openAnswer();
        else setAnswerCollapsed(true);
        return;
    }
    if (mobileView.value === "answer") mobileView.value = "page";
    else void openAnswer();
}

const viewportOptions: SegmentedControlOption[] = ARTIFACT_VIEWPORTS.map((item) => ({
    value: item.id,
    iconClass: item.icon,
    title: item.id === "auto" ? "自适应宽度" : `模拟 ${item.label} 宽度`,
}));

const moreItems = computed<DropdownMenuItemData[]>(() => {
    const items: DropdownMenuItemData[] = [];
    if (data.value?.pageUrl) {
        items.push({id: "open-external", label: "单独打开", iconClass: "i-lucide-external-link"});
    }
    if (canClose.value) {
        items.push({id: "close-review", label: closeLabel.value, iconClass: "i-lucide-circle-x", tone: "danger"});
    }
    if (compactViewport.value) {
        if (data.value?.pageUrl) {
            if (items.length > 0) items.push({id: "sep-view", label: "", separator: true});
            for (const item of ARTIFACT_VIEWPORTS) {
                items.push({id: `viewport:${item.id}`, label: `看法：${item.label}`, type: "radio", group: "viewport", checked: viewport.value === item.id});
            }
            items.push({id: "toggle-fullscreen", label: fullscreen.value ? "退出全屏" : "全屏画布", iconClass: fullscreen.value ? "i-lucide-minimize-2" : "i-lucide-expand"});
        }
        if (shell) {
            if (items.length > 0) items.push({id: "sep-shell", label: "", separator: true});
            items.push({id: "shell-search", label: "全局搜索", iconClass: "i-lucide-search"});
            if (shell.attention.value > 0) items.push({id: "shell-notify", label: `待处理通知 (${shell.attention.value})`, iconClass: "i-lucide-bell"});
            items.push({id: "shell-appearance", label: shell.appearanceLabel.value, iconClass: shell.appearance.value === "dark" ? "i-lucide-moon" : shell.appearance.value === "light" ? "i-lucide-sun" : "i-lucide-sun-moon"});
        }
    }
    return items;
});

function onMoreSelect(id: string): void {
    if (id === "open-external" && data.value?.pageUrl) {
        window.open(data.value.pageUrl, "_blank", "noopener,noreferrer");
        return;
    }
    if (id === "close-review") {
        closeAsking.value = true;
        return;
    }
    if (id.startsWith("viewport:")) {
        viewport.value = id.slice("viewport:".length) as ArtifactViewport;
        return;
    }
    if (id === "toggle-fullscreen") {
        fullscreen.value = !fullscreen.value;
        return;
    }
    if (id === "shell-search") {
        searchOpen.value = true;
        return;
    }
    if (id === "shell-notify") {
        navigate("/live/sessions?view=notify");
        return;
    }
    if (id === "shell-appearance") {
        shell?.cycleAppearance();
    }
}

function submitHeaderSearch(): void {
    if (!shell) return;
    const q = shell.query.value.trim();
    if (q.length < 2) return;
    searchOpen.value = false;
    shell.submitSearch();
}

const isOldVersion = computed(() => data.value !== null && data.value !== undefined && data.value.version !== data.value.latestVersion);
const statusTag = computed<{text: string; title: string; tone: "neutral" | "warning"} | null>(() => {
    const current = data.value;
    if (!current) return null;
    if (current.state === "closed") return {text: "已关闭", title: "产物已关闭", tone: "neutral"};
    if (current.state === "unpublished") return {text: "未发布", title: "还没发布", tone: "warning"};
    if (current.unpublishedChanges) return {text: "有改动", title: "磁盘文件相对最新一版有未发布的改动", tone: "warning"};
    return null;
});
// 宽屏下顶栏已有“答题 N / 实色提交 N”，去掉重复底部条把高度还给内容；仅窄屏（含 390px）保留底部提交条。
const showBottomReminder = computed(() => !wide.value && answerHidden.value && ((showForm.value && (pendingCount.value > 0 || changedCount.value > 0 || hasDraftNote.value)) || annotationCount.value > 0));
const reminderActionLabel = computed(() => {
    if (changedCount.value > 0 && annotationCount.value > 0) return `去提交 ${changedCount.value} 题与 ${annotationCount.value} 条标注`;
    if (changedCount.value > 0) return `去提交 ${changedCount.value} 题`;
    if (annotationCount.value > 0) return showForm.value ? `去提交 ${annotationCount.value} 条标注` : `查看 ${annotationCount.value} 条标注`;
    if (hasDraftNote.value) return "去提交备注";
    return wide.value ? "展开答题栏" : "去答题";
});

// 返回键关的层与 Esc 一致；放大层里的输入框与标注模式在 ArtifactLightbox 里登记，页面里的弹层由桥接报上来。
useBackLayer(() => lightbox.value !== null, closeLightbox);
useBackLayer(() => fullscreen.value, () => (fullscreen.value = false));
useBackLayer(() => fullscreenSubpage.value !== null, () => (fullscreenSubpage.value = null));
useBackLayer(() => annotateMode.value, () => bridge.setAnnotateMode(false));
useBackLayer(() => closeAsking.value, () => (closeAsking.value = false));
useBackLayer(() => notifyActions.compose.value !== null, () => (notifyActions.compose.value = null));
useBackLayer(() => notifyActions.confirm.value !== null, () => (notifyActions.confirm.value = null));

function onKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (lightbox.value) return;
    if (annotateMode.value) {
        event.preventDefault();
        bridge.setAnnotateMode(false);
        return;
    }
    if (fullscreen.value && !fullscreenSubpage.value) {
        event.preventDefault();
        fullscreen.value = false;
    }
}
onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
    <div
        class="nbdev-canvas-page flex h-full min-h-0 flex-col"
        :class="fullscreen ? 'fixed inset-0 z-40' : 'relative'"
        :data-canvas-fullscreen="fullscreen ? 'true' : undefined"
    >
        <!-- 唯一一条顶栏，严格单行 44px（≤48px），无双层堆叠。 -->
        <header
            ref="topbarEl"
            class="nbdev-canvas-bar nbdev-divider flex h-11 shrink-0 items-center gap-1 border-b px-2 select-none"
            data-canvas-topbar="true"
            @click="topbarTooltips.onHeaderClick"
            @pointerover="topbarTooltips.onHeaderPointerOver"
            @pointerleave="topbarTooltips.onHeaderPointerLeave"
            @focusin="topbarTooltips.onHeaderFocusIn"
        >
            <div class="flex min-w-0 flex-1 items-center gap-1">
                <IconButton
                    v-if="shell && shell.narrow.value && !fullscreen"
                    size="sm"
                    icon-class="i-lucide-menu"
                    aria-label="打开导航"
                    data-shell="open-nav"
                    @click="shell.openDrawer()"
                />
                <Tooltip v-else-if="shell && shell.navFolded.value && !fullscreen" text="展开左栏" :disabled="topbarTooltips.suppressed.value">
                    <IconButton
                        size="sm"
                        icon-class="i-lucide-panel-left-open"
                        aria-label="展开左栏"
                        data-shell="expand-nav"
                        @click="shell.expandNav()"
                    />
                </Tooltip>
                <Tooltip :text="upLabel" :disabled="topbarTooltips.suppressed.value">
                    <IconButton
                        size="sm"
                        icon-class="i-lucide-arrow-left"
                        :aria-label="upLabel"
                        data-canvas-action="back"
                        @click="navigate(upHref)"
                    />
                </Tooltip>
                <h1
                    tabindex="-1"
                    class="min-w-0 truncate text-[length:var(--text-sm)] font-semibold text-[var(--text-main)] outline-none"
                    :title="data?.title ?? props.artifactId"
                >
                    {{ data?.title ?? props.artifactId }}
                </h1>
                <span
                    v-if="statusTag"
                    class="hidden shrink-0 rounded-[var(--radius-tag)] px-1.5 py-0.5 text-[length:var(--text-2xs)] font-medium sm:inline-flex"
                    :class="statusTag.tone === 'warning' ? 'bg-[var(--status-warning-bg,var(--bg-subtle))] nbdev-warn' : 'bg-[var(--bg-subtle)] nbdev-secondary'"
                    :title="statusTag.title"
                >
                    {{ statusTag.text }}
                </span>
                <div v-if="data && versionOptions.length > 1" class="hidden w-28 shrink-0 sm:block">
                    <Select
                        size="sm"
                        :model-value="String(data.version)"
                        :options="versionOptions"
                        aria-label="切换版本"
                        @update:model-value="(value: string) => (version = Number(value) === data!.latestVersion ? null : Number(value))"
                    />
                </div>
                <span
                    v-if="isOldVersion && data"
                    class="hidden shrink-0 rounded-[var(--radius-tag)] bg-[var(--status-warning-bg,var(--bg-subtle))] px-1.5 py-0.5 text-[length:var(--text-2xs)] nbdev-warn md:inline-flex"
                    :title="`页面是磁盘上的当前版本，题表是 v${data.version} 的`"
                >
                    题表 v{{ data.version }}
                </span>
            </div>

            <div class="flex shrink-0 items-center gap-1">
                <template v-if="data?.pageUrl">
                    <span ref="annotateBtnWrap" class="inline-flex">
                        <Tooltip :text="canAnnotate ? (annotateMode ? '退出标注（Esc）' : '标注页面') : (bridgeDisabledReason ?? '当前只读，不能标注')" :disabled="topbarTooltips.suppressed.value">
                            <Button
                                v-if="!compactViewport"
                                size="sm"
                                :variant="annotateMode ? 'primary' : 'ghost'"
                                icon-class="i-lucide-highlighter"
                                :disabled="!canAnnotate"
                                :aria-pressed="annotateMode"
                                data-canvas-action="annotate"
                                @click="(e: MouseEvent) => toggleAnnotateMode(e.detail === 0)"
                            >
                                标注<template v-if="annotationCount > 0"> <span class="nbdev-num">{{ annotationCount }}</span></template>
                            </Button>
                            <IconButton
                                v-else
                                size="sm"
                                :variant="annotateMode ? 'primary' : 'default'"
                                icon-class="i-lucide-highlighter"
                                :disabled="!canAnnotate"
                                :aria-label="annotateMode ? '退出标注' : '标注页面'"
                                :aria-pressed="annotateMode"
                                data-canvas-action="annotate"
                                @click="(e: MouseEvent) => toggleAnnotateMode(e.detail === 0)"
                            />
                        </Tooltip>
                    </span>

                    <SegmentedControl
                        v-if="!compactViewport"
                        :model-value="viewport"
                        size="xs"
                        :options="viewportOptions"
                        aria-label="看法宽度"
                        @update:model-value="(value) => (viewport = value as ArtifactViewport)"
                    />

                    <Tooltip v-if="!compactViewport" :text="fullscreen ? '退出全屏（Esc）' : '全屏画布'" :disabled="topbarTooltips.suppressed.value">
                        <IconButton
                            size="sm"
                            :variant="fullscreen ? 'accent' : 'default'"
                            :icon-class="fullscreen ? 'i-lucide-minimize-2' : 'i-lucide-expand'"
                            :aria-label="fullscreen ? '退出全屏' : '全屏画布'"
                            :aria-pressed="fullscreen"
                            data-canvas-action="fullscreen"
                            @click="fullscreen = !fullscreen"
                        />
                    </Tooltip>
                </template>

                <Tooltip v-if="data?.pageUrl" :text="sidebarButtonTooltip" :disabled="topbarTooltips.suppressed.value">
                    <Button
                        size="sm"
                        :variant="!answerHidden ? 'secondary' : hasDraftAction ? 'primary' : 'ghost'"
                        :icon-class="answerHidden ? (hasDraftAction ? 'i-lucide-send-horizontal' : 'i-lucide-panel-right-open') : 'i-lucide-panel-right-close'"
                        :aria-expanded="!answerHidden"
                        aria-controls="nbdev-answer"
                        :aria-label="sidebarButtonTooltip"
                        data-canvas-action="toggle-sidebar"
                        @click="toggleSidebar"
                    >
                        <template v-if="!compactViewport || hasDraftAction">{{ sidebarButtonText }}<template v-if="sidebarButtonCount > 0">{{ " " }}<span class="nbdev-num">{{ sidebarButtonCount }}</span></template></template>
                        <span v-else-if="sidebarButtonCount > 0" class="nbdev-num">{{ sidebarButtonCount }}</span>
                    </Button>
                </Tooltip>

                <DropdownMenu v-if="moreItems.length > 0" :items="moreItems" align="end" @select="onMoreSelect">
                    <Tooltip text="更多" :disabled="topbarTooltips.suppressed.value">
                        <IconButton size="sm" icon-class="i-lucide-ellipsis" aria-label="更多操作" data-canvas-action="more" />
                    </Tooltip>
                </DropdownMenu>
            </div>

            <div v-if="shell && !compactViewport" class="nbdev-divider ml-0.5 flex shrink-0 items-center gap-0.5 border-l pl-1.5">
                <Popover v-model:open="searchOpen" side="bottom" align="end" content-class="w-80 p-2">
                    <template #trigger>
                        <Tooltip text="全局搜索（/ 或 Ctrl+K）" :disabled="searchOpen || topbarTooltips.suppressed.value">
                            <IconButton size="sm" icon-class="i-lucide-search" aria-label="全局搜索（/ 或 Ctrl+K）" data-canvas-action="search" />
                        </Tooltip>
                    </template>
                    <form ref="searchInputWrap" role="search" class="flex items-center gap-1.5" @submit.prevent="submitHeaderSearch">
                        <Input v-model="shell.query.value" size="sm" placeholder="搜索 Work、Task、产物与文件" aria-label="全局搜索" />
                        <Button size="sm" variant="primary" type="submit" :disabled="shell.query.value.trim().length < 2">搜</Button>
                    </form>
                </Popover>

                <ShellStatus
                    compact
                    :lines="shell.statusLines.value"
                    :notices="shell.notices.value"
                    :attention="shell.attention.value"
                    :suppress-tooltip="topbarTooltips.suppressed.value"
                    @navigate="navigate"
                />

                <Tooltip :text="shell.appearanceLabel.value" :disabled="topbarTooltips.suppressed.value">
                    <IconButton
                        size="sm"
                        :icon-class="shell.appearance.value === 'dark' ? 'i-lucide-moon' : shell.appearance.value === 'light' ? 'i-lucide-sun' : 'i-lucide-sun-moon'"
                        :aria-label="shell.appearanceLabel.value"
                        data-canvas-action="appearance"
                        @click="shell.cycleAppearance()"
                    />
                </Tooltip>
            </div>
        </header>

        <!-- 移动端搜索浮层（由“更多 → 全局搜索”或快捷键打开）。 -->
        <div v-if="shell && compactViewport && searchOpen" class="nbdev-canvas-bar nbdev-divider flex shrink-0 items-center gap-1.5 border-b px-2 py-1.5">
            <form ref="searchInputWrap" role="search" class="flex min-w-0 flex-1 items-center gap-1.5" @submit.prevent="submitHeaderSearch">
                <Input v-model="shell.query.value" size="sm" placeholder="搜索 Work、Task、产物与文件" aria-label="全局搜索" />
                <Button size="sm" variant="primary" type="submit" :disabled="shell.query.value.trim().length < 2">搜</Button>
                <IconButton size="sm" icon-class="i-lucide-x" aria-label="关闭搜索" @click="searchOpen = false" />
            </form>
        </div>

        <LoadState v-if="!data" class="p-4" v-bind="loadStateOf(artifact)" label="正在读取产物" :subject="`${props.artifactId} 这个产物`" :up-href="upHref" up-label="回到上一级" @navigate="navigate" @retry="artifact.reload()" />
        <a v-if="data?.pageUrl && wide" href="#nbdev-answer" class="nbdev-skip-local" @click.prevent="openAnswer">{{ showForm ? "跳到答题与标注" : "跳到问题与标注" }}</a>

        <Splitter v-if="data" class="min-h-0 flex-1" :panels="panels" :sash-sizes="[wide && !answerHidden ? 1 : 0]" :disabled="!wide || answerHidden" @gesture-end="onAnswerGestureEnd">
            <template #[`panel-${PAGE_PANEL}`]>
                <div id="nbdev-page-panel" class="flex h-full min-h-0 flex-col" :inert="pageHidden || undefined">
                    <ArtifactFrame
                        v-if="data.pageUrl"
                        ref="frame"
                        v-model:viewport="viewport"
                        class="min-h-0"
                        :src="data.pageUrl"
                        :title="`${data.title ?? props.artifactId} 的页面`"
                        :toolbar="false"
                        :framed="false"
                        :note="null"
                        :annotate-mode="annotateMode"
                        :can-annotate="canAnnotate"
                        :annotation-count="annotationCount"
                        :fullscreen-subpage="fullscreenSubpage"
                        @toggle-annotate="toggleAnnotateMode"
                        @close-fullscreen-subpage="fullscreenSubpage = null"
                    />
                    <div v-if="showBottomReminder" class="nbdev-canvas-reminder nbdev-divider flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-1.5">
                        <span class="nbdev-note nbdev-num">
                            <template v-if="pendingCount > 0">待答 {{ pendingCount }}</template>
                            <template v-if="changedCount > 0"><template v-if="pendingCount > 0"> · </template>已改 {{ changedCount }} 题</template>
                            <template v-if="annotationCount > 0"><template v-if="pendingCount > 0 || changedCount > 0"> · </template>{{ annotationCount }} 条标注</template>
                            <template v-else-if="hasDraftNote && changedCount === 0"><template v-if="pendingCount > 0"> · </template>含备注</template>
                        </span>
                        <Button class="ml-auto" size="sm" :variant="changedCount > 0 || annotationCount > 0 || hasDraftNote ? 'primary' : 'secondary'" :icon-class="wide ? 'i-lucide-panel-right-open' : undefined" @click="openAnswer">{{ reminderActionLabel }}</Button>
                    </div>
                </div>
            </template>
            <template #[`panel-${ANSWER_PANEL}`]>
                <aside id="nbdev-answer" ref="answerPanel" tabindex="-1" class="nbdev-answer-pane nbdev-divider relative h-full min-h-0 min-w-0 overflow-y-auto px-4 pt-4 outline-none [scrollbar-gutter:stable]" :class="{'pb-4': !showForm, 'lg:border-l': data.pageUrl}" aria-label="答题与标注" :inert="(data.pageUrl && answerHidden) || undefined">
                    <div class="flex flex-col gap-4">
                        <AnswerForm
                            v-if="showForm"
                            :questions="data.questions"
                            :latest-version="data.latestVersion ?? 0"
                            :pending="write.pending.value"
                            :slow-text="write.slowText.value"
                            :disabled-reason="answerDisabled"
                            v-model:draft="answerDraft"
                            :errors="formErrors"
                            :revealable="data.pageUrl !== null"
                            :missing-annotation-ids="missingAnnotationIds"
                            :annotatable="data.pageUrl !== null"
                            :uploads="uploads.jobs.value"
                            :attachment-base="data.attachmentBase ?? null"
                            @submit="submitAnswer"
                            @reveal="reveal"
                            @reveal-annotation="revealAnnotation"
                            @start-annotate="toggleAnnotateMode(false)"
                            @attach="(questionId, files) => uploads.add(questionId, files)"
                            @dismiss-upload="uploads.dismiss"
                        >
                            <template #readonly>
                                <QuestionPanel :questions="data.questions" :version="data.version ?? 0" :latest-version="data.latestVersion ?? 0" :attachment-base="data.attachmentBase ?? null" answering />
                                <AnswerHistory :answers="data.answers" :questions="data.questions" :attachment-base="data.attachmentBase ?? null" @reveal-annotation="revealAnnotation" />
                            </template>
                            <template v-if="notice || lastAnswerId" #result>
                                <WriteResult v-if="notice" :notice="notice" @dismiss="notice = null" @retry="lastAnswer && submitAnswer(lastAnswer)" />
                                <section v-if="lastAnswerId" class="nbdev-stack-tight" aria-label="这份答复的通知">
                                    <h2 class="nbdev-card-title">通知</h2>
                                    <NotifyStatus :jobs="answerJobs" :attempts="answerAttempts" :pending="notifyActions.pending.value" :dismissed="notifyActions.dismissed.value" empty-text="没有要通知的会话：提问者不明或已经确认过；会话下次读答复时会看到" @send="(job, target) => notifyActions.request(job, target)" @skip="(job) => notifyActions.skip(job)" @replaced="(job) => notifyActions.openReplaced(job)" @dismiss="notifyActions.dismiss" />
                                    <WriteResult v-if="notifyActions.notice.value" :notice="notifyActions.notice.value" @dismiss="notifyActions.notice.value = null" />
                                </section>
                            </template>
                        </AnswerForm>
                        <template v-else>
                            <WriteResult v-if="notice" :notice="notice" @dismiss="notice = null" />
                            <AnnotationList
                                v-if="draftAnnotations.length > 0"
                                title="标注草稿"
                                :annotations="draftAnnotations"
                                :missing-ids="missingAnnotationIds"
                                :editable="canAnnotate"
                                @reveal="revealAnnotation"
                                @update="updateDraftAnnotation"
                                @remove="removeDraftAnnotation"
                            />
                            <p v-if="draftAnnotations.length > 0" class="nbdev-note">
                                {{ data.state === "unpublished" ? "未发布，发布后可提交" : "Work 级产物暂不支持提交答复" }}
                            </p>
                            <QuestionPanel :questions="data.questions" :version="data.version ?? 0" :latest-version="data.latestVersion ?? 0" :attachment-base="data.attachmentBase ?? null" />
                            <AnswerHistory :answers="data.answers" :questions="data.questions" :attachment-base="data.attachmentBase ?? null" @reveal-annotation="revealAnnotation" />
                        </template>
                    </div>
                </aside>
            </template>
        </Splitter>

        <ArtifactLightbox
            :open="lightbox !== null"
            :gallery="lightbox?.gallery ?? []"
            :active-index="lightbox?.activeIndex ?? 0"
            :draft-annotations="draftAnnotations"
            :can-annotate="canAnnotate"
            @update:active-index="(idx) => lightbox && (lightbox = {...lightbox, activeIndex: idx})"
            @close="closeLightbox"
            @add-annotation="addLightboxAnnotation"
            @update-annotation="updateDraftAnnotation"
            @remove-annotation="removeDraftAnnotation"
        />
        <AlertDialog v-model:open="closeAsking" :title="`${closeLabel}？`" :description="closeMessage" :confirm-label="closeLabel" :run="closeReview" />
        <DeveloperMessageDialog :open="notifyActions.compose.value !== null" :compose="notifyActions.compose.value" :pending="notifyActions.pending.value" @send="(job, target, text) => notifyActions.deliver(job, target, text)" @skip="(job) => notifyActions.skip(job)" @cancel="notifyActions.compose.value = null" />
        <ScreenConfirmDialog :open="notifyActions.confirm.value !== null" :title="notifyActions.confirm.value?.title ?? ''" :message="notifyActions.confirm.value?.message ?? ''" :screen="notifyActions.confirm.value?.screen ?? null" :confirm-label="notifyActions.confirm.value?.confirmLabel ?? '确认'" :run="runNotifyConfirm" @cancel="notifyActions.confirm.value = null" />
    </div>
</template>

<style scoped>
.nbdev-canvas-page {
    background: var(--bg-main);
}
.nbdev-canvas-bar {
    background: var(--toolbar-surface, var(--bg-main));
}
.nbdev-canvas-reminder,
.nbdev-answer-pane {
    background: var(--panel-surface);
}
</style>
