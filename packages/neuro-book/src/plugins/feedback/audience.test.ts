/**
 * 合适的问卷与本机条件（docs/specs/feedback/surveys.md“输入与前置条件”、术语“合适的问卷”；protocol 的 `audience` 表）与问卷入口
 * 列出哪些问卷（输出 6、11、12、13）。纯函数。
 */

import {describe, expect, it} from "bun:test";

import {PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";

import {audienceMatches, eligible, stillOpen} from "./backend/audience";
import type {LocalFacts} from "./backend/audience";
import {entriesOf, localFacts, osOf} from "./backend/plugin";
import {initialState, withMark} from "./backend/state";
import type {FeedbackState, PendingResponse} from "./shared/contracts";
import {DAY, storedSurvey} from "./testing/samples";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const LOCAL: LocalFacts = {appVersion: "0.18.0", channel: "canary", os: "linux", locale: "zh-CN", installDays: 10};

describe("截止时刻按服务端时间判（protocol 输出 1）", () => {
    it("本机时钟加上取清单时的差还没到截止时刻才算没截止；正好到了算截止", () => {
        const survey = {closesAt: "2026-12-01T13:00:00Z"};
        expect(stillOpen(survey, NOW, 0)).toBe(true);
        // 服务端比本机快一小时：服务端此刻正是截止时刻。
        expect(stillOpen(survey, NOW, 60 * 60_000)).toBe(false);
        // 服务端比本机慢两小时：本机时钟已过截止，服务端还没到。
        expect(stillOpen(survey, NOW + 2 * 60 * 60_000, -2 * 60 * 60_000 - 1)).toBe(true);
    });
});

describe("邀请条件（audience）", () => {
    it("省掉的项不筛", () => {
        expect(audienceMatches({audience: {}}, LOCAL)).toBe(true);
    });

    it("应用版本两端都含，去掉预发布后缀后比较", () => {
        expect(audienceMatches({audience: {appVersion: {min: "0.18.0", max: "0.18.0"}}}, LOCAL)).toBe(true);
        expect(audienceMatches({audience: {appVersion: {min: "0.18.1"}}}, LOCAL)).toBe(false);
        expect(audienceMatches({audience: {appVersion: {max: "0.17.9"}}}, LOCAL)).toBe(false);
        expect(audienceMatches({audience: {appVersion: {min: "0.18.0"}}}, {...LOCAL, appVersion: "0.18.0-beta.2"})).toBe(true);
    });

    it("本机版本读不出三段时，带版本条件的问卷不匹配", () => {
        expect(audienceMatches({audience: {appVersion: {min: "0.1.0"}}}, {...LOCAL, appVersion: "dev"})).toBe(false);
        expect(audienceMatches({audience: {}}, {...LOCAL, appVersion: "dev"})).toBe(true);
    });

    it("系统、界面语言、渠道：本机的取值在列表里才满足；不认识的取值不匹配任何本机", () => {
        expect(audienceMatches({audience: {os: ["windows", "linux"]}}, LOCAL)).toBe(true);
        expect(audienceMatches({audience: {os: ["macos"]}}, LOCAL)).toBe(false);
        expect(audienceMatches({audience: {os: ["plan9"]}}, LOCAL)).toBe(false);
        expect(audienceMatches({audience: {locale: ["en-US"]}}, LOCAL)).toBe(false);
        expect(audienceMatches({audience: {locale: ["other"]}}, {...LOCAL, locale: "other"})).toBe(true);
        expect(audienceMatches({audience: {channel: ["stable"]}}, LOCAL)).toBe(false);
    });

    it("安装天数不少于下限才满足", () => {
        expect(audienceMatches({audience: {minInstallDays: 10}}, LOCAL)).toBe(true);
        expect(audienceMatches({audience: {minInstallDays: 11}}, LOCAL)).toBe(false);
    });

    it("合适 = 条件都满足且没截止", () => {
        expect(eligible(storedSurvey("s1", NOW + DAY), LOCAL, NOW, 0)).toBe(true);
        expect(eligible(storedSurvey("s1", NOW - 1000), LOCAL, NOW, 0)).toBe(false);
        expect(eligible(storedSurvey("s1", NOW + DAY, {audience: {os: ["windows"]}}), LOCAL, NOW, 0)).toBe(false);
    });
});

describe("本机条件的取法", () => {
    it("应用版本与渠道同遥测；界面语言不是 zh-CN、en-US 的算 other", () => {
        const facts = localFacts("2026-11-21", new Date(2026, 11, 1, 12).getTime(), "ja-JP");
        expect(facts).toEqual({appVersion: PRODUCT_VERSION, channel: PRODUCT_STAGE, os: osOf(process.platform), locale: "other", installDays: 10});
        expect(localFacts("2026-12-01", new Date(2026, 11, 1, 12).getTime(), "en-US").locale).toBe("en-US");
    });

    it("安装天数从安装日算到本机今天；安装日晚于今天（时钟往回调过）时为 0", () => {
        expect(localFacts("2026-12-01", new Date(2026, 11, 1, 23).getTime(), "zh-CN").installDays).toBe(0);
        expect(localFacts("2026-12-05", new Date(2026, 11, 1, 12).getTime(), "zh-CN").installDays).toBe(0);
    });

    it("系统只取 windows、macos、linux，别的是 other", () => {
        expect([osOf("win32"), osOf("darwin"), osOf("linux"), osOf("freebsd")]).toEqual(["windows", "macos", "linux", "other"]);
    });
});

describe("问卷入口列出的问卷（输出 6、11、12、13）", () => {
    const pending = (surveyId: string, flags: Partial<PendingResponse> = {}): PendingResponse => ({surveyId, title: `标题 ${surveyId}`, responseId: `r-${surveyId}`.padEnd(22, "x"), body: "{}", storedAt: NOW, sentEver: false, attempt: false, retryAfter: null, ...flags});
    const listed = (state: FeedbackState): FeedbackState => ({...state, list: {surveys: [storedSurvey("open", NOW + DAY), storedSurvey("done", NOW + DAY), storedSurvey("ended", NOW + DAY), storedSurvey("closed-pending", NOW - 1000), storedSurvey("other-os", NOW + DAY, {audience: {os: ["plan9"]}}), storedSurvey("sent", NOW + DAY), storedSurvey("lost", NOW + DAY)], skewMs: 0}});

    it("合适的列出；交过的标已提交、有待发答卷的标待发送（截止了也列出）；已结束的与不合适的不列；只有没发出过的能取消", () => {
        let state = listed(initialState("2026-11-01"));
        state = withMark(withMark(withMark(state, "done", "submitted"), "ended", "ended"), "lost", "unconfirmed");
        state = {...state, pending: [pending("closed-pending"), pending("sent", {sentEver: true}), pending("open", {attempt: true})]};
        const entries = entriesOf(state, LOCAL, NOW).map((entry) => [entry.surveyId, entry.state, entry.cancellable]);
        expect(entries).toEqual([
            ["open", "pending", false],
            ["done", "done", false],
            ["closed-pending", "pending", true],
            ["sent", "pending", false],
            ["lost", "unconfirmed", false],
        ]);
    });

    it("还没取到过清单时什么都不列", () => {
        expect(entriesOf(initialState("2026-11-01"), LOCAL, NOW)).toEqual([]);
    });

    it("问卷离开清单后，它的待发答卷仍列在最后：带提交时的标题、没有问卷内容、没发出过的能取消；已结束的不列", () => {
        let state = listed(initialState("2026-11-01"));
        state = withMark(state, "gone-ended", "ended");
        state = {...state, pending: [pending("gone"), pending("open"), pending("gone-sent", {sentEver: true}), pending("gone-ended")]};
        const entries = entriesOf(state, LOCAL, NOW).filter((entry) => entry.surveyId.startsWith("gone"));
        expect(entries).toEqual([
            {surveyId: "gone", title: "标题 gone", survey: null, state: "pending", cancellable: true},
            {surveyId: "gone-sent", title: "标题 gone-sent", survey: null, state: "pending", cancellable: false},
        ]);
        expect(entriesOf({...state, list: null}, LOCAL, NOW).map((entry) => entry.surveyId)).toEqual(["gone", "open", "gone-sent"]);
    });
});
