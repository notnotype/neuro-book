/** 配置的缺省值、范围与问题词（docs/specs/site/feedback.md 配置表，`site.operations` 输出 1）。 */

import {describe, expect, it} from "bun:test";

import {parseFeedbackConfig} from "./config";

describe("反馈模块的配置", () => {
    it("都没设时取缺省值", () => {
        expect(parseFeedbackConfig({})).toEqual({
            ok: true,
            config: {
                retentionDays: 180,
                surveysLimit: 120,
                postLimit: 30,
                submitLimit: 10,
                defaultMaxResponses: 5000,
                issueLimit: 60,
                issuePostLimit: 30,
                messageLimit: 5,
                messagePostLimit: 30,
                issueTable: {maxRows: 100_000, maxBytes: 200 * 1_048_576},
                messageTable: {maxRows: 20_000, maxBytes: 100 * 1_048_576},
            },
        });
    });

    it("保留天数在 7 到 180 之间", () => {
        expect(parseFeedbackConfig({NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS: "7"}).ok).toBe(true);
        expect(parseFeedbackConfig({NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS: "6"})).toEqual({ok: false, problems: [{name: "NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS", problem: "out_of_range"}]});
        expect(parseFeedbackConfig({NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS: "181"}).ok).toBe(false);
    });

    it("不是整数写法的给 not_integer，几处问题一起报", () => {
        expect(parseFeedbackConfig({NB_SITE_FEEDBACK_POST_LIMIT: "1e3", NB_SITE_FEEDBACK_MAX_RESPONSES: "0"})).toEqual({
            ok: false,
            problems: [
                {name: "NB_SITE_FEEDBACK_POST_LIMIT", problem: "not_integer"},
                {name: "NB_SITE_FEEDBACK_MAX_RESPONSES", problem: "out_of_range"},
            ],
        });
    });
});
