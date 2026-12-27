/**
 * 服务端进程的运行形态与托管父进程身份：
 * - `RunForm`（`desktop` | `cli`）：遥测匿名档的 `form`（docs/specs/telemetry/protocol.md），只认 `desktop`，其余归 `cli`；
 * - `InstanceRunForm`（`desktop` | `cli` | `service` | `development`）：本机实例认领应答与本地服务管理面板用来向用户展示该实例由谁启动；
 * - `SUPERVISOR_PID_ENV`（`NBOOK_SUPERVISOR_PID`）：桌面壳或 `nbook start` 父进程的 PID，供实例发现与诊断显示，不用来直接发信号。
 *
 * 环境变量会被子进程继承、也能被人设，只用于展示与分组，不用来放行任何权限。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

export const RUN_FORM_ENV = "NBOOK_RUN_FORM";
export const SUPERVISOR_PID_ENV = "NBOOK_SUPERVISOR_PID";

export type RunForm = "desktop" | "cli";

/** 按启动环境里 `RUN_FORM_ENV` 的值定遥测形态：只认 `desktop`。 */
export function runFormOf(value: string | undefined): RunForm {
    return value === "desktop" ? "desktop" : "cli";
}

export const InstanceRunFormSchema = Type.Union([
    Type.Literal("desktop"),
    Type.Literal("cli"),
    Type.Literal("service"),
    Type.Literal("development"),
]);
export type InstanceRunForm = Static<typeof InstanceRunFormSchema>;

/** 按认领的 `kind` 与启动环境里 `RUN_FORM_ENV` 的值定本机实例的启动来源。 */
export function instanceRunFormOf(value: string | undefined, kind?: "product" | "development" | "fixture"): InstanceRunForm {
    if (kind === "development" || value === "development") return "development";
    if (value === "desktop") return "desktop";
    if (value === "service") return "service";
    return "cli";
}

/** 解析启动环境里的托管父进程 PID；未设置或不是正整数时为 null。 */
export function supervisorPidOf(value: string | undefined): number | null {
    if (value === undefined) return null;
    const trimmed = value.trim();
    if (!/^\d+$/u.test(trimmed)) return null;
    const pid = Number(trimmed);
    return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}
