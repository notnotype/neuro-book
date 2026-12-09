/// <reference types="vite/client" />
/**
 * 渲染层组件的文档与模块，给应用的 Component Lab 建组件索引（docs/specs/ui/component-lab.md），与 nb-agent-ui 的
 * `lab-sources` 同一种做法：消费方不必按本包的目录结构深导入源码。键是相对 `src/vue/` 的路径（`ReaderShell.md`）。
 * 只供 Vite 消费方使用：`import.meta.glob` 由 Vite 在构建时展开。
 *
 * 只扫外壳：其余的栏、舞台、面板是外壳的零件，只在外壳里可见，单独挂载没有意义，不进组件索引也就不要求各自的场景。
 */

/** 组件文档原文：相对路径 → Markdown。 */
export const nbReaderComponentDocs: Readonly<Record<string, string>> = rekey(import.meta.glob<string>("./ReaderShell.md", {query: "?raw", import: "default", eager: true}));

/** 组件模块的懒加载：相对路径 → loader。 */
export const nbReaderComponentModules: Readonly<Record<string, () => Promise<unknown>>> = rekey(import.meta.glob("./ReaderShell.vue"));

function rekey<T>(entries: Record<string, T>): Record<string, T> {
    return Object.fromEntries(Object.entries(entries).map(([path, value]) => [path.slice("./".length), value]));
}
