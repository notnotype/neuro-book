/**
 * 处置（发布、关闭、改截止与上限）的失败码里，说明“页面上的问卷状态已经过时”的那几个（计划 3.4“路由与状态对不上”）：别的会话改过
 * 草稿、已经发布或关闭、过了截止时刻、已发布的份数满了。遇到时页面重读详情，按新状态重画，必要时换页；只写一句失败、页面不动的话，
 * 再点一次还是同一个结果。
 */

import type {Failure} from "../../../http/core";

const OUTDATED_CODES: ReadonlySet<string> = new Set(["stale_revision", "not_draft", "not_published", "too_many_published"]);

export function outdated(failure: Failure): boolean {
    return failure.kind === "code" && OUTDATED_CODES.has(failure.code);
}
