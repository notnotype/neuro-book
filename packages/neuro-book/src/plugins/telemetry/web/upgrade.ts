/**
 * 窗口里的升级结果（docs/specs/telemetry/client.md 输出 12，docs/specs/stats/local.md 输出 17）：经 `windowDesktopKey.onUpdateOutcome`
 * 收到壳的“已更新”“更新没有完成”，交给服务端的 `upgradeOutcome()` 记数、排事件。订阅时宿主先补交这一页已经收到的，所以入口晚于提示
 * 激活也不漏。同一条结果从几个窗口报来、刷新后再报都由服务端去重，这里每收到一条报一次。
 *
 * 与在场信号分开一个入口：桌面服务是可选依赖，浏览器里（以及测试宿主没给时）没有它，这个入口什么都不做；在场信号不受影响。
 * 发不出去（连不上服务端）时写一条诊断，不重试：壳还持有这条提示时会转给别的窗口或在刷新后重交。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {windowDesktopKey} from "nbook/shared/host";

import {TELEMETRY_PLUGIN, telemetryContract} from "../shared/contracts";

export const upgradeEntry = defineEntry({
    id: "upgrade",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}, {key: windowDesktopKey, required: false}],
    activate: async (context) => {
        const resolved = await context.services.resolve(windowDesktopKey, {signal: context.signal});
        if (resolved.status !== "resolved") return {};
        const diagnostics = context.services.require(diagnosticsKey);
        const remote = context.remote.use(telemetryContract);
        const stop = resolved.instance.onUpdateOutcome((outcome) => {
            void remote.upgradeOutcome({outcomeId: outcome.outcomeId, kind: outcome.kind, version: outcome.version}).then((result) => {
                // 入口停止时在途的调用以取消结算，不是问题。
                if (result.ok || context.signal.aborted) return;
                // 遥测自己的诊断用 `warn`、不带错误码（`data.code` 会被本机统计记成错误码）：失败码放在 `failure` 里。
                diagnostics.record({level: "warn", event: "telemetry.upgrade-outcome-failed", message: "the window could not report an update outcome to the server", data: {failure: result.code}, source: {plugin: TELEMETRY_PLUGIN}});
            });
        });
        context.onStop(stop);
        return {};
    },
});
