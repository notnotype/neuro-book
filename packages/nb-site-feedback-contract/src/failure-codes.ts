/**
 * 反馈的失败码。两组错误体形状不同：应用用的两个地址回 `{"code"}`（加 `field`，protocol 输出 11）；管理接口照 site.admin 回
 * `{"error":{"code","fields"?}}`（site.accounts 输出 22）。码只追加、不改已有码的含义。不导入 TypeBox。
 */

/** 应用用的两个地址的码（protocol 失败表）。 */
export const INGEST_FAILURE_CODES = [
    // 前三个带 `field`（protocol 输出 7、14、17），其余不带；`response.ts` 的 `IngestErrorBody` 按这个位置拆开。
    "invalid_response",
    "invalid_batch",
    "invalid_message",
    "survey_not_found",
    "survey_full",
    "survey_closed",
    "payload_too_large",
    "rate_limited",
    "storage_full",
    "unavailable",
] as const;

export type IngestFailureCode = (typeof INGEST_FAILURE_CODES)[number];

/**
 * 管理接口的码（site.feedback 失败表）。第一个是 `validation_failed`，只有它带 `fields`（错误体的 schema 按这个位置拆开）。
 */
export const ADMIN_FAILURE_CODES = [
    "validation_failed",
    "unauthenticated",
    "forbidden",
    "forbidden_origin",
    "not_found",
    "not_draft",
    "not_published",
    "stale_revision",
    "too_many_published",
    "unavailable",
] as const;

export type AdminFailureCode = (typeof ADMIN_FAILURE_CODES)[number];
