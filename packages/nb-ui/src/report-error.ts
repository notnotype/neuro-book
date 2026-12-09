/**
 * 组件接住、但不该吞掉的错误的出口（内部零件，不从入口导出），例如 `AlertDialog` 的 `run` 被 reject。
 *
 * 交给浏览器标准的 `reportError`：全局错误处理（`error` 事件、宿主的错误上报）看得到，又不会变成没人接的 Promise 拒绝；
 * 没有它的环境（旧浏览器、happy-dom）退回 `console.error`。测试经 `setErrorReportSink` 接住，不去替换全局对象。
 */

type ErrorReportSink = (error: unknown) => void;

const globalSink: ErrorReportSink = (error) => {
    if (typeof globalThis.reportError === "function") globalThis.reportError(error);
    else console.error(error);
};

let sink: ErrorReportSink = globalSink;

export function reportUnexpectedError(error: unknown): void {
    sink(error);
}

/** 测试用：换掉错误的去处；传 `null` 换回全局出口。 */
export function setErrorReportSink(next: ErrorReportSink | null): void {
    sink = next ?? globalSink;
}
