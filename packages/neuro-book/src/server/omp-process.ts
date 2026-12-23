/**
 * 服务端进程保住自己的进程级处理（`@notnotype/nb-harness/process-guard`）：信号与未处理异常归服务端宿主的有序停止管（排空、
 * 项目子进程先收口、退出码由宿主定，docs/specs/runtime/server-host.md）。OMP 18.14 及之前一被求值就挂上自己的处理并硬退出，
 * 18.15.0 起不再挂；这里仍在任何导入 OMP 的模块之前接管，防它再挂。OMP 登记的清理
 * 由 `runServerProcess` 在停止结算之后调 `ompProcess.cleanup()` 跑。
 *
 * 每个能起服务端的入口都把本模块放在第二条导入，紧跟 `startup-env`（启动环境要先拍下；本模块会求值 OMP，OMP 求值时把家目录
 * 等处的 `.env` 并进 `process.env`）。
 */

import {takeOverOmpProcessHandlers} from "@notnotype/nb-harness/process-guard";

export const ompProcess = await takeOverOmpProcessHandlers();
