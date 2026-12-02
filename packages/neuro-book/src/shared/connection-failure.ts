/**
 * “连不上”一类的失败码：远程调用的路由层码里与断线、超时、提供方不在有关的几个（`@notnotype/nb-runtime/remote` 的
 * `REMOTE_FAILURE_CODES`），加上浏览器直接取地址时读不到回包的 `network`。界面上这类失败统一说“连不上服务”，不把码写给用户；
 * “Bot”页的失败原因与消息视图的置顶失败共用这一份，免得一处改了另一处还把码露出来。
 */
export const CONNECTION_FAILURE_CODES: ReadonlySet<string> = new Set(["unavailable", "target-gone", "not-provided", "timeout", "cancelled", "unknown-outcome", "network"]);
