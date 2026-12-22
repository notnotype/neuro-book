/**
 * 按需加载展示器的渲染引擎（`./engine.ts`）。整个页面只加载一次：加载完以后再挂上的展示器同步拿到，第一次显示不再等一拍。
 * 加载失败不缓存失败，下一个挂上的展示器重新加载（块的网络错误可能是暂时的）。
 */

import type * as Engine from "./engine";

export type DisplayEngine = typeof Engine;

let loaded: DisplayEngine | null = null;
let loading: Promise<DisplayEngine> | null = null;

/** 已经加载好的引擎；还没加载完时为 null。 */
export function loadedEngine(): DisplayEngine | null {
    return loaded;
}

export function loadEngine(): Promise<DisplayEngine> {
    loading ??= import("./engine").then(
        (engine) => (loaded = engine),
        (error: unknown) => {
            loading = null;
            throw error;
        },
    );
    return loading;
}
