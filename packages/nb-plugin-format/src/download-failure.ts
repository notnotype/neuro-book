/**
 * 下载的失败（docs/specs/runtime/plugin-sources.md 的“失败与恢复”）。应用取得来源时的失败在这五个码之上扩展别的码，
 * 两边是同一个形状，下载的失败可以原样当作来源失败交回。
 */

export type DownloadFailureCode =
    | "source-invalid"
    | "source-not-found"
    | "source-unreachable"
    | "rate-limited"
    | "checksum-mismatch";

/**
 * `source-unreachable`（以及应用的 `git-failed`）的细分，给测试和诊断用：`too-large` 应答（或 git 取到的内容）超过上限；`timeout` 超过截止；`cancelled` 调用方中止；
 * `redirects` 重定向太多；`egress` 出口选不出路；`status` 应答的状态码不对；`parse` 应答读不懂；`network` 其余的网络错误。
 */
export type FailureCause = "too-large" | "timeout" | "cancelled" | "redirects" | "egress" | "status" | "parse" | "network";

export interface DownloadFailure {
    readonly ok: false;
    readonly code: DownloadFailureCode;
    readonly detail: string;
    readonly cause?: FailureCause;
    /** 应答的状态码，有的话。 */
    readonly status?: number;
    /** `rate-limited`：恢复时刻（ISO 8601），应答没说时为 null。 */
    readonly retryAt?: string | null;
    /** `egress` 出口选不出路时出口自己的码，例如 `proxy-invalid`。 */
    readonly egressCode?: string;
}

export function failure(code: DownloadFailureCode, detail: string, extra: Partial<Omit<DownloadFailure, "ok" | "code" | "detail">> = {}): DownloadFailure {
    return {ok: false, code, detail, ...extra};
}
