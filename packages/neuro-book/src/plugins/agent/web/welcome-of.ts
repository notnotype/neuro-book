/**
 * 第一屏的数据（docs/specs/agent/conversation.md 输出 41、75）：纯函数，宿主在 `plugin.ts` 里把响应式的输入读出来交给它。
 *
 * 两档的来源不同：
 * - 会话档：开场指令取这个位置当前会话的 Profile，没选会话时取新会话会用的那个（调用方的 `profileKey` 已按此交回）；
 *   最近对话取各位置共用的那份，不列当前会话。
 * - 有归属的会话（bot 档）：只取这个会话自己的 Profile 的指令，没有最近对话。会话的 Profile 或 Profile 目录还没读到时指令为空，
 *   不退回 `profileKey` 的缺省（写作助手）：那样冷启动时 bot 的第一屏会先写出写作助手的三条，目录到了再换掉。
 */
import type {AgentWelcomeView} from "@notnotype/nb-agent-ui";

import type {ProfileEntry} from "../shared/contracts";
import type {RecentSession} from "./session-list";

export interface WelcomeInput {
    /** 欢迎标题（会话档的第一屏写它；bot 档的标题是联系人的名字，视图自己换）。 */
    readonly title: string;
    /** 当前会话有归属（bot 档）。 */
    readonly owned: boolean;
    /** 当前会话的 id；没选会话为 null。 */
    readonly sessionId: string | null;
    /** 会话档用：当前会话的 Profile，没选会话时是新会话会用的 Profile。 */
    readonly profileKey: string;
    /** 有归属时用：开着的会话自己的 Profile；会话头的快照还没到时为 null。 */
    readonly sessionProfile: string | null;
    /** Profile 目录；还没读到时为空。 */
    readonly profiles: readonly Pick<ProfileEntry, "key" | "starters">[];
    /** 最近对话，最近的在前。 */
    readonly recent: readonly Pick<RecentSession, "id" | "title" | "at">[];
    /** 最近对话至多给几条。 */
    readonly recentLimit: number;
}

export function welcomeOf(input: WelcomeInput): AgentWelcomeView {
    if (input.owned) {
        const profile = input.sessionProfile === null ? undefined : input.profiles.find((entry) => entry.key === input.sessionProfile);
        return {title: input.title, recent: [], total: 0, starters: profile?.starters ?? []};
    }
    const others = input.recent.filter((session) => session.id !== input.sessionId);
    const profile = input.profiles.find((entry) => entry.key === input.profileKey);
    return {title: input.title, recent: others.slice(0, input.recentLimit), total: others.length, starters: profile?.starters ?? []};
}
