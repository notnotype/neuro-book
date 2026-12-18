/**
 * 能不能写（docs/specs/canon/author-ui.md 输出 27、28）：由读取层的世界状态与连接算出一句原因，可以写时为 null。三种页面、
 * 数据分页的 `context.blocked` 与各写入入口共用。独占事件已让读取层重读状态，独占结束后这里自动变回 null。
 */

import type {Text} from "@notnotype/nb-ui/text";

import {canonText} from "../shared/text";
import type {CanonWorld} from "./world";

export function writeBlocked(world: CanonWorld): Text | null {
    if (world.connection.value === "ended") return canonText("blocked.disconnected");
    const status = world.status.value.data;
    // 还没读到状态时不判断：第一次读取还没回来，界面上本来就没有写入入口。
    if (status === undefined) return null;
    if (status.state === "read-only") return readOnlyText(status.reason);
    if (status.state === "needs-conversion") return conversionText(status);
    if (status.state === "stopped") return canonText("blocked.disconnected");
    if (status.exclusive !== null) return canonText("blocked.busy", {holder: status.exclusive.label});
    return null;
}

/** 世界只读的那一句：日志里有一次不确定写没写进去的写入时（`write-unknown`）另有说法，不把码给作者看。 */
function readOnlyText(reason: string | undefined): Text {
    return reason === "write-unknown" ? canonText("blocked.unknown") : canonText("blocked.readOnly", {reason: reason ?? ""});
}

/**
 * 世界日志还是旧格式（`needs-conversion`，project.md 输出 36）：除状态外什么都不能读写，要先转换。写出原因，有第一处旧格式的位置时一并写。
 */
function conversionText(status: {readonly reason?: string; readonly outdated?: {readonly format: 1 | 2; readonly segment: string; readonly line: number}}): Text {
    const reason = status.reason ?? "";
    if (status.outdated === undefined) return canonText("blocked.needsConversion", {reason});
    return canonText("blocked.needsConversionAt", {reason, format: status.outdated.format, segment: status.outdated.segment, line: status.outdated.line});
}

/** 三种页面顶上状态槽里的只读原因（输出 28）：世界只读或日志要先转换时是原因，否则为 null。独占与断开不在这里：独占只让写入入口不可用，断开另写。 */
export function readOnlyNotice(world: CanonWorld): Text | null {
    const status = world.status.value.data;
    if (status?.state === "needs-conversion") return conversionText(status);
    return status?.state === "read-only" ? readOnlyText(status.reason) : null;
}
