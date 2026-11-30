/**
 * 将要发送的答卷原文（docs/specs/feedback/surveys.md 输出 8、9；protocol 输出 10）：紧凑的 JSON，键的先后固定，答案按题目的先后，
 * 没答的题不出现，不勾“附上应用版本与环境”时没有 `environment`。原文经服务端入口补上编号后，合同包的 `responseIssues` 收它。
 */

import {describe, expect, it} from "bun:test";

import {responseIssues} from "@notnotype/nb-site-feedback-contract";

import {composeResponse} from "./shared/compose";
import {storedSurvey} from "./testing/samples";

const survey = storedSurvey("s1", Date.parse("2026-12-31T00:00:00Z"));

describe("组出答卷原文", () => {
    it("答案按题目的先后写，没答的题不出现；不附环境时没有 environment", () => {
        const text = composeResponse({survey, answers: {overall: 4, wish: undefined, genre: "long"}, environment: null});
        expect(text).toBe('{"surveyId":"s1","answers":{"genre":"long","overall":4}}');
    });

    it("附环境时五项按协议的先后，不随调用方的键序变；文字原样不转义", () => {
        const text = composeResponse({survey, answers: {genre: "short", overall: 5, wish: "“好用”\n"}, environment: {locale: "zh-CN", os: "linux", form: "desktop", channel: "canary", appVersion: "0.18.0"}});
        expect(text).toBe('{"surveyId":"s1","answers":{"genre":"short","overall":5,"wish":"“好用”\\n"},"environment":{"appVersion":"0.18.0","channel":"canary","form":"desktop","os":"linux","locale":"zh-CN"}}');
    });

    it("补上编号之后合同包的规则收它", () => {
        const raw = JSON.parse(composeResponse({survey, answers: {genre: "long", features: ["agent"], overall: 3}, environment: null})) as Record<string, unknown>;
        expect(responseIssues(survey, {...raw, responseId: "r".repeat(22)})).toEqual([]);
    });
});
