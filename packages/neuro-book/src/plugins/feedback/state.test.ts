/**
 * 问卷状态记录的整理与大小（docs/specs/feedback/surveys.md“副作用与数据”）：离开清单满 30 天只留 `id` 与状态、至多留最近的 200 份；
 * 记录的上界（`shared/contracts.ts` 的算式）经真实的 `nbook.storage` 写一次。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {RESPONSE_MAX_BYTES, SURVEY_MAX_BYTES, TEXT_BUDGET} from "@notnotype/nb-site-feedback-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {FeedbackStore, initialState, MARK_TRIM_AFTER_MS, MAX_LEFT_MARKS, MAX_PENDING, tidy, withMark} from "./backend/state";
import {FEEDBACK_STATE_MAX_BYTES} from "./shared/contracts";
import type {FeedbackState, PendingResponse, StoredSurvey} from "./shared/contracts";
import {DAY, openStateRecord, storedSurvey} from "./testing/samples";

const NOW = Date.parse("2026-12-01T12:00:00Z");

let tmp = "";
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-feedback", "state");
});
afterAll(async () => {
    await rm(tmp, {recursive: true, force: true});
});

const withList = (state: FeedbackState, ids: string[]): FeedbackState => ({...state, list: {surveys: ids.map((id) => storedSurvey(id, NOW + DAY)), skewMs: 0}});

describe("离开清单的问卷的记录", () => {
    it("离开时记下时刻；回到清单时清掉；离开满 30 天只留 id 与状态", () => {
        let state = withMark(withList(initialState("2026-11-01"), ["a"]), "a", "submitted");
        state = tidy(state, NOW);
        expect(state.marks).toEqual([{id: "a", status: "submitted", leftAt: null}]);

        state = tidy({...state, list: {surveys: [], skewMs: 0}}, NOW);
        expect(state.marks).toEqual([{id: "a", status: "submitted", leftAt: NOW}]);
        expect(tidy(state, NOW + MARK_TRIM_AFTER_MS - 1).marks).toEqual([{id: "a", status: "submitted", leftAt: NOW}]);
        const trimmed = tidy(state, NOW + MARK_TRIM_AFTER_MS);
        expect(trimmed.marks).toEqual([{id: "a", status: "submitted"}]);

        // 只留 id 的问卷又出现在清单里：状态仍在，重新算在清单里。
        expect(tidy(withList(trimmed, ["a"]), NOW + MARK_TRIM_AFTER_MS + 1).marks).toEqual([{id: "a", status: "submitted", leftAt: null}]);
    });

    it("离开清单的至多留最近离开的 200 份；在清单里的不算在内", () => {
        let state = withList(initialState("2026-11-01"), ["listed"]);
        state = withMark(state, "listed", "invited");
        for (let index = 0; index < MAX_LEFT_MARKS + 3; index += 1) {
            state = withMark(state, `s${String(index)}`, "submitted");
            state = {...state, marks: state.marks.map((mark) => (mark.id === `s${String(index)}` ? {...mark, leftAt: NOW + index} : mark))};
        }
        const kept = tidy(state, NOW + MAX_LEFT_MARKS + 3);
        expect(kept.marks.filter((mark) => mark.id !== "listed").map((mark) => mark.id)).toEqual(Array.from({length: MAX_LEFT_MARKS}, (_, index) => `s${String(index + 3)}`));
        expect(kept.marks.some((mark) => mark.id === "listed")).toBe(true);
    });

    it("记下的时刻晚于此刻（时钟往回调过）时按此刻算", () => {
        const state = {...withList(initialState("2026-11-01"), []), marks: [{id: "a", status: "ended" as const, leftAt: NOW + 10 * DAY}]};
        const clamped = tidy(state, NOW);
        expect(clamped.marks).toEqual([{id: "a", status: "ended", leftAt: NOW}]);
        // 写下按此刻算的那一份之后，从此刻起满 30 天就整理，不用多等时钟回调的那 10 天。
        expect(tidy(clamped, NOW + MARK_TRIM_AFTER_MS).marks).toEqual([{id: "a", status: "ended"}]);
    });
});

describe("记录的上界", () => {
    /** 紧凑写法正好 `bytes` 字节的一份问卷：说明里塞满引号（存成 JSON 时每个多一个反斜杠）。 */
    function bigSurvey(id: string, bytes: number): StoredSurvey {
        const base = storedSurvey(id, NOW + DAY);
        const size = (survey: StoredSurvey): number => Buffer.byteLength(JSON.stringify(survey), "utf8");
        // 每个引号在紧凑写法里占 2 字节；差一个字节时用普通字符补齐。
        const room = bytes - size(base);
        return {...base, intro: '"'.repeat(Math.floor(room / 2)) + "a".repeat(room % 2)};
    }

    /** 正好 64 KiB 的答卷原文：文字答案用满文字预算，全是引号（存进记录时每个再多两个字节）。 */
    function bigPending(index: number): PendingResponse {
        const responseId = `r${String(index)}`.padEnd(64, "x");
        const head = {surveyId: "x".repeat(64), responseId, answers: {wish: '"'.repeat(TEXT_BUDGET)}};
        let body = JSON.stringify(head);
        body = `${body.slice(0, -1)},"pad":"${"p".repeat(RESPONSE_MAX_BYTES - Buffer.byteLength(body, "utf8") - 9)}"}`;
        // 标题至多 80 个码点；控制字符在 JSON 里转义成 6 个字节，是最占地方的写法。
        return {surveyId: `survey-${String(index)}`.padEnd(64, "x"), title: String.fromCharCode(1).repeat(80), responseId, body, storedAt: NOW, sentEver: true, attempt: false, retryAfter: NOW + DAY};
    }

    it("按各项上限造的最大一份经真实存储写得下，编码后小于 1 MiB", async () => {
        const surveys = Array.from({length: 5}, (_, index) => bigSurvey(`listed-${String(index)}`.padEnd(64, "x"), SURVEY_MAX_BYTES));
        const pending = Array.from({length: MAX_PENDING}, (_, index) => bigPending(index));
        const left = Array.from({length: MAX_LEFT_MARKS}, (_, index) => ({id: `left-${String(index)}`.padEnd(64, "x"), status: "unconfirmed" as const, leftAt: NOW - index}));
        const listedMarks = surveys.map((survey) => ({id: survey.id, status: "invited" as const, leftAt: null}));
        const biggest: FeedbackState = {
            installDay: "2026-11-01",
            list: {surveys, skewMs: -123_456_789},
            lastSuccessAt: NOW,
            fetchNotBefore: NOW + DAY,
            lastAutoFetchDay: "2026-12-01",
            lastInviteAt: NOW,
            marks: [...left, ...listedMarks],
            pending,
        };
        expect(pending.every((item) => Buffer.byteLength(item.body, "utf8") === RESPONSE_MAX_BYTES)).toBe(true);
        expect(surveys.every((survey) => Buffer.byteLength(JSON.stringify(survey), "utf8") === SURVEY_MAX_BYTES)).toBe(true);
        expect(Buffer.byteLength(JSON.stringify(biggest), "utf8")).toBeLessThan(FEEDBACK_STATE_MAX_BYTES);

        const record = await openStateRecord(join(tmp, "biggest"));
        try {
            const written = await record.handle.update(() => biggest);
            expect(written.ok).toBe(true);
            // 写下之后整理不会让它变大：经 FeedbackStore 再改一次也写得下。
            const store = new FeedbackStore(record.handle, () => NOW);
            const again = await store.update((state) => ({state: {...state, lastInviteAt: NOW + 1}, result: null}));
            expect(again.ok).toBe(true);
        } finally {
            await record.close();
        }
    });
});
