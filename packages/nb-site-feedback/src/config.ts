/**
 * 反馈模块的配置（docs/specs/site/feedback.md 输入一节的配置表）。读法同统计模块的 `config.ts`：没设与设成空串都用缺省值；
 * 整数只认十进制的整数写法；问题只带变量名与问题词，不带取值（`site.operations` 输出 1）。
 */

import {MAX_RESPONSES} from "@notnotype/nb-site-feedback-contract/constants";

export interface FeedbackConfig {
    /** 问卷结束后逐份答卷再留几天。下限 7 不少于应用重发待发答卷的 7 天；上限 180 是隐私政策写的（边界与兼容）。 */
    readonly retentionDays: number;
    /** 每个来源每 10 分钟取问卷的次数。 */
    readonly surveysLimit: number;
    /** 每个来源每 10 分钟交答卷的请求数，含重发。 */
    readonly postLimit: number;
    /** 每个来源每小时记入的新答卷份数（重发与被拒收的不算）。 */
    readonly submitLimit: number;
    /** 新建问卷时的答卷上限。 */
    readonly defaultMaxResponses: number;
    /** 每个来源每小时记入的新报告份数（重发、不合格与额度用完的不算）。 */
    readonly issueLimit: number;
    /** 每个来源每 10 分钟交报告的请求数，含重发。 */
    readonly issuePostLimit: number;
    /** 每个来源每小时记入的新反馈份数。 */
    readonly messageLimit: number;
    /** 每个来源每 10 分钟交反馈的请求数，含重发。 */
    readonly messagePostLimit: number;
    /** 报告表与反馈表的份数与字节数上限，先到哪个算哪个。 */
    readonly issueTable: TableLimits;
    readonly messageTable: TableLimits;
}

export interface TableLimits {
    readonly maxRows: number;
    readonly maxBytes: number;
}

export interface FeedbackConfigProblem {
    readonly name: string;
    readonly problem: "not_integer" | "out_of_range";
}

export type FeedbackConfigResult = {readonly ok: true; readonly config: FeedbackConfig} | {readonly ok: false; readonly problems: readonly FeedbackConfigProblem[]};

interface IntegerVariable {
    readonly name: string;
    readonly min: number;
    readonly max: number;
    readonly fallback: number;
}

const RETENTION_DAYS: IntegerVariable = {name: "NB_SITE_FEEDBACK_RESPONSE_RETENTION_DAYS", min: 7, max: 180, fallback: 180};
const SURVEYS_LIMIT: IntegerVariable = {name: "NB_SITE_FEEDBACK_RATE_LIMIT", min: 1, max: 1_000_000, fallback: 120};
const POST_LIMIT: IntegerVariable = {name: "NB_SITE_FEEDBACK_POST_LIMIT", min: 1, max: 1_000_000, fallback: 30};
const SUBMIT_LIMIT: IntegerVariable = {name: "NB_SITE_FEEDBACK_SUBMIT_LIMIT", min: 1, max: 1_000_000, fallback: 10};
const MAX_RESPONSES_VARIABLE: IntegerVariable = {name: "NB_SITE_FEEDBACK_MAX_RESPONSES", min: MAX_RESPONSES.min, max: MAX_RESPONSES.max, fallback: 5000};

const ISSUE_LIMIT: IntegerVariable = {name: "NB_SITE_FEEDBACK_ISSUE_LIMIT", min: 1, max: 1_000_000, fallback: 60};
const ISSUE_POST_LIMIT: IntegerVariable = {name: "NB_SITE_FEEDBACK_ISSUE_POST_LIMIT", min: 1, max: 1_000_000, fallback: 30};
const MESSAGE_LIMIT: IntegerVariable = {name: "NB_SITE_FEEDBACK_MESSAGE_LIMIT", min: 1, max: 1_000_000, fallback: 5};
const MESSAGE_POST_LIMIT: IntegerVariable = {name: "NB_SITE_FEEDBACK_MESSAGE_POST_LIMIT", min: 1, max: 1_000_000, fallback: 30};
const ISSUE_MAX_ROWS: IntegerVariable = {name: "NB_SITE_FEEDBACK_ISSUE_MAX_ROWS", min: 1, max: 10_000_000, fallback: 100_000};
const ISSUE_MAX_MIB: IntegerVariable = {name: "NB_SITE_FEEDBACK_ISSUE_MAX_MIB", min: 1, max: 100_000, fallback: 200};
const MESSAGE_MAX_ROWS: IntegerVariable = {name: "NB_SITE_FEEDBACK_MESSAGE_MAX_ROWS", min: 1, max: 10_000_000, fallback: 20_000};
const MESSAGE_MAX_MIB: IntegerVariable = {name: "NB_SITE_FEEDBACK_MESSAGE_MAX_MIB", min: 1, max: 100_000, fallback: 100};

const MIB = 1_048_576;

export function parseFeedbackConfig(env: Readonly<Record<string, string | undefined>>): FeedbackConfigResult {
    const problems: FeedbackConfigProblem[] = [];
    const read = (variable: IntegerVariable): number => {
        const value = env[variable.name];
        if (value === undefined || value === "") return variable.fallback;
        if (!/^-?\d+$/u.test(value)) {
            problems.push({name: variable.name, problem: "not_integer"});
            return variable.fallback;
        }
        const number = Number(value);
        if (number < variable.min || number > variable.max) {
            problems.push({name: variable.name, problem: "out_of_range"});
            return variable.fallback;
        }
        return number;
    };
    const config: FeedbackConfig = {
        retentionDays: read(RETENTION_DAYS),
        surveysLimit: read(SURVEYS_LIMIT),
        postLimit: read(POST_LIMIT),
        submitLimit: read(SUBMIT_LIMIT),
        defaultMaxResponses: read(MAX_RESPONSES_VARIABLE),
        issueLimit: read(ISSUE_LIMIT),
        issuePostLimit: read(ISSUE_POST_LIMIT),
        messageLimit: read(MESSAGE_LIMIT),
        messagePostLimit: read(MESSAGE_POST_LIMIT),
        issueTable: {maxRows: read(ISSUE_MAX_ROWS), maxBytes: read(ISSUE_MAX_MIB) * MIB},
        messageTable: {maxRows: read(MESSAGE_MAX_ROWS), maxBytes: read(MESSAGE_MAX_MIB) * MIB},
    };
    return problems.length > 0 ? {ok: false, problems} : {ok: true, config};
}

/** 全部取缺省值的配置：测试里用 `{...DEFAULT_FEEDBACK_CONFIG, 要改的项}` 造配置，新增配置项时不用逐个测试补字段。 */
export const DEFAULT_FEEDBACK_CONFIG: FeedbackConfig = (() => {
    const result = parseFeedbackConfig({});
    if (!result.ok) throw new Error("feedback config defaults must be valid");
    return result.config;
})();
