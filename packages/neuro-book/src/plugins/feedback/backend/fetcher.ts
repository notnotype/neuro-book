/**
 * 取问卷清单（surveys.md 输出 1 到 4；protocol 输出 1）：
 * - 自动取：自动取清单的前提成立时，每个本机日至多一次，在启动后（或前提在运行中变成成立后）随机 1 到 10 分钟的时刻取。这个本机日
 *   在发请求之前记下，取失败了这一天也不再自动取。
 * - 手动取：问卷入口打开时（`refresh()`），联网的前提成立、距上一次成功超过 1 小时才取，与基础统计开不开无关。
 * - 被限流时 `Retry-After` 给出的最早下一次时刻存下，之前自动与手动都不取。
 * - 失败时保留本机清单，只把这次运行的 `stale` 置上；清单里逐份用合同包的 `surveyIssues(…, "client")` 判，不合格的只跳过那一份。
 *
 * 同一时刻至多一个请求在途：手动与自动撞上时后到的等在途的那一次，不另发。
 */

import {FEEDBACK_PATHS, isUtcSecond, MAX_PUBLISHED, SurveyListBody, surveyIssues} from "@notnotype/nb-site-feedback-contract";
import type {Question, Survey} from "@notnotype/nb-site-feedback-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {Value} from "typebox/value";

import {errorText, retryAfterMs} from "nbook/backend/egress";
import type {RetryAfterRange} from "nbook/backend/egress";
import {localDate} from "nbook/shared/local-date";

import type {FeedbackState, StoredSurvey} from "../shared/contracts";
import {parseJson, request} from "./request";
import type {RequestOptions} from "./request";
import type {FeedbackStore} from "./state";

/** 清单的回应体至多读 400 KiB：5 份 × 64 KiB 加外壳（计划第 12 节第 15 条）。 */
export const LIST_READ_LIMIT = 400 * 1024;
export const LIST_TIMEOUT_MS = 30_000;
/** 手动取：距上一次成功超过这么久才取（输出 2）。 */
export const MANUAL_MIN_INTERVAL_MS = 60 * 60_000;
/** 自动取在启动后（或前提变成成立后）随机延迟的范围（输出 1）。 */
export const AUTO_DELAY_MIN_MS = 60_000;
export const AUTO_DELAY_SPAN_MS = 9 * 60_000;
/** 取清单的 `Retry-After` 夹紧范围：至少 1 分钟，至多 1 天。 */
export const LIST_RETRY_AFTER_RANGE: RetryAfterRange = {minMs: 60_000, maxMs: 24 * 60 * 60_000};

/** 一次取清单的结局：`fetched` 取到并存下；`skipped` 没取（条件不满足、限流时刻没到、自动取今天已取过）；`failed` 取失败或存不下。 */
export type FetchOutcome = "fetched" | "skipped" | "failed";

/** 解析清单的回应：合格的问卷（已按认识的字段重新组过）与服务端时间；回应本身不合协议时为 null。 */
export function parseSurveyList(text: string): {readonly serverTime: number; readonly surveys: StoredSurvey[]; readonly skipped: number} | null {
    const parsed = parseJson(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    // 外壳里不认识的字段忽略（protocol 边界与兼容）：只取两个认识的字段再按合同包的形状核对，服务端以后加字段时旧应用照样取得到。
    const {serverTime: time, surveys: items} = parsed as Record<string, unknown>;
    const body = {serverTime: time, surveys: items};
    // 形状只核对写法；`2026-02-30T00:00:00Z` 这样写法对、日历上没有的时刻，`Date.parse` 会挪到 3 月 2 日，由 `isUtcSecond` 拒掉。
    if (!Value.Check(SurveyListBody, body) || !isUtcSecond(body.serverTime)) return null;
    const serverTime = Date.parse(body.serverTime);
    const surveys: StoredSurvey[] = [];
    let skipped = 0;
    for (const item of body.surveys) {
        // 协议说至多 5 份；多出来的不存，免得记录超过它的上界（`shared/contracts.ts` 的算式）。
        if (surveys.length >= MAX_PUBLISHED || surveyIssues(item, "client").length > 0) {
            skipped += 1;
            continue;
        }
        surveys.push(knownFields(item as Survey));
    }
    return {serverTime, surveys, skipped};
}

/** 只留应用认识的字段（protocol 边界与兼容：别的不认识的字段忽略）；`surveyIssues` 判过，这些字段的取值都合格。 */
function knownFields(survey: Survey): StoredSurvey {
    const audience = survey.audience;
    return {
        id: survey.id,
        title: survey.title,
        intro: survey.intro,
        closesAt: survey.closesAt,
        audience: {
            ...(audience.appVersion === undefined ? {} : {appVersion: {
                ...(audience.appVersion.min === undefined ? {} : {min: audience.appVersion.min}),
                ...(audience.appVersion.max === undefined ? {} : {max: audience.appVersion.max}),
            }}),
            ...(audience.os === undefined ? {} : {os: [...audience.os]}),
            ...(audience.locale === undefined ? {} : {locale: [...audience.locale]}),
            ...(audience.channel === undefined ? {} : {channel: [...audience.channel]}),
            ...(audience.minInstallDays === undefined ? {} : {minInstallDays: audience.minInstallDays}),
        },
        questions: survey.questions.map(knownQuestion),
    };
}

function knownQuestion(question: Question): StoredSurvey["questions"][number] {
    const base = {id: question.id, prompt: question.prompt, required: question.required};
    switch (question.kind) {
        case "single":
            return {...base, kind: "single", options: question.options.map((option) => ({id: option.id, label: option.label}))};
        case "multi":
            return {...base, kind: "multi", options: question.options.map((option) => ({id: option.id, label: option.label})), maxChoices: question.maxChoices};
        case "rating":
            return {...base, kind: "rating", lowLabel: question.lowLabel, highLabel: question.highLabel};
        case "text":
            return {...base, kind: "text", maxLength: question.maxLength};
    }
}

/** 手动取的间隔（输出 2）：距上一次成功超过 1 小时。记下的时刻晚于此刻（时钟往回调过）时按此刻算：差为 0，不取。限流另判。 */
function manualDue(state: FeedbackState, now: number): boolean {
    if (state.fetchNotBefore !== null && state.fetchNotBefore > now) return false;
    const last = state.lastSuccessAt === null ? null : Math.min(state.lastSuccessAt, now);
    return last === null || now - last > MANUAL_MIN_INTERVAL_MS;
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface FetcherOptions {
    readonly store: FeedbackStore;
    readonly clock: RuntimeClock;
    readonly random: () => number;
    readonly origin: string;
    readonly request: RequestOptions;
    /** 联网的前提（手动取只看它）。 */
    readonly networkOk: () => boolean;
    /** 自动取清单与邀请的前提（输入与前置条件）。 */
    readonly autoOk: () => boolean;
    /** 取到并存下之后（问卷入口重画、邀请再看一次）；取失败、`stale` 变了也调。 */
    readonly changed: () => void;
    readonly warn: Warn;
}

export class ListFetcher {
    readonly #options: FetcherOptions;
    #inFlight: Promise<FetchOutcome> | null = null;
    #cancelAuto: (() => void) | null = null;
    #stale = false;
    #stopped = false;

    constructor(options: FetcherOptions) {
        this.#options = options;
    }

    /** 这次运行里最近一次取清单失败了（输出 3）。 */
    get stale(): boolean {
        return this.#stale;
    }

    /**
     * 自动取清单的前提此刻成立、今天还没自动取过、还没排上时，排在随机 1 到 10 分钟之后；前提不成立时撤掉排好的。启动时与前提可能变化
     * 时（设置变了）调。
     */
    async armAuto(): Promise<void> {
        if (this.#stopped) return;
        if (!this.#options.autoOk()) {
            this.#cancelAuto?.();
            this.#cancelAuto = null;
            return;
        }
        if (this.#cancelAuto !== null) return;
        const read = await this.#options.store.read();
        if (!read.ok || read.state.lastAutoFetchDay === localDate(this.#options.clock.now()) || this.#cancelAuto !== null || this.#stopped) return;
        const delay = AUTO_DELAY_MIN_MS + Math.floor(this.#options.random() * AUTO_DELAY_SPAN_MS);
        this.#cancelAuto = this.#options.clock.schedule(() => {
            this.#cancelAuto = null;
            void this.fetch("auto");
        }, delay);
    }

    /** 取一次（自动或手动）。条件在这里判：自动看自动取清单的前提与“今天取过没有”，手动看联网的前提与“距上一次成功超过 1 小时”。 */
    fetch(kind: "auto" | "manual"): Promise<FetchOutcome> {
        if (this.#inFlight !== null) return this.#inFlight;
        // 抛错时记诊断、按失败交回：自动取的调用方不等结果（`void`），reject 会成为未处理的拒绝，宿主把它当致命错误。
        const run = this.#run(kind).catch((error: unknown): FetchOutcome => {
            this.#options.warn("feedback.fetch-failed", "fetching the survey list failed unexpectedly", {kind, error: errorText(error)});
            return "failed";
        }).finally(() => {
            this.#inFlight = null;
        });
        this.#inFlight = run;
        return run;
    }

    stop(): void {
        this.#stopped = true;
        this.#cancelAuto?.();
        this.#cancelAuto = null;
    }

    /** 等在途的那一次结束（停止时用）。 */
    async settled(): Promise<void> {
        await this.#inFlight;
    }

    async #run(kind: "auto" | "manual"): Promise<FetchOutcome> {
        const {store, clock, warn} = this.#options;
        if (this.#stopped || !this.#options.networkOk()) return "skipped";
        if (kind === "auto" && !this.#options.autoOk()) return "skipped";
        const today = localDate(clock.now());
        // 手动取多数时候不取（问卷入口每打开一次调一次，距上一次成功常不到 1 小时）：先读一次，不取时不写盘。
        if (kind === "manual") {
            const before = await store.read();
            if (before.ok && !manualDue(before.state, clock.now())) return "skipped";
        }
        // 先认领：自动取把今天记下（失败了今天也不再自动取），手动取核对距上一次成功的间隔；限流的时刻没到时都不取。
        const claimed = await store.update((state) => {
            const now = clock.now();
            if (state.fetchNotBefore !== null && state.fetchNotBefore > now) return {state, result: false};
            if (kind === "auto") {
                if (state.lastAutoFetchDay === today) return {state, result: false};
                return {state: {...state, lastAutoFetchDay: today}, result: true};
            }
            return {state, result: manualDue(state, now)};
        });
        if (!claimed.ok) {
            warn("feedback.state-unwritable", "the feedback state could not be written; the survey list is not fetched", {step: "fetch-claim", code: claimed.code, detail: claimed.detail});
            return "failed";
        }
        if (!claimed.result) return "skipped";

        const result = await request(new URL(FEEDBACK_PATHS.surveys, this.#options.origin), {method: "GET", timeoutMs: LIST_TIMEOUT_MS, readLimit: LIST_READ_LIMIT}, this.#options.request);
        // 停止期间的结果不记、不推：存储随后也要停。
        if (result.kind === "aborted" || this.#stopped) return "skipped";
        const now = clock.now();
        let failure: {readonly detail: string; readonly status: number | null; readonly notBefore: number | null} | null = null;
        let parsed: ReturnType<typeof parseSurveyList> = null;
        if (result.kind !== "response") failure = {detail: result.detail, status: "status" in result ? result.status : null, notBefore: null};
        else if (result.response.status !== 200) {
            const wait = result.response.status === 429 ? retryAfterMs(result.response, now, LIST_RETRY_AFTER_RANGE) : null;
            failure = {detail: `status ${String(result.response.status)}`, status: result.response.status, notBefore: wait === null ? null : now + wait};
        } else {
            parsed = parseSurveyList(result.text);
            if (parsed === null) failure = {detail: "the response body is not a survey list", status: 200, notBefore: null};
        }

        if (failure !== null || parsed === null) {
            const notBefore = failure?.notBefore ?? null;
            if (notBefore !== null) {
                const written = await store.update((state) => ({state: {...state, fetchNotBefore: notBefore}, result: null}));
                if (!written.ok) warn("feedback.state-unwritable", "the rate limit time could not be recorded", {step: "fetch-retry-after", code: written.code, detail: written.detail});
            }
            warn("feedback.fetch-failed", "the survey list could not be fetched; the local list is kept", {kind, status: failure?.status ?? null, detail: failure?.detail ?? ""});
            this.#stale = true;
            this.#options.changed();
            return "failed";
        }
        const list = parsed;
        if (list.skipped > 0) warn("feedback.surveys-skipped", "some surveys in the list were not understood and are skipped", {skipped: list.skipped});
        const written = await store.update((state) => ({
            state: {...state, list: {surveys: list.surveys, skewMs: list.serverTime - now}, lastSuccessAt: now, fetchNotBefore: null},
            result: null,
        }));
        if (!written.ok) {
            warn("feedback.state-unwritable", "the fetched survey list could not be stored", {step: "fetch-store", code: written.code, detail: written.detail});
            this.#stale = true;
            this.#options.changed();
            return "failed";
        }
        this.#stale = false;
        this.#options.changed();
        return "fetched";
    }
}
