/**
 * 关掉遥测的环境变量（docs/specs/telemetry/client.md“输入与前置条件”）：`NBOOK_TELEMETRY=off` 时不发、不显示告知。服务端的遥测插件
 * 经启动环境读它（`plugins/telemetry/backend/gate.ts`），桌面壳在启动日志里记它（冒烟据此核对换上之后由更新器拉起的那次也是关的）。
 *
 * 变量名与取值按跨版本的合同对待：发布流水线的冒烟作业（`.github/workflows/release.yml`）、冒烟脚本与 e2e 夹具都靠它让发行构建不出网，
 * 上一版的冒烟脚本也要能关掉下一版的遥测。改名或改取值等于让这些地方静默失效，要连同它们、`release:prepare` 的检查一起换，旧名照旧认。
 *
 * 只能关：别的值什么都不做，不能打开非发行构建的发送、也不能改写入口地址（环境变量会被子进程继承、也能被别人设上）。
 */

export const TELEMETRY_ENV = "NBOOK_TELEMETRY";

/** `NBOOK_TELEMETRY` 只认关：`off`（不分大小写、去掉首尾空白）关掉遥测，别的值什么都不做。 */
export function envTurnsOff(value: string | undefined): boolean {
    return value?.trim().toLowerCase() === "off";
}
