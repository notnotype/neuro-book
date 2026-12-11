/**
 * 取得来源时的失败（docs/specs/runtime/plugin-sources.md 的“失败与恢复”）。下载、GitHub 与 git 共用这一份形状，
 * 暂存与命令行按 `code` 映射成合同的失败码；`detail` 给人看，不按文字分支。
 */

/** 本目录的模块会产生的码；`state-not-migrated` 由别的模块产生。 */
export type SourceFailureCode =
    | "source-invalid"
    | "source-not-found"
    | "source-unreachable"
    | "rate-limited"
    | "checksum-mismatch"
    | "no-compatible-version"
    | "package-invalid"
    /** 本机没有 git。 */
    | "git-unavailable"
    /** git 命令失败：含需要凭据、服务不允许按提交取、超时、被中止与超过大小上限（`cause` 说明是哪种）。 */
    | "git-failed"
    /** 所选提交里没有构建产物。 */
    | "source-not-built"
    /** 市场（plugin-marketplace）：取不到索引、索引不合格、来源市场已被移除、几个第三方市场都有这个 id。 */
    | "market-unreachable"
    | "index-invalid"
    /** 带签名的市场：签名不对，或索引已过期（plugin-marketplace 输出 18 到 20）。 */
    | "index-signature-invalid"
    | "index-expired"
    | "market-missing"
    | "source-ambiguous"
    /** 市场源文件读不懂或写不进（不覆盖它），或某个市场的缓存写不进。 */
    | "markets-file-failed"
    /** 指定的版本被市场封禁（plugin-marketplace 输出 11）。 */
    | "plugin-banned";

/**
 * `source-unreachable` 与 `git-failed` 的细分，给测试和诊断用：`too-large` 应答（或 git 取到的内容）超过上限；`timeout` 超过截止；`cancelled` 调用方中止；
 * `redirects` 重定向太多；`egress` 出口选不出路；`status` 应答的状态码不对；`parse` 应答读不懂；`network` 其余的网络错误。
 */
export type FailureCause = "too-large" | "timeout" | "cancelled" | "redirects" | "egress" | "status" | "parse" | "network";

export interface SourceFailure {
    readonly ok: false;
    readonly code: SourceFailureCode;
    readonly detail: string;
    readonly cause?: FailureCause;
    /** 应答的状态码，有的话。 */
    readonly status?: number;
    /** `rate-limited`：恢复时刻（ISO 8601），应答没说时为 null。 */
    readonly retryAt?: string | null;
    /** `egress` 出口选不出路时出口自己的码，例如 `proxy-invalid`。 */
    readonly egressCode?: string;
}

export function failure(code: SourceFailureCode, detail: string, extra: Partial<Omit<SourceFailure, "ok" | "code" | "detail">> = {}): SourceFailure {
    return {ok: false, code, detail, ...extra};
}

/**
 * 在需要抛出的地方（暂存的 `fill` 回调、命令行的临时目录流程）携带一个来源失败：调用方在边界处用 `failureOf` 取回，
 * 其余错误照常往上抛。
 */
export class SourceFailureError extends Error {
    readonly failure: SourceFailure;

    constructor(failure: SourceFailure) {
        super(failure.detail);
        this.name = "SourceFailureError";
        this.failure = failure;
    }
}
