/**
 * 服务端进程的运行形态：桌面壳拉起的，还是命令行（`nbook start`、开发服务、测试）起的。桌面壳拉起服务端时在环境里设
 * `RUN_FORM_ENV=desktop`（`desktop/owned-server.ts`），服务端经启动环境读；没设或是别的值都算命令行。
 *
 * 只用来分组（遥测匿名档的 `form`，docs/specs/telemetry/protocol.md），不用来放行任何东西：环境变量会被子进程继承、也能被人设，
 * 设错只是分组报错。桌面连到别人用 `nbook start` 起的实例时，那个实例报命令行，那就是实情。
 */

export const RUN_FORM_ENV = "NBOOK_RUN_FORM";

export type RunForm = "desktop" | "cli";

/** 按启动环境里 `RUN_FORM_ENV` 的值定形态：只认 `desktop`。 */
export function runFormOf(value: string | undefined): RunForm {
    return value === "desktop" ? "desktop" : "cli";
}
