/**
 * `<Tag>` 的属性值怎么转义：渲染模板时用它（`view/render.ts`）。在模板之外自己拼出同样标签的调用方（例如 nbook.bots 的记忆槽）也用它，
 * 模型读到的两种标签按同一套规则还原。
 */
export function escapeAttribute(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}
