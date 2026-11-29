/**
 * 桌面冒烟的入口（`smoke-windows.ts`、`smoke-update.ts`、`smoke-macos.ts`）启动时先查遥测关没关（docs/specs/telemetry/client.md“输入与
 * 前置条件”）：冒烟起的是发行构建，遥测没关会显示告知，生产写入口地址定下之后还会出网。脚本自己起的应用另带 `NBOOK_TELEMETRY=off`；
 * 这里要求整个作业的环境就是关的，防的是脚本之外的步骤、以后新加的启动路径漏传。`release:prepare` 另按作业扫描一遍，是第二道。
 */

import {envTurnsOff, TELEMETRY_ENV} from "../../../src/shared/telemetry-env";

/** `env` 里遥测没按 `envTurnsOff` 关掉时交回给人看的错误；关了交回 null。 */
export function smokeTelemetryProblem(env: Readonly<Record<string, string | undefined>>): string | null {
    if (envTurnsOff(env[TELEMETRY_ENV])) return null;
    return `遥测没有关：冒烟起的发行构建会显示遥测告知，生产写入口地址定下之后还会出网。先设 ${TELEMETRY_ENV}=off 再跑：发布流水线在跑冒烟的作业级 env 里写 ${TELEMETRY_ENV}: "off"（不只写在某一步上）；本机 PowerShell 先执行 $env:${TELEMETRY_ENV} = "off"，bash、zsh 在命令前加 ${TELEMETRY_ENV}=off`;
}
