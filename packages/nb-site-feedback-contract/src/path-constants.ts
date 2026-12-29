/**
 * 反馈模块的路径（docs/specs/feedback/protocol.md 输入一节，docs/specs/site/feedback.md 输入一节）。不导入 TypeBox。
 */

/** 应用用的两个地址所在的前缀，挂在遥测写入口的主机上。 */
export const FEEDBACK_INGEST_PREFIX = "/feedback/v1";

/** 应用用的两个地址（相对写入口的 origin）。 */
export const FEEDBACK_PATHS = {
    surveys: `${FEEDBACK_INGEST_PREFIX}/surveys`,
    responses: `${FEEDBACK_INGEST_PREFIX}/responses`,
    issues: `${FEEDBACK_INGEST_PREFIX}/issues`,
    messages: `${FEEDBACK_INGEST_PREFIX}/messages`,
} as const;

/** 站点地址上反馈模块的前缀；管理接口在它下面的 `admin/`。 */
export const FEEDBACK_API_PREFIX = "/api/feedback/v1";

/** 管理接口的路径，相对 `FEEDBACK_API_PREFIX`；`:id`、`:responseId` 是路径参数。 */
export const FEEDBACK_ADMIN_PATHS = {
    surveys: "/admin/surveys",
    survey: "/admin/surveys/:id",
    publish: "/admin/surveys/:id/publish",
    close: "/admin/surveys/:id/close",
    results: "/admin/surveys/:id/results",
    responses: "/admin/surveys/:id/responses",
    response: "/admin/surveys/:id/responses/:responseId",
    reports: "/admin/reports",
    reportsSummary: "/admin/reports/summary",
    reportsExport: "/admin/reports/export",
    reportsDelete: "/admin/reports/delete",
    report: "/admin/reports/:reportId",
    messages: "/admin/messages",
    message: "/admin/messages/:messageId",
    usage: "/admin/usage",
} as const;
