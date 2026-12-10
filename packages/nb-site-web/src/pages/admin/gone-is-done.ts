/**
 * 删除一份东西时，服务端回 `not_found` 说明别处已经删掉了：想要的结果已经有了，按成功算。
 * 否则确认框要写失败文案，而反馈模块的 `not_found` 文案说的是问卷（`errors.feedback.not_found`），对报告与反馈都不对。
 */

import type {Result} from "../../http/core";

export function goneIsDone(result: Result<unknown>): Result<unknown> {
    const failure = result.ok ? undefined : result.failure;
    return failure?.kind === "code" && failure.code === "not_found" ? {ok: true, value: {}} : result;
}
