/**
 * 主进程与检查子进程的约定：标准输入一行请求（之后保持打开，关闭即要求子进程退出），标准输出最后一行是结果。
 */

import type {SecretFinding} from "./secrets";
import type {Outcome} from "./classify";

export interface CheckRequest {
    /** 附件第一跳的 `github.com` 地址。 */
    readonly url: string;
    readonly id: string;
    readonly version: string;
    readonly sha256: string;
    readonly size: number;
    /** 本次专用的空目录；子进程解包到它下面。 */
    readonly workDir: string;
    readonly testGithub: string | null;
}

export type CheckResult = {readonly kind: "passed"; readonly findings: readonly SecretFinding[]} | Outcome;

export const RESULT_MAX_BYTES = 256 * 1024;
export const MAX_FINDINGS = 50;
export const MAX_TEXT = 200;

export const clip = (text: string): string => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text);
