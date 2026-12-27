/**
 * `nb-radar` 领域错误类型：携带三份 Spec 规定的稳定 `RadarErrorCode`，
 * 异常 message 按 ADR 0034 统一使用英文，供诊断与远程错误映射消费。
 */

import type {RadarErrorCode} from "./contracts";

export class RadarError extends Error {
    readonly code: RadarErrorCode;
    readonly detail?: Readonly<Record<string, unknown>>;

    constructor(code: RadarErrorCode, message: string, options?: {readonly cause?: unknown; readonly detail?: Readonly<Record<string, unknown>>}) {
        super(message, options?.cause !== undefined ? {cause: options.cause} : undefined);
        this.name = "RadarError";
        this.code = code;
        this.detail = options?.detail;
    }
}

export function isRadarError(error: unknown, code?: RadarErrorCode): error is RadarError {
    if (!(error instanceof RadarError)) return false;
    return code === undefined || error.code === code;
}
