import type {PluginDescriptor} from "nbook/manifest";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {ERROR_CODES_METRIC, METRICS_POINT, metricsPoint} from "./shared/contracts";

/**
 * 本机统计（docs/specs/stats/local.md）：服务端持有记数服务与只读服务，按日把数写进 user 分区的记录；项目子进程与窗口里的
 * 送数端（`client/`）提供同样的记数服务，攒批后经 `nbook.stats/record` 送给服务端；远程服务 `nbook.stats/read`、
 * `nbook.stats/admin` 给统计视图读数与清除。指标怎样声明、怎样记见同目录的 `README.md`。
 *
 * 贡献点写在描述上：别的插件的指标声明是顶层贡献，三个运行位置都要认得这个点。错误码的指标由本插件自己声明（开放标签；标签是
 * “拥有者:错误码”，不是本机标识，所以不标 `local`）。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.stats",
    version: PRODUCT_VERSION,
    locations: ["server", "project", "browser"],
    contributionPoints: [metricsPoint],
    contributions: [{
        capability: METRICS_POINT,
        id: ERROR_CODES_METRIC,
        declaration: {kind: "labeled", title: {kind: "text", key: "metrics.error-codes.title"}, description: {kind: "text", key: "metrics.error-codes.description"}, labels: "open", unit: "count"},
    }],
};
