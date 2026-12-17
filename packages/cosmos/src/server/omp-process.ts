/**
 * 接管 OMP 注册的进程级信号处理（ADR 0036），交回 Cosmos 宿主统一有序排空与退出。
 */

import {takeOverOmpProcessHandlers} from "@notnotype/nb-harness/process-guard";

export const ompProcess = await takeOverOmpProcessHandlers();
