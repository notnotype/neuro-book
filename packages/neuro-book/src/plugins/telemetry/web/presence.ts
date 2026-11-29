/**
 * 窗口里的在场信号（docs/specs/telemetry/client.md 输出 11）：每个窗口都跑，不依赖通知、桌面这些窗口服务。指针按下、按键之后
 * 调服务端的 `presence()`，至多每分钟一次；服务端据此判这一段该不该发在线心跳。只报“有过操作”，不带操作的内容、位置与窗口。
 *
 * 监听挂在文档上、捕获阶段、被动：先于页面里会拦下事件的处理，也不拖慢输入。节流只看上一次调用的时刻（前沿）：一分钟之内的操作
 * 全部不报，持续操作的用户每分钟报一次；漏掉的只是“上一次调用之后一分钟内、这一段的最后几次操作”，至多让一段少发一次心跳。时刻取
 * 宿主的时钟（墙钟）、按两次之差的绝对值比：墙钟往回拨过之后差是负的，只比差会一直不报，直到时钟追上上一次的时刻。
 *
 * 这个文件在后端的类型检查范围里，没有 DOM 类型：文档从 `globalThis` 取，只写用到的成员。入口也会在没有页面的宿主里激活（窗口合同
 * 测试用 Bun），那里没有 `document`，也就没有用户操作可报。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";

import {clockKey} from "nbook/shared/host";

import {TELEMETRY_PLUGIN, telemetryContract} from "../shared/contracts";

/** 两次 `presence()` 之间至少隔这么久。 */
export const PRESENCE_INTERVAL_MS = 60_000;

/** 算作用户操作的事件。 */
const INPUT_EVENTS = ["pointerdown", "keydown"] as const;

interface ListenerTarget {
    addEventListener(type: string, listener: () => void, options: {readonly capture: boolean; readonly passive: boolean}): void;
    removeEventListener(type: string, listener: () => void, options: {readonly capture: boolean}): void;
}

export const presenceEntry = defineEntry({
    id: "presence",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: diagnosticsKey}, {key: clockKey}],
    activate: (context) => {
        const page = (globalThis as {readonly document?: ListenerTarget}).document;
        if (page === undefined) return {};
        const diagnostics = context.services.require(diagnosticsKey);
        const clock = context.services.require(clockKey);
        const remote = context.remote.use(telemetryContract);
        let last: number | null = null;
        // 连不上服务端时每分钟都会失败一次：同一个失败码只记一条，成功一次之后再记。
        let reported: string | null = null;
        const report = async (): Promise<void> => {
            const result = await remote.presence({});
            if (result.ok) {
                reported = null;
                return;
            }
            // 入口停止时在途的调用以取消结算，不是问题。
            if (context.signal.aborted || reported === result.code) return;
            reported = result.code;
            // 遥测自己的诊断用 `warn`、不带错误码（`data.code` 会被本机统计记成错误码）：失败码放在 `failure` 里。
            diagnostics.record({level: "warn", event: "telemetry.presence-failed", message: "the window could not report user activity to the server", data: {failure: result.code}, source: {plugin: TELEMETRY_PLUGIN}});
        };
        const onInput = (): void => {
            const now = clock.now();
            if (last !== null && Math.abs(now - last) < PRESENCE_INTERVAL_MS) return;
            last = now;
            void report();
        };
        for (const type of INPUT_EVENTS) page.addEventListener(type, onInput, {capture: true, passive: true});
        context.onStop(() => {
            for (const type of INPUT_EVENTS) page.removeEventListener(type, onInput, {capture: true});
        });
        return {};
    },
});
