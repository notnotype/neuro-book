/**
 * 进程启动时的环境变量快照：必须在任何导入 OMP 的模块求值前拍下（ADR 0036）。
 */

export const startupEnv: Readonly<Record<string, string | undefined>> = Object.freeze({...process.env});
