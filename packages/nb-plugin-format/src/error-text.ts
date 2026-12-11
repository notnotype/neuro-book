/** 读插件目录时的两个小工具。 */

/** Node 错误的错误码（`ENOENT`）；没有时为 null。 */
export function errno(error: unknown): string | null {
    return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : null;
}

/** 给人看的错误说明只带错误码，不带 Node 错误原文里的路径：它会发到窗口上。 */
export function brief(error: unknown): string {
    return errno(error) ?? (error instanceof Error ? error.name : "未知错误");
}
