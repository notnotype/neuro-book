/**
 * 问卷记录的读写（surveys.md“副作用与数据”）：每次改动经记录的 `update` 一次写完，写之前按此刻整理（`tidy`）。取清单、邀请、提交、
 * 发送、取消各自在一次 `update` 里认领与改写（读写的通用部分在 `cell.ts`）。
 */

import type {RecordHandle} from "nbook/shared/storage";

import {RecordCell} from "./cell";
import type {CellUpdate} from "./cell";

import type {FeedbackState, MarkStatus, PendingResponse, StoredSurvey, SurveyMark} from "../shared/contracts";

export const DAY_MS = 24 * 60 * 60 * 1000;
/** 离开本机清单满这么久，问卷的记录只留 `id` 与状态。 */
export const MARK_TRIM_AFTER_MS = 30 * DAY_MS;
/** 离开本机清单的问卷至多留这么多份（最近离开的）。 */
export const MAX_LEFT_MARKS = 200;
/** 待发的答卷总共至多这么多份（surveys.md 已知限制）。 */
export const MAX_PENDING = 5;

export function initialState(installDay: string): FeedbackState {
    return {installDay, list: null, lastSuccessAt: null, fetchNotBefore: null, lastAutoFetchDay: null, lastInviteAt: null, marks: [], pending: []};
}

/**
 * 写之前的整理（surveys.md“副作用与数据”）：
 * - 问卷的记录按本机清单更新“离开的时刻”：在清单里的清掉，不在的记下此刻（已经记过的不动）。
 * - 离开满 30 天的只留 `id` 与状态；离开清单的至多留最近的 200 份，先删最早离开的（只留 `id` 的那些更早，排在前面）。
 * - 记下的时刻晚于此刻（本机时钟往回调过）时按此刻算：否则“满 30 天”“满 7 天”要多等回调的那么久。
 */
export function tidy(state: FeedbackState, now: number): FeedbackState {
    const listed = new Set((state.list?.surveys ?? []).map((survey) => survey.id));
    const inList: SurveyMark[] = [];
    const trimmed: SurveyMark[] = [];
    const left: Array<SurveyMark & {readonly leftAt: number}> = [];
    for (const mark of state.marks) {
        if (listed.has(mark.id)) {
            inList.push({id: mark.id, status: mark.status, leftAt: null});
            continue;
        }
        if (mark.leftAt === undefined) {
            trimmed.push(mark);
            continue;
        }
        const leftAt = mark.leftAt === null ? now : Math.min(mark.leftAt, now);
        if (now - leftAt >= MARK_TRIM_AFTER_MS) trimmed.push({id: mark.id, status: mark.status});
        else left.push({id: mark.id, status: mark.status, leftAt});
    }
    left.sort((a, b) => a.leftAt - b.leftAt);
    const kept = [...trimmed, ...left].slice(-MAX_LEFT_MARKS);
    const pending = state.pending.map((item) => (item.storedAt > now ? {...item, storedAt: now} : item));
    return {...state, marks: [...kept, ...inList], pending};
}

export function markOf(state: FeedbackState, surveyId: string): MarkStatus | null {
    return state.marks.find((mark) => mark.id === surveyId)?.status ?? null;
}

/** 把一份问卷记成 `status`；还没有记录时新加一条（在清单里的 `leftAt` 由下一次 `tidy` 定）。 */
export function withMark(state: FeedbackState, surveyId: string, status: MarkStatus): FeedbackState {
    const exists = state.marks.some((mark) => mark.id === surveyId);
    const marks = exists
        ? state.marks.map((mark) => (mark.id === surveyId ? {...mark, status} : mark))
        : [...state.marks, {id: surveyId, status, leftAt: null}];
    return {...state, marks};
}

export function pendingOf(state: FeedbackState, surveyId: string): PendingResponse | null {
    return state.pending.find((item) => item.surveyId === surveyId) ?? null;
}

export function withoutPending(state: FeedbackState, responseId: string): FeedbackState {
    return {...state, pending: state.pending.filter((item) => item.responseId !== responseId)};
}

export function withPending(state: FeedbackState, responseId: string, change: (item: PendingResponse) => PendingResponse): FeedbackState {
    return {...state, pending: state.pending.map((item) => (item.responseId === responseId ? change(item) : item))};
}

/** 本机清单里的一份问卷；不在清单里为 null。 */
export function listedSurvey(state: FeedbackState, surveyId: string): StoredSurvey | null {
    return state.list?.surveys.find((survey) => survey.id === surveyId) ?? null;
}

/**
 * 启动时的整理（计划第 12 节第 8 条）：上一次运行里没清掉的 `attempt` 说明那次尝试在途中退出了（停止中止、进程崩溃），请求可能已经到了
 * 服务端，按发出过算。
 */
export function settleInterruptedAttempts(state: FeedbackState): FeedbackState {
    if (!state.pending.some((item) => item.attempt)) return state;
    return {...state, pending: state.pending.map((item) => (item.attempt ? {...item, attempt: false, sentEver: true} : item))};
}

export type StoreUpdate<T> = CellUpdate<FeedbackState, T>;

/** 问卷那条记录的读写：整理按此刻（`tidy`）；记录还不存在时以 `missing` 失败（第一次激活时由 `plugin.ts` 写下初值）。 */
export class FeedbackStore extends RecordCell<FeedbackState> {
    constructor(handle: RecordHandle<FeedbackState>, now: () => number) {
        super(handle, {normalize: (state) => tidy(state, now())});
    }
}
