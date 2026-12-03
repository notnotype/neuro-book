/**
 * Agent 的单数地址改写成全局地址（docs/specs/agent/resources.md 输出 1）：服务端的资源视图与浏览器的对话侧共用这一份。
 * 浏览器只在工具结果没有记下全局地址时用它（旧消息、回复正文里的链接），那时按消息所属会话与它当前的 Profile 改写，
 * `changeProfile`、`fork` 之后可能指到别处，是 Spec 里写明的已知限制。
 *
 * `project://` 不在这里：服务端改写成 `projects://<作品 id>`；浏览器打开 `project://` 前核对会话的作品，`projects://<本窗口作品>/…`
 * 按 `project://` 打开（session-host.ts 的 `openFromMessage`）。
 */

export interface AgentAddressContext {
    readonly sessionId: string;
    readonly profile: string;
}

const join = (base: string, path: string): string => (path === "" ? base : `${base}/${path}`);

/** `session://`、`profile://`、`tmp://` 改写成全局地址；别的方案为 null（原样使用）。 */
export function agentGlobalAddress(scheme: string, path: string, context: AgentAddressContext): string | null {
    switch (scheme) {
        case "session":
            return join(`sessions://${context.sessionId}/home`, path);
        case "profile":
            return join(`profiles://${context.profile}`, path);
        case "tmp":
            return join(`temps://${context.sessionId}`, path);
        default:
            return null;
    }
}
