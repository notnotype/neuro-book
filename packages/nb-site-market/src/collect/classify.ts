/**
 * 一次下载失败算哪一种（`site.market` 输出 8、9）：暂时失败下一轮再试、版本不记；检查不通过记在版本上。
 */

import type {DownloadFailure} from "@notnotype/nb-plugin-format/fetch";
import type {CheckFailureCode, TransientReason} from "@notnotype/nb-site-market-contract/constants";

export type Outcome =
    | {readonly kind: "transient"; readonly reason: TransientReason; readonly retryAt: string | null}
    | {readonly kind: "failed"; readonly code: CheckFailureCode; readonly detail: string; readonly host: string | null};

export const failed = (code: CheckFailureCode, detail: string, host: string | null = null): Outcome => ({kind: "failed", code, detail, host});

export function classifyDownload(failure: DownloadFailure, blockedHost: string | null): Outcome {
    const transient: Outcome = {kind: "transient", reason: "source-unreachable", retryAt: null};
    switch (failure.code) {
        case "rate-limited":
            return {kind: "transient", reason: "rate-limited", retryAt: failure.retryAt ?? null};
        case "source-unreachable":
            if (failure.cause === "egress") {
                return failure.egressCode === "host-not-allowed" ? failed("source-unreachable", "跳到了不允许访问的主机", blockedHost) : transient;
            }
            if (failure.cause === "network" || failure.cause === "timeout" || failure.cause === "cancelled") return transient;
            if (failure.cause === "status" && (failure.status ?? 0) >= 500) return transient;
            return failed("source-unreachable", failure.detail);
        default:
            return failed(failure.code, failure.detail);
    }
}
