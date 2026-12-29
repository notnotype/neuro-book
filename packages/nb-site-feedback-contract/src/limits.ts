/**
 * 反馈协议与管理接口的上限与取值表（docs/specs/feedback/protocol.md 输入一节，docs/specs/site/feedback.md）。
 * 不导入 TypeBox：经 `./constants` 进浏览器的入口块（`constants.test.ts` 检查）。数字照 Spec 的表手写，Spec 改了先改这里。
 */

/** 答卷与用户反馈请求体的上限（protocol 输入一节、输出 10）。 */
export const RESPONSE_MAX_BYTES = 64 * 1024;

/** 报告请求体的上限（protocol 输入一节、输出 23：装得下 6 份写满上限的 `format: 2` 报告）。 */
export const ISSUE_MAX_BYTES = 128 * 1024;

/** 一份问卷按紧凑的 UTF-8 JSON 写出（带 `id`）的上限（protocol 问卷格式表之后一段）。 */
export const SURVEY_MAX_BYTES = 64 * 1024;

/** 管理接口的请求体上限（site.feedback 输入一节）。 */
export const ADMIN_MAX_BODY_BYTES = 128 * 1024;

/** 已发布且没结束的问卷至多几份（site.feedback 输出 2）。 */
export const MAX_PUBLISHED = 5;

/** 发布时截止时刻至多在发布时刻之后几天（site.feedback 输入一节）。 */
export const CLOSES_WITHIN_DAYS = 90;

export const SURVEY_ID = {minLength: 1, maxLength: 64, pattern: "^[a-z0-9-]{1,64}$"} as const;
export const TITLE = {minLength: 1, maxLength: 80} as const;
export const INTRO = {minLength: 0, maxLength: 1000} as const;
export const QUESTIONS = {min: 1, max: 20} as const;
export const QUESTION_ID = {pattern: "^[a-z0-9_-]{1,32}$"} as const;
export const PROMPT = {minLength: 1, maxLength: 300} as const;
export const OPTIONS = {min: 2, max: 10} as const;
export const OPTION_LABEL = {minLength: 1, maxLength: 100} as const;
export const RATING_LABEL = {minLength: 0, maxLength: 30} as const;
export const RATING = {min: 1, max: 5} as const;
export const TEXT_MAX_LENGTH = {min: 1, max: 2000} as const;
/** 一份问卷里文字题的 `maxLength` 加起来的上限。 */
export const TEXT_BUDGET = 6000;
export const MIN_INSTALL_DAYS = {min: 0, max: 365} as const;
export const RESPONSE_ID = {pattern: "^[A-Za-z0-9_-]{22,64}$"} as const;
export const APP_VERSION_MAX_LENGTH = 32;

/** `closesAt` 与 `serverTime` 的写法：到秒的 UTC，不带小数秒与别的时区写法（protocol 问卷格式表）。 */
export const UTC_SECOND_PATTERN = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$";

/** 邀请条件里三份可选列表的取值（protocol `audience` 表）。 */
export const AUDIENCE_OS = ["windows", "macos", "linux"] as const;
export const AUDIENCE_LOCALES = ["zh-CN", "en-US", "other"] as const;
export const CHANNELS = ["canary", "preview", "stable"] as const;

/** 答卷附上的环境的取值（protocol 答卷表）。系统比邀请条件多一个 `other`。 */
export const ENVIRONMENT_OS = ["windows", "macos", "linux", "other"] as const;
export const ENVIRONMENT_FORMS = ["desktop", "cli"] as const;

/** 反馈与旧版报告的格式版本（protocol 反馈表与输出 13 起）。 */
export const FORMAT_VERSION = 1;
/** 收件端认识的报告格式版本（protocol 报告请求体表）。 */
export const ISSUE_FORMAT_VERSIONS = [1, 2] as const;
/** 当前最新的报告格式版本。 */
export const ISSUE_LATEST_FORMAT = 2;

/** 一批报告的份数（protocol 报告请求体表，输出 14、23）：`format: 1` 至多 16 份，`format: 2` 至多 6 份。 */
export const ISSUE_BATCH = {min: 1, max: 16} as const;
export const ISSUE_BATCH_V2 = {min: 1, max: 6} as const;
/** 报告的字段（protocol 报告表）。长度按码点。 */
export const ISSUE_TOOL = {minLength: 1, maxLength: 64} as const;
export const ISSUE_TEXT = {minLength: 1, maxLength: 500} as const;
export const ISSUE_TEXT_V2 = {minLength: 1, maxLength: 2000} as const;
export const ISSUE_PROFILE = {minLength: 1, maxLength: 64, pattern: "^[a-z0-9._-]{1,64}$"} as const;
/** `format: 2` 报告的分类与结构化字段上限（protocol 报告表）。 */
export const ISSUE_CATEGORIES = ["tool", "ui", "cli", "provider", "canon", "plot", "agent", "doc", "other"] as const;
export const ISSUE_ERROR_CODE = {minLength: 1, maxLength: 64} as const;
export const ISSUE_EXPECTED = {minLength: 1, maxLength: 500} as const;
export const ISSUE_STEPS = {minLength: 1, maxLength: 800} as const;
export const ISSUE_RECENT_ERRORS = {min: 0, max: 5} as const;
export const ISSUE_RECENT_ERROR_CODE = {minLength: 1, maxLength: 64} as const;
export const ISSUE_RECENT_ERROR_AGE = {min: 0, max: 86400} as const;

/** 反馈的字段（protocol 反馈表）。长度按码点，应用发出前已去掉首尾空白。 */
export const MESSAGE_CATEGORIES = ["problem", "suggestion", "other"] as const;
export const MESSAGE_TITLE = {minLength: 1, maxLength: 100} as const;
export const MESSAGE_BODY = {minLength: 1, maxLength: 5000} as const;
export const MESSAGE_CONTACT = {minLength: 1, maxLength: 200} as const;

/** 报告的结果（protocol 输出 13）。 */
export const ISSUE_RESULT_STATUSES = ["recorded", "duplicate", "invalid", "deferred"] as const;

/** 题型（protocol 题目表）。应用遇到别的 `kind` 跳过整份问卷（边界与兼容）。 */
export const QUESTION_KINDS = ["single", "multi", "rating", "text"] as const;

/** 邀请条件的键（protocol `audience` 表）。应用遇到别的键跳过整份问卷。 */
export const AUDIENCE_KEYS = ["appVersion", "os", "locale", "channel", "minInstallDays"] as const;

/** 问卷的三种状态（site.feedback 术语）。 */
export const SURVEY_STATES = ["draft", "published", "closed"] as const;

/** 答卷上限的取值（`NB_SITE_FEEDBACK_MAX_RESPONSES` 与 `PATCH` 共用的范围，site.feedback 配置表）。 */
export const MAX_RESPONSES = {min: 1, max: 100_000} as const;

/** 管理接口单次导出报告的份数上限（`GET reports/export`，site.feedback 接口表）：防大查询与内存峰值。 */
export const REPORT_EXPORT_LIMIT = 5000;

/**
 * 管理接口翻页的基准（`site.admin` 输出 9、10 的写法）：一两个小写字母加一个不超过 15 位的十进制数。对调用方不透明，原样带回。
 * 问卷列表的基准是创建顺序，逐份答卷的基准是服务端日（`site.feedback` 输出 8），前缀不同；对不对由服务端判。
 */
export const ANCHOR_PATTERN = "^[a-z]{1,2}(?:0|[1-9][0-9]{0,14})$";
