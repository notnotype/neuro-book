/**
 * 模板 ref 拿到的元素：ref 挂在组件上时拿到的是组件实例，取它的根元素 `$el`；还没挂载、拿不到元素时为 null。
 *
 * 根是多个节点的组件（例如触发器里放的 `Tooltip`：触发元素旁边还跟着传送点），`$el` 是 Vue 插在最前面的空文本锚点，
 * 取它后面的第一个元素。`v-if` 没画出来的根是注释节点，不往后找。
 */
export function elementOf(target: unknown): HTMLElement | null {
    let node = target !== null && typeof target === "object" && "$el" in target ? (target as {$el: unknown}).$el : target;
    if (node instanceof Text && node.data === "") node = node.nextElementSibling;
    return node instanceof HTMLElement ? node : null;
}
