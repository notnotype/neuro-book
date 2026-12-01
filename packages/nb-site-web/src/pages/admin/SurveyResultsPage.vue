<script setup lang="ts">
/**
 * 管理面板的结果页（w00053 t04 计划 3.4；`site.feedback` 输出 18；版式照决定 11 第 3 轮定稿 `SiteSurveyResultsDraft`）：给已发布与
 * 已关闭的问卷。一栏往下：概览（份数与上限、截止或结束、逐份答卷留到哪天）、每题一张汇总卡、逐份答卷（默认收起，展开时才取第一页）。
 *
 * 路由与问卷的状态对不上时换页（计划 3.4）：草稿换成出题页；问卷不在了回列表并在页脚写一句（`surveys/missing-state.ts`）。
 * 删除单份、关闭、改截止与上限之后重取受影响的部分：份数在详情里，分布在汇总里，删掉的那份在逐份答卷里。关闭、改截止与上限的
 * 失败码说明页面上的状态已经过时（`not_published`：已经关闭，或过了截止时刻、服务端已按关闭算）时同样重取，按新状态重画。
 */

import type {AdminResponseItem, Question, SurveyDetail, SurveyResults} from "@notnotype/nb-site-feedback-contract/constants";
import {RATING} from "@notnotype/nb-site-feedback-contract/constants";
import {Button, DropdownMenu, IconButton, Pagination} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onMounted, shallowRef, useTemplateRef, watch} from "vue";
import {RouterLink, useRoute, useRouter} from "vue-router";
import type {RouteLocationRaw} from "vue-router";

import {useSite} from "../../context";
import type {Failure, Result} from "../../http/core";
import {createFeedbackAdminApi} from "../../http/feedback-admin";
import {failureText} from "../../http/failure-text";
import {locale} from "../../locale";
import {useAdminText} from "./text";
import AdminConfirmDialog from "./AdminConfirmDialog.vue";
import {lastPageIfPastEnd} from "./list-query";
import SurveyLimitsDialog from "./surveys/SurveyLimitsDialog.vue";
import SurveyTally from "./surveys/SurveyTally.vue";
import {environmentParts} from "./surveys/audience-text";
import {SURVEY_MISSING_STATE} from "./surveys/missing-state";
import {localDay, localMinute} from "./surveys/model";
import {outdated} from "./surveys/outdated";
import {ADMIN_PAGE_SIZE} from "./use-admin-list";

const DAY_MS = 86_400_000;

const {api, clock} = useSite();
const feedbackApi = createFeedbackAdminApi(api);
const t = useAdminText();
const port = useText();
const route = useRoute();
const router = useRouter();

const numbers = computed(() => new Intl.NumberFormat(locale.value));
const formatNumber = (value: number): string => numbers.value.format(value);

const surveyId = computed(() => String(route.params.id ?? ""));

// ---- 读出与换页 ----

type Phase = {readonly kind: "loading"} | {readonly kind: "failed"; readonly text: string} | {readonly kind: "ready"};
const phase = shallowRef<Phase>({kind: "loading"});
const detail = shallowRef<SurveyDetail>();
const results = shallowRef<SurveyResults>();
/** 读出的先后：换了问卷之后，之前那次读出的回答不再用。 */
let loadSeq = 0;

function goMissing(): void {
    void router.replace({name: "admin-surveys", state: SURVEY_MISSING_STATE});
}

function leaveTo(target: RouteLocationRaw): void {
    void router.replace(target);
}

/** 读出失败：不在了回列表；别的写在页面上，带“重试”。 */
function failed(failure: Failure): void {
    if (failure.kind === "code" && failure.code === "not_found") {
        goMissing();
        return;
    }
    phase.value = {kind: "failed", text: port.t(failureText("feedback", failure))};
}

/** 换上一份详情：草稿换成出题页。 */
function applyDetail(next: SurveyDetail): boolean {
    if (next.state === "draft") {
        leaveTo({name: "admin-survey-edit", params: {id: next.id}});
        return false;
    }
    detail.value = next;
    return true;
}

async function load(): Promise<void> {
    const seq = ++loadSeq;
    phase.value = {kind: "loading"};
    detail.value = undefined;
    results.value = undefined;
    responses.value = undefined;
    responsesOpen.value = false;
    responsesPage.value = 1;
    anchor = undefined;
    const id = surveyId.value;
    const [detailResult, resultsResult] = await Promise.all([feedbackApi.getSurvey(id), feedbackApi.getResults(id)]);
    if (seq !== loadSeq) return;
    if (!detailResult.ok) {
        failed(detailResult.failure);
        return;
    }
    if (!applyDetail(detailResult.value)) return;
    if (!resultsResult.ok) {
        failed(resultsResult.failure);
        return;
    }
    results.value = resultsResult.value;
    phase.value = {kind: "ready"};
}

/** 处置之后重取详情（份数、上限、状态、保留）。失败写在页面上：页面里的数已经不对了。 */
async function refreshDetail(): Promise<void> {
    const seq = loadSeq;
    const result = await feedbackApi.getSurvey(surveyId.value);
    if (seq !== loadSeq) return;
    if (result.ok) applyDetail(result.value);
    else failed(result.failure);
}

async function refreshResults(): Promise<void> {
    const seq = loadSeq;
    const result = await feedbackApi.getResults(surveyId.value);
    if (seq !== loadSeq) return;
    if (result.ok) results.value = result.value;
    else failed(result.failure);
}

watch(surveyId, () => void load());
onMounted(() => void load());

const title = computed(() => {
    const value = detail.value?.title ?? "";
    return value === "" ? t("admin.surveys.untitled") : value;
});
const published = computed(() => detail.value?.state === "published");

// ---- 概览 ----

/** 截止或结束那一格：没结束时写截止与还剩几天，结束了写结束时刻与是到了截止还是提前关闭（结束时刻取二者中较早的）。 */
const timing = computed(() => {
    const current = detail.value;
    if (current === undefined) return undefined;
    if (current.endedAt !== null) {
        const byDeadline = current.closesAt !== null && Date.parse(current.endedAt) >= Date.parse(current.closesAt);
        return {label: t("admin.surveys.results.overview.endedAt"), value: localMinute(current.endedAt), sub: t(byDeadline ? "admin.surveys.results.overview.byDeadline" : "admin.surveys.results.overview.closedEarly")};
    }
    if (current.closesAt === null) return {label: t("admin.surveys.results.overview.closesAt"), value: t("admin.surveys.list.noDeadline"), sub: ""};
    const days = Math.floor((Date.parse(current.closesAt) - clock.now()) / DAY_MS);
    return {
        label: t("admin.surveys.results.overview.closesAt"),
        value: localMinute(current.closesAt),
        sub: days < 1 ? t("admin.surveys.results.overview.lessThanDay") : t("admin.surveys.results.overview.remaining", {days: formatNumber(days)}),
    };
});

/** 逐份答卷那一格：已删除、到哪天删除，或者还没结束（结束后按保留天数删除）。 */
const retention = computed(() => {
    const current = detail.value;
    if (current === undefined) return "";
    if (current.responsesDeletedAt !== null) return t("admin.surveys.results.overview.deleted");
    if (current.responsesRetainUntil !== null) return t("admin.surveys.results.overview.deleteOn", {date: localDay(current.responsesRetainUntil)});
    return t("admin.surveys.results.overview.retainAfterEnd");
});

const meterWidth = computed(() => {
    const current = detail.value;
    if (current === undefined || current.maxResponses === 0) return "0%";
    return `${Math.min(100, (current.responseCount / current.maxResponses) * 100)}%`;
});

function resultOf(question: Question): SurveyResults["questions"][number] | undefined {
    return results.value?.questions.find((entry) => entry.id === question.id);
}

// ---- 逐份答卷 ----

const responsesDeleted = computed(() => (detail.value?.responsesDeletedAt ?? null) !== null);
const responsesOpen = shallowRef(false);
const responsesPage = shallowRef(1);
const responses = shallowRef<{readonly items: readonly AdminResponseItem[]; readonly total: number}>();
const responsesLoading = shallowRef(false);
const responsesError = shallowRef<string>();
/** 第一页回应里的 `anchor`：翻页时带上，之后新交的答卷不挤动页码（同 `site.admin` 的分页）。 */
let anchor: string | undefined;
let responsesSeq = 0;

const responsesMode = computed(() => (responsesDeleted.value ? "deleted" : responsesOpen.value ? "open" : "collapsed"));

async function fetchResponses(): Promise<void> {
    const seq = ++responsesSeq;
    const loadAt = loadSeq;
    responsesLoading.value = true;
    responsesError.value = undefined;
    const page = responsesPage.value;
    const result = await feedbackApi.listResponses(surveyId.value, {page: String(page), pageSize: String(ADMIN_PAGE_SIZE), ...(page > 1 && anchor !== undefined ? {anchor} : {})});
    if (seq !== responsesSeq || loadAt !== loadSeq) return;
    responsesLoading.value = false;
    if (!result.ok) {
        if (result.failure.kind === "code" && result.failure.code === "not_found") goMissing();
        else responsesError.value = port.t(failureText("feedback", result.failure));
        return;
    }
    // 删掉一份后这一页空了（翻到了最后一页之后）：退到最后一页再取。
    const last = lastPageIfPastEnd(result.value, page, ADMIN_PAGE_SIZE);
    if (last !== undefined) {
        responsesPage.value = last;
        return;
    }
    if (page === 1) anchor = result.value.anchor;
    responses.value = result.value;
}

watch(responsesPage, () => {
    if (responsesOpen.value) void fetchResponses();
});

function toggleResponses(): void {
    responsesOpen.value = !responsesOpen.value;
    if (responsesOpen.value && responses.value === undefined) void fetchResponses();
}

const responsesCard = useTemplateRef<HTMLElement>("responsesCard");

/** 文字题的“看逐份答卷”：展开并滚过去。系统要求减弱动效时直接到位，不滑过去。 */
async function viewResponses(): Promise<void> {
    if (!responsesOpen.value) toggleResponses();
    await nextTick();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    responsesCard.value?.scrollIntoView({block: "start", behavior: reduced ? "auto" : "smooth"});
}

const range = computed(() => {
    const list = responses.value;
    if (list === undefined || list.items.length === 0) return "";
    const from = (responsesPage.value - 1) * ADMIN_PAGE_SIZE + 1;
    return t("admin.surveys.results.responses.range", {from: formatNumber(from), to: formatNumber(from + list.items.length - 1), total: formatNumber(list.total)});
});
const pageCount = computed(() => Math.max(1, Math.ceil((responses.value?.total ?? 0) / ADMIN_PAGE_SIZE)));

/** 这一页第 `index` 份在全部答卷里是第几份（同“第 1 到 20 份”的数法）：同一天的几份靠它分开。 */
function ordinalOf(index: number): string {
    return formatNumber((responsesPage.value - 1) * ADMIN_PAGE_SIZE + index + 1);
}

/** 日期：与今天同一年时写“月-日”，否则写全（服务端给的是 `YYYY-MM-DD`）。 */
function dayText(day: string): string {
    return day.startsWith(`${new Date(clock.now()).getFullYear()}-`) ? day.slice(5) : day;
}

/** 一题的答案写成文字：选项写选项的文字，评分写“4 / 5”，没答写“没答”。都当纯文字显示。 */
function answerText(question: Question, answer: AdminResponseItem["answers"][string] | undefined): string {
    if (answer === undefined) return t("admin.surveys.results.responses.unanswered");
    if (question.kind === "single" || question.kind === "multi") {
        const label = (id: string): string => question.options.find((option) => option.id === id)?.label ?? id;
        return Array.isArray(answer) ? answer.map(label).join(t("admin.surveys.results.responses.separator")) : label(String(answer));
    }
    if (question.kind === "rating") return t("admin.surveys.results.responses.rating", {value: String(answer), max: RATING.max});
    return Array.isArray(answer) ? answer.join(t("admin.surveys.results.responses.separator")) : String(answer);
}

function answerOf(item: AdminResponseItem, question: Question): AdminResponseItem["answers"][string] | undefined {
    return Object.hasOwn(item.answers, question.id) ? item.answers[question.id] : undefined;
}

const responseMenu = computed<DropdownMenuItemData[]>(() => [{id: "delete", label: t("admin.surveys.results.deleteResponse.menu"), iconClass: "i-lucide-trash-2", tone: "danger"}]);
const deleteResponseOpen = shallowRef(false);
const deletingResponse = shallowRef<string>();

function onResponseMenu(item: AdminResponseItem, id: string): void {
    if (id !== "delete") return;
    deletingResponse.value = item.responseId;
    deleteResponseOpen.value = true;
}

const deleteResponseRun = (): Promise<Result<unknown>> => feedbackApi.deleteResponse(surveyId.value, deletingResponse.value ?? "");

/** 删掉一份（或它已经不在了）：份数、分布与这一页都重取。 */
function responseDeleted(): void {
    void refreshDetail();
    void refreshResults();
    void fetchResponses();
}

// ---- 关闭、改截止与上限、删除问卷 ----

const closeOpen = shallowRef(false);
const limitsOpen = shallowRef(false);
const deleteOpen = shallowRef(false);

const closeRun = (): Promise<Result<unknown>> => feedbackApi.closeSurvey(surveyId.value);
const deleteRun = (): Promise<Result<unknown>> => feedbackApi.deleteSurvey(surveyId.value);

function closed(): void {
    void refreshDetail();
    void refreshResults();
}

/** 关闭、改截止与上限失败：状态已经过时的重取，问卷已经不在发布中时页头的两个按钮随之收起。确认框留着写原因。 */
function actionFailed(failure: Failure): void {
    if (outdated(failure)) closed();
}

const moreItems = computed<DropdownMenuItemData[]>(() => [{id: "delete", label: t("admin.surveys.delete.menu"), iconClass: "i-lucide-trash-2", tone: "danger"}]);

function onMore(id: string): void {
    if (id === "delete") deleteOpen.value = true;
}

function deleted(): void {
    leaveTo({name: "admin-surveys"});
}
</script>

<template>
    <div class="survey-results" data-site-page="admin-survey" :data-state="detail?.state">
        <header class="survey-results__head">
            <RouterLink :to="{name: 'admin-surveys'}" class="survey-results__back nb-ui-focus-ring"><span class="i-lucide-chevron-left" aria-hidden="true" />{{ t("admin.surveys.back") }}</RouterLink>
            <h1 :class="{'is-untitled': detail !== undefined && detail.title === ''}">{{ detail === undefined ? "" : title }}</h1>
            <Transition name="survey-results-fade">
                <span v-if="detail !== undefined" class="survey-results__state" :data-state="detail.state"><span aria-hidden="true" />{{ t(`admin.surveys.states.${detail.state}`) }}</span>
            </Transition>
            <span class="survey-results__actions">
                <template v-if="phase.kind === 'ready' && published">
                    <Button variant="secondary" size="sm" @click="limitsOpen = true">{{ t("admin.surveys.results.limits") }}</Button>
                    <Button variant="secondary" size="sm" @click="closeOpen = true">{{ t("admin.surveys.results.close") }}</Button>
                </template>
                <DropdownMenu :items="moreItems" align="end" @select="onMore">
                    <IconButton icon-class="i-lucide-ellipsis" :aria-label="t('admin.surveys.more')" :title="t('admin.surveys.more')" />
                </DropdownMenu>
            </span>
        </header>

        <Transition name="survey-results-fade" mode="out-in">
            <div v-if="phase.kind === 'failed'" key="failed" class="survey-results__failed">
                <span>{{ t("admin.surveys.loadFailed") }}：{{ phase.text }}</span>
                <Button variant="secondary" size="sm" @click="load">{{ t("admin.surveys.retry") }}</Button>
            </div>
            <div v-else-if="phase.kind === 'ready' && detail !== undefined" key="ready" class="survey-results__column">
                <!-- 概览：同看板顶上那张卡，细竖线分格；只放接口真有的三样。 -->
                <section class="survey-results__card survey-results__overview" data-survey-overview>
                    <div class="survey-results__cell is-wide">
                        <span class="survey-results__label">{{ t("admin.surveys.results.overview.responses") }}</span>
                        <span class="survey-results__big"><b>{{ formatNumber(detail.responseCount) }}</b><i>{{ t("admin.surveys.results.overview.of", {max: formatNumber(detail.maxResponses)}) }}</i></span>
                        <span class="survey-results__meter"><span :style="{width: meterWidth}" /></span>
                    </div>
                    <div v-if="timing !== undefined" class="survey-results__cell">
                        <span class="survey-results__label">{{ timing.label }}</span>
                        <span class="survey-results__mid">{{ timing.value }}</span>
                        <span class="survey-results__sub">{{ timing.sub }}</span>
                    </div>
                    <div class="survey-results__cell">
                        <span class="survey-results__label">{{ t("admin.surveys.results.overview.retention") }}</span>
                        <span class="survey-results__mid">{{ retention }}</span>
                        <span class="survey-results__sub">{{ t("admin.surveys.results.overview.summaryKept") }}</span>
                    </div>
                </section>

                <SurveyTally
                    v-for="(question, index) in detail.questions"
                    :key="question.id"
                    :question="question"
                    :index="index"
                    :result="resultOf(question)"
                    :responses-available="!responsesDeleted"
                    @view-responses="viewResponses"
                />

                <!-- 逐份答卷：默认收起成一行；展开后一份一块、细线隔开，底下翻页。 -->
                <section ref="responsesCard" class="survey-results__card survey-results__responses" :class="{'is-open': responsesMode === 'open'}" :data-survey-responses="responsesMode">
                    <button v-if="!responsesDeleted" type="button" class="survey-results__rhead nb-ui-focus-ring" :aria-expanded="responsesOpen" @click="toggleResponses">
                        <span class="i-lucide-chevron-right survey-results__chevron" aria-hidden="true" />
                        <b>{{ t("admin.surveys.results.responses.title") }}</b>
                        <span class="survey-results__sub">{{ t("admin.surveys.results.responses.total", {count: formatNumber(detail.responseCount)}) }}</span>
                    </button>
                    <div v-else class="survey-results__rhead is-static">
                        <b>{{ t("admin.surveys.results.responses.title") }}</b>
                        <span class="survey-results__sub">{{ t("admin.surveys.results.responses.deletedOn", {date: detail.responsesDeletedAt === null ? "" : localDay(detail.responsesDeletedAt)}) }}</span>
                    </div>
                    <div v-if="!responsesDeleted" class="survey-results__reveal">
                        <div class="survey-results__rlist" :inert="!responsesOpen">
                            <p v-if="responsesError !== undefined" class="survey-results__rnote is-error">
                                <span>{{ responsesError }}</span>
                                <Button variant="secondary" size="sm" @click="fetchResponses">{{ t("admin.surveys.retry") }}</Button>
                            </p>
                            <p v-else-if="responses === undefined" class="survey-results__rnote">{{ t("admin.surveys.results.responses.loading") }}</p>
                            <p v-else-if="responses.items.length === 0" class="survey-results__rnote">{{ t("admin.surveys.results.responses.empty") }}</p>
                            <TransitionGroup v-else name="survey-results-list" tag="div" :class="{'is-loading': responsesLoading}" class="survey-results__items">
                                <article v-for="(item, itemIndex) in responses.items" :key="item.responseId" class="survey-results__response" :data-survey-response="item.responseId">
                                    <header>
                                        <span class="survey-results__day">{{ dayText(item.day) }}</span>
                                        <span v-if="item.environment !== null" class="survey-results__env">
                                            <span v-for="(part, partIndex) in environmentParts(t, item.environment)" :key="partIndex">{{ part }}</span>
                                        </span>
                                        <span v-else class="survey-results__env">{{ t("admin.surveys.results.responses.noEnvironment") }}</span>
                                        <DropdownMenu :items="responseMenu" align="end" @select="onResponseMenu(item, $event)">
                                            <IconButton
                                                size="sm"
                                                icon-class="i-lucide-ellipsis"
                                                :aria-label="t('admin.surveys.results.responses.more', {ordinal: ordinalOf(itemIndex), day: dayText(item.day)})"
                                                :title="t('admin.surveys.results.responses.more', {ordinal: ordinalOf(itemIndex), day: dayText(item.day)})"
                                                :data-survey-response-menu="item.responseId"
                                            />
                                        </DropdownMenu>
                                    </header>
                                    <dl>
                                        <div v-for="(question, index) in detail.questions" :key="question.id">
                                            <dt>{{ index + 1 }}&nbsp;&nbsp;{{ question.prompt }}</dt>
                                            <dd :class="{'is-empty': answerOf(item, question) === undefined}">{{ answerText(question, answerOf(item, question)) }}</dd>
                                        </div>
                                    </dl>
                                </article>
                            </TransitionGroup>
                            <footer v-if="responses !== undefined && responses.items.length > 0" class="survey-results__rfoot">
                                <span>{{ range }}</span>
                                <Pagination v-model="responsesPage" :page-count="pageCount" :nav-label="t('admin.surveys.results.responses.pages')" />
                            </footer>
                        </div>
                    </div>
                </section>
            </div>
        </Transition>

        <SurveyLimitsDialog
            v-if="detail !== undefined && published"
            v-model:open="limitsOpen"
            :survey="detail"
            :api="feedbackApi"
            @done="refreshDetail"
            @missing="goMissing"
            @failed="actionFailed"
        />
        <AdminConfirmDialog
            v-model:open="closeOpen"
            :title="t('admin.surveys.results.closeConfirm.title', {title})"
            :description="t('admin.surveys.results.closeConfirm.description')"
            :confirm-label="t('admin.surveys.results.closeConfirm.confirm')"
            danger
            owner="feedback"
            :run="closeRun"
            @done="closed"
            @missing="goMissing"
            @failed="actionFailed"
        />
        <AdminConfirmDialog
            v-model:open="deleteResponseOpen"
            :title="t('admin.surveys.results.deleteResponse.title')"
            :description="t('admin.surveys.results.deleteResponse.description')"
            :confirm-label="t('admin.surveys.results.deleteResponse.confirm')"
            danger
            owner="feedback"
            :run="deleteResponseRun"
            @done="responseDeleted"
            @missing="responseDeleted"
        />
        <AdminConfirmDialog
            v-model:open="deleteOpen"
            :title="t('admin.surveys.delete.title', {title})"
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
.survey-results {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
}

.survey-results__head {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 36px;
    padding-left: 4px;
}

.survey-results__back {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
}

.survey-results__back span {
    width: 16px;
    height: 16px;
}

.survey-results__head h1 {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: var(--text-lg);
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.survey-results__head h1.is-untitled {
    color: var(--text-muted);
}

.survey-results__state {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.survey-results__state > span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--text-muted);
    transition: background-color var(--motion-fast);
}

.survey-results__state[data-state="published"] > span {
    background: var(--status-success);
}

.survey-results__actions {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    margin-left: auto;
}

.survey-results__failed {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 16px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    color: var(--status-danger);
}

/* 一栏封顶，宽屏不拉满。 */
.survey-results__column {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 960px;
    min-width: 0;
    padding-bottom: 24px;
}

.survey-results__card {
    padding: 16px 20px;
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
}

.survey-results__overview {
    display: grid;
    grid-template-columns: 2fr 1fr 1fr;
}

.survey-results__cell {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 0 20px;
}

.survey-results__cell:first-child {
    padding-left: 0;
}

.survey-results__cell + .survey-results__cell {
    border-left: var(--border-w) solid var(--divider);
}

.survey-results__label {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.survey-results__big {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-variant-numeric: tabular-nums;
}

.survey-results__big b {
    font-size: 30px;
    font-weight: 600;
    line-height: 1.2;
}

.survey-results__big i {
    font-style: normal;
    color: var(--text-muted);
}

.survey-results__meter {
    height: 6px;
    margin-top: 4px;
    border-radius: 3px;
    background: var(--bg-subtle);
    overflow: hidden;
}

.survey-results__meter span {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--accent-main);
    transition: width var(--motion-move) var(--ease-layout);
}

.survey-results__mid {
    margin-top: 6px;
    font-size: var(--text-md);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.survey-results__sub {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

/* 逐份答卷 */
.survey-results__responses {
    margin-top: 12px;
    padding: 0;
}

.survey-results__rhead {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    width: 100%;
    padding: 16px 20px;
    border: none;
    border-radius: var(--radius-panel);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.survey-results__rhead.is-static {
    cursor: default;
}

.survey-results__chevron {
    width: 16px;
    height: 16px;
    align-self: center;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.survey-results__responses.is-open .survey-results__chevron {
    transform: rotate(90deg);
}

.survey-results__reveal {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows var(--motion-move) var(--ease-layout);
}

.survey-results__responses.is-open .survey-results__reveal {
    grid-template-rows: 1fr;
}

.survey-results__rlist {
    min-height: 0;
    overflow: hidden;
}

.survey-results__rnote {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: 14px 20px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-results__rnote.is-error {
    color: var(--status-danger);
}

.survey-results__items {
    position: relative;
    transition: opacity var(--motion-fast);
}

/* 翻页取回来之前，上一页淡一点，不清空（高度不跳）。 */
.survey-results__items.is-loading {
    opacity: 0.6;
}

.survey-results__response {
    padding: 14px 20px;
    border-top: var(--border-w) solid var(--divider);
}

.survey-results__response header {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 8px;
}

.survey-results__day {
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.survey-results__env {
    display: flex;
    gap: 12px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.survey-results__response header > :last-child {
    margin-left: auto;
}

.survey-results__response dl {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
}

.survey-results__response dl > div {
    display: grid;
    grid-template-columns: minmax(0, 32%) minmax(0, 1fr);
    gap: 16px;
}

.survey-results__response dt {
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.survey-results__response dd {
    margin: 0;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.survey-results__response dd.is-empty {
    color: var(--text-muted);
}

.survey-results__rfoot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 20px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.survey-results-fade-enter-active,
.survey-results-fade-leave-active {
    transition: opacity var(--motion-fast);
}

.survey-results-fade-enter-from,
.survey-results-fade-leave-to {
    opacity: 0;
}

/* 删掉的一份淡出，后面的往上挪。挪动是位移，用减弱动效下归零的 move 档；淡出留着。 */
.survey-results-list-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

.survey-results-list-enter-active,
.survey-results-list-leave-active {
    transition: opacity var(--motion-fast);
}

.survey-results-list-enter-from,
.survey-results-list-leave-to {
    opacity: 0;
}

.survey-results-list-leave-active {
    position: absolute;
    width: 100%;
}
</style>
