/**
 * 解析问身份的回答（`site.accounts` 输出 7）。规则同反馈模块的管理接口（`nb-site-feedback/src/admin.ts` 的 `identityOf`）：
 * 状态码不是 200、读不成 JSON、形状不认识的一律算账号模块不可用，不当作匿名放行。模块之间不互相依赖
 * （ADR 0059 决策 2），所以这里照写一份。
 */

export type Identity = "admin" | "user" | "anonymous" | "unavailable";

export async function identityOf(answer: Response): Promise<Identity> {
    if (answer.status !== 200) return "unavailable";
    let body: unknown;
    try {
        body = await answer.json();
    } catch {
        // 读不成 JSON 的回答本身就是结论（账号模块不可用），原因不在这里记：问身份那一侧有它自己的日志。
        return "unavailable";
    }
    if (typeof body !== "object" || body === null) return "unavailable";
    const {state, user} = body as {state?: unknown; user?: {role?: unknown}};
    if (state === "anonymous") return "anonymous";
    if (state === "authenticated" && typeof user === "object" && user !== null) return user.role === "admin" ? "admin" : "user";
    return "unavailable";
}
