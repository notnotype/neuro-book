<script setup lang="ts">
/**
 * 管理面板的出题页（w00053 t04 计划 3.4；`site.feedback` 输出 17；版式照决定 11 第 3 轮定稿 `SiteSurveyEditorDraft`）：只有草稿能进，
 * 左边编辑，右边是应用里作答对话框的样子。改动自动保存（`surveys/save-queue.ts`）；页头一格常驻的保存状态，再是发布与更多。
 *
 * 路由与问卷的状态对不上时换页（计划 3.4）：已发布、已关闭的换成结果页；问卷不在了回列表并在页脚写一句（`surveys/missing-state.ts`）。
 * 这些换页、发布成功后的换页与删除后的回列表都是页面自己发起的，不经离开时的拦截（`leaving`）。发布的失败码说明页面上的状态已经
 * 过时（`surveys/outdated.ts`）时重读，按新状态重画或换页。
 *
 * 发布：先把没存上的存完（在途的等它回来），再按发布的规则判；不合时原因写在各控件下预留的一行、数目写在状态格，不弹确认框；
 * 合了才弹确认框，确认后带保存回应里的 `revision` 发布，成功后换成结果页（`replace`：后退回到列表，不回到出题页）。
 *
 * 宽窗口（这一页不窄于 `WIDE_MIN_PX`）预览在右栏；窄了收进抽屉，页头多一个“预览”按钮。两处同时只画一份。
 */

import {MAX_PUBLISHED, QUESTIONS, TEXT_BUDGET, CLOSES_WITHIN_DAYS, surveyIssues} from "@notnotype/nb-site-feedback-contract/constants";
import type {Issue, Question, SurveyContent, SurveyDetail} from "@notnotype/nb-site-feedback-contract/constants";
import {PageHeader} from "@notnotype/nb-site-shell/shell";
import {Button, Drawer, DropdownMenu, IconButton, Input, Textarea, ViewSwitch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData, ViewSwitchOption, ViewSwitchValue} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useId, useTemplateRef, watch} from "vue";
import {NavigationFailureType, RouterLink, isNavigationFailure, onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter} from "vue-router";
import type {NavigationFailure, RouteLocationNormalized, RouteLocationRaw} from "vue-router";

import {useSite} from "../../context";
import type {Failure, Result} from "../../http/core";
import {createFeedbackAdminApi} from "../../http/feedback-admin";
import {failureText} from "../../http/failure-text";
import {locale} from "../../locale";
import {useAdminText} from "./text";
import AdminConfirmDialog from "./AdminConfirmDialog.vue";
import ClosesAtInput from "./surveys/ClosesAtInput.vue";
import SurveyAudienceCard from "./surveys/SurveyAudienceCard.vue";
import SurveyPreview from "./surveys/SurveyPreview.vue";
import SurveyQuestionCard from "./surveys/SurveyQuestionCard.vue";
import {audienceSummary} from "./surveys/audience-text";
import {issueSlots, issueText} from "./surveys/issues";
import type {IssueSlot} from "./surveys/issues";
import {SURVEY_MISSING_STATE} from "./surveys/missing-state";
import {blankQuestion, contentOf, createIdCounter, localMinute, localParts, moveQuestion, removeAt, replaceAt, sameContent, surveyOf, textBudget} from "./surveys/model";
import type {IdCounter} from "./surveys/model";
import {createSaveQueue} from "./surveys/save-queue";
import type {SaveQueue} from "./surveys/save-queue";
import {outdated} from "./surveys/outdated";

/** 这一页至少多宽时预览与编辑并排（计划 3.4 窄窗口）。两栏的最小宽度加间距约 940 像素，再留出余量。 */
const WIDE_MIN_PX = 1100;

const {api, clock} = useSite();
const feedbackApi = createFeedbackAdminApi(api);
const t = useAdminText();
const port = useText();
const route = useRoute();
const router = useRouter();

const titleId = useId();
const introId = useId();
const closesId = useId();

const numbers = computed(() => new Intl.NumberFormat(locale.value));
const formatNumber = (value: number): string => numbers.value.format(value);

// ---- 读出与换页 ----

const surveyId = computed(() => String(route.params.id ?? ""));

type Phase = {readonly kind: "loading"} | {readonly kind: "failed"; readonly text: string} | {readonly kind: "ready"};
const phase = shallowRef<Phase>({kind: "loading"});

const content = shallowRef<SurveyContent>({title: "", intro: "", closesAt: null, audience: {}, questions: []});
/** 读出时已发布且没结束的份数：满 `MAX_PUBLISHED` 份时发布不可用。 */
const publishedActive = shallowRef(0);
const maxResponses = shallowRef(0);
const queue = shallowRef<SaveQueue>();
let ids: IdCounter = createIdCounter({questions: []});

/** “时:分”写到一半、写法不对：草稿不发，截止那一行写原因。 */
const closesTyping = shallowRef(false);
/** 点过发布：之后按发布的规则显示问题，改对一处少一处。重新读出后清掉。 */
const publishTried = shallowRef(false);
const audienceOpen = shallowRef(false);

/** 页面自己发起的换页（换成结果页、回列表、确认离开）不经离开时的拦截。换页没成时复位（`navigate`）。 */
let leaving = false;
/** 读出的先后：换了问卷或重新读出之后，之前那次读出的回答不再用。 */
let loadSeq = 0;

/**
 * 页面自己发起一次换页。保存队列不在这里停：换页成了，页面卸载时停（`onBeforeUnmount`）；没成（懒加载的块取不到、被守卫拦下），
 * 拦截复位、队列照常保存，页面还是能用的样子。被之后的另一次导航取代的不算没成，交给那一次。回 `false` 是没成。
 */
async function navigate(go: () => Promise<NavigationFailure | void | undefined>): Promise<boolean> {
    leaving = true;
    let failure: NavigationFailure | void | undefined;
    try {
        failure = await go();
    } catch (error) {
        console.warn("出题页换页没成", error);
        leaving = false;
        return false;
    }
    if (failure === undefined) return true;
    leaving = false;
    return isNavigationFailure(failure, NavigationFailureType.cancelled);
}

/** 换到别处（结果页、列表）。没成时页面写读出失败、带“重试”：页面上的这份问卷已经不该在这里编辑了，重试会重新读出、再换一次。 */
async function leaveTo(target: RouteLocationRaw): Promise<void> {
    if (await navigate(() => router.replace(target))) return;
    phase.value = {kind: "failed", text: port.t(failureText("feedback", {kind: "network"}))};
}

function goMissing(): Promise<void> {
    return leaveTo({name: "admin-surveys", state: SURVEY_MISSING_STATE});
}

/** 读出一份：不是草稿的换成结果页；是草稿的整页换成它（新的保存队列、新的编号器）。 */
function apply(detail: SurveyDetail): void {
    if (detail.state !== "draft") {
        void leaveTo({name: "admin-survey", params: {id: detail.id}});
        return;
    }
    queue.value?.dispose();
    const next = contentOf(detail);
    content.value = next;
    ids = createIdCounter(next);
    publishedActive.value = detail.publishedActive;
    maxResponses.value = detail.maxResponses;
    closesTyping.value = false;
    publishTried.value = false;
    const id = detail.id;
    queue.value = createSaveQueue<SurveyContent>({
        clock,
        revision: detail.revision,
        send: (revision) => feedbackApi.replaceSurvey(id, {...content.value, revision}),
        canSend: () => sendable.value,
        readBack: {
            snapshot: () => content.value,
            read: async () => {
                const result = await feedbackApi.getSurvey(id);
                return result.ok && result.value.state === "draft" ? {revision: result.value.revision, body: contentOf(result.value)} : undefined;
            },
            same: sameContent,
        },
    });
    phase.value = {kind: "ready"};
}

/** 读出失败：不在了回列表；别的写在页面上，带“重试”。 */
function loadFailed(failure: Failure): void {
    if (failure.kind === "code" && failure.code === "not_found") {
        void goMissing();
        return;
    }
    phase.value = {kind: "failed", text: port.t(failureText("feedback", failure))};
}

async function load(): Promise<void> {
    const seq = ++loadSeq;
    phase.value = {kind: "loading"};
    const result = await feedbackApi.getSurvey(surveyId.value);
    if (seq !== loadSeq) return;
    if (result.ok) apply(result.value);
    else loadFailed(result.failure);
}

/** 重新读出（版本冲突之后）：交给确认框的 `run`，成功时整页换成服务端那一份。 */
async function reread(): Promise<Result<SurveyDetail>> {
    const seq = ++loadSeq;
    const result = await feedbackApi.getSurvey(surveyId.value);
    if (seq === loadSeq && result.ok) apply(result.value);
    return result;
}

// ---- 草稿与问题 ----

const draftIssues = computed(() => surveyIssues(content.value, "draft"));
/** 草稿现在能不能发：合草稿的规则，“时:分”也写完了。 */
const sendable = computed(() => draftIssues.value.length === 0 && !closesTyping.value);

/**
 * 按发布的规则判截止时刻用的“此刻”。计算属性不会因为时间走了而重算，所以这一刻存成响应式的值，每次改动与每次点发布时换成当时：
 * 截止设在几分钟后、过一阵不改任何字再点发布，判的是点的那一刻。
 */
const judgedAt = shallowRef(clock.now());
const publishIssues = computed(() => surveyIssues(surveyOf(surveyId.value, content.value), "publish", judgedAt.value));

/** 页面上显示的问题：点过发布之后按发布的规则，否则按草稿的规则；“时:分”写法不对另算一处。 */
const shownIssues = computed<readonly Issue[]>(() => {
    const issues = publishTried.value ? publishIssues.value : draftIssues.value;
    return closesTyping.value && !issues.some((issue) => issue.path === "closesAt") ? [{path: "closesAt", reason: "pattern"}, ...issues] : issues;
});
const slots = computed(() => issueSlots(shownIssues.value));

function errorOf(slot: IssueSlot): {readonly path: string; readonly text: string} | undefined {
    const issue = slots.value.get(slot);
    return issue === undefined ? undefined : {path: issue.path, text: port.t(issueText(issue, content.value, formatNumber))};
}

const audienceIssues = computed(() => shownIssues.value.filter((issue) => issue.path === "audience" || issue.path.startsWith("audience.")));

// 邀请条件有问题时展开卡片：原因写在卡片底下，收起着看不到。
watch(
    () => slots.value.has("audience"),
    (has) => {
        if (has) audienceOpen.value = true;
    },
);

// ---- 改动 ----

function edit(next: SurveyContent): void {
    content.value = next;
    judgedAt.value = clock.now();
    queue.value?.edited();
}

function setField(change: Partial<Pick<SurveyContent, "title" | "intro" | "closesAt" | "audience">>): void {
    edit({...content.value, ...change});
}

function setQuestion(index: number, question: Question): void {
    edit({...content.value, questions: replaceAt(content.value.questions, index, question)});
}

function moveAt(index: number, delta: -1 | 1): void {
    edit({...content.value, questions: moveQuestion(content.value.questions, index, delta)});
}

/** 按 id 删一题。 */
function dropQuestion(id: string): void {
    const index = content.value.questions.findIndex((question) => question.id === id);
    if (index >= 0) edit({...content.value, questions: removeAt(content.value.questions, index)});
}

/** 要删的题（写了字的，等确认）：记 id 不记下标，确认之前题目的先后可能变了。 */
const removing = shallowRef<{readonly id: string; readonly index: number}>();
const removeOpen = shallowRef(false);

/** 题里写了字（题干、选项、评分两端的说明）：删了就找不回来，先确认。空题直接删。 */
function written(question: Question): boolean {
    if (question.prompt !== "") return true;
    if (question.kind === "single" || question.kind === "multi") return question.options.some((option) => option.label !== "");
    if (question.kind === "rating") return question.lowLabel !== "" || question.highLabel !== "";
    return false;
}

function removeQuestion(index: number): void {
    const question = content.value.questions[index];
    if (question === undefined) return;
    if (!written(question)) {
        dropQuestion(question.id);
        return;
    }
    removing.value = {id: question.id, index};
    removeOpen.value = true;
}

const removeRun = async (): Promise<Result<unknown>> => ({ok: true, value: undefined});

function removeConfirmed(): void {
    if (removing.value !== undefined) dropQuestion(removing.value.id);
}

const editColumn = useTemplateRef<HTMLElement>("editColumn");

async function addQuestion(): Promise<void> {
    const question = blankQuestion(ids);
    edit({...content.value, questions: [...content.value.questions, question]});
    await nextTick();
    editColumn.value?.querySelector<HTMLInputElement>(`[data-survey-question-card="${question.id}"] input`)?.focus();
}

const budget = computed(() => textBudget(content.value.questions));

// ---- 保存状态格 ----

const saveState = computed(() => queue.value?.state.value ?? "saved");

/**
 * 状态格写什么，按先后：冲突、没存上、还有几处要改、正在保存、几点已保存。`key` 换了时旧字淡出新字淡入。
 * `data-survey-save-state` 另写队列本身的状态，不受这里的先后影响。
 */
const status = computed<{readonly key: string; readonly text: string; readonly tone: "danger" | "muted"; readonly action?: "reread" | "retry"}>(() => {
    const current = queue.value;
    if (current === undefined) return {key: "none", text: "", tone: "muted"};
    if (current.state.value === "stale") return {key: "stale", text: t("admin.surveys.editor.stale"), tone: "danger", action: "reread"};
    // 没存上之后又改成不合草稿规则的：“重试”发不出去，先写要改的几处（下一条）。
    if (current.state.value === "failed" && current.failure.value !== undefined && sendable.value) {
        const failure = current.failure.value;
        const reason = port.t(failureText("feedback", failure));
        return {key: `failed:${failure.kind === "code" ? failure.code : failure.kind}`, text: t("admin.surveys.editor.saveFailed", {reason}), tone: "danger", action: "retry"};
    }
    if (slots.value.size > 0) {
        const count = slots.value.size;
        return {key: `issues:${publishTried.value ? "publish" : "save"}`, text: t(publishTried.value ? "admin.surveys.editor.issuesToPublish" : "admin.surveys.editor.issuesToSave", {count}), tone: "danger"};
    }
    if (current.state.value === "saving") return {key: "saving", text: t("admin.surveys.editor.saving"), tone: "muted"};
    const savedAt = current.savedAt.value;
    return savedAt === undefined ? {key: "none", text: "", tone: "muted"} : {key: `saved:${savedAt}`, text: t("admin.surveys.editor.saved", {time: localParts(new Date(savedAt).toISOString()).time}), tone: "muted"};
});

/** 给读屏播报的那一句：只有冲突、没存上与要改的几处；“正在保存”“已保存”边写边换，播出来只是打断。 */
const spokenStatus = computed(() => (status.value.tone === "danger" ? status.value.text : ""));

// 保存时发现问卷不在了或已经不是草稿：回列表或换成结果页。
watch(
    () => queue.value?.failure.value,
    (failure) => {
        if (failure?.kind !== "code") return;
        if (failure.code === "not_found") void goMissing();
        else if (failure.code === "not_draft") void leaveTo({name: "admin-survey", params: {id: surveyId.value}});
    },
);

const rereadOpen = shallowRef(false);

function onStatusAction(action: "reread" | "retry"): void {
    if (action === "retry") {
        queue.value?.trigger();
        return;
    }
    // 冲突之后总有没存上的改动，先确认会丢掉它们。
    if (queue.value?.pending.value === true) rereadOpen.value = true;
    else void reread();
}

// ---- 发布 ----

const full = computed(() => publishedActive.value >= MAX_PUBLISHED);
const publishing = shallowRef(false);
const publishOpen = shallowRef(false);

async function publish(): Promise<void> {
    const current = queue.value;
    if (current === undefined || publishing.value) return;
    publishing.value = true;
    try {
        const saved = await current.flush();
        publishTried.value = true;
        judgedAt.value = clock.now();
        // 不合发布的规则：原因已经写在各处，不弹确认框。没存上（冲突、失败）的原因在状态格里。
        if (publishIssues.value.length > 0 || closesTyping.value || !saved) return;
        publishOpen.value = true;
    } finally {
        publishing.value = false;
    }
}

const publishRun = (): Promise<Result<unknown>> => feedbackApi.publishSurvey(surveyId.value, queue.value?.revision.value ?? 0);

function published(): void {
    void leaveTo({name: "admin-survey", params: {id: surveyId.value}});
}

/**
 * 发布失败：状态已经过时的（别人改过草稿、已经发布、满了 5 份）重读，按新状态重画（不再是草稿的换成结果页）。确认框留着，
 * 状态行写着原因，摘要跟着换成新读出的内容。服务端按截止时刻判出的不合规则，换成此刻重判，原因写回各控件下面。
 */
function publishFailed(failure: Failure): void {
    if (outdated(failure)) void reread();
    else if (failure.kind === "code" && failure.code === "validation_failed") judgedAt.value = clock.now();
}

const publishSummary = computed(() => [
    {key: "questions", label: t("admin.surveys.editor.publishConfirm.questions"), value: t("admin.surveys.editor.publishConfirm.questionsValue", {count: content.value.questions.length})},
    {key: "closesAt", label: t("admin.surveys.editor.publishConfirm.closesAt"), value: content.value.closesAt === null ? "" : localMinute(content.value.closesAt)},
    {key: "maxResponses", label: t("admin.surveys.editor.publishConfirm.maxResponses"), value: formatNumber(maxResponses.value)},
    {key: "audience", label: t("admin.surveys.editor.publishConfirm.audience"), value: audienceSummary(t, content.value.audience)},
]);

// ---- 删除 ----

const moreItems = computed<DropdownMenuItemData[]>(() => [{id: "delete", label: t("admin.surveys.delete.menu"), iconClass: "i-lucide-trash-2", tone: "danger"}]);
const deleteOpen = shallowRef(false);

function onMore(id: string): void {
    if (id === "delete") deleteOpen.value = true;
}

const deleteRun = (): Promise<Result<unknown>> => feedbackApi.deleteSurvey(surveyId.value);

function deleted(): void {
    void leaveTo({name: "admin-surveys"});
}

// ---- 离开 ----

const leaveOpen = shallowRef(false);
let leaveTarget: string | undefined;

/** 离开之前把没存上的存完；存不上时问一句，留下就不走。 */
async function guard(to: RouteLocationNormalized): Promise<boolean> {
    if (leaving) return true;
    const current = queue.value;
    if (current === undefined || (await current.flush())) return true;
    leaveTarget = to.fullPath;
    leaveOpen.value = true;
    return false;
}

onBeforeRouteLeave(guard);
onBeforeRouteUpdate(guard);

// 地址换成另一份问卷：同一个组件接着用，按新地址读出（同结果页）。路由的参数在导航确认之后才换，所以看参数，不在守卫里读。
watch(surveyId, () => {
    leaving = false;
    queue.value?.dispose();
    queue.value = undefined;
    void load();
});

const leaveRun = async (): Promise<Result<unknown>> => ({ok: true, value: undefined});

/** 确认离开：没成时拦截复位，页面照旧（没存上的改动还在，之后的改动照常保存）。 */
function leaveAnyway(): void {
    const target = leaveTarget;
    leaveTarget = undefined;
    if (target === undefined) return;
    void navigate(() => router.push(target));
}

/** 关窗口、刷新：有没存上的改动时让浏览器问一句。 */
function onBeforeUnload(event: BeforeUnloadEvent): void {
    const current = queue.value;
    if (leaving || current === undefined) return;
    if (current.pending.value || current.state.value === "failed" || current.state.value === "stale") event.preventDefault();
}

/** Ctrl+S（macOS 上 Cmd+S）立即保存，不弹浏览器的“存网页”。 */
function onKeydown(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    queue.value?.trigger();
}

// ---- 宽窄 ----

const root = useTemplateRef<HTMLElement>("root");
const wide = shallowRef(false);
const previewOpen = shallowRef(false);
const previewStep = shallowRef<"answer" | "send">("answer");
let observer: ResizeObserver | undefined;

function measure(): void {
    wide.value = (root.value?.getBoundingClientRect().width ?? 0) >= WIDE_MIN_PX;
}

watch(wide, (isWide) => {
    if (isWide) previewOpen.value = false;
});

const stepOptions = computed<ViewSwitchOption[]>(() => [
    {value: "answer", label: t("admin.surveys.editor.steps.answer"), iconClass: "i-lucide-list-checks"},
    {value: "send", label: t("admin.surveys.editor.steps.send"), iconClass: "i-lucide-send"},
]);

function setStep(value: ViewSwitchValue): void {
    if (value === "answer" || value === "send") previewStep.value = value;
}

const previewSurvey = computed(() => surveyOf(surveyId.value, content.value));

onMounted(() => {
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("keydown", onKeydown);
    void load();
});

watch(root, (element) => {
    observer?.disconnect();
    observer = undefined;
    if (element !== null && typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure);
        observer.observe(element);
    }
    measure();
}, {flush: "post"});

onBeforeUnmount(() => {
    window.removeEventListener("beforeunload", onBeforeUnload);
    window.removeEventListener("keydown", onKeydown);
    observer?.disconnect();
    queue.value?.dispose();
});

const untitled = computed(() => content.value.title === "");
const headTitle = computed(() => (untitled.value ? t("admin.surveys.untitled") : content.value.title));
</script>

<template>
    <div ref="root" class="survey-edit" data-site-page="admin-survey-edit">
        <PageHeader class="survey-edit__head" :title="headTitle" :title-attrs="untitled ? {class: 'is-untitled'} : undefined">
            <template #leading>
                <RouterLink :to="{name: 'admin-surveys'}" class="survey-edit__back nb-ui-focus-ring"><span class="i-lucide-chevron-left" aria-hidden="true" />{{ t("admin.surveys.back") }}</RouterLink>
            </template>
            <template #meta>
                <div class="survey-edit__meta">
                    <span class="survey-edit__badge">{{ t("admin.surveys.states.draft") }}</span>
                    <span v-if="phase.kind === 'ready'" class="survey-edit__status" :data-tone="status.tone" :data-survey-save-state="saveState" :data-survey-issues="slots.size">
                        <Transition name="survey-edit-fade" mode="out-in">
                            <span :key="status.key" class="survey-edit__status-text">
                                <span>{{ status.text }}</span>
                                <Button v-if="status.action === 'reread'" variant="secondary" size="sm" @click="onStatusAction('reread')">{{ t("admin.surveys.editor.reload") }}</Button>
                                <Button v-else-if="status.action === 'retry'" variant="secondary" size="sm" @click="onStatusAction('retry')">{{ t("admin.surveys.editor.retrySave") }}</Button>
                            </span>
                        </Transition>
                    </span>
                    <span v-else class="survey-edit__status" />
                    <span class="sr-only" role="status">{{ phase.kind === "ready" ? spokenStatus : "" }}</span>
                    <span v-if="phase.kind === 'ready' && full" class="survey-edit__quota">{{ t("admin.surveys.editor.full", {count: publishedActive, max: MAX_PUBLISHED}) }}</span>
                </div>
            </template>
            <template #actions>
                <Button
                    variant="primary"
                    :disabled="phase.kind !== 'ready' || full || saveState === 'stale'"
                    :loading="publishing"
                    data-survey-publish
                    @click="publish"
                >{{ t("admin.surveys.editor.publish") }}</Button>
                <Button v-if="!wide && phase.kind === 'ready'" variant="secondary" @click="previewOpen = true">{{ t("admin.surveys.editor.preview") }}</Button>
                <DropdownMenu :items="moreItems" align="end" @select="onMore">
                    <IconButton icon-class="i-lucide-ellipsis" :aria-label="t('admin.surveys.more')" :title="t('admin.surveys.more')" />
                </DropdownMenu>
            </template>
        </PageHeader>

        <Transition name="survey-edit-fade" mode="out-in">
            <div v-if="phase.kind === 'failed'" key="failed" class="survey-edit__failed">
                <span>{{ t("admin.surveys.loadFailed") }}：{{ phase.text }}</span>
                <Button variant="secondary" size="sm" @click="load">{{ t("admin.surveys.retry") }}</Button>
            </div>
            <div v-else-if="phase.kind === 'ready'" key="ready" class="survey-edit__split" :class="{'is-wide': wide}">
                <div ref="editColumn" class="survey-edit__edit" @focusout="queue?.trigger()">
                    <section class="survey-edit__card">
                        <div class="survey-edit__field">
                            <label :for="titleId">{{ t("admin.surveys.editor.fields.title") }}</label>
                            <Input :id="titleId" :model-value="content.title" :invalid="slots.has('title')" @update:model-value="(title: string) => setField({title})" />
                            <small class="is-error">
                                <Transition name="survey-edit-fade">
                                    <span v-if="errorOf('title') !== undefined" :key="errorOf('title')?.path" data-survey-error="title">{{ errorOf("title")?.text }}</span>
                                </Transition>
                            </small>
                        </div>
                        <div class="survey-edit__field">
                            <label :for="introId">{{ t("admin.surveys.editor.fields.intro") }}</label>
                            <Textarea :id="introId" :model-value="content.intro" :rows="2" autosize :max-rows="4" :invalid="slots.has('intro')" @update:model-value="(intro: string) => setField({intro})" />
                            <small class="is-error">
                                <Transition name="survey-edit-fade">
                                    <span v-if="errorOf('intro') !== undefined" data-survey-error="intro">{{ errorOf("intro")?.text }}</span>
                                </Transition>
                            </small>
                        </div>
                        <div class="survey-edit__pair">
                            <div class="survey-edit__field">
                                <label :for="closesId">{{ t("admin.surveys.editor.fields.closesAt") }}</label>
                                <ClosesAtInput :id="closesId" :model-value="content.closesAt" :invalid="slots.has('closesAt')" @update:model-value="(closesAt: string | null) => setField({closesAt})" @update:typing="closesTyping = $event" />
                                <small :class="{'is-error': errorOf('closesAt') !== undefined}">
                                    <Transition name="survey-edit-fade" mode="out-in">
                                        <span v-if="errorOf('closesAt') !== undefined" key="error" data-survey-error="closesAt">{{ errorOf("closesAt")?.text }}</span>
                                        <span v-else key="hint">{{ t("admin.surveys.editor.closesAtHint", {days: CLOSES_WITHIN_DAYS}) }}</span>
                                    </Transition>
                                </small>
                            </div>
                            <!-- 草稿改不了上限（只有发布后的 PATCH 收它）：写成只读的一格，不画停用的输入框。 -->
                            <div class="survey-edit__field">
                                <span class="survey-edit__label">{{ t("admin.surveys.editor.fields.maxResponses") }}</span>
                                <span class="survey-edit__value">{{ formatNumber(maxResponses) }}</span>
                                <small>{{ t("admin.surveys.editor.maxResponsesHint") }}</small>
                            </div>
                        </div>
                    </section>

                    <SurveyAudienceCard
                        v-model:open="audienceOpen"
                        :audience="content.audience"
                        :issues="audienceIssues"
                        :error="errorOf('audience')"
                        @update:audience="(audience) => setField({audience})"
                    />

                    <div class="survey-edit__qhead">
                        <h2>{{ t("admin.surveys.editor.questions.title") }}</h2>
                        <span class="survey-edit__num">{{ t("admin.surveys.editor.questions.count", {count: content.questions.length, max: QUESTIONS.max}) }}</span>
                        <span class="survey-edit__budget">{{ t("admin.surveys.editor.questions.budget") }} <b class="survey-edit__num" :class="{'is-over': budget > TEXT_BUDGET}">{{ t("admin.surveys.editor.questions.budgetValue", {total: formatNumber(budget), max: formatNumber(TEXT_BUDGET)}) }}</b></span>
                    </div>
                    <p class="survey-edit__qerror">
                        <Transition name="survey-edit-fade">
                            <span v-if="errorOf('questions') !== undefined" :key="errorOf('questions')?.path" :data-survey-error="errorOf('questions')?.path">{{ errorOf("questions")?.text }}</span>
                        </Transition>
                    </p>

                    <TransitionGroup name="survey-edit-list" tag="div" class="survey-edit__questions">
                        <SurveyQuestionCard
                            v-for="(question, index) in content.questions"
                            :key="question.id"
                            :question="question"
                            :index="index"
                            :count="content.questions.length"
                            :ids="ids"
                            :issues="shownIssues"
                            :error="errorOf(`questions.${index}`)"
                            @update:question="(next: Question) => setQuestion(index, next)"
                            @move="(delta: -1 | 1) => moveAt(index, delta)"
                            @remove="removeQuestion(index)"
                        />
                    </TransitionGroup>

                    <Button variant="secondary" class="survey-edit__add" icon-class="i-lucide-plus" :disabled="content.questions.length >= QUESTIONS.max" @click="addQuestion">{{ t("admin.surveys.editor.questions.add") }}</Button>
                </div>

                <aside v-if="wide" class="survey-edit__preview" :aria-label="t('admin.surveys.editor.previewLabel')">
                    <ViewSwitch :model-value="previewStep" :options="stepOptions" size="sm" :aria-label="t('admin.surveys.editor.previewStep')" data-survey-preview-step @update:model-value="setStep" />
                    <SurveyPreview :survey="previewSurvey" :step="previewStep" />
                </aside>
            </div>
        </Transition>

        <Drawer v-if="!wide" v-model:open="previewOpen" direction="right" :title="t('admin.surveys.editor.previewLabel')">
            <div class="survey-edit__drawer">
                <ViewSwitch :model-value="previewStep" :options="stepOptions" size="sm" :aria-label="t('admin.surveys.editor.previewStep')" data-survey-preview-step @update:model-value="setStep" />
                <SurveyPreview :survey="previewSurvey" :step="previewStep" />
            </div>
        </Drawer>

        <AdminConfirmDialog
            v-model:open="publishOpen"
            :title="t('admin.surveys.editor.publishConfirm.title', {title: headTitle})"
            :description="t('admin.surveys.editor.publishConfirm.description')"
            :confirm-label="t('admin.surveys.editor.publishConfirm.confirm')"
            owner="feedback"
            :run="publishRun"
            @done="published"
            @missing="goMissing"
            @failed="publishFailed"
        >
            <dl class="survey-edit__summary">
                <div v-for="row in publishSummary" :key="row.key">
                    <dt>{{ row.label }}</dt>
                    <dd>{{ row.value }}</dd>
                </div>
            </dl>
        </AdminConfirmDialog>
        <AdminConfirmDialog
            v-model:open="rereadOpen"
            :title="t('admin.surveys.editor.discard.title')"
            :description="t('admin.surveys.editor.discard.description')"
            :confirm-label="t('admin.surveys.editor.discard.confirm')"
            danger
            owner="feedback"
            :run="reread"
            @missing="goMissing"
        />
        <AdminConfirmDialog
            v-model:open="leaveOpen"
            :title="t('admin.surveys.editor.leave.title')"
            :description="t('admin.surveys.editor.leave.description')"
            :confirm-label="t('admin.surveys.editor.leave.confirm')"
            danger
            owner="feedback"
            :run="leaveRun"
            @done="leaveAnyway"
        />
        <AdminConfirmDialog
            v-model:open="removeOpen"
            :title="t('admin.surveys.editor.removeQuestion.title', {index: (removing?.index ?? 0) + 1})"
            :description="t('admin.surveys.editor.removeQuestion.description')"
            :confirm-label="t('admin.surveys.editor.removeQuestion.confirm')"
            danger
            owner="feedback"
            :run="removeRun"
            @done="removeConfirmed"
        />
        <AdminConfirmDialog
            v-model:open="deleteOpen"
            :title="t('admin.surveys.delete.title', {title: headTitle})"
            :description="t('admin.surveys.delete.description')"
            :confirm-label="t('admin.surveys.delete.confirm')"
            danger
            owner="feedback"
            :run="deleteRun"
            @done="deleted"
            @missing="goMissing"
        />
    </div>
</template>

<style scoped>
.survey-edit {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}

/* 页头：返回、标题、草稿徽标；右边一格常驻的保存状态，再是发布与更多。状态格定宽，文字换了按钮不挪（第 3 轮定稿）。 */
.survey-edit__back {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
}

.survey-edit__back span {
    width: 16px;
    height: 16px;
}

.survey-edit__head :deep(h1.is-untitled) {
    color: var(--text-muted);
}

/* 标题先拿自己需要的宽度，状态格只用剩下的：PageHeader 默认让 meta 不缩到内容以下，
   这里改成可以缩到 0，状态文字放不下就在自己的格子里截断。 */
.survey-edit__head :deep(.nb-site-page-header__meta) {
    min-width: 0;
}

.survey-edit__meta {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.survey-edit__badge {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

/* 格子宽度由剩余空间决定，与当前文字多长无关：状态出现、消失、换文字都不推动标题和右侧按钮。 */
.survey-edit__status {
    display: inline-flex;
    flex: 1 1 0;
    align-items: center;
    justify-content: flex-end;
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

.survey-edit__status[data-tone="danger"] {
    color: var(--status-danger);
}

.survey-edit__status-text {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    white-space: nowrap;
}

.survey-edit__status-text > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.survey-edit__status-text > :deep(button) {
    flex: none;
}

.survey-edit__quota {
    flex: none;
    font-size: var(--text-xs);
    color: var(--status-warning);
}

/*
 * 窄于 1024：页头一行放不下“标题 + 状态格 + 按钮”，状态格会被挤到 0 宽、冲突与保存失败的提示连按钮一起被裁掉。
 * 这里页头折行，草稿徽标与状态格独占标题下面整行，文字与按钮完整显示（放得下就一行，放不下再折）。
 * 1024 及以上仍是上面那套：状态格定宽，状态变化不推动标题与按钮。
 */
@media (width < 1024px) {
    .survey-edit__head {
        flex-wrap: wrap;
        row-gap: var(--space-2);
    }

    .survey-edit__head :deep(.nb-site-page-header__title) {
        flex: 1 1 0;
    }

    .survey-edit__head :deep(.nb-site-page-header__meta) {
        order: 3;
        flex: 1 0 100%;
    }

    .survey-edit__status {
        flex: 1 1 auto;
        justify-content: flex-start;
        overflow: visible;
    }

    .survey-edit__status-text {
        flex-wrap: wrap;
        white-space: normal;
    }

    .survey-edit__status-text > span {
        overflow: visible;
        text-overflow: clip;
    }
}

.survey-edit__failed {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 16px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    color: var(--status-danger);
}

.survey-edit__split {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
    min-height: 0;
}

.survey-edit__split.is-wide {
    grid-template-columns: minmax(480px, 1fr) minmax(440px, 540px);
}

.survey-edit__edit {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    padding: 2px 4px 24px 2px;
}

.survey-edit__card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 16px 16px 10px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.survey-edit__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.survey-edit__field > label,
.survey-edit__label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

/* 只读的一格：占一个输入框的高度，两列底下的说明对齐。 */
.survey-edit__value {
    display: flex;
    align-items: center;
    min-height: var(--control-h-md);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
}

/* 约束常驻在控件下面；出错时原地换成原因，高度不变（第 3 轮定稿）。 */
.survey-edit__field small {
    min-height: 18px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    transition: color var(--motion-fast);
}

.survey-edit__field small.is-error {
    color: var(--status-danger);
}

.survey-edit__pair {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 16px;
}

.survey-edit__qhead {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin-top: 8px;
    padding: 0 4px;
}

.survey-edit__qhead h2 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
}

.survey-edit__budget {
    margin-left: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-edit__budget b {
    font-weight: var(--weight-normal);
}

.survey-edit__num {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.survey-edit__num.is-over {
    color: var(--status-danger);
}

/* 题目列表的问题（题数、文字题合计、整份太大）预留一行，出现与消失都不推动下面的题。 */
.survey-edit__qerror {
    min-height: 18px;
    margin: -8px 0 0;
    padding: 0 4px;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.survey-edit__questions {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.survey-edit__add {
    align-self: flex-start;
}

/* 右栏：顶上切哪一步，下面是应用里那个对话框的样子；跟着内容区停在顶上，不随左边滚走。 */
.survey-edit__preview {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    align-self: start;
    max-height: calc(100svh - 96px);
    min-height: 0;
}

.survey-edit__drawer {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
}

.survey-edit__summary {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 14px 0 0;
}

.survey-edit__summary > div {
    display: grid;
    grid-template-columns: 96px minmax(0, 1fr);
    gap: 12px;
}

.survey-edit__summary dt {
    color: var(--text-muted);
}

.survey-edit__summary dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
}

.survey-edit-fade-enter-active,
.survey-edit-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.survey-edit-fade-enter-from,
.survey-edit-fade-leave-to {
    opacity: 0;
}

/* 题目的增删与上下移：位置变化走过渡，新题淡入。换位是位移，用减弱动效下归零的 move 档；淡入淡出留着。 */
.survey-edit-list-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

.survey-edit-list-enter-active,
.survey-edit-list-leave-active {
    transition: opacity var(--motion-fast);
}

.survey-edit-list-enter-from,
.survey-edit-list-leave-to {
    opacity: 0;
}

.survey-edit-list-leave-active {
    position: absolute;
    width: 100%;
}
</style>
