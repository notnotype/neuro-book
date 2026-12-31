/** 出错的运行归到哪一种原因：工作流页与后台任务那一行说同一句（文案键 `failure.*`）。 */
export function failureReason(code: string | null): "unbound" | "model" | "limit" | "step" {
    if (code === "no-model" || code === "role-unbound") return "unbound";
    if (code?.startsWith("model-") === true) return "model";
    return code === "limit-reached" ? "limit" : "step";
}
