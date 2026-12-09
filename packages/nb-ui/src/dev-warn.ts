/**
 * 只在开发构建里出现的用法提醒（内部零件，不从入口导出）。
 *
 * 用来提醒调用方用错了组件、而类型检查拦不住的情况，例如框里有输入却没声明 `dirty`。生产构建里什么都不做：
 * 判断取宿主 Vite 的 `import.meta.env.DEV`（nb-ui 以源码交给宿主的 Vite 编译，Vitest 里也为真）。
 * 测试经 `setDevWarningSink` 接住提醒，不去替换 `console`。
 */

type DevWarningSink = (message: string) => void;

const consoleSink: DevWarningSink = (message) => {
    console.warn(`[nb-ui] ${message}`);
};

let sink: DevWarningSink = consoleSink;

/** 开发构建里交出一条提醒；生产构建里不做任何事。去重由调用方负责（通常每个组件实例一次）。 */
export function devWarn(message: string): void {
    // nb-ui 自己的类型检查不带 vite/client 的类型，这里只声明用到的那一项。
    const env = (import.meta as {env?: {DEV?: boolean}}).env;
    if (env?.DEV !== true) return;
    sink(message);
}

/** 测试用：换掉提醒的去处；传 `null` 换回控制台。 */
export function setDevWarningSink(next: DevWarningSink | null): void {
    sink = next ?? consoleSink;
}
