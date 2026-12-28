/**
 * 收尾评审期临时网址参数：`?variant=b`（或 `?conn=b`）切到方案 B，缺省为方案 A。
 * 供“服务商与模型”页顶切换条与连接区同时对照两种真机画法，总管定案后移除另一套。
 */
export type ModelsPolishVariant = "a" | "b";

export function readModelsPolishVariant(search?: string): ModelsPolishVariant {
    const raw = search ?? (typeof window === "undefined" ? "" : window.location.search);
    if (raw === "") return "a";
    const params = new URLSearchParams(raw);
    const value = (params.get("variant") ?? params.get("conn") ?? "").trim().toLowerCase();
    return value === "b" ? "b" : "a";
}
