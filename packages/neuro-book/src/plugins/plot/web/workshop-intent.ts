/**
 * 剧情插件共享的轻量前端意图信号：用于从 `PlotlineCard` 等入口打开（或切到已开的）单例 `nbook.plot.workshop` 时传入一次性剧情线筛选，
 * 避免向无参单例页开页命令传非法 `arg`。
 */
import {readonly, shallowRef} from "vue";

const pendingLine = shallowRef<string | null>(null);

export const pendingWorkshopLine = readonly(pendingLine);

export function setPendingWorkshopLine(line: string | null): void {
    pendingLine.value = line;
}

export function consumePendingWorkshopLine(): string | null {
    const value = pendingLine.value;
    pendingLine.value = null;
    return value;
}
