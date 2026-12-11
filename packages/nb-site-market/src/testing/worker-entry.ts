/** 测试用的检查子进程入口；正式服务里由 `nb-site-server` 的子命令调用同一个函数。 */

import {runCheckWorker} from "../collect/worker";

process.exit(await runCheckWorker());
