<script setup lang="ts">
import {AlertDialog, Button, DropdownMenu, IconButton, Input, Popover, SegmentedControl, Select, Tooltip, type DropdownMenuItemData, type SegmentedControlOption} from "@notnotype/nb-ui/components";
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";
import type {AnswerAnnotation} from "../../core/annotations.js";
import {taskLabel, workLabel} from "../host/format.js";
import {sendJson, sendJsonKeepalive} from "../host/api.js";
import {loadStateOf, useResource} from "../host/panel-data.js";
import {artifactHref, taskHref} from "../host/routes.js";
import {useNotifyActions} from "../host/notify-actions.js";
import type {AnswerRecord, ArtifactPageData, Meta, NotifyData, RunsData, WriteData} from "../host/types.js";
import type {BridgeAnnotationInput, BridgeContext, LabEnsureStatus, LabStatusMessage, LightboxImageItem} from "../bridge/protocol.js";
import {useAnswerDraft} from "../host/answer-draft.js";
import {useAnswerUploads} from "../host/answer-uploads.js";
import {acceptPageAnnotationAdd, acceptPageAnnotationRemove, acceptPageAnnotationUpdate, resolveArtifactSubpageUrl, syncLabFullscreenTheme, useArtifactBridge, type PageAttachmentCursor} from "../host/artifact-bridge.js";
import {ARTIFACT_VIEWPORTS, type ArtifactViewport} from "../host/artifact-stage.js";
import {navigateFromLayers, openBackLayer, useBackLayer} from "../host/back-layers.js";
import {currentTheme} from "../host/theme.js";
import {answerText, cancelEditDraftQuestion, groupQuestions, hasDraftContent, insertDraftImagePlaceholders, isQuestionOnPage, nextUnansweredQuestion, ownFlag, ownString, removeDraftAttachmentByKey, safeAnswerString, setDraftValue, startEditDraftQuestion, type AnswerSubmission} from "../host/answers.js";
import {planAttachmentSeqs} from "../host/attachment-placeholders.js";
import {readAnswerDraftSummary} from "../host/prefs.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import {isEditableTarget} from "../host/shortcuts.js";
import {useTopbarTooltips} from "../host/topbar-tooltips.js";
import {failureNotice, successNotice, useWrite, type Notice} from "../host/writes.js";
import ArtifactFrame from "../parts/ArtifactFrame.vue";
import ArtifactLightbox from "../parts/ArtifactLightbox.vue";
import DeveloperMessageDialog from "../parts/DeveloperMessageDialog.vue";
import LoadState from "../parts/LoadState.vue";
import ReviewDock from "../parts/ReviewDock.vue";
import ReviewSheet, {type SheetView, type SubmitReceipt} from "../parts/ReviewSheet.vue";
import ScreenConfirmDialog from "../parts/ScreenConfirmDialog.vue";
import ShellStatus from "../parts/ShellStatus.vue";

/**
 * 产物页（t29 第 1 批评审流程升级）：
 * - 单行 44px 顶栏：返回、标题与待审板快速切换、状态/采纳轻标签、版本、看法宽度、全屏、更多，
 *   以及收成图标的全局搜索、通知与状态和明暗切换；去掉重复标注钮与旧侧栏开关。
 * - 画布 100% 铺满不推挤：底部一条轻量审阅条（ReviewDock），承接进度跳题、下一题、全页唯一标注入口、打开核对单与收起。
 * - 右下角不压暗浮动核对单（ReviewSheet，390px 端为底部上拉抽屉），无页面产物平铺内联渲染。
 * - 浏览器返回键与 Esc 每次严格只关最上层。
 */
const props = defineProps<{workId: string; taskId: string; artifactId: string}>();
const route = useRoute();
const router = useRouter();
const shell = inject(SHELL_HEADER_KEY, null);
const draftTarget = computed(() => `${props.workId}/${props.taskId}/${props.artifactId}`);

const version = ref<number | null>(null);
const viewport = ref<ArtifactViewport>("auto");
const fullscreen = ref(false);
const annotateMode = ref(false);
const annotateOpenedByKeyboard = ref(false);
const searchOpen = ref(false);
const searchInputWrap = ref<HTMLElement | null>(null);
const topbarEl = ref<HTMLElement | null>(null);
const topbarTooltips = useTopbarTooltips(topbarEl);

const reviewDockRef = ref<InstanceType<typeof ReviewDock> | null>(null);
const reviewSheetRef = ref<InstanceType<typeof ReviewSheet> | null>(null);
const sheetOpen = ref(false);
/** 区分用户显式打开与进页自动展开：仅用户主动打开才压入返回键历史层，避免进页后按返回离不开。 */
const sheetOpenedByUser = ref(false);
const sheetView = ref<SheetView>("form");
const sheetInitialized = ref(false);
const lastRevealedId = ref<string | null>(null);
const lastReceipt = ref<SubmitReceipt | null>(null);
/** 跟踪核对单与全屏画布的打开先后，让 Esc 严格按倒序只关最上面那一层。 */
const layerOrder = ref<Array<"sheet" | "fullscreen">>([]);
let unmounted = false;
onBeforeUnmount(() => {
    unmounted = true;
});

function syncLayerOrder(name: "sheet" | "fullscreen", open: boolean): void {
    const rest = layerOrder.value.filter((entry) => entry !== name);
    layerOrder.value = open ? [...rest, name] : rest;
}
watch(sheetOpen, (open) => syncLayerOrder("sheet", open));
watch(fullscreen, (open) => syncLayerOrder("fullscreen", open));

const fullscreenSubpage = ref<{url: string; title: string; page: string; kind?: "subpage" | "lab"; openExternalUrl?: string; followTheme?: boolean} | null>(null);
const lightbox = ref<{gallery: LightboxImageItem[]; activeIndex: number} | null>(null);
const pageScriptError = ref<string | null>(null);
const knownSubpages = new Set<string>();
const missingByPage = ref<Record<string, string[]>>({});
const missingAnnotationIds = computed(() => new Set(Object.values(missingByPage.value).flat()));

// ——— Lab 真机嵌入租约与按需唤醒（t30） ———
const LAB_POLL_INTERVAL_MS = 250;
const LAB_HEARTBEAT_INTERVAL_MS = 30_000;
let labSessionSeq = 0;
const newLabSessionId = () => `lab-${Date.now().toString(36)}-${++labSessionSeq}-${Math.random().toString(36).slice(2, 8)}`;
let labPageSessionId = newLabSessionId();
const activeLabCheckouts = new Set<string>();
const labPollTimers = new Map<string, ReturnType<typeof setTimeout>>();

type LabEnsureApiResponse = {
    status: LabEnsureStatus;
    checkoutKey: string;
    baseUrl: string | null;
    availableMiB?: number;
    message?: string;
};

function normalizeLabBaseUrl(rawUrl: string | null): string | null {
    if (!rawUrl) return null;
    try {
        const parsed = new URL(rawUrl);
        if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
            parsed.hostname = window.location.hostname;
        }
        return parsed.origin;
    } catch {
        return rawUrl;
    }
}

function clearLabPolls(): void {
    for (const timer of labPollTimers.values()) clearTimeout(timer);
    labPollTimers.clear();
}

function releaseLabLeases(keepalive = false): void {
    clearLabPolls();
    if (activeLabCheckouts.size === 0) return;
    const sessionId = labPageSessionId;
    activeLabCheckouts.clear();
    const payload = {pageSessionId: sessionId, checkouts: [] as string[], action: "release" as const};
    if (keepalive) {
        sendJsonKeepalive("POST", "/api/lab/lease", payload);
    } else {
        void sendJson("POST", "/api/lab/lease", payload).catch(() => undefined);
    }
}

function sendLabHeartbeat(): void {
    if (unmounted || document.visibilityState !== "visible" || activeLabCheckouts.size === 0) return;
    void sendJson("POST", "/api/lab/lease", {
        pageSessionId: labPageSessionId,
        checkouts: [...activeLabCheckouts],
        action: "heartbeat",
    }).catch(() => undefined);
}

const labHeartbeatTimer = setInterval(sendLabHeartbeat, LAB_HEARTBEAT_INTERVAL_MS);
const onLabVisibilityChange = () => {
    if (document.visibilityState === "visible") sendLabHeartbeat();
};
const onLabPageHide = () => releaseLabLeases(true);
onMounted(() => {
    document.addEventListener("visibilitychange", onLabVisibilityChange);
    window.addEventListener("pagehide", onLabPageHide);
});
onBeforeUnmount(() => {
    clearInterval(labHeartbeatTimer);
    document.removeEventListener("visibilitychange", onLabVisibilityChange);
    window.removeEventListener("pagehide", onLabPageHide);
    releaseLabLeases(true);
});

function handleLabEnsureRequest(payload: {
    requestId: string;
    checkout: string | null;
    forceLowMem: boolean;
    retry: boolean;
    reply: (status: Omit<LabStatusMessage, "type">) => void;
}): void {
    const existingTimer = labPollTimers.get(payload.requestId);
    if (existingTimer !== undefined) {
        clearTimeout(existingTimer);
        labPollTimers.delete(payload.requestId);
    }
    const capturedSessionId = labPageSessionId;
    const capturedWorkId = props.workId;
    const capturedTaskId = props.taskId === "-" ? null : props.taskId;

    const runOnce = async (forceLowMem: boolean, retry: boolean) => {
        if (unmounted || labPageSessionId !== capturedSessionId) return;
        try {
            const response = await sendJson<LabEnsureApiResponse>("POST", "/api/lab/ensure", {
                workId: capturedWorkId,
                taskId: capturedTaskId,
                checkout: payload.checkout,
                pageSessionId: capturedSessionId,
                ...(forceLowMem ? {forceLowMem: true} : {}),
                ...(retry ? {retry: true} : {}),
            });
            if (unmounted || labPageSessionId !== capturedSessionId) return;
            const res = response.data;
            const normalizedUrl = normalizeLabBaseUrl(res.baseUrl);
            if ((res.status === "ready" || res.status === "starting") && res.checkoutKey) {
                activeLabCheckouts.add(res.checkoutKey);
            }
            payload.reply({
                requestId: payload.requestId,
                checkout: payload.checkout,
                checkoutKey: res.checkoutKey,
                status: res.status,
                baseUrl: normalizedUrl,
                ...(res.availableMiB === undefined ? {} : {availableMiB: res.availableMiB}),
                ...(res.message === undefined ? {} : {message: res.message}),
            });
            if (res.status === "starting") {
                const timer = setTimeout(() => {
                    labPollTimers.delete(payload.requestId);
                    void runOnce(false, false);
                }, LAB_POLL_INTERVAL_MS);
                labPollTimers.set(payload.requestId, timer);
            }
        } catch (error) {
            if (unmounted || labPageSessionId !== capturedSessionId) return;
            payload.reply({
                requestId: payload.requestId,
                checkout: payload.checkout,
                checkoutKey: payload.checkout ?? "",
                status: "failed",
                baseUrl: null,
                message: error instanceof Error ? error.message : String(error),
            });
        }
    };

    void runOnce(payload.forceLowMem, payload.retry);
}

function openLabFullscreen(payload: {url: string; title: string | null; openExternalUrl: string | null; followTheme: boolean}): void {
    fullscreenSubpage.value = {
        url: payload.url,
        title: payload.title ?? "Lab 真机舞台",
        page: "",
        kind: "lab",
        followTheme: payload.followTheme,
        ...(payload.openExternalUrl ? {openExternalUrl: payload.openExternalUrl} : {}),
    };
}

// 全屏 Lab 舞台打开期间，跟随宿主顶栏明暗切换同步下发 nb-lab:set-state（未锁死 cw 时）。
watch(currentTheme, (nextTheme) => {
    syncLabFullscreenTheme(frame.value?.subpageContentWindow() ?? null, fullscreenSubpage.value, nextTheme);
});

watch([() => props.workId, () => props.taskId, () => props.artifactId], () => {
    releaseLabLeases(false);
    labPageSessionId = newLabSessionId();
    version.value = null;
    viewport.value = "auto";
    fullscreen.value = false;
    annotateMode.value = false;
    fullscreenSubpage.value = null;
    lightbox.value = null;
    pageScriptError.value = null;
    sheetOpen.value = false;
    sheetOpenedByUser.value = false;
    sheetView.value = "form";
    sheetInitialized.value = false;
    lastRevealedId.value = null;
    lastReceipt.value = null;
    lastPageAttachInsert = null;
    layerOrder.value = [];
    knownSubpages.clear();
    missingByPage.value = {};
});
// 换版本时收起放大层与全屏子页并释放旧版 Lab 租约与轮询，避免旧版 checkout 继续续期。
watch(version, () => {
    releaseLabLeases(false);
    labPageSessionId = newLabSessionId();
    lightbox.value = null;
    fullscreenSubpage.value = null;
    pageScriptError.value = null;
});

// 首页“最近交过”点“看答复”通过 ?sheet=history 进入历史视图（自动展开不压返回栈）。
watch(() => route.query.sheet, (value) => {
    if (value === "history") {
        sheetOpenedByUser.value = false;
        sheetOpen.value = true;
        sheetView.value = "history";
        sheetInitialized.value = true;
    }
}, {immediate: true});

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

const {draft: answerDraft, clear: clearDraftOnly} = useAnswerDraft(draftTarget.value);
const uploads = useAnswerUploads(answerDraft);
/** 记住页内多图同批贴图时上一张图插入后的光标落点，保证连续插入 `[图 1][图 2]` 不错位。 */
let lastPageAttachInsert: {questionId: string | null; field: "value" | "comment" | "note"; caret: number} | null = null;
function clearAnswerDraft(): void {
    lastPageAttachInsert = null;
    uploads.reset();
    clearDraftOnly();
}

// 发布新版本后清掉旧回执，避免底条停在“已提交”误导。
watch(() => data.value?.latestVersion ?? null, (next, prev) => {
    if (prev !== null && next !== null && next !== prev) {
        lastReceipt.value = null;
        if (sheetView.value === "submitted") sheetView.value = "form";
    }
});

// 提交回执停留期间若在画布上新改了草稿，回到核对表单视图，避免用户再次打开时停在旧回执里。
watch(answerDraft, (draft) => {
    if (sheetView.value === "submitted" && hasDraftContent(draft)) {
        sheetView.value = "form";
    }
});

const showForm = computed(() => data.value !== undefined && data.value !== null && data.value.ref.taskId !== null && data.value.state !== "unpublished");
const answerDisabled = computed(() => {
    const current = data.value;
    if (!current) return null;
    if (current.ref.taskId === null) return "Work 级产物暂不支持提交答复";
    if (current.state === "unpublished") return "产物还没发布，发布后可提交答复";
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
const annotationCount = computed(() => draftAnnotations.value.length);

/** 采纳状态：全部答复都已被 ack 为 adopted，有未 ack 答复为 waiting，否则 none。 */
const adoption = computed<"none" | "waiting" | "adopted">(() => {
    const current = data.value;
    if (!current || current.answers.length === 0) return "none";
    const acked = new Set(current.acks.flatMap((ack) => ack.answers));
    return current.answers.every((answer) => acked.has(answer.answerId)) ? "adopted" : "waiting";
});

/** 顶栏待审板快速切换菜单：复用外壳已拉取的收件箱，零额外请求。 */
const pendingBoards = computed(() => shell?.inboxArtifacts.value ?? []);
const otherPendingBoards = computed(() => pendingBoards.value.filter(
    (item) => !(item.workId === props.workId && item.taskId === props.taskId && item.artifactId === props.artifactId),
));
const switcherItems = computed<DropdownMenuItemData[]>(() => {
    const items: DropdownMenuItemData[] = pendingBoards.value.map((item) => {
        const isCurrent = item.workId === props.workId && item.taskId === props.taskId && item.artifactId === props.artifactId;
        const draftSummary = readAnswerDraftSummary(`${item.workId}/${item.taskId}/${item.artifactId}`);
        const cues = [
            `${workLabel(item.workId)}/${taskLabel(item.taskId)}`,
            draftSummary ? `草稿 ${draftSummary.totalChanges}` : `待答 ${item.questions.length}`,
        ];
        return {
            id: `board:${item.workId}/${item.taskId}/${item.artifactId}`,
            label: item.title ?? item.artifactId,
            iconClass: isCurrent ? "i-lucide-check" : "i-lucide-file-text",
            shortcut: cues.join(" · "),
        };
    });
    if (items.length > 0) {
        items.push({id: "sep-home", label: "", separator: true});
        items.push({id: "go-home", label: "回首页查看全部待审", iconClass: "i-lucide-inbox"});
    }
    return items;
});

function onSwitcherSelect(id: string): void {
    if (write.pending.value) return;
    if (id === "go-home") {
        navigate("/");
        return;
    }
    if (!id.startsWith("board:")) return;
    const [workId, taskId, artifactId] = id.slice("board:".length).split("/");
    if (!workId || !taskId || !artifactId) return;
    if (workId === props.workId && taskId === props.taskId && artifactId === props.artifactId) return;
    navigate(artifactHref(workId, taskId, artifactId));
}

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
function onLightboxPickOption(questionId: string, value: unknown): void {
    if (bridgeDisabledReason.value !== null) return;
    const state = data.value?.questions.find((entry) => entry.question.id === questionId);
    if (!state || (state.state !== "open" && state.state !== "answered")) return;
    const base = state.state === "answered" && !ownFlag(answerDraft.value.editing, questionId)
        ? startEditDraftQuestion(answerDraft.value, state)
        : answerDraft.value;
    answerDraft.value = setDraftValue(base, questionId, value, false);
}
function onLightboxUpdateComment(questionId: string, text: string): void {
    if (bridgeDisabledReason.value !== null) return;
    const state = data.value?.questions.find((entry) => entry.question.id === questionId);
    if (!state || (state.state !== "open" && state.state !== "answered")) return;
    const base = state.state === "answered" && !ownFlag(answerDraft.value.editing, questionId)
        ? startEditDraftQuestion(answerDraft.value, state)
        : answerDraft.value;
    const nextComments = {...base.comments};
    const nextCommenting = {...base.commenting};
    if (text.trim() === "") {
        delete nextComments[questionId];
        delete nextCommenting[questionId];
    } else {
        nextComments[questionId] = text;
        nextCommenting[questionId] = true;
    }
    answerDraft.value = {...base, comments: nextComments, commenting: nextCommenting};
}
function onLightboxCancelEdit(questionId: string): void {
    if (bridgeDisabledReason.value !== null) return;
    answerDraft.value = cancelEditDraftQuestion(answerDraft.value, questionId);
}
function onLightboxRemoveAttachment(key: string): void {
    if (bridgeDisabledReason.value !== null) return;
    answerDraft.value = removeDraftAttachmentByKey(answerDraft.value, key);
}
function onPageAttach(questionId: string | null, file: File, cursor: PageAttachmentCursor): void {
    const planned = planAttachmentSeqs(answerDraft.value.attachments, uploads.jobs.value, [file]);
    const seq = planned[0] ?? null;
    if (seq !== null) {
        const question = questionId === null ? null : data.value?.questions.find((entry) => entry.question.id === questionId)?.question ?? null;
        const field: "value" | "comment" | "note" = questionId === null
            ? "note"
            : cursor.field === "value" && question?.type === "text"
                ? "value"
                : cursor.field === "comment"
                    ? "comment"
                    : question?.type === "text"
                        ? "value"
                        : "comment";
        const useFollow = cursor.followLast === true
            && lastPageAttachInsert !== null
            && lastPageAttachInsert.questionId === questionId
            && lastPageAttachInsert.field === field;
        const selectionStart = useFollow ? lastPageAttachInsert!.caret : cursor.selectionStart;
        const selectionEnd = useFollow ? lastPageAttachInsert!.caret : cursor.selectionEnd;
        const inserted = insertDraftImagePlaceholders(answerDraft.value, {
            questionId,
            field,
            seqs: [seq],
            selectionStart,
            selectionEnd,
            fromPage: true,
        });
        answerDraft.value = inserted.draft;
        lastPageAttachInsert = {questionId, field, caret: inserted.caret};
        bridge.notifyAttachInserted(questionId, field, inserted.text, inserted.caret);
    }
    void uploads.add(questionId, [file], planned);
}

const bridge = useArtifactBridge({
    frame: () => frame.value?.contentWindow() ?? null,
    subpageFrame: () => {
        const sub = fullscreenSubpage.value;
        const win = frame.value?.subpageContentWindow() ?? null;
        // 严禁把 `:4217` 全屏 Lab iframe 接入 `useArtifactBridge` 成为受信任产物子页，保持三源最小权限边界。
        return sub && sub.kind !== "lab" && win ? {window: win, page: sub.page} : null;
    },
    questions: () => (showForm.value ? data.value?.questions ?? null : null),
    draft: answerDraft,
    submittedAnnotations: () => submittedAnnotations.value,
    disabledReason: () => bridgeDisabledReason.value,
    canAnnotate: () => canAnnotate.value,
    annotateMode,
    context: () => bridgeContext.value,
    onOpenFullscreen: openSubpageFullscreen,
    onAttach: onPageAttach,
    onMissingChange(page, missingIds) {
        const key = page ?? "__main__";
        missingByPage.value = {...missingByPage.value, [key]: missingIds};
    },
    onAnnotateExit() {
        annotateMode.value = false;
        const restore = annotateOpenedByKeyboard.value;
        annotateOpenedByKeyboard.value = false;
        if (restore) void nextTick(() => reviewDockRef.value?.focusAnnotateButton());
    },
    onLightboxOpen(payload) {
        lightbox.value = {gallery: payload.gallery, activeIndex: payload.activeIndex};
    },
    onPageError(message) {
        pageScriptError.value = message;
    },
    onLabEnsure: handleLabEnsureRequest,
    onLabFullscreen: openLabFullscreen,
    openLayer: openBackLayer,
});

function toggleAnnotateMode(viaKeyboard = false): void {
    if (!canAnnotate.value) return;
    const next = !annotateMode.value;
    annotateOpenedByKeyboard.value = next && viaKeyboard;
    if (next) {
        // 开始在画布上框选时，如果核对单盖着画布就先收起，不遮挡框选。
        if (sheetOpen.value && data.value?.pageUrl) sheetOpen.value = false;
        frame.value?.focusFrame();
    }
    bridge.setAnnotateMode(next, {focus: next && viaKeyboard});
}

function revealQuestion(id: string): void {
    lastRevealedId.value = id;
    if (compactViewport.value && sheetOpen.value) sheetOpen.value = false;
    bridge.reveal(id);
}

function revealAnnotation(ann: AnswerAnnotation): void {
    if (compactViewport.value && sheetOpen.value) sheetOpen.value = false;
    const targetPage = ann.target.page;
    if (targetPage && fullscreenSubpage.value?.page !== targetPage && knownSubpages.has(targetPage)) {
        openSubpageFullscreen({path: targetPage, title: targetPage});
    }
    bridge.revealAnnotation(ann.id, targetPage);
}

function jumpQuestionFromDock(id: string): void {
    lastRevealedId.value = id;
    const state = data.value?.questions.find((entry) => entry.question.id === id);
    if (state && !isQuestionOnPage(state.question)) {
        openSheet("form");
        void nextTick(() => reviewSheetRef.value?.focusQuestion(id));
        return;
    }
    bridge.reveal(id);
}

const nextQuestionTarget = computed(() => (data.value ? nextUnansweredQuestion(data.value.questions, answerDraft.value, lastRevealedId.value) : null));
function goNextQuestion(): void {
    const target = nextQuestionTarget.value;
    if (!target) return;
    jumpQuestionFromDock(target.question.id);
}

function openSheet(view: SheetView = "form"): void {
    if (annotateMode.value) bridge.setAnnotateMode(false);
    sheetView.value = view;
    sheetOpenedByUser.value = true;
    sheetOpen.value = true;
}

function closeSheet(): void {
    sheetOpen.value = false;
    sheetOpenedByUser.value = false;
}

/** 写入结果（提交成功/失败、关闭评审）要自动弹出核对单时，先收起画布大图，避免核对单压在大图下且返回层序倒置。 */
function revealSheetForOutcome(view: SheetView): void {
    if (lightbox.value !== null) closeLightbox();
    sheetView.value = view;
    if (data.value?.pageUrl) {
        sheetOpenedByUser.value = true;
        sheetOpen.value = true;
    }
}

/**
 * 核对单初次进入产物时的默认状态：
 * - 带 `?sheet=history` 时打开历史视图；
 * - 有页面外 `ask` 待答题或作废待答题时自动展开核对单，让开发者直接看到（不压返回栈）；
 * - 常规页面评审板默认收起核对单，把整块画布留给图文，底部显示轻量审阅条。
 */
watch(data, (current) => {
    if (!current || sheetInitialized.value) return;
    sheetInitialized.value = true;
    if (!current.pageUrl) return;
    const pendingList = groupQuestions(current.questions).pending;
    const needsSheetNow = pendingList.some((state) => !isQuestionOnPage(state.question) || state.stale !== null);
    if (needsSheetNow) {
        sheetOpenedByUser.value = false;
        sheetOpen.value = true;
        sheetView.value = "form";
    }
}, {immediate: true});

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
    if (write.pending.value) return "上一次写入还没有结束，请稍候";
    const current = data.value;
    if (!current?.ref.taskId) return `没有可${closeLabel.value}的评审`;
    notice.value = null;
    const outcome = await write.run((writeId) => sendJson<WriteData>("POST", "/api/artifact-close", {workId: current.ref.workId, taskId: current.ref.taskId, artifactId: current.ref.artifactId}, writeId));
    if (!outcome.ok) {
        if (!unmounted) artifact.reload();
        const {message, items} = failureNotice("", outcome.failure);
        return `没有${closeLabel.value}：${[message, ...items].join("；")}`;
    }
    clearAnswerDraft();
    if (unmounted) return null;
    artifact.reload();
    notice.value = successNotice(isQuestionSet.value ? "撤回了没答的题" : "评审关了", outcome.body);
    annotateMode.value = false;
    revealSheetForOutcome("form");
    return null;
}
async function runNotifyConfirm(): Promise<null> {
    await notifyActions.confirmRun();
    return null;
}

const notify = useResource<NotifyData>(() => (data.value?.ref.taskId ? `/api/notify?workId=${encodeURIComponent(data.value.ref.workId)}&taskId=${encodeURIComponent(data.value.ref.taskId)}` : null), ["notify", "sessions"]);
const notifyActions = useNotifyActions(() => notify.reload());
const lastAnswerId = ref<string | null>(null);
const artifactJobs = computed(() => (notify.data.value?.jobs ?? []).filter((job) => job.artifacts.includes(props.artifactId) || [...job.answers, ...job.legacy].some((entry) => entry.artifactId === props.artifactId)));
const answerJobs = computed(() => {
    if (lastAnswerId.value !== null) {
        const exact = (notify.data.value?.jobs ?? []).filter((job) => [...job.answers, ...job.legacy].some((entry) => entry.answerId === lastAnswerId.value));
        if (exact.length > 0) return exact;
    }
    return artifactJobs.value;
});
const answerAttempts = computed(() => {
    const recent = notify.data.value?.recent ?? [];
    if (lastAnswerId.value !== null) {
        const exact = recent.filter((attempt) => attempt.answers.includes(lastAnswerId.value!));
        if (exact.length > 0) return exact;
    }
    const answerIds = new Set((data.value?.answers ?? []).map((answer) => answer.answerId));
    return recent.filter((attempt) => attempt.answers.some((id) => answerIds.has(id)));
});
const autoOpened = new Set<string>();
watch(answerJobs, (jobs) => {
    const job = jobs.find((entry) => entry.state === "replaced");
    if (!job || lastAnswerId.value === null || autoOpened.has(lastAnswerId.value)) return;
    autoOpened.add(lastAnswerId.value);
    notifyActions.openReplaced(job);
});

let lastAnswer: AnswerSubmission | null = null;
async function submitAnswer(answer: AnswerSubmission): Promise<void> {
    if (write.pending.value) return;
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
        // 即使页面在请求在途时已切板卸载，也必须先同步清掉本机草稿，防止残留引发二次提交或附件 404。
        clearAnswerDraft();
        if (unmounted) return;
        const items: SubmitReceipt["items"] = [];
        for (const [id, value] of Object.entries(answer.values)) {
            const question = current.questions.find((state) => state.question.id === id)?.question;
            const comment = ownString(answer.comments, id).trim() || null;
            items.push({
                label: question?.label ?? id,
                value: question ? answerText(question, value) : safeAnswerString(value),
                comment,
            });
        }
        for (const [id, comment] of Object.entries(answer.comments)) {
            if (Object.hasOwn(answer.values, id) || comment.trim() === "") continue;
            const question = current.questions.find((state) => state.question.id === id)?.question;
            items.push({label: `${question?.label ?? id}（说明）`, value: comment.trim()});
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
                    : items.length > 0 || hasNote
                        ? "已提交说明与备注"
                        : answer.attachments.length > 0
                            ? "已提交图片"
                            : "已跳过并提交";
        const submittedRecord = (outcome.body.data as WriteData & {answer?: AnswerRecord}).answer;
        const answerId = submittedRecord?.answerId ?? null;
        const okNotice = successNotice(title, outcome.body);
        lastAnswerId.value = answerId;
        lastReceipt.value = {
            answerId,
            title,
            commitText: okNotice.message,
            warnings: okNotice.notes,
            items,
            annotations: [...answer.annotations],
            note: hasNote ? answer.note!.trim() : null,
            attachmentCount: answer.attachments.length,
            ...(submittedRecord?.attachments && submittedRecord.attachments.length > 0 ? {attachments: submittedRecord.attachments} : {}),
        };
        revealSheetForOutcome("submitted");
        notify.reload();
        bridge.setAnnotateMode(false);
        missingByPage.value = {};
        artifact.reload();
        return;
    }
    if (unmounted) return;
    const {failure} = outcome;
    if (failure.code === "already_pending") return;
    const problems = Array.isArray(failure.details.problems) ? failure.details.problems as Array<{questionId: string; reason: string}> : [];
    formErrors.value = Object.fromEntries([...problems.map((problem) => [problem.questionId, problem.reason]), ...(typeof failure.details.questionId === "string" ? [[failure.details.questionId, failure.message]] : [])]);
    const {pending, answered} = groupQuestions(current.questions);
    const answerable = new Set([...pending, ...answered].map((state) => state.question.id));
    notice.value = failure.action === "unknown"
        ? {...failureNotice("结果未知", failure), message: `${failure.message}。已重新载入，看核对单或“交过 N 次”里有没有这次的答复`}
        : failureNotice("答复没有提交", failure, answerable);
    // 即使提交途中有意或无意收起了核对单，失败时也必须重新弹回核对单，让报错与草稿可见。
    revealSheetForOutcome("form");
    if (failure.action === "reload" || failure.action === "unknown") artifact.reload();
}

const navigate = (href: string) => navigateFromLayers(router, href);

const compactQuery = window.matchMedia("(max-width: 639px)");
const compactViewport = ref(compactQuery.matches);
const onCompactChange = (event: MediaQueryListEvent) => (compactViewport.value = event.matches);
compactQuery.addEventListener("change", onCompactChange);
onBeforeUnmount(() => compactQuery.removeEventListener("change", onCompactChange));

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

// 浏览器返回键与 Esc 保持一致：每次按返回键只关最上面那一层；自动展开的核对单不压栈。
useBackLayer(() => lightbox.value !== null, closeLightbox);
useBackLayer(() => fullscreen.value, () => (fullscreen.value = false));
useBackLayer(() => fullscreenSubpage.value !== null, () => (fullscreenSubpage.value = null));
useBackLayer(() => annotateMode.value, () => bridge.setAnnotateMode(false));
useBackLayer(() => Boolean(data.value?.pageUrl) && sheetOpen.value && sheetOpenedByUser.value, closeSheet);
useBackLayer(() => closeAsking.value, () => (closeAsking.value = false));
useBackLayer(() => notifyActions.compose.value !== null, () => (notifyActions.compose.value = null));
useBackLayer(() => notifyActions.confirm.value !== null, () => (notifyActions.confirm.value = null));

/** 识别所有仍在打开中的 Reka 浮层（下拉菜单、Popover、Select、Drawer、ModalDialog、AlertDialog），避免 Esc 抢先关底层。 */
const TOP_OVERLAY_SELECTOR = [
    '[data-dismissable-layer]:not([data-state="closed"])',
    '[role="dialog"][aria-modal="true"]:not([data-state="closed"])',
    '[role="alertdialog"]:not([data-state="closed"])',
    '[role="menu"][data-state="open"]',
    '[role="listbox"][data-state="open"]',
].join(", ");

function hasTopOverlayOpen(): boolean {
    return document.querySelector(TOP_OVERLAY_SELECTOR) !== null;
}

function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;

    // 快捷键 A：在非可编辑焦点、无浮层且核对单收起时切换标注模式（避免焦点在核对单按钮上误关核对单）。
    if (
        event.key.toLowerCase() === "a"
        && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        && canAnnotate.value
        && !(Boolean(data.value?.pageUrl) && sheetOpen.value)
        && !hasTopOverlayOpen()
        && !isEditableTarget(event.target instanceof HTMLElement ? event.target : null)
    ) {
        event.preventDefault();
        toggleAnnotateMode(true);
        return;
    }

    if (event.key !== "Escape") return;
    if (lightbox.value) return;
    if (annotateMode.value) {
        event.preventDefault();
        bridge.setAnnotateMode(false);
        return;
    }
    if (fullscreenSubpage.value) return;
    if (hasTopOverlayOpen()) return;
    if (compactViewport.value && searchOpen.value) {
        event.preventDefault();
        searchOpen.value = false;
        return;
    }
    // 按打开倒序先关最上面一层（核对单与全屏谁后开先关谁），与返回键一致。
    const top = layerOrder.value.at(-1);
    if (top === "fullscreen" && fullscreen.value) {
        event.preventDefault();
        fullscreen.value = false;
        return;
    }
    if (top === "sheet" && sheetOpen.value && Boolean(data.value?.pageUrl)) {
        event.preventDefault();
        closeSheet();
        return;
    }
    if (sheetOpen.value && Boolean(data.value?.pageUrl)) {
        event.preventDefault();
        closeSheet();
        return;
    }
    if (fullscreen.value) {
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
        <!-- 唯一一条顶栏，严格单行 44px（≤48px），无重复标注钮、无双层堆叠。 -->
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

                <!-- 标题 + 待审板快速切换 -->
                <h1
                    tabindex="-1"
                    class="flex min-w-0 items-center text-[length:var(--text-sm)] font-semibold text-[var(--text-main)] outline-none"
                    :title="data?.title ?? props.artifactId"
                >
                    <DropdownMenu
                        v-if="otherPendingBoards.length > 0"
                        :items="switcherItems"
                        align="start"
                        @select="onSwitcherSelect"
                    >
                        <button
                            type="button"
                            class="nbdev-title-switch inline-flex min-w-0 max-w-full items-center gap-1 rounded-[var(--radius-button-sm)] px-1.5 py-1 text-left"
                            :disabled="write.pending.value"
                            :title="write.pending.value ? '正在提交答复，请稍候' : undefined"
                            aria-label="切换其他待审板"
                            data-canvas-action="switch-board"
                        >
                            <span class="min-w-0 truncate">{{ data?.title ?? props.artifactId }}</span>
                            <span class="nbdev-title-switch-count nbdev-num shrink-0">{{ pendingBoards.length }}</span>
                            <span class="i-lucide-chevron-down size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        </button>
                    </DropdownMenu>
                    <span v-else class="min-w-0 truncate px-1">{{ data?.title ?? props.artifactId }}</span>
                </h1>

                <span
                    v-if="statusTag"
                    class="hidden shrink-0 rounded-[var(--radius-tag)] px-1.5 py-0.5 text-[length:var(--text-2xs)] font-medium sm:inline-flex"
                    :class="statusTag.tone === 'warning' ? 'bg-[var(--status-warning-bg,var(--bg-subtle))] nbdev-warn' : 'bg-[var(--bg-subtle)] nbdev-secondary'"
                    :title="statusTag.title"
                >
                    {{ statusTag.text }}
                </span>
                <span
                    v-if="adoption === 'adopted'"
                    class="hidden shrink-0 rounded-[var(--radius-tag)] bg-[var(--status-success-bg,var(--bg-subtle))] px-1.5 py-0.5 text-[length:var(--text-2xs)] font-medium nbdev-ok md:inline-flex"
                >
                    已采纳
                </span>
                <span
                    v-else-if="adoption === 'waiting'"
                    class="hidden shrink-0 rounded-[var(--radius-tag)] bg-[var(--status-warning-bg,var(--bg-subtle))] px-1.5 py-0.5 text-[length:var(--text-2xs)] font-medium nbdev-warn md:inline-flex"
                >
                    待采纳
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
                    :lab-pool="shell.labPool.value"
                    :lab-sleeping="shell.labSleeping.value"
                    :suppress-tooltip="topbarTooltips.suppressed.value"
                    @navigate="navigate"
                    @sleep-lab="shell.sleepLabPool()"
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

        <!-- 带页面的产物：100% 画布 + 底部轻量审阅条 + 右下角不压暗核对单 -->
        <div v-else-if="data.pageUrl" class="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <a href="#nbdev-review-sheet" class="nbdev-skip-local" @click.prevent="openSheet('form')">打开核对单</a>

            <ArtifactFrame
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

            <ReviewDock
                ref="reviewDockRef"
                :questions="data.questions"
                :draft="answerDraft"
                :history-count="data.answers.length"
                :adoption="adoption"
                :annotate-mode="annotateMode"
                :can-annotate="canAnnotate"
                :disabled-reason="answerDisabled"
                :is-old-version="isOldVersion"
                :latest-version="data.latestVersion"
                :viewing-version="data.version"
                :sheet-open="sheetOpen"
                :has-next-question="nextQuestionTarget !== null"
                :just-submitted="lastReceipt !== null && sheetView === 'submitted'"
                :pending="write.pending.value"
                :slow-text="write.slowText.value"
                :page-error="pageScriptError"
                @jump-question="jumpQuestionFromDock"
                @next-question="goNextQuestion"
                @toggle-annotate="toggleAnnotateMode"
                @open-sheet="openSheet"
                @switch-latest="version = null"
            />

            <ReviewSheet
                ref="reviewSheetRef"
                v-model:draft="answerDraft"
                :open="sheetOpen"
                :view="sheetView"
                mode="floating"
                :questions="data.questions"
                :answers="data.answers"
                :acks="data.acks"
                :version="data.version"
                :latest-version="data.latestVersion ?? 0"
                :pending="write.pending.value"
                :slow-text="write.slowText.value"
                :disabled-reason="answerDisabled"
                :errors="formErrors"
                :revealable="true"
                :missing-annotation-ids="missingAnnotationIds"
                :annotatable="true"
                :uploads="uploads.jobs.value"
                :attachment-base="data.attachmentBase ?? null"
                :notice="notice"
                :receipt="lastReceipt"
                :notify-jobs="answerJobs"
                :notify-attempts="answerAttempts"
                :notify-pending="notifyActions.pending.value"
                :notify-dismissed="notifyActions.dismissed.value"
                :notify-notice="notifyActions.notice.value"
                @close="closeSheet"
                @update:view="(v) => (sheetView = v)"
                @submit="submitAnswer"
                @retry="lastAnswer && submitAnswer(lastAnswer)"
                @dismiss-notice="notice = null"
                @reveal="revealQuestion"
                @reveal-annotation="revealAnnotation"
                @start-annotate="toggleAnnotateMode(false)"
                @attach="(questionId, files, seqs) => uploads.add(questionId, files, seqs)"
                @dismiss-upload="uploads.dismiss"
                @notify-send="(job, target) => notifyActions.request(job, target)"
                @notify-skip="(job) => notifyActions.skip(job)"
                @notify-replaced="(job) => notifyActions.openReplaced(job)"
                @notify-dismiss="notifyActions.dismiss"
                @dismiss-notify-notice="notifyActions.notice.value = null"
                @go-home="navigate('/')"
            />
        </div>

        <!-- 无页面产物（如纯提问集 questions）：直接平铺核对清单，无底条 -->
        <div v-else class="nbdev-scroll-y min-h-0 flex-1">
            <ReviewSheet
                ref="reviewSheetRef"
                v-model:draft="answerDraft"
                :open="true"
                :view="sheetView"
                mode="inline"
                :questions="data.questions"
                :answers="data.answers"
                :acks="data.acks"
                :version="data.version"
                :latest-version="data.latestVersion ?? 0"
                :pending="write.pending.value"
                :slow-text="write.slowText.value"
                :disabled-reason="answerDisabled"
                :errors="formErrors"
                :revealable="false"
                :missing-annotation-ids="missingAnnotationIds"
                :annotatable="false"
                :uploads="uploads.jobs.value"
                :attachment-base="data.attachmentBase ?? null"
                :notice="notice"
                :receipt="lastReceipt"
                :notify-jobs="answerJobs"
                :notify-attempts="answerAttempts"
                :notify-pending="notifyActions.pending.value"
                :notify-dismissed="notifyActions.dismissed.value"
                :notify-notice="notifyActions.notice.value"
                @update:view="(v) => (sheetView = v)"
                @submit="submitAnswer"
                @retry="lastAnswer && submitAnswer(lastAnswer)"
                @dismiss-notice="notice = null"
                @reveal="revealQuestion"
                @reveal-annotation="revealAnnotation"
                @attach="(questionId, files, seqs) => uploads.add(questionId, files, seqs)"
                @dismiss-upload="uploads.dismiss"
                @notify-send="(job, target) => notifyActions.request(job, target)"
                @notify-skip="(job) => notifyActions.skip(job)"
                @notify-replaced="(job) => notifyActions.openReplaced(job)"
                @notify-dismiss="notifyActions.dismiss"
                @dismiss-notify-notice="notifyActions.notice.value = null"
                @go-home="navigate('/')"
            />
        </div>

        <ArtifactLightbox
            :open="lightbox !== null"
            :gallery="lightbox?.gallery ?? []"
            :active-index="lightbox?.activeIndex ?? 0"
            :draft-annotations="draftAnnotations"
            :can-annotate="canAnnotate"
            :questions="data?.questions ?? []"
            :draft="answerDraft"
            :uploads="uploads.jobs.value"
            :answer-disabled-reason="bridgeDisabledReason"
            @update:active-index="(idx) => lightbox && (lightbox = {...lightbox, activeIndex: idx})"
            @close="closeLightbox"
            @add-annotation="addLightboxAnnotation"
            @update-annotation="updateDraftAnnotation"
            @remove-annotation="removeDraftAnnotation"
            @pick-option="onLightboxPickOption"
            @update-comment="onLightboxUpdateComment"
            @cancel-edit="onLightboxCancelEdit"
            @attach="(questionId, files, seqs) => uploads.add(questionId, files, seqs)"
            @remove-attachment="onLightboxRemoveAttachment"
            @dismiss-upload="uploads.dismiss"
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
.nbdev-title-switch {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.nbdev-title-switch:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
}
.nbdev-title-switch:disabled {
    opacity: 0.6;
    cursor: not-allowed;
}
.nbdev-title-switch-count {
    font-size: var(--text-2xs);
    font-weight: 500;
    padding: 0 5px;
    border-radius: var(--radius-tag);
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: color-mix(in srgb, var(--status-warning) 84%, var(--text-main));
    line-height: 18px;
}
</style>
