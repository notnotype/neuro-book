/**
 * 错误码计数（docs/specs/stats/local.md 输出 10）：统计插件的三个入口各在本运行实例的诊断上登记一个本机观察者
 * （docs/specs/runtime/diagnostics.md 的“本机观察”），把级别为 `error`、`fatal` 且带错误码的记录按“拥有者:错误码”记到
 * `nbook.stats.error-codes`。拥有者是记录声明的来源插件，没有就是 `runtime`。
 *
 * 观察者在记录调用里同步执行，所以这里只调同步、只改内存的记数（服务端的引擎门面、送数端的本地攒批），不发远程请求、不记诊断：
 * 记数门面从不记诊断，送数端由计时器送出（`client/sender.ts`）。
 */

import type {DiagnosticObservation, DiagnosticsService} from "@notnotype/nb-runtime/diagnostics";

/** 来源里没有插件的记录记在这个拥有者名下。 */
export const RUNTIME_OWNER = "runtime";

/**
 * 每个诊断服务上已经计过的最大记录序号。
 *
 * 登记时补交（`replay`）缓冲里还在的记录，之后接实时的；同一次登记里序号严格递增，不会重复。会重复的是同一个运行实例里的第二次
 * 登记：统计的入口激活失败、经 `recover` 再激活时（runtime/plugins.md 的“失败”一行），新的一代补交的缓冲里有上一代已经计过的
 * 记录。所以水位记在模块里、按诊断服务分开，不跟着某一代激活走。诊断服务一个运行实例只有一个、随实例消失（WeakMap 不拖住它）。
 */
const counted = new WeakMap<DiagnosticsService, number>();

/** 一条观察记到哪个标签；不计（级别不够、没有错误码）时为 null。 */
export function errorCodeLabel(observation: DiagnosticObservation): string | null {
    if (observation.level !== "error" && observation.level !== "fatal") return null;
    if (observation.code === undefined) return null;
    return `${observation.origin.plugin ?? RUNTIME_OWNER}:${observation.code}`;
}

/**
 * 登记观察者，补交登记之前还在缓冲里的记录，按序号去重；交回撤销函数，入口收口时调。`count` 收到标签，要同步、不抛、只改内存。
 */
export function observeErrorCodes(diagnostics: DiagnosticsService, count: (label: string) => void): () => void {
    return diagnostics.observe((observation) => {
        if (observation.sequence <= (counted.get(diagnostics) ?? 0)) return;
        counted.set(diagnostics, observation.sequence);
        const label = errorCodeLabel(observation);
        if (label !== null) count(label);
    }, {replay: true});
}
